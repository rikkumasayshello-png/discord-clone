import { Router } from 'express';
import multer from 'multer';
import QRCode from 'qrcode';
import { authenticator } from 'otplib';
import crypto from 'node:crypto';
import {
  CHANNEL_TYPES,
  MESSAGE_TYPES,
  MAX_AVATAR_BYTES,
  MAX_GROUP_DM_RECIPIENTS,
  generateSnowflake,
  USERNAME_REGEX,
} from '@nova/shared';
import { prisma } from '../db';
import { requireAuth, hashPassword, verifyPassword, sha256, revokeSession } from '../auth';
import { asyncHandler, apiError, rateLimit } from '../middleware';
import { ownUser, publicUser, serializeChannel, serializeMember } from '../serialize';
import { emitToChannel, emitToUser, emitToUsers, getUserGuildIds, makeSocketsJoinChannel, broadcastPresence, getUserFriendIds } from '../realtime';
import { presence } from '../presence';
import { imageDimensions, isAnimatedImage, storeBuffer, deleteStored } from '../storage';
import { env } from '../env';
import { verifyAccessToken, ACCESS_COOKIE } from '../auth';

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_AVATAR_BYTES } });

router.use(requireAuth);

function relationshipView(r: any, viewerId: string) {
  const other = r.fromId === viewerId ? r.to : r.from;
  let type = r.type;
  // If the other user blocked the viewer, show nothing.
  if (type === 2 && r.fromId !== viewerId) return null;
  return { id: other.id, type, user: publicUser(other), presence: presence.get(other.id) };
}

async function relationshipsFor(userId: string) {
  const rows = await prisma.relationship.findMany({
    where: { OR: [{ fromId: userId }, { toId: userId }] },
    include: { from: true, to: true },
    orderBy: { createdAt: 'desc' },
  });
  return rows.map((r) => relationshipView(r, userId)).filter(Boolean);
}

// ---------- Current user ----------

router.get(
  '/@me',
  asyncHandler(async (req, res) => {
    res.json({ user: ownUser(req.user) });
  }),
);

router.get(
  '/@me/bootstrap',
  asyncHandler(async (req, res) => {
    const userId = req.user!.id;
    const [relationships, readStates, notificationSettings, guildMemberships, dmChannels] = await Promise.all([
      relationshipsFor(userId),
      prisma.readState.findMany({ where: { userId } }),
      prisma.notificationSetting.findMany({ where: { userId } }),
      prisma.guildMember.findMany({ where: { userId }, select: { guildId: true } }),
      prisma.channel.findMany({
        where: { type: { in: [CHANNEL_TYPES.DM, CHANNEL_TYPES.GROUP_DM] }, OR: [{ recipients: { some: { userId } } }, { ownerId: userId }] },
        include: { recipients: { include: { user: true } } },
        orderBy: { createdAt: 'desc' },
      }),
    ]);
    // The platform owner can open every server, including servers it never joined.
    const allGuildIds = req.user!.platformOwner ? (await prisma.guild.findMany({ select: { id: true } })).map((g) => g.id) : guildMemberships.map((m) => m.guildId);
    res.json({
      user: ownUser(req.user),
      relationships,
      readStates: readStates.map((r) => ({ channelId: r.channelId, lastMessageId: r.lastMessageId, mentionCount: r.mentionCount, muted: r.muted })),
      notificationSettings,
      guildIds: allGuildIds,
      dms: dmChannels.map((c) => serializeChannel(c)),
      sessionId: req.sessionId,
    });
  }),
);

router.patch(
  '/@me',
  rateLimit('profile-edit', 60, 600),
  asyncHandler(async (req, res) => {
    const { globalName, bio, pronouns, accentColor, avatar, banner, username, email } = req.body || {};
    const data: any = {};
    if (globalName !== undefined) data.globalName = globalName ? String(globalName).slice(0, 32) : null;
    if (bio !== undefined) data.bio = bio ? String(bio).slice(0, 190) : null;
    if (pronouns !== undefined) data.pronouns = pronouns ? String(pronouns).slice(0, 40) : null;
    if (accentColor !== undefined) data.accentColor = accentColor && /^#[0-9a-fA-F]{6}$/.test(accentColor) ? accentColor : null;
    if (avatar !== undefined) data.avatar = avatar || null;
    if (banner !== undefined) data.banner = banner || null;
    if (username !== undefined) {
      const uname = String(username).toLowerCase().replace(/[^a-z0-9_.]/g, '');
      if (!USERNAME_REGEX.test(uname)) return apiError(res, 400, 'Enter a valid username.', 50035, { errors: { username: { _errors: ['Enter a valid username.'] } } });
      const taken = await prisma.user.findUnique({ where: { username: uname } });
      if (taken && taken.id !== req.user!.id) return apiError(res, 400, 'That username is taken.', 50035, { errors: { username: { _errors: ['That username is taken.'] } } });
      data.username = uname;
    }
    if (email !== undefined) {
      const e = String(email).toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return apiError(res, 400, 'Enter a valid email address.', 50035);
      const taken = await prisma.user.findUnique({ where: { email: e } });
      if (taken && taken.id !== req.user!.id) return apiError(res, 400, 'That email is already registered.', 50035);
      data.email = e;
    }
    let user;
    try {
      user = await prisma.user.update({ where: { id: req.user!.id }, data });
    } catch (err: any) {
      if (err?.code === 'P2002') {
        const target = String((err.meta?.target as unknown) || '');
        const msg = target.includes('email') ? 'That email is already registered.' : 'That username is taken.';
        const key = target.includes('email') ? 'email' : 'username';
        return apiError(res, 400, msg, 50035, { errors: { [key]: { _errors: [msg] } } });
      }
      throw err;
    }
    // Tell everyone who can see this user (shared guilds, friends, own sessions)
    const guildIds = await getUserGuildIds(user.id);
    const friendIds = await getUserFriendIds(user.id);
    const payload = { user: publicUser(user), own: ownUser(user) };
    emitToUsers([user.id, ...friendIds], 'user:update', payload);
    for (const g of guildIds) {
      (await import('../realtime')).emitToGuild(g, 'guild:member:update', { guildId: g, userId: user.id, user: publicUser(user), nick: undefined });
    }
    // Push to guild rooms too (dedup is harmless)
    res.json({ user: ownUser(user) });
  }),
);

router.patch(
  '/@me/settings',
  asyncHandler(async (req, res) => {
    const allowed = ['theme', 'messageDisplay', 'fontScale', 'developerMode', 'reducedMotion', 'syncAcrossDevices', 'showMemberList', 'showAvatars', 'locale', 'settings', 'nitro'] as const;
    const data: any = {};
    for (const key of allowed) {
      if (req.body?.[key] !== undefined) {
        if (key === 'settings') data.settings = { ...((req.user!.settings as any) || {}), ...req.body.settings };
        else data[key] = req.body[key];
      }
    }
    if (data.theme && !['dark', 'light', 'system', 'sync'].includes(data.theme)) delete data.theme;
    if (data.messageDisplay && !['cozy', 'compact'].includes(data.messageDisplay)) delete data.messageDisplay;
    if (data.fontScale !== undefined) data.fontScale = Math.min(1.5, Math.max(0.75, Number(data.fontScale) || 1));
    const user = await prisma.user.update({ where: { id: req.user!.id }, data });
    emitToUser(user.id, 'user:update', { user: publicUser(user), own: ownUser(user) });
    res.json({ user: ownUser(user) });
  }),
);

router.post(
  '/@me/avatar',
  upload.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.file) return apiError(res, 400, 'No file uploaded', 50035);
    if (!/^image\/(png|jpe?g|gif|webp|avif)$/i.test(req.file.mimetype)) return apiError(res, 400, 'Unsupported image type', 50035);
    const stored = await storeBuffer('avatars', req.file.originalname || 'avatar.png', req.file.mimetype, req.file.buffer);
    const animated = isAnimatedImage(req.file.buffer, req.file.mimetype);
    const user = await prisma.user.update({ where: { id: req.user!.id }, data: { avatar: stored.url, nitro: user_nitro(req.user!) } });
    await broadcastUserUpdate(user);
    res.json({ user: ownUser(user), animated, url: stored.url });
  }),
);

function user_nitro(u: any) {
  return Boolean(u.nitro);
}

router.post(
  '/@me/banner',
  upload.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.file) return apiError(res, 400, 'No file uploaded', 50035);
    if (!/^image\/(png|jpe?g|gif|webp|avif)$/i.test(req.file.mimetype)) return apiError(res, 400, 'Unsupported image type', 50035);
    const stored = await storeBuffer('banners', req.file.originalname || 'banner.png', req.file.mimetype, req.file.buffer);
    const user = await prisma.user.update({ where: { id: req.user!.id }, data: { banner: stored.url } });
    await broadcastUserUpdate(user);
    res.json({ user: ownUser(user), url: stored.url });
  }),
);

async function broadcastUserUpdate(user: any) {
  const guildIds = await getUserGuildIds(user.id);
  const friendIds = await getUserFriendIds(user.id);
  const payload = { user: publicUser(user), own: ownUser(user) };
  for (const g of guildIds) (await import('../realtime')).emitToGuild(g, 'guild:member:update', { guildId: g, userId: user.id, user: publicUser(user) });
  emitToUser(user.id, 'user:update', payload);
  emitToUsers(friendIds, 'user:update', { user: publicUser(user) });
}

router.post(
  '/@me/password',
  rateLimit('password', 10, 600),
  asyncHandler(async (req, res) => {
    const { currentPassword, newPassword } = req.body || {};
    if (!newPassword || String(newPassword).length < 8) return apiError(res, 400, 'Password must be at least 8 characters.', 50035);
    if (req.user!.passwordHash && !(await verifyPassword(String(currentPassword || ''), req.user!.passwordHash))) {
      return apiError(res, 400, 'Your current password is incorrect.', 50035);
    }
    const updated = await prisma.user.update({ where: { id: req.user!.id }, data: { passwordHash: await hashPassword(String(newPassword)), mustChangePassword: false } });
    res.json({ ok: true, user: ownUser(updated) });
  }),
);

// Forced password change on first login (owner account seeded by the seed script).
router.post(
  '/@me/force-password',
  rateLimit('force-password', 10, 600),
  asyncHandler(async (req, res) => {
    const { newPassword } = req.body || {};
    if (!newPassword || String(newPassword).length < 8) return apiError(res, 400, 'Password must be at least 8 characters.', 50035);
    if (String(newPassword).length > 72) return apiError(res, 400, 'Password must be 72 characters or fewer.', 50035);
    if (!req.user!.mustChangePassword) return apiError(res, 400, 'Your password does not need to be changed.', 50035);
    const updated = await prisma.user.update({ where: { id: req.user!.id }, data: { passwordHash: await hashPassword(String(newPassword)), mustChangePassword: false } });
    res.json({ ok: true, user: ownUser(updated) });
  }),
);

// ---------- Sessions ----------

router.get(
  '/@me/sessions',
  asyncHandler(async (req, res) => {
    const sessions = await prisma.session.findMany({ where: { userId: req.user!.id, revokedAt: null, expiresAt: { gt: new Date() } }, orderBy: { lastSeenAt: 'desc' } });
    res.json({
      sessions: sessions.map((s) => ({
        id: s.id,
        current: s.id === req.sessionId,
        device: s.device,
        os: s.os,
        browser: s.browser,
        ip: s.ip,
        location: s.location,
        createdAt: s.createdAt.toISOString(),
        lastSeenAt: s.lastSeenAt.toISOString(),
      })),
    });
  }),
);

router.delete(
  '/@me/sessions/:id',
  asyncHandler(async (req, res) => {
    const session = await prisma.session.findFirst({ where: { id: req.params.id, userId: req.user!.id } });
    if (!session) return apiError(res, 404, 'Unknown Session', 10013);
    await revokeSession(session.id);
    emitToUser(req.user!.id, 'session:revoked', { sessionId: session.id, current: session.id === req.sessionId });
    res.json({ ok: true });
  }),
);

router.post(
  '/@me/sessions/logout-others',
  asyncHandler(async (req, res) => {
    const result = await prisma.session.updateMany({
      where: { userId: req.user!.id, revokedAt: null, id: { not: req.sessionId } },
      data: { revokedAt: new Date() },
    });
    emitToUser(req.user!.id, 'session:logout_others', { exceptSessionId: req.sessionId });
    res.json({ count: result.count });
  }),
);

// ---------- 2FA ----------

router.post(
  '/@me/2fa/setup',
  asyncHandler(async (req, res) => {
    const secret = authenticator.generateSecret();
    const otpauth = authenticator.keyuri(req.user!.email, 'Nova', secret);
    const qr = await QRCode.toDataURL(otpauth, { margin: 1, width: 200, color: { dark: '#313338', light: '#ffffff' } });
    const backupCodes = Array.from({ length: 10 }, () => crypto.randomBytes(5).toString('hex').toUpperCase().replace(/(.{5})/, '$1-$1'));
    await prisma.user.update({
      where: { id: req.user!.id },
      data: { mfaSecret: secret, mfaEnabled: false, mfaBackupCodes: backupCodes.map((c) => sha256(c)) },
    });
    res.json({ secret, otpauth, qr, backupCodes });
  }),
);

router.post(
  '/@me/2fa/enable',
  asyncHandler(async (req, res) => {
    const { code } = req.body || {};
    const user = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id } });
    if (!user.mfaSecret) return apiError(res, 400, 'Start 2FA setup first.', 50035);
    if (!/^\d{6}$/.test(String(code || '')) || !authenticator.check(String(code), user.mfaSecret)) {
      return apiError(res, 400, 'Invalid two-factor authentication code.', 50035);
    }
    const updated = await prisma.user.update({ where: { id: user.id }, data: { mfaEnabled: true } });
    res.json({ user: ownUser(updated) });
  }),
);

router.post(
  '/@me/2fa/disable',
  asyncHandler(async (req, res) => {
    const { code, password } = req.body || {};
    const user = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id } });
    const totpOk = user.mfaSecret && /^\d{6}$/.test(String(code || '')) && authenticator.check(String(code), user.mfaSecret);
    const backupOk = user.mfaBackupCodes.includes(sha256(String(code || '').trim().toUpperCase()));
    const passwordOk = password ? await verifyPassword(String(password), user.passwordHash) : false;
    if (!totpOk && !backupOk && !passwordOk) return apiError(res, 400, 'Invalid code or password.', 50035);
    const updated = await prisma.user.update({ where: { id: user.id }, data: { mfaEnabled: false, mfaSecret: null, mfaBackupCodes: [] } });
    res.json({ user: ownUser(updated) });
  }),
);

router.post(
  '/@me/connected-accounts',
  asyncHandler(async (req, res) => {
    const { type, name, id } = req.body || {};
    if (!['twitch', 'youtube', 'steam', 'spotify', 'github', 'twitter'].includes(type)) return apiError(res, 400, 'Unsupported connection type', 50035);
    const accounts = [...((req.user!.connectedAccounts as any[]) || [])];
    if (!accounts.some((a) => a.type === type)) accounts.push({ type, name: name || `${type}-user`, id: id || generateSnowflake() });
    const user = await prisma.user.update({ where: { id: req.user!.id }, data: { connectedAccounts: accounts } });
    res.json({ user: ownUser(user) });
  }),
);

router.delete(
  '/@me/connected-accounts/:type',
  asyncHandler(async (req, res) => {
    const accounts = ((req.user!.connectedAccounts as any[]) || []).filter((a: any) => a.type !== req.params.type);
    const user = await prisma.user.update({ where: { id: req.user!.id }, data: { connectedAccounts: accounts } });
    res.json({ user: ownUser(user) });
  }),
);

// ---------- Push notifications ----------

router.get(
  '/@me/push/vapid',
  asyncHandler(async (_req, res) => {
    res.json({ publicKey: env.VAPID_PUBLIC_KEY || null, fcm: Boolean(env.FCM_SERVER_KEY) });
  }),
);

router.post(
  '/@me/push-subscriptions',
  asyncHandler(async (req, res) => {
    const { endpoint, keys } = req.body || {};
    if (!endpoint) return apiError(res, 400, 'endpoint is required', 50035);
    await prisma.pushSubscription.upsert({
      where: { endpoint: String(endpoint) },
      create: { id: generateSnowflake(), userId: req.user!.id, endpoint: String(endpoint), keys: keys || {} },
      update: { userId: req.user!.id, keys: keys || {} },
    });
    res.status(201).json({ ok: true });
  }),
);

router.delete(
  '/@me/push-subscriptions',
  asyncHandler(async (req, res) => {
    const endpoint = String(req.body?.endpoint || req.query.endpoint || '');
    if (endpoint) await prisma.pushSubscription.deleteMany({ where: { endpoint, userId: req.user!.id } });
    res.json({ ok: true });
  }),
);

// ---------- Notification settings ----------

router.put(
  '/@me/notification-settings',
  asyncHandler(async (req, res) => {
    const { scopeType, scopeId, level, muted, mobilePush, suppressEveryone, suppressRoles } = req.body || {};
    if (!['guild', 'channel'].includes(scopeType) || !scopeId) return apiError(res, 400, 'Invalid scope', 50035);
    const data: any = {};
    if (level !== undefined) data.level = Number(level) || 0;
    if (muted !== undefined) data.muted = Boolean(muted);
    if (mobilePush !== undefined) data.mobilePush = Boolean(mobilePush);
    if (suppressEveryone !== undefined) data.suppressEveryone = Boolean(suppressEveryone);
    if (suppressRoles !== undefined) data.suppressRoles = Boolean(suppressRoles);
    const setting = await prisma.notificationSetting.upsert({
      where: { userId_scopeType_scopeId: { userId: req.user!.id, scopeType, scopeId } },
      create: {
        id: generateSnowflake(),
        userId: req.user!.id,
        scopeType,
        scopeId,
        guildId: scopeType === 'guild' ? scopeId : null,
        channelId: scopeType === 'channel' ? scopeId : null,
        ...data,
      },
      update: data,
    });
    if (scopeType === 'channel' && muted !== undefined) {
      await prisma.readState.upsert({
        where: { userId_channelId: { userId: req.user!.id, channelId: scopeId } },
        create: { id: generateSnowflake(), userId: req.user!.id, channelId: scopeId, muted: Boolean(muted) },
        update: { muted: Boolean(muted) },
      });
    }
    res.json({ setting });
  }),
);

// ---------- Friends / relationships ----------

router.get(
  '/@me/relationships',
  asyncHandler(async (req, res) => {
    res.json({ relationships: await relationshipsFor(req.user!.id) });
  }),
);

router.post(
  '/@me/relationships',
  asyncHandler(async (req, res) => {
    const { username, discriminator } = req.body || {};
    void discriminator;
    const name = String(username || '').toLowerCase().replace(/^@/, '').trim();
    if (!name) return apiError(res, 400, 'Enter a valid username.', 50035);
    const target = await prisma.user.findUnique({ where: { username: name } });
    if (!target) return apiError(res, 404, 'Hm, didn\'t work. Double check that the username is correct.', 80007);
    if (target.id === req.user!.id) return apiError(res, 400, 'You cannot add yourself as a friend.', 50035);
    const existing = await prisma.relationship.findFirst({
      where: { OR: [{ fromId: req.user!.id, toId: target.id }, { fromId: target.id, toId: req.user!.id }] },
    });
    if (existing && existing.fromId === req.user!.id) {
      if (existing.type === 2) return apiError(res, 400, 'You have blocked this user.', 50035);
      return apiError(res, 400, existing.type === 1 ? 'You are already friends with this user.' : 'You already have a pending request to this user.', 50035);
    }
    if (existing && existing.fromId === target.id && existing.type === 1) return apiError(res, 400, 'You are already friends with this user.', 50035);
    if (existing && existing.fromId === target.id && existing.type === 2) return apiError(res, 403, 'This user has blocked you.', 50035);
    if (existing && existing.fromId === target.id && existing.type === 4) {
      // They already sent us a request -> accept automatically
      const updated = await prisma.relationship.update({ where: { id: existing.id }, data: { type: 1 } });
      const view = { id: target.id, type: 1, user: publicUser(target), presence: presence.get(target.id) };
      emitToUser(target.id, 'relationship:update', { relationship: { id: req.user!.id, type: 1, user: publicUser(req.user!), presence: presence.get(req.user!.id) } });
      emitToUser(req.user!.id, 'relationship:update', { relationship: view });
      void updated;
      return res.json({ relationship: view });
    }
    const rel = await prisma.relationship.create({ data: { id: generateSnowflake(), fromId: req.user!.id, toId: target.id, type: 4 } });
    emitToUser(target.id, 'relationship:update', {
      relationship: { id: req.user!.id, type: 3, user: publicUser(req.user!), presence: presence.get(req.user!.id) },
    });
    res.json({ relationship: { id: target.id, type: 4, user: publicUser(target), presence: presence.get(target.id) } });
    void rel;
  }),
);

router.put(
  '/@me/relationships/:id',
  asyncHandler(async (req, res) => {
    const targetId = req.params.id;
    const type = Number(req.body?.type);
    const incoming = await prisma.relationship.findFirst({ where: { fromId: targetId, toId: req.user!.id } });
    if (type === 1 && incoming && incoming.type === 4) {
      await prisma.relationship.update({ where: { id: incoming.id }, data: { type: 1 } });
      const target = await prisma.user.findUniqueOrThrow({ where: { id: targetId } });
      emitToUser(targetId, 'relationship:update', { relationship: { id: req.user!.id, type: 1, user: publicUser(req.user!), presence: presence.get(req.user!.id) } });
      return res.json({ relationship: { id: targetId, type: 1, user: publicUser(target), presence: presence.get(targetId) } });
    }
    if (type === 2) {
      // Block: remove any existing relationship rows, then create block from me -> target
      await prisma.relationship.deleteMany({ where: { OR: [{ fromId: req.user!.id, toId: targetId }, { fromId: targetId, toId: req.user!.id }] } });
      await prisma.relationship.create({ data: { id: generateSnowflake(), fromId: req.user!.id, toId: targetId, type: 2 } });
      const target = await prisma.user.findUniqueOrThrow({ where: { id: targetId } });
      emitToUser(targetId, 'relationship:update', { removed: req.user!.id });
      emitToUser(req.user!.id, 'relationship:update', { removed: targetId });
      return res.json({ relationship: { id: targetId, type: 2, user: publicUser(target), presence: presence.get(targetId) } });
    }
    return apiError(res, 400, 'Invalid relationship type', 50035);
  }),
);

router.delete(
  '/@me/relationships/:id',
  asyncHandler(async (req, res) => {
    const targetId = req.params.id;
    // DM channel stays; friendship/request/block is removed for both sides.
    await prisma.relationship.deleteMany({ where: { OR: [{ fromId: req.user!.id, toId: targetId }, { fromId: targetId, toId: req.user!.id }] } });
    emitToUser(targetId, 'relationship:update', { removed: req.user!.id });
    emitToUser(req.user!.id, 'relationship:update', { removed: targetId });
    res.json({ ok: true });
  }),
);

router.get(
  '/@me/friend-suggestions',
  asyncHandler(async (req, res) => {
    const [rels, memberships] = await Promise.all([
      prisma.relationship.findMany({ where: { OR: [{ fromId: req.user!.id }, { toId: req.user!.id }] } }),
      prisma.guildMember.findMany({ where: { userId: req.user!.id }, select: { guildId: true } }),
    ]);
    const exclude = new Set<string>([req.user!.id, ...rels.flatMap((r) => [r.fromId, r.toId])]);
    const candidates = await prisma.guildMember.findMany({
      where: { guildId: { in: memberships.map((m) => m.guildId) }, userId: { notIn: [...exclude] } },
      include: { user: true },
      take: 30,
    });
    const seen = new Set<string>();
    const suggestions: any[] = [];
    for (const c of candidates) {
      if (seen.has(c.userId)) continue;
      seen.add(c.userId);
      suggestions.push({ user: publicUser(c.user), mutualServers: 1, mutualFriends: 0, presence: presence.get(c.userId) });
      if (suggestions.length >= 6) break;
    }
    res.json({ suggestions });
  }),
);

// ---------- Users / profiles ----------

router.get(
  '/search',
  rateLimit('user-search', 60, 60),
  asyncHandler(async (req, res) => {
    const q = String(req.query.q || '').toLowerCase().trim();
    if (!q) return res.json({ users: [] });
    const users = await prisma.user.findMany({
      where: { OR: [{ username: { contains: q } }, { globalName: { contains: q, mode: 'insensitive' } }], NOT: { id: req.user!.id } },
      take: 10,
    });
    res.json({ users: users.map((u) => ({ ...publicUser(u), presence: presence.get(u.id) })) });
  }),
);

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const target = await prisma.user.findUnique({ where: { id: req.params.id } });
    if (!target) return apiError(res, 404, 'Unknown User', 10013);
    const blocked = await prisma.relationship.findFirst({ where: { fromId: target.id, toId: req.user!.id, type: 2 } });
    if (blocked) return apiError(res, 404, 'Unknown User', 10013);
    res.json({ user: { ...publicUser(target), presence: presence.get(target.id) } });
  }),
);

router.get(
  '/:id/profile',
  asyncHandler(async (req, res) => {
    const target = await prisma.user.findUnique({ where: { id: req.params.id } });
    if (!target) return apiError(res, 404, 'Unknown User', 10013);
    const guildId = req.query.guildId ? String(req.query.guildId) : undefined;
    const viewerId = req.user!.id;
    const [viewerGuilds, targetGuilds, rel, viewerFriends, targetFriends] = await Promise.all([
      prisma.guildMember.findMany({ where: { userId: viewerId }, select: { guildId: true } }),
      prisma.guildMember.findMany({ where: { userId: target.id }, include: { guild: true } }),
      prisma.relationship.findFirst({ where: { OR: [{ fromId: viewerId, toId: target.id }, { fromId: target.id, toId: viewerId }] } }),
      prisma.relationship.findMany({ where: { type: 1, OR: [{ fromId: viewerId }, { toId: viewerId }] } }),
      prisma.relationship.findMany({ where: { type: 1, OR: [{ fromId: target.id }, { toId: target.id }] } }),
    ]);
    const viewerGuildIds = new Set(viewerGuilds.map((g) => g.guildId));
    const mutualGuilds = targetGuilds.filter((g) => viewerGuildIds.has(g.guildId)).map((g) => ({ id: g.guild.id, name: g.guild.name, icon: g.guild.icon, memberCount: 0 }));
    const viewerFriendIds = new Set(viewerFriends.map((r) => (r.fromId === viewerId ? r.toId : r.fromId)));
    const mutualFriends = targetFriends.filter((r) => viewerFriendIds.has(r.fromId === target.id ? r.toId : r.fromId)).length;
    let member: any = null;
    let roles: any[] = [];
    if (guildId) {
      const m = await prisma.guildMember.findUnique({ where: { guildId_userId: { guildId, userId: target.id } }, include: { user: true, roles: { include: { role: true } }, guild: { include: { roles: true } } } });
      if (m) {
        const order = m.guild.roles;
        roles = m.roles
          .map((mr) => mr.role)
          .filter((r) => r.id !== m.guildId)
          .sort((a, b) => b.position - a.position)
          .map((r) => ({ id: r.id, name: r.name, color: r.color, hoist: r.hoist, position: r.position }));
        member = serializeMember(m);
      }
    }
    let relationshipType = 0;
    if (rel) {
      if (rel.type === 2) relationshipType = rel.fromId === viewerId ? 2 : 0;
      else if (rel.type === 1) relationshipType = 1;
      else if (rel.type === 4) relationshipType = rel.fromId === viewerId ? 4 : 3;
      else relationshipType = rel.type;
    }
    res.json({
      user: { ...publicUser(target), presence: presence.get(target.id) },
      member,
      roles,
      mutualGuilds,
      mutualFriends,
      relationshipType,
      badges: target.badges || [],
      connectedAccounts: ((target.connectedAccounts as any[]) || []).filter(() => true),
    });
  }),
);

// ---------- DM channels ----------

router.get(
  '/@me/channels',
  asyncHandler(async (req, res) => {
    const channels = await prisma.channel.findMany({
      where: { type: { in: [CHANNEL_TYPES.DM, CHANNEL_TYPES.GROUP_DM] }, OR: [{ recipients: { some: { userId: req.user!.id } } }, { ownerId: req.user!.id }] },
      include: { recipients: { include: { user: true } } },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ channels: channels.map((c) => serializeChannel(c)) });
  }),
);

router.post(
  '/@me/channels',
  asyncHandler(async (req, res) => {
    const { recipientId, recipients } = req.body || {};
    const ids: string[] = Array.isArray(recipients) ? recipients.filter((x: any) => typeof x === 'string') : recipientId ? [String(recipientId)] : [];
    const unique = [...new Set(ids.filter((id) => id !== req.user!.id))];
    if (unique.length === 0) return apiError(res, 400, 'Recipient is required', 50035);
    if (unique.length > MAX_GROUP_DM_RECIPIENTS - 1) return apiError(res, 400, 'Group DMs can have at most 10 recipients', 50035);
    const users = await prisma.user.findMany({ where: { id: { in: unique } } });
    if (users.length !== unique.length) return apiError(res, 400, 'Unknown Recipient', 10013);

    // Reuse an existing 1:1 DM or identical group DM
    const existing = await prisma.channel.findMany({
      where: { type: { in: unique.length === 1 ? [CHANNEL_TYPES.DM] : [CHANNEL_TYPES.GROUP_DM] } },
      include: { recipients: true },
    });
    const wanted = [...unique, req.user!.id].sort().join(',');
    for (const ch of existing) {
      const members = ch.recipients.map((r) => r.userId);
      if (!members.includes(req.user!.id)) members.push(req.user!.id);
      if (members.sort().join(',') === wanted) {
        const full = await prisma.channel.findUniqueOrThrow({ where: { id: ch.id }, include: { recipients: { include: { user: true } } } });
        return res.json({ channel: serializeChannel(full) });
      }
    }
    const channel = await prisma.channel.create({
      data: {
        id: generateSnowflake(),
        type: unique.length === 1 ? CHANNEL_TYPES.DM : CHANNEL_TYPES.GROUP_DM,
        ownerId: req.user!.id,
        recipients: { create: unique.map((userId) => ({ id: generateSnowflake(), userId })) },
      },
      include: { recipients: { include: { user: true } } },
    });
    const serialized = serializeChannel(channel);
    for (const uid of [...unique, req.user!.id]) {
      emitToUser(uid, 'channel:create', { channel: serialized });
    }
    await makeSocketsJoinChannel(channel.id);
    res.json({ channel: serialized });
  }),
);

export default router;
