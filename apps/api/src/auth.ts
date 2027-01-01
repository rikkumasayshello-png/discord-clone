import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import type { Request, Response, NextFunction } from 'express';
import { prisma } from './db';
import { env } from './env';
import { generateSnowflake } from '@nova/shared';

export const ACCESS_COOKIE = 'dc_token';
export const REFRESH_COOKIE = 'dc_refresh';

export function hashPassword(password: string) {
  return bcrypt.hash(password, 10);
}
export function verifyPassword(password: string, hash: string | null) {
  if (!hash) return Promise.resolve(false);
  return bcrypt.compare(password, hash);
}

export function sha256(v: string) {
  return crypto.createHash('sha256').update(v).digest('hex');
}

export function signAccessToken(userId: string, sessionId: string) {
  return jwt.sign({ sub: userId, sid: sessionId }, env.JWT_SECRET, { expiresIn: env.ACCESS_TOKEN_TTL as jwt.SignOptions['expiresIn'] });
}

export function verifyAccessToken(token: string): { sub: string; sid: string } | null {
  try {
    const payload = jwt.verify(token, env.JWT_SECRET) as jwt.JwtPayload;
    if (!payload.sub || !payload.sid) return null;
    return { sub: String(payload.sub), sid: String(payload.sid) };
  } catch {
    return null;
  }
}

export function setAuthCookies(res: Response, accessToken: string, refreshToken: string, refreshMaxAgeMs: number) {
  const base = {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: env.COOKIE_SECURE,
    domain: env.COOKIE_DOMAIN,
    path: '/',
  };
  res.cookie(ACCESS_COOKIE, accessToken, { ...base, maxAge: 15 * 60 * 1000 });
  res.cookie(REFRESH_COOKIE, refreshToken, { ...base, maxAge: refreshMaxAgeMs });
}

export function clearAuthCookies(res: Response) {
  const base = { httpOnly: true, sameSite: 'lax' as const, secure: env.COOKIE_SECURE, domain: env.COOKIE_DOMAIN, path: '/' };
  res.clearCookie(ACCESS_COOKIE, base);
  res.clearCookie(REFRESH_COOKIE, base);
}

export interface DeviceInfo {
  device: string;
  os: string;
  browser: string;
  ip: string;
  location: string;
}

export function parseDevice(req: Request): DeviceInfo {
  const ua = req.headers['user-agent'] || 'Unknown';
  const ip = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.socket.remoteAddress || '';
  let os = 'Unknown OS';
  if (/Windows/i.test(ua)) os = 'Windows';
  else if (/iPhone|iPad|iPod/i.test(ua)) os = /iPad/i.test(ua) ? 'iPadOS' : 'iOS';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/Mac OS X|Macintosh/i.test(ua)) os = 'macOS';
  else if (/Linux/i.test(ua)) os = 'Linux';
  let browser = 'Unknown browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/OPR\//i.test(ua)) browser = 'Opera';
  else if (/Chrome\//i.test(ua)) browser = 'Chrome';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua)) browser = 'Safari';
  else if (/Electron/i.test(ua)) browser = 'Electron';
  const isMobile = /Mobi|Android|iPhone/i.test(ua);
  const device = /iPad/i.test(ua) ? 'Tablet' : isMobile ? 'Phone' : 'Desktop';
  const cleanIp = ip.replace(/^::ffff:/, '') || '127.0.0.1';
  const location = cleanIp === '127.0.0.1' || cleanIp === '::1' ? 'Local Network' : 'Unknown';
  return { device, os, browser, ip: cleanIp, location };
}

export async function createSession(userId: string, req: Request) {
  const info = parseDevice(req);
  const refreshToken = crypto.randomBytes(48).toString('hex');
  const expiresAt = new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 86400_000);
  const session = await prisma.session.create({
    data: {
      id: generateSnowflake(),
      userId,
      refreshHash: sha256(refreshToken),
      device: info.device,
      os: info.os,
      browser: info.browser,
      ip: info.ip,
      location: info.location,
      expiresAt,
    },
  });
  const accessToken = signAccessToken(userId, session.id);
  return { session, accessToken, refreshToken };
}

/** Rotate a refresh token. Returns null if invalid/reused. */
export async function rotateRefreshToken(refreshToken: string, req: Request) {
  const hash = sha256(refreshToken);
  const session = await prisma.session.findUnique({ where: { refreshHash: hash } });
  if (!session) return null;
  if (session.revokedAt || session.expiresAt < new Date()) return null;
  const info = parseDevice(req);
  const newRefresh = crypto.randomBytes(48).toString('hex');
  const expiresAt = new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 86400_000);
  const updated = await prisma.session.update({
    where: { id: session.id },
    data: { refreshHash: sha256(newRefresh), lastSeenAt: new Date(), expiresAt, ip: info.ip, device: info.device, os: info.os, browser: info.browser },
  });
  const accessToken = signAccessToken(updated.userId, updated.id);
  return { session: updated, accessToken, refreshToken: newRefresh };
}

export async function revokeSession(sessionId: string) {
  await prisma.session.update({ where: { id: sessionId }, data: { revokedAt: new Date() } }).catch(() => null);
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: { id: string; [k: string]: any };
      sessionId?: string;
    }
  }
}

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  const token = (req.cookies?.[ACCESS_COOKIE] as string | undefined) || (header?.startsWith('Bearer ') ? header.slice(7) : undefined);
  const payload = token ? verifyAccessToken(token) : null;
  if (!payload) return res.status(401).json({ message: '401: Unauthorized', code: 0 });
  const session = await prisma.session.findUnique({ where: { id: payload.sid }, include: { user: true } }).catch(() => null);
  if (!session || session.revokedAt || session.expiresAt < new Date()) {
    return res.status(401).json({ message: '401: Unauthorized', code: 0 });
  }
  if (session.user.disabled) {
    return res.status(403).json({ message: 'This account has been disabled.', code: 40002 });
  }
  req.user = session.user;
  req.sessionId = session.id;
  // Maintenance mode: only the platform owner may use the API.
  try {
    const { store } = await import('./redis');
    if (!session.user.platformOwner && (await store().get('platform:maintenance')) === '1' && !req.path.startsWith('/owner')) {
      return res.status(503).json({ message: 'Nova is under maintenance. Please try again shortly.', code: 0, maintenance: true });
    }
  } catch {
    /* ignore store errors */
  }
  // Touch lastSeen at most once a minute
  if (Date.now() - session.lastSeenAt.getTime() > 60_000) {
    prisma.session.update({ where: { id: session.id }, data: { lastSeenAt: new Date() } }).catch(() => null);
  }
  next();
}

export function tryAuthFromToken(token: string | undefined | null) {
  if (!token) return null;
  return verifyAccessToken(token);
}
