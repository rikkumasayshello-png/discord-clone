import { Router } from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import QRCode from 'qrcode';
import { authenticator } from 'otplib';
import { generateSnowflake, USERNAME_REGEX } from '@nova/shared';
import { prisma } from '../db';
import { env } from '../env';
import {
  ACCESS_COOKIE,
  clearAuthCookies,
  createSession,
  hashPassword,
  REFRESH_COOKIE,
  revokeSession,
  rotateRefreshToken,
  setAuthCookies,
  sha256,
  verifyPassword,
} from '../auth';
import { asyncHandler, apiError, rateLimit } from '../middleware';
import { ownUser, publicUser } from '../serialize';
import { emitToUser } from '../realtime';

const router = Router();

authenticator.options = { window: 1 };

function sanitizeUsername(raw: string) {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9_.]/g, '')
    .slice(0, 32);
}

async function uniqueUsername(base: string) {
  let name = sanitizeUsername(base) || 'user';
  if (name.length < 2) name = `${name}user`;
  let candidate = name;
  let i = 0;
  while (await prisma.user.findUnique({ where: { username: candidate } })) {
    i++;
    candidate = `${name}${i}`.slice(0, 32);
  }
  return candidate;
}

async function completeLogin(res: any, req: any, userId: string) {
  const { accessToken, refreshToken, session } = await createSession(userId, req);
  setAuthCookies(res, accessToken, refreshToken, env.REFRESH_TOKEN_TTL_DAYS * 86400_000);
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  return { user: ownUser(user), sessionId: session.id };
}

router.post(
  '/register',
  rateLimit('register', 10, 600),
  asyncHandler(async (req, res) => {
    const { email, username, password, displayName, inviteCode } = req.body || {};
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email))) return apiError(res, 400, 'Enter a valid email address.', 50035, { errors: { email: { _errors: ['Enter a valid email address.'] } } });
    if (!password || String(password).length < 8) return apiError(res, 400, 'Password must be at least 8 characters.', 50035, { errors: { password: { _errors: ['Must be 8 to 72 characters long.'] } } });
    if (String(password).length > 72) return apiError(res, 400, 'Password must be 72 characters or fewer.', 50035);
    const uname = sanitizeUsername(String(username || ''));
    if (!USERNAME_REGEX.test(uname)) return apiError(res, 400, 'Username must be 2–32 characters and use lowercase letters, numbers, underscores or periods.', 50035, { errors: { username: { _errors: ['Enter a valid username.'] } } });
    const existingEmail = await prisma.user.findUnique({ where: { email: String(email).toLowerCase() } });
    if (existingEmail) return apiError(res, 400, 'An account with this email already exists.', 50035, { errors: { email: { _errors: ['An account with this email already exists.'] } } });
    const existingName = await prisma.user.findUnique({ where: { username: uname } });
    if (existingName) return apiError(res, 400, 'That username is taken.', 50035, { errors: { username: { _errors: ['That username is taken.'] } } });

    const now = Date.now();
    let user;
    try {
      user = await prisma.user.create({
        data: {
          id: generateSnowflake(now),
          username: uname,
          discriminator: '0',
          email: String(email).toLowerCase(),
          passwordHash: await hashPassword(String(password)),
          globalName: displayName ? String(displayName).slice(0, 32) : null,
          verified: true,
          badges: ['staff'],
        },
      });
    } catch (err: any) {
      // Unique index race (username, case-insensitive username or email).
      if (err?.code === 'P2002') {
        const target = String((err.meta?.target as unknown) || '');
        const msg = target.includes('email') ? 'An account with this email already exists.' : 'That username is taken.';
        return apiError(res, 400, msg, 50035);
      }
      throw err;
    }
    const result = await completeLogin(res, req, user.id);
    emitToUser(user.id, 'user:update', { user: publicUser(user) });
    void inviteCode;
    res.json(result);
  }),
);

router.post(
  '/login',
  rateLimit('login', 20, 300),
  asyncHandler(async (req, res) => {
    const { login, email, username, password, totp } = req.body || {};
    const identifier = String(login || email || username || '').trim();
    if (!identifier || !password) return apiError(res, 400, 'Invalid Form Body', 50035);
    const user = identifier.includes('@')
      ? await prisma.user.findUnique({ where: { email: identifier.toLowerCase() } })
      : await prisma.user.findUnique({ where: { username: identifier.toLowerCase().replace(/^@/, '') } });
    if (!user || !(await verifyPassword(String(password), user.passwordHash))) {
      return apiError(res, 400, 'Login or password is invalid.', 50035);
    }
    if (user.disabled) {
      return apiError(res, 403, 'This account has been disabled.', 40002);
    }
    const platformBan = await prisma.platformBan.findUnique({ where: { userId: user.id } });
    if (platformBan) {
      return apiError(res, 403, `You are banned from Nova.${platformBan.reason ? ` Reason: ${platformBan.reason}` : ''}`, 40003);
    }
    if (user.mfaEnabled) {
      if (!totp) {
        const ticket = jwt.sign({ sub: user.id, purpose: 'mfa' }, env.JWT_SECRET, { expiresIn: '5m' });
        return res.json({ mfaRequired: true, ticket });
      }
      const ok = verifyTotpOrBackup(user, String(totp));
      if (!ok) return apiError(res, 400, 'Invalid two-factor authentication code.', 50035, { mfa: true });
      if (ok === 'backup') {
        const remaining = user.mfaBackupCodes.filter((h) => h !== sha256(String(totp).trim().toUpperCase()));
        await prisma.user.update({ where: { id: user.id }, data: { mfaBackupCodes: remaining } });
      }
    }
    const result = await completeLogin(res, req, user.id);
    res.json(result);
  }),
);

router.post(
  '/login/mfa',
  rateLimit('login-mfa', 20, 300),
  asyncHandler(async (req, res) => {
    const { ticket, code } = req.body || {};
    let payload: jwt.JwtPayload;
    try {
      payload = jwt.verify(String(ticket || ''), env.JWT_SECRET) as jwt.JwtPayload;
    } catch {
      return apiError(res, 400, 'Login ticket expired. Try again.', 50035);
    }
    if (payload.purpose !== 'mfa') return apiError(res, 400, 'Invalid ticket.', 50035);
    const user = await prisma.user.findUnique({ where: { id: String(payload.sub) } });
    if (!user) return apiError(res, 400, 'Invalid ticket.', 50035);
    if (user.disabled) return apiError(res, 403, 'This account has been disabled.', 40002);
    const ok = verifyTotpOrBackup(user, String(code || ''));
    if (!ok) return apiError(res, 400, 'Invalid two-factor authentication code.', 50035, { mfa: true });
    if (ok === 'backup') {
      const remaining = user.mfaBackupCodes.filter((h) => h !== sha256(String(code).trim().toUpperCase()));
      await prisma.user.update({ where: { id: user.id }, data: { mfaBackupCodes: remaining } });
    }
    const result = await completeLogin(res, req, user.id);
    res.json(result);
  }),
);

function verifyTotpOrBackup(user: { mfaSecret: string | null; mfaBackupCodes: string[] }, code: string): boolean | 'backup' {
  const trimmed = code.trim();
  if (user.mfaSecret && /^\d{6}$/.test(trimmed)) {
    try {
      if (authenticator.check(trimmed, user.mfaSecret)) return true;
    } catch {
      /* ignore */
    }
  }
  const hashed = sha256(trimmed.toUpperCase());
  if (user.mfaBackupCodes.includes(hashed)) return 'backup';
  return false;
}

router.post(
  '/logout',
  asyncHandler(async (req, res) => {
    const refresh = req.cookies?.[REFRESH_COOKIE];
    if (refresh) {
      const session = await prisma.session.findUnique({ where: { refreshHash: sha256(refresh) } });
      if (session) await revokeSession(session.id);
    }
    if (req.sessionId) await revokeSession(req.sessionId);
    clearAuthCookies(res);
    res.json({ ok: true });
  }),
);

router.post(
  '/refresh',
  asyncHandler(async (req, res) => {
    const refresh = req.cookies?.[REFRESH_COOKIE];
    if (!refresh) return apiError(res, 401, 'Invalid Refresh Token', 50035);
    const rotated = await rotateRefreshToken(refresh, req);
    if (!rotated) {
      clearAuthCookies(res);
      return apiError(res, 401, 'Invalid Refresh Token', 50035);
    }
    setAuthCookies(res, rotated.accessToken, rotated.refreshToken, env.REFRESH_TOKEN_TTL_DAYS * 86400_000);
    res.json({ ok: true });
  }),
);

router.get(
  '/me',
  asyncHandler(async (req, res) => {
    const token = req.cookies?.[ACCESS_COOKIE];
    if (!token) return apiError(res, 401, '401: Unauthorized', 0);
    const { verifyAccessToken } = await import('../auth');
    const payload = verifyAccessToken(token);
    if (!payload) return apiError(res, 401, '401: Unauthorized', 0);
    const session = await prisma.session.findUnique({ where: { id: payload.sid }, include: { user: true } });
    if (!session || session.revokedAt) return apiError(res, 401, '401: Unauthorized', 0);
    res.json({ user: ownUser(session.user), sessionId: session.id });
  }),
);

// ---------- OAuth (Google / Apple) ----------

router.get('/oauth/:provider', (req, res) => {
  const provider = req.params.provider;
  const redirectBase = env.PUBLIC_URL || `http://localhost:${env.PORT}`;
  if (provider === 'google') {
    if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) return apiError(res, 503, 'Google login is not configured. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.', 0);
    const params = new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID,
      redirect_uri: `${redirectBase}/api/auth/oauth/google/callback`,
      response_type: 'code',
      scope: 'openid email profile',
      prompt: 'select_account',
    });
    return res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params}`);
  }
  if (provider === 'apple') {
    if (!env.APPLE_CLIENT_ID) return apiError(res, 503, 'Apple login is not configured. Set APPLE_CLIENT_ID, APPLE_TEAM_ID, APPLE_KEY_ID and APPLE_PRIVATE_KEY.', 0);
    const params = new URLSearchParams({
      client_id: env.APPLE_CLIENT_ID,
      redirect_uri: `${redirectBase}/api/auth/oauth/apple/callback`,
      response_type: 'code id_token',
      response_mode: 'form_post',
      scope: 'name email',
    });
    return res.redirect(`https://appleid.apple.com/auth/authorize?${params}`);
  }
  return apiError(res, 404, 'Unknown OAuth provider', 0);
});

async function oauthComplete(req: any, res: any, provider: string, providerId: string, email: string | null, name: string | null) {
  let account = await prisma.oAuthAccount.findUnique({ where: { provider_providerId: { provider, providerId } } });
  let userId: string;
  if (account) {
    userId = account.userId;
  } else {
    const existing = email ? await prisma.user.findUnique({ where: { email: email.toLowerCase() } }) : null;
    if (existing) {
      userId = existing.id;
      await prisma.oAuthAccount.create({ data: { id: generateSnowflake(), userId, provider, providerId, email, name } });
    } else {
      const username = await uniqueUsername(name || email?.split('@')[0] || provider + 'user');
      const user = await prisma.user.create({
        data: {
          id: generateSnowflake(),
          username,
          email: (email || `${providerId}@${provider}.oauth.local`).toLowerCase(),
          globalName: name,
          verified: true,
          passwordHash: null,
        },
      });
      userId = user.id;
      await prisma.oAuthAccount.create({ data: { id: generateSnowflake(), userId, provider, providerId, email, name } });
    }
  }
  const { accessToken, refreshToken } = await createSession(userId, req);
  setAuthCookies(res, accessToken, refreshToken, env.REFRESH_TOKEN_TTL_DAYS * 86400_000);
  const dest = (req.query.state as string) || env.WEB_ORIGIN || 'http://localhost:3000';
  res.redirect(dest);
}

router.get(
  '/oauth/google/callback',
  asyncHandler(async (req, res) => {
    const code = String(req.query.code || '');
    if (!code || !env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) return apiError(res, 400, 'Google OAuth failed', 0);
    const redirectBase = env.PUBLIC_URL || `http://localhost:${env.PORT}`;
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: env.GOOGLE_CLIENT_ID,
        client_secret: env.GOOGLE_CLIENT_SECRET,
        redirect_uri: `${redirectBase}/api/auth/oauth/google/callback`,
        grant_type: 'authorization_code',
      }),
    });
    const tokenJson: any = await tokenRes.json();
    if (!tokenJson.access_token) return apiError(res, 400, 'Google OAuth failed', 0);
    const profileRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', { headers: { Authorization: `Bearer ${tokenJson.access_token}` } });
    const profile: any = await profileRes.json();
    await oauthComplete(req, res, 'google', String(profile.sub), profile.email || null, profile.name || null);
  }),
);

router.post(
  '/oauth/apple/callback',
  asyncHandler(async (req, res) => {
    const idToken = String(req.body?.id_token || '');
    if (!idToken) return apiError(res, 400, 'Apple OAuth failed', 0);
    try {
      const decoded: any = jwt.decode(idToken);
      await oauthComplete(req, res, 'apple', String(decoded.sub), decoded.email || null, req.body?.user ? JSON.parse(req.body.user)?.name?.firstName : null);
    } catch {
      return apiError(res, 400, 'Apple OAuth failed', 0);
    }
  }),
);

export default router;
