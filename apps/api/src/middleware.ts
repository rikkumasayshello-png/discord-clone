import type { Request, Response, NextFunction, RequestHandler } from 'express';
import { env } from './env';
import { store } from './redis';

export function asyncHandler(fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

export function apiError(res: Response, status: number, message: string, code = 0, extra: Record<string, unknown> = {}) {
  return res.status(status).json({ message, code, ...extra });
}

/** Discord-style fixed-window rate limiter. Returns 429 with retry_after. */
export function rateLimit(prefix: string, limit: number, windowSec: number): RequestHandler {
  return async (req, res, next) => {
    if (env.DISABLE_RATE_LIMIT) return next();
    const key = `rl:${prefix}:${req.user?.id || req.ip}`;
    try {
      const count = await store().incr(key, windowSec);
      res.setHeader('X-RateLimit-Limit', String(limit));
      res.setHeader('X-RateLimit-Remaining', String(Math.max(0, limit - count)));
      res.setHeader('X-RateLimit-Reset-After', String(windowSec));
      if (count > limit) {
        const retryAfter = windowSec;
        res.setHeader('Retry-After', String(retryAfter));
        res.status(429).json({
          message: 'You are being rate limited.',
          retry_after: retryAfter,
          global: false,
          code: 0,
        });
        return;
      }
    } catch {
      /* rate limiter failure should not break requests */
    }
    next();
  };
}

export function userRateLimit(prefix: string, limit: number, windowSec: number): RequestHandler {
  return (req, res, next) => {
    if (!req.user) return next();
    (req as any).rateUser = req.user.id;
    return rateLimit(prefix, limit, windowSec)(req, res, next);
  };
}
