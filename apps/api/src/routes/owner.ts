import { Router } from 'express';
import jwt from 'jsonwebtoken';
import crypto from 'node:crypto';
import { authenticator } from 'otplib';
import { generateSnowflake } from '@nova/shared';
import { prisma } from '../db';
import { env } from '../env';
import { requireAuth, verifyPassword, sha256, hashPassword } from '../auth';
import { asyncHandler, apiError } from '../middleware';
import { publicUser, ownUser, getFullGuild, serializeMessage } from '../serialize';
import { writePlatformAudit } from '../platformAudit';
import { emitToChannel, emitToUser, getIO, voiceStates } from '../realtime';
import { store } from '../redis';

const router = Router();
router.use(requireAuth);

/** Only the platform owner account may use any route in this file. */
router.use((req, res, next) => {
  if (!req.user?.platformOwner) return apiError(res, 403, 'Missing Permissions', 50013);
  next();
});

/** Destructive actions need a fresh re-auth (password + 2FA) token. */
function requireReauth(req: any, res: any, next: any) {
  const token = String(req.headers['x-nova-reauth'] || '');
  try {
    const payload = jwt.verify(token, env.JWT_SECRET) as jwt.JwtPayload;
    if (payload.purpose !== 'owner-reauth' || String(payload.sub) !== req.user!.id) {
      return apiError(res, 403, 'Re-authentication required.', 50013, { reauth: true });
    }
    next();
  } catch {
    return apiError(res, 403, 'Re-authentication required.', 50013, { reauth: true });
  }
}

function verifySecondFactor(user: { mfaSecret: string | null; mfaBackupCodes: string[] }, code: string): boolean {
  const trimmed = code.trim();
  if (user.mfaSecret && /^\d{6}$/.test(trimmed)) {
    try {
      if (authenticator.check(trimmed, user.mfaSecret)) return true;
    } catch {
      /* ignore */
    }
  }
  return user.mfaBackupCodes.includes(sha256(trimmed.toUpperCase()));
}

const startedAt = Date.now();

// ---------- Re-auth ----------

router.post(
  '/reauth',
  asyncHandler(async (req, res) => {
    const { password, code } = req.body || {};
    const user = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id } });
    const passwordOk = await verifyPassword(String(password || ''), user.passwordHash);
    const mfaOk = user.mfaEnabled ? verifySecondFactor(user, String(code || '')) : true;
    if (!passwordOk) return apiError(res, 400, 'Your password is incorrect.', 50035);
    if (!mfaOk) return apiError(res, 400, 'Invalid two-factor authentication code.', 50035);
    const token = jwt.sign({ sub: user.id, purpose: 'owner-reauth' }, env.JWT_SECRET, { expiresIn: '5m' });
    await writePlatformAudit({ req, actorId: user.id, action: 'REAUTH', targetType: 'USER', targetId: user.id });
    res.json({ token, expiresIn: 300 });
  }),
);

// ---------- Overview ----------

router.get(
  '/overview',
  asyncHandler(async (_req, res) => {
    const [users, guilds, channels, messages, attachments, sessions, bans, voiceConnected] = await Promise.all([
      prisma.user.count(),
      prisma.guild.count(),
      prisma.channel.count(),
      prisma.message.count(),
      prisma.attachment.aggregate({ _sum: { size: true } }),
      prisma.session.count({ where: { revokedAt: null, expiresAt: { gt: new Date() } } }),
      prisma.platformBan.count(),
      Promise.resolve([...voiceStates.values()].reduce((n, m) => n + m.size, 0)),
    ]);
    const recentUsers = await prisma.user.findMany({ orderBy: { createdAt: 'desc' }, take: 6, select: { id: true, username: true, globalName: true, avatar: true, createdAt: true } });
    const recentGuilds = await prisma.guild.findMany({ orderBy: { createdAt: 'desc' }, take: 6, include: { _count: { select: { members: true } } } });
    res.json({
      stats: {
        users,
        guilds,
        channels,
        messages,
        storageBytes: attachments._sum.size || 0,
        liveSessions: sessions,
        platformBans: bans,
        voiceConnected,
        uptimeSeconds: Math.floor(process.uptime()),
        startedAt: new Date(startedAt).toISOString(),
        memoryMb: Math.round(process.memoryUsage().rss / 1048576),
        node: process.version,
      },
      recentUsers: recentUsers.map((u) => ({ ...publicUser(u), createdAt: u.createdAt.toISOString() })),
      recentGuilds: recentGuilds.map((g) => ({ id: g.id, name: g.name, icon: g.icon, createdAt: g.createdAt.toISOString(), memberCount: g._count.members })),
    });
  }),
);

// ---------- Users ----------

router.get(
  '/users',
  asyncHandler(async (req, res) => {
    const q = String(req.query.q || '').trim().toLowerCase();
    const users = await prisma.user.findMany({
      where: q ? { OR: [{ username: { contains: q } }, { globalName: { contains: q, mode: 'insensitive' } }, { email: { contains: q, mode: 'insensitive' } }, { id: q }] } : undefined,
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: { _count: { select: { memberships: true, messages: true, sessions: true } } },
    });
    const bans = await prisma.platformBan.findMany();
    const banMap = new Set(bans.map((b) => b.userId));
    res.json({
      users: users.map((u) => ({
        ...publicUser(u),
        email: u.email,
        disabled: u.disabled,
        mfaEnabled: u.mfaEnabled,
        platformBanned: banMap.has(u.id),
        createdAt: u.createdAt.toISOString(),
        counts: { guilds: u._count.memberships, messages: u._count.messages, sessions: u._count.sessions },
      })),
    });
  }),
);

router.patch(
  '/users/:id',
  asyncHandler(async (req, res) => {
    const target = await prisma.user.findUnique({ where: { id: req.params.id } });
    if (!target) return apiError(res, 404, 'Unknown User', 10013);
    const b = req.body || {};
    const data: any = {};
    if (b.username !== undefined && b.username !== target.username) {
      if (target.platformOwner) return apiError(res, 400, 'The Nova Owner username can not be changed.', 50035);
      const uname = String(b.username).toLowerCase().replace(/[^a-z0-9_.]/g, '');
      if (uname.length < 2) return apiError(res, 400, 'Enter a valid username.', 50035);
      const taken = await prisma.user.findUnique({ where: { username: uname } });
      if (taken && taken.id !== target.id) return apiError(res, 400, 'That username is taken.', 50035);
      data.username = uname;
    }
    if (b.email !== undefined && b.email !== target.email) {
      const email = String(b.email).toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return apiError(res, 400, 'Enter a valid email address.', 50035);
      const taken = await prisma.user.findUnique({ where: { email } });
      if (taken && taken.id !== target.id) return apiError(res, 400, 'That email is already registered.', 50035);
      data.email = email;
    }
    if (b.globalName !== undefined) data.globalName = b.globalName ? String(b.globalName).slice(0, 32) : null;
    if (b.verified !== undefined) data.verified = Boolean(b.verified);
    if (b.disabled !== undefined) {
      if (target.platformOwner) return apiError(res, 400, 'The Nova Owner account can not be disabled.', 50035);
      data.disabled = Boolean(b.disabled);
    }
    if (b.nitro !== undefined) data.nitro = Boolean(b.nitro);
    let updated;
    try {
      updated = await prisma.user.update({ where: { id: target.id }, data });
    } catch (err: any) {
      if (err?.code === 'P2002') {
        const msg = String((err.meta?.target as unknown) || '').includes('email') ? 'That email is already registered.' : 'That username is taken.';
        return apiError(res, 400, msg, 50035);
      }
      throw err;
    }
    await writePlatformAudit({ req, action: 'USER_UPDATE', targetType: 'USER', targetId: target.id, before: { username: target.username, email: target.email, disabled: target.disabled, verified: target.verified }, after: data });
    emitToUser(target.id, 'user:update', { user: publicUser(updated) });
    if (updated.disabled && !target.platformOwner) {
      await prisma.session.updateMany({ where: { userId: target.id, revokedAt: null }, data: { revokedAt: new Date() } });
    }
    res.json({ user: { ...publicUser(updated), email: updated.email, disabled: updated.disabled, mfaEnabled: updated.mfaEnabled, createdAt: updated.createdAt.toISOString() } });
  }),
);

router.post(
  '/users/:id/force-logout',
  asyncHandler(async (req, res) => {
    const target = await prisma.user.findUnique({ where: { id: req.params.id } });
    if (!target) return apiError(res, 404, 'Unknown User', 10013);
    await prisma.session.updateMany({ where: { userId: target.id, revokedAt: null }, data: { revokedAt: new Date() } });
    await writePlatformAudit({ req, action: 'USER_FORCE_LOGOUT', targetType: 'USER', targetId: target.id });
    emitToUser(target.id, 'session:revoked', { all: true });
    res.json({ ok: true });
  }),
);

router.post(
  '/users/:id/force-password-reset',
  requireReauth,
  asyncHandler(async (req, res) => {
    const target = await prisma.user.findUnique({ where: { id: req.params.id } });
    if (!target) return apiError(res, 404, 'Unknown User', 10013);
    const temp = crypto.randomBytes(9).toString('base64url');
    await prisma.user.update({ where: { id: target.id }, data: { passwordHash: await hashPassword(temp), mustChangePassword: true } });
    await prisma.session.updateMany({ where: { userId: target.id, revokedAt: null }, data: { revokedAt: new Date() } });
    await writePlatformAudit({ req, action: 'USER_FORCE_PASSWORD_RESET', targetType: 'USER', targetId: target.id });
    res.json({ ok: true, temporaryPassword: temp });
  }),
);

router.delete(
  '/users/:id',
  requireReauth,
  asyncHandler(async (req, res) => {
    const target = await prisma.user.findUnique({ where: { id: req.params.id } });
    if (!target) return apiError(res, 404, 'Unknown User', 10013);
    if (target.platformOwner) return apiError(res, 400, 'The Nova Owner account can not be deleted.', 50035);
    if (target.id === req.user!.id) return apiError(res, 400, 'You can not delete your own account.', 50035);
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.slice(0, 512) : null;
    await prisma.user.delete({ where: { id: target.id } });
    await writePlatformAudit({ req, action: 'USER_DELETE', targetType: 'USER', targetId: target.id, before: { username: target.username, email: target.email }, after: { reason } });
    res.json({ ok: true });
  }),
);

// ---------- Servers ----------

router.get(
  '/guilds',
  asyncHandler(async (req, res) => {
    const q = String(req.query.q || '').trim().toLowerCase();
    const guilds = await prisma.guild.findMany({
      where: q ? { OR: [{ name: { contains: q, mode: 'insensitive' } }, { id: q }] } : undefined,
      orderBy: { createdAt: 'desc' },
      include: { owner: true, _count: { select: { members: true, channels: true } } },
    });
    res.json({
      guilds: guilds.map((g) => ({
        id: g.id,
        name: g.name,
        icon: g.icon,
        description: g.description,
        ownerId: g.ownerId,
        owner: publicUser(g.owner),
        memberCount: g._count.members,
        channelCount: g._count.channels,
        features: g.features,
        createdAt: g.createdAt.toISOString(),
      })),
    });
  }),
);

router.get(
  '/guilds/:id',
  asyncHandler(async (req, res) => {
    const full = await getFullGuild(req.params.id, req.user!.id);
    if (!full) return apiError(res, 404, 'Unknown Guild', 10004);
    res.json({ guild: full.guild });
  }),
);

router.patch(
  '/guilds/:id',
  asyncHandler(async (req, res) => {
    const guild = await prisma.guild.findUnique({ where: { id: req.params.id } });
    if (!guild) return apiError(res, 404, 'Unknown Guild', 10004);
    const data: any = {};
    if (req.body?.name !== undefined) {
      const name = String(req.body.name).trim();
      if (name.length < 2 || name.length > 100) return apiError(res, 400, 'Server name must be between 2 and 100 characters.', 50035);
      data.name = name;
    }
    const updated = await prisma.guild.update({ where: { id: guild.id }, data });
    await writePlatformAudit({ req, action: 'GUILD_UPDATE', targetType: 'GUILD', targetId: guild.id, before: { name: guild.name }, after: data });
    const members = await prisma.guildMember.findMany({ where: { guildId: guild.id }, select: { userId: true } });
    for (const m of members) {
      const full = await getFullGuild(guild.id, m.userId);
      if (full) emitToUser(m.userId, 'guild:update', { guild: full.guild });
    }
    res.json({ guild: { id: updated.id, name: updated.name } });
  }),
);

router.post(
  '/guilds/:id/transfer',
  requireReauth,
  asyncHandler(async (req, res) => {
    const guild = await prisma.guild.findUnique({ where: { id: req.params.id } });
    if (!guild) return apiError(res, 404, 'Unknown Guild', 10004);
    const userId = String(req.body?.userId || '');
    const member = await prisma.guildMember.findUnique({ where: { guildId_userId: { guildId: guild.id, userId } } });
    if (!member) return apiError(res, 400, 'The new owner must be a member of the server.', 50035);
    await prisma.guild.update({ where: { id: guild.id }, data: { ownerId: userId } });
    await writePlatformAudit({ req, action: 'GUILD_TRANSFER', targetType: 'GUILD', targetId: guild.id, before: { ownerId: guild.ownerId }, after: { ownerId: userId } });
    for (const m of await prisma.guildMember.findMany({ where: { guildId: guild.id }, select: { userId: true } })) {
      const full = await getFullGuild(guild.id, m.userId);
      if (full) emitToUser(m.userId, 'guild:update', { guild: full.guild });
    }
    res.json({ ok: true });
  }),
);

router.delete(
  '/guilds/:id',
  requireReauth,
  asyncHandler(async (req, res) => {
    const guild = await prisma.guild.findUnique({ where: { id: req.params.id } });
    if (!guild) return apiError(res, 404, 'Unknown Guild', 10004);
    emitToUser(guild.ownerId, 'guild:delete', { guildId: guild.id });
    getIO()?.in(`guild:${guild.id}`).socketsLeave(`guild:${guild.id}`);
    await prisma.guild.delete({ where: { id: guild.id } });
    await writePlatformAudit({ req, action: 'GUILD_DELETE', targetType: 'GUILD', targetId: guild.id, before: { name: guild.name } });
    res.json({ ok: true });
  }),
);

// ---------- Messages ----------

router.get(
  '/messages',
  asyncHandler(async (req, res) => {
    const q = String(req.query.q || '').trim();
    const guildId = req.query.guildId ? String(req.query.guildId) : undefined;
    const channelId = req.query.channelId ? String(req.query.channelId) : undefined;
    const authorId = req.query.authorId ? String(req.query.authorId) : undefined;
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 40));
    const messages = await prisma.message.findMany({
      where: {
        ...(q ? { content: { contains: q, mode: 'insensitive' as const } } : {}),
        ...(guildId ? { guildId } : {}),
        ...(channelId ? { channelId } : {}),
        ...(authorId ? { authorId } : {}),
      },
      include: { author: true, channel: { select: { id: true, name: true, type: true, guildId: true } } },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
    res.json({
      messages: messages.map((m) => ({
        id: m.id,
        channelId: m.channelId,
        channelName: (m as any).channel?.name || null,
        guildId: m.guildId,
        author: publicUser(m.author),
        content: m.content,
        createdAt: m.createdAt.toISOString(),
      })),
    });
  }),
);

router.delete(
  '/messages/:id',
  requireReauth,
  asyncHandler(async (req, res) => {
    const msg = await prisma.message.findUnique({ where: { id: req.params.id } });
    if (!msg) return apiError(res, 404, 'Unknown Message', 10008);
    await prisma.message.delete({ where: { id: msg.id } });
    emitToChannel(msg.channelId, 'message:delete', { channelId: msg.channelId, messageId: msg.id });
    await writePlatformAudit({ req, action: 'MESSAGE_DELETE', targetType: 'MESSAGE', targetId: msg.id, before: { channelId: msg.channelId, authorId: msg.authorId, content: msg.content.slice(0, 500) } });
    res.json({ ok: true });
  }),
);

router.post(
  '/messages/purge',
  requireReauth,
  asyncHandler(async (req, res) => {
    const { guildId, channelId, authorId, before } = req.body || {};
    if (!guildId && !channelId && !authorId) return apiError(res, 400, 'Choose at least one filter before purging messages.', 50035);
    const where: any = {};
    if (guildId) where.guildId = String(guildId);
    if (channelId) where.channelId = String(channelId);
    if (authorId) where.authorId = String(authorId);
    if (before) where.createdAt = { lt: new Date(String(before)) };
    const result = await prisma.message.deleteMany({ where });
    await writePlatformAudit({ req, action: 'MESSAGE_PURGE', targetType: 'MESSAGE', after: { filters: { guildId, channelId, authorId, before }, count: result.count } });
    res.json({ ok: true, count: result.count });
  }),
);

// ---------- Moderation: global bans + platform audit log ----------

router.get(
  '/bans',
  asyncHandler(async (_req, res) => {
    const bans = await prisma.platformBan.findMany({ include: { user: true, moderator: true }, orderBy: { createdAt: 'desc' } });
    res.json({
      bans: bans.map((b) => ({
        user: publicUser(b.user),
        reason: b.reason,
        createdAt: b.createdAt.toISOString(),
        moderator: b.moderator ? publicUser(b.moderator) : null,
      })),
    });
  }),
);

router.post(
  '/bans',
  asyncHandler(async (req, res) => {
    const userId = String(req.body?.userId || '');
    const target = await prisma.user.findUnique({ where: { id: userId } });
    if (!target) return apiError(res, 404, 'Unknown User', 10013);
    if (target.platformOwner) return apiError(res, 400, 'The Nova Owner can not be banned.', 50035);
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.slice(0, 512) : null;
    const ban = await prisma.platformBan.upsert({
      where: { userId },
      create: { id: generateSnowflake(), userId, reason, moderatorId: req.user!.id },
      update: { reason, moderatorId: req.user!.id },
    });
    await prisma.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
    await writePlatformAudit({ req, action: 'PLATFORM_BAN', targetType: 'USER', targetId: userId, after: { reason } });
    emitToUser(userId, 'session:revoked', { all: true });
    res.status(201).json({ ban: { userId: ban.userId, reason: ban.reason, createdAt: ban.createdAt.toISOString() } });
  }),
);

router.delete(
  '/bans/:userId',
  asyncHandler(async (req, res) => {
    await prisma.platformBan.deleteMany({ where: { userId: req.params.userId } });
    await writePlatformAudit({ req, action: 'PLATFORM_UNBAN', targetType: 'USER', targetId: req.params.userId });
    res.json({ ok: true });
  }),
);

router.get(
  '/audit-logs',
  asyncHandler(async (req, res) => {
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 100));
    const action = req.query.action ? String(req.query.action) : undefined;
    const logs = await prisma.platformAuditLog.findMany({
      where: action ? { action } : undefined,
      include: { actor: true },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
    res.json({
      logs: logs.map((l) => ({
        id: l.id,
        actor: l.actor ? publicUser(l.actor) : null,
        action: l.action,
        targetType: l.targetType,
        targetId: l.targetId,
        before: l.before,
        after: l.after,
        ip: l.ip,
        createdAt: l.createdAt.toISOString(),
      })),
    });
  }),
);

// ---------- System ----------

router.get(
  '/system',
  asyncHandler(async (_req, res) => {
    const maintenance = (await store().get('platform:maintenance')) === '1';
    res.json({ maintenance, readOnly: (await store().get('platform:readonly')) === '1', version: '1.0.0', node: process.version });
  }),
);

router.post(
  '/system/broadcast',
  asyncHandler(async (req, res) => {
    const message = String(req.body?.message || '').trim().slice(0, 300);
    if (!message) return apiError(res, 400, 'Broadcast message is required.', 50035);
    getIO()?.emit('system:broadcast', { message, at: new Date().toISOString() });
    await writePlatformAudit({ req, action: 'SYSTEM_BROADCAST', after: { message } });
    const sockets = getIO()?.sockets.sockets.size || 0;
    res.json({ ok: true, delivered: sockets });
  }),
);

router.post(
  '/system/maintenance',
  asyncHandler(async (req, res) => {
    const enabled = Boolean(req.body?.enabled);
    await store().set('platform:maintenance', enabled ? '1' : '0');
    await writePlatformAudit({ req, action: 'SYSTEM_MAINTENANCE', after: { enabled } });
    res.json({ ok: true, maintenance: enabled });
  }),
);

void crypto;
void ownUser;
void serializeMessage;

export default router;
