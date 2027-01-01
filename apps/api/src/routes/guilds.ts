import { Router } from 'express';
import multer from 'multer';
import {
  CHANNEL_TYPES,
  DEFAULT_EVERYONE_PERMISSIONS,
  MAX_EMOJI_SLOTS,
  MESSAGE_TYPES,
  Permissions,
  TIMEOUT_MAX_MS,
  VANITY_REGEX,
  generateSnowflake,
  hasPermission,
} from '@nova/shared';
import { prisma } from '../db';
import { requireAuth } from '../auth';
import { asyncHandler, apiError } from '../middleware';
import { getFullGuild, serializeChannel, serializeEmoji, serializeMember, serializeRole, serializeSound, serializeSticker, publicUser } from '../serialize';
import { canActOnMember, getMemberContext } from '../permissions';
import { emitToChannel, emitToGuild, emitToUser, emitToUsers, getUserGuildIds, makeSocketsJoinChannel, makeSocketsLeaveChannel, onlineSocketsForGuild, getIO } from '../realtime';
import { AuditTypes, writeAudit } from '../audit';
import { store } from '../redis';
import { createSystemMessage, isTextLike } from '../helpers';
import { storeBuffer } from '../storage';
import { nanoid } from 'nanoid';

const router = Router();
const smallUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024 } });

// ---------- helpers ----------

function serializePosition(guildId: string) {
  return guildId;
}

interface TemplateSnapshot {
  name: string;
  description: string | null;
  roles: { name: string; color: string | null; hoist: boolean; mentionable: boolean; permissions: string; position: number }[];
  channels: {
    name: string;
    type: number;
    topic: string | null;
    position: number;
    nsfw: boolean;
    rateLimitPerUser: number;
    userLimit: number | null;
    bitrate: number | null;
    parentIndex: number | null;
    overwrites: { targetType: string; targetRoleName?: string; targetId?: string; allow: string; deny: string }[];
  }[];
  welcomeScreen?: unknown;
}

export async function createGuildForUser(userId: string, name: string, icon: string | null, snapshot?: TemplateSnapshot | null) {
  const guildId = generateSnowflake();
  const everyonePerms = DEFAULT_EVERYONE_PERMISSIONS;
  const cleanName = String(name || 'My Server').trim().slice(0, 100) || 'My Server';
  const guild = await prisma.guild.create({
    data: {
      id: guildId,
      name: cleanName,
      icon,
      ownerId: userId,
      preferredLocale: 'en-US',
      verificationLevel: 0,
    },
  });
  await prisma.role.create({
    data: { id: guildId, guildId, name: '@everyone', permissions: everyonePerms, position: 0, color: null, hoist: false, mentionable: false },
  });
  await prisma.guildMember.create({ data: { id: generateSnowflake(), guildId, userId, joinedAt: new Date() } });

  let roleIdByName = new Map<string, string>();
  if (snapshot) {
    roleIdByName.set('@everyone', guildId);
    const permsByEveryone = snapshot.roles.find((r) => r.name === '@everyone');
    if (permsByEveryone) await prisma.role.update({ where: { id: guildId }, data: { permissions: BigInt(permsByEveryone.permissions) } });
    for (const r of snapshot.roles.filter((r) => r.name !== '@everyone')) {
      const newId = generateSnowflake();
      roleIdByName.set(r.name, newId);
      await prisma.role.create({
        data: { id: newId, guildId, name: r.name, color: r.color, hoist: r.hoist, mentionable: r.mentionable, permissions: BigInt(r.permissions), position: r.position },
      });
    }
    // Channels: parents (categories) first
    const createdChannelIds: string[] = [];
    const ordered = snapshot.channels.map((c, index) => ({ ...c, index })).sort((a, b) => (a.type === CHANNEL_TYPES.CATEGORY ? -1 : 0) - (b.type === CHANNEL_TYPES.CATEGORY ? -1 : 0) || a.position - b.position);
    for (const c of ordered) {
      const newId = generateSnowflake();
      const parentId = c.parentIndex != null ? createdChannelIds[c.parentIndex] ?? null : null;
      await prisma.channel.create({
        data: {
          id: newId,
          guildId,
          type: c.type,
          name: c.name,
          topic: c.topic,
          position: c.position,
          nsfw: c.nsfw,
          rateLimitPerUser: c.rateLimitPerUser,
          userLimit: c.userLimit,
          bitrate: c.bitrate,
          parentId,
          overwrites: {
            create: (c.overwrites || [])
              .map((o) => ({
                id: generateSnowflake(),
                channelId: newId,
                targetType: 'ROLE',
                targetId: o.targetRoleName ? roleIdByName.get(o.targetRoleName) || guildId : guildId,
                allow: BigInt(o.allow || '0'),
                deny: BigInt(o.deny || '0'),
              }))
              .filter((o) => o.targetId),
          },
        },
      });
      createdChannelIds[c.index] = newId;
      if (c.type === CHANNEL_TYPES.TEXT && !guild.systemChannelId) {
        await prisma.guild.update({ where: { id: guildId }, data: { systemChannelId: newId } }).catch(() => null);
      }
    }
  } else {
    const textCat = generateSnowflake();
    const voiceCat = generateSnowflake();
    const generalId = generateSnowflake();
    const voiceId = generateSnowflake();
    await prisma.channel.createMany({
      data: [
        { id: textCat, guildId, type: CHANNEL_TYPES.CATEGORY, name: 'Text Channels', position: 0 },
        { id: generalId, guildId, type: CHANNEL_TYPES.TEXT, name: 'general', position: 0, parentId: textCat, topic: null },
        { id: voiceCat, guildId, type: CHANNEL_TYPES.CATEGORY, name: 'Voice Channels', position: 1 },
        { id: voiceId, guildId, type: CHANNEL_TYPES.VOICE, name: 'General', position: 0, parentId: voiceCat, bitrate: 64000, userLimit: 0 },
      ],
    });
    await prisma.guild.update({ where: { id: guildId }, data: { systemChannelId: generalId } });
    await prisma.role.create({
      data: { id: generateSnowflake(), guildId, name: 'Moderator', color: '#5865f2', hoist: true, mentionable: true, permissions: 0x0000000000007fd8n, position: 1 },
    });
    await prisma.role.create({
      data: { id: generateSnowflake(), guildId, name: 'Member', color: '#23a55a', hoist: false, mentionable: false, permissions: Permissions.VIEW_CHANNEL | Permissions.SEND_MESSAGES | Permissions.READ_MESSAGE_HISTORY | Permissions.ADD_REACTIONS | Permissions.CONNECT | Permissions.SPEAK | Permissions.ATTACH_FILES | Permissions.EMBED_LINKS, position: 2 },
    });
  }
  const bot = await prisma.user.findFirst({ where: { system: true } });
  const sysChannel = await prisma.channel.findFirst({ where: { guildId, type: CHANNEL_TYPES.TEXT }, orderBy: { position: 'asc' } });
  if (bot && sysChannel) {
    await createSystemMessage({ channelId: sysChannel.id, guildId, authorId: bot.id, type: MESSAGE_TYPES.CHANNEL_FOLLOW_ADD, content: `${cleanName} has been created.` });
  }
  return guild;
}

async function guildCtx(req: any) {
  const ctx = await getMemberContext(req.params.id || req.params.guildId, req.user!.id);
  return ctx;
}

async function broadcastGuildUpdate(guildId: string, userId: string, event = 'guild:update') {
  for (const uid of await guildMemberIds(guildId)) {
    const full = await getFullGuild(guildId, uid);
    if (full) emitToUser(uid, event, { guild: full.guild });
  }
  void userId;
}

export async function guildMemberIds(guildId: string) {
  const members = await prisma.guildMember.findMany({ where: { guildId }, select: { userId: true } });
  return members.map((m) => m.userId);
}

// ---------- Guild CRUD & discovery ----------

router.use(requireAuth);

router.get(
  '/discoverable',
  asyncHandler(async (req, res) => {
    const q = String(req.query.q || '').toLowerCase();
    const guilds = await prisma.guild.findMany({
      where: { features: { has: 'DISCOVERABLE' } },
      include: { _count: { select: { members: true } } },
      orderBy: { createdAt: 'desc' },
      take: 60,
    });
    const filtered = q ? guilds.filter((g) => g.name.toLowerCase().includes(q) || (g.description || '').toLowerCase().includes(q)) : guilds;
    res.json({
      guilds: filtered.map((g) => ({
        id: g.id,
        name: g.name,
        icon: g.icon,
        banner: g.banner,
        splash: g.splash,
        description: g.description,
        memberCount: g._count.members,
        features: g.features,
        preferredLocale: g.preferredLocale,
        primaryCategory: (g as any).primaryCategory ?? null,
      })),
    });
  }),
);

router.post(
  '/',
  asyncHandler(async (req, res) => {
    const { name, icon, template } = req.body || {};
    if (!name || String(name).trim().length < 2) return apiError(res, 400, 'Server name must be between 2 and 100 characters.', 50035);
    let snapshot: TemplateSnapshot | null = null;
    if (template) {
      const raw = await store().get(`template:${template}`);
      if (!raw) return apiError(res, 404, 'Unknown Server Template', 10057);
      const parsed = JSON.parse(raw);
      snapshot = parsed.snapshot;
    }
    const guild = await createGuildForUser(req.user!.id, String(name), icon || null, snapshot);
    const full = await getFullGuild(guild.id, req.user!.id);
    const io = getIO();
    if (io) io.in(`user:${req.user!.id}`).socketsJoin(`guild:${guild.id}`);
    for (const ch of full?.guild.channels || []) {
      if (io) io.in(`user:${req.user!.id}`).socketsJoin(`channel:${ch.id}`);
    }
    emitToUser(req.user!.id, 'guild:create', { guild: full!.guild });
    await writeAudit({ guildId: guild.id, actionType: AuditTypes.GUILD_UPDATE, actorId: req.user!.id, changes: [{ key: 'name', newValue: guild.name }] });
    res.status(201).json({ guild: full!.guild });
  }),
);

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const full = await getFullGuild(req.params.id, req.user!.id);
    if (!full) return apiError(res, 404, 'Unknown Guild', 10004);
    res.json({ guild: full.guild });
  }),
);

router.post(
  '/:id/join',
  asyncHandler(async (req, res) => {
    const guild = await prisma.guild.findUnique({ where: { id: req.params.id } });
    if (!guild) return apiError(res, 404, 'Unknown Guild', 10004);
    if (!guild.features.includes('DISCOVERABLE')) return apiError(res, 403, 'This server is not accepting new members', 50035);
    const existing = await prisma.guildMember.findUnique({ where: { guildId_userId: { guildId: guild.id, userId: req.user!.id } } });
    if (!existing) {
      const banned = await prisma.ban.findUnique({ where: { guildId_userId: { guildId: guild.id, userId: req.user!.id } } });
      if (banned) return apiError(res, 403, 'You are banned from this server.', 40004);
      await prisma.guildMember.create({ data: { id: generateSnowflake(), guildId: guild.id, userId: req.user!.id } });
      const bot = await prisma.user.findFirst({ where: { system: true } });
      if (bot && guild.systemChannelId) {
        const msg = await createSystemMessage({ channelId: guild.systemChannelId, guildId: guild.id, authorId: bot.id, type: MESSAGE_TYPES.USER_JOIN, content: `<@${req.user!.id}> joined the party.`, mentions: [req.user!.id] });
        if (msg) emitToChannel(guild.systemChannelId, 'message:create', { message: await import('../serialize').then((s) => s.serializeMessage(msg, req.user!.id)) });
      }
    }
    const full = await getFullGuild(guild.id, req.user!.id);
    const io = getIO();
    if (io) {
      io.in(`user:${req.user!.id}`).socketsJoin(`guild:${guild.id}`);
      for (const ch of full?.guild.channels || []) if (ch.type !== CHANNEL_TYPES.CATEGORY) io.in(`user:${req.user!.id}`).socketsJoin(`channel:${ch.id}`);
      for (const s of await onlineSocketsForGuild(guild.id)) {
        if (s.data.user?.id !== req.user!.id) s.emit('guild:member:add', { guildId: guild.id, member: serializeMember({ ...full!.guild.members!.find((m) => m.user.id === req.user!.id)!, user: req.user, roles: [] }) });
      }
    }
    emitToUser(req.user!.id, 'guild:create', { guild: full!.guild });
    res.json({ guild: full!.guild });
  }),
);

router.patch(
  '/:id',
  asyncHandler(async (req, res) => {
    const ctx = await guildCtx(req);
    if (!ctx) return apiError(res, 404, 'Unknown Guild', 10004);
    if (!hasPermission(ctx.base, Permissions.MANAGE_GUILD)) return apiError(res, 403, 'Missing Permissions', 50013);
    const b = req.body || {};
    const data: any = {};
    const changes: { key: string; oldValue?: unknown; newValue?: unknown }[] = [];
    const fields = ['name', 'icon', 'banner', 'splash', 'discoverySplash', 'description', 'verificationLevel', 'defaultMessageNotifications', 'explicitContentFilter', 'afkChannelId', 'afkTimeout', 'systemChannelId', 'rulesChannelId', 'preferredLocale', 'welcomeScreen', 'systemChannelFlags', 'features'] as const;
    for (const f of fields) {
      if (b[f] !== undefined) {
        data[f] = b[f];
        changes.push({ key: f, oldValue: (ctx.guild as any)[f], newValue: b[f] });
      }
    }
    if (data.name !== undefined && (String(data.name).trim().length < 2 || String(data.name).length > 100)) return apiError(res, 400, 'Server name must be between 2 and 100 characters.', 50035);
    if (data.verificationLevel !== undefined) data.verificationLevel = Math.min(4, Math.max(0, Number(data.verificationLevel) || 0));
    if (data.afkTimeout !== undefined) data.afkTimeout = Math.min(3600, Math.max(60, Number(data.afkTimeout) || 300));
    if (data.features !== undefined) {
      const allowed = ['DISCOVERABLE', 'COMMUNITY', 'NEWS', 'WELCOME_SCREEN_ENABLED', 'VANITY_URL', 'MEMBER_VERIFICATION_GATE_ENABLED', 'PREVIEW_ENABLED'];
      data.features = (b.features as string[]).filter((f) => allowed.includes(f));
      if (data.features.includes('DISCOVERABLE') && !data.description) data.description = ctx.guild.description || 'A cool server.';
    }
    const guild = await prisma.guild.update({ where: { id: ctx.guild.id }, data });
    await writeAudit({ guildId: guild.id, actionType: AuditTypes.GUILD_UPDATE, actorId: req.user!.id, changes });
    await broadcastGuildUpdate(guild.id, req.user!.id);
    res.json({ guild: guild });
  }),
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const ctx = await guildCtx(req);
    if (!ctx) return apiError(res, 404, 'Unknown Guild', 10004);
    if (ctx.guild.ownerId !== req.user!.id && !req.user!.platformOwner) return apiError(res, 403, 'Missing Permissions', 50013);
    if (String(req.body?.confirmName || req.query.confirm || '') !== ctx.guild.name && req.body?.confirm !== true) {
      return apiError(res, 400, 'Server name confirmation does not match.', 50035);
    }
    const members = await guildMemberIds(ctx.guild.id);
    emitToGuild(ctx.guild.id, 'guild:delete', { guildId: ctx.guild.id });
    getIO()?.in(`guild:${ctx.guild.id}`).socketsLeave(`guild:${ctx.guild.id}`);
    await prisma.guild.delete({ where: { id: ctx.guild.id } });
    void members;
    res.json({ ok: true });
  }),
);

router.post(
  '/:id/leave',
  asyncHandler(async (req, res) => {
    const ctx = await guildCtx(req);
    if (!ctx) return apiError(res, 404, 'Unknown Guild', 10004);
    const members = await prisma.guildMember.findMany({ where: { guildId: ctx.guild.id }, include: { roles: true }, orderBy: { joinedAt: 'asc' } });
    if (ctx.guild.ownerId === req.user!.id) {
      if (members.length <= 1) {
        emitToGuild(ctx.guild.id, 'guild:delete', { guildId: ctx.guild.id });
        await prisma.guild.delete({ where: { id: ctx.guild.id } });
        return res.json({ deleted: true });
      }
      // Transfer ownership to the next member with the highest role
      const roles = ctx.guild.roles;
      const rolePos = new Map(roles.map((r: any) => [r.id, r.position]));
      let best = members.find((m) => m.userId !== req.user!.id)!;
      let bestPos = -1;
      for (const m of members) {
        if (m.userId === req.user!.id) continue;
        const pos = Math.max(0, ...m.roles.map((r) => Number(rolePos.get(r.roleId) ?? 0)));
        if (pos > bestPos) {
          bestPos = pos;
          best = m;
        }
      }
      await prisma.guild.update({ where: { id: ctx.guild.id }, data: { ownerId: best.userId } });
      await writeAudit({ guildId: ctx.guild.id, actionType: AuditTypes.GUILD_UPDATE, actorId: req.user!.id, changes: [{ key: 'ownerId', oldValue: req.user!.id, newValue: best.userId }] });
    }
    await prisma.guildMember.delete({ where: { guildId_userId: { guildId: ctx.guild.id, userId: req.user!.id } } }).catch(() => null);
    emitToGuild(ctx.guild.id, 'guild:member:remove', { guildId: ctx.guild.id, userId: req.user!.id });
    emitToUser(req.user!.id, 'guild:delete', { guildId: ctx.guild.id, left: true });
    getIO()?.in(`user:${req.user!.id}`).socketsLeave([`guild:${ctx.guild.id}`]);
    res.json({ ok: true });
  }),
);

router.get(
  '/:id/members',
  asyncHandler(async (req, res) => {
    const ctx = await guildCtx(req);
    if (!ctx) return apiError(res, 404, 'Unknown Guild', 10004);
    const limit = Math.min(1000, Math.max(1, Number(req.query.limit) || 500));
    const members = await prisma.guildMember.findMany({ where: { guildId: ctx.guild.id }, include: { user: true, roles: true }, orderBy: [{ joinedAt: 'asc' }], take: limit });
    res.json({ members: members.map((m) => serializeMember(m)) });
  }),
);

router.get(
  '/:id/members/search',
  asyncHandler(async (req, res) => {
    const ctx = await guildCtx(req);
    if (!ctx) return apiError(res, 404, 'Unknown Guild', 10004);
    const q = String(req.query.query || '').toLowerCase();
    const limit = Math.min(100, Number(req.query.limit) || 20);
    const members = await prisma.guildMember.findMany({ where: { guildId: ctx.guild.id }, include: { user: true, roles: true } });
    const filtered = members
      .filter((m) => !q || m.user.username.includes(q) || (m.nick || '').toLowerCase().includes(q) || (m.user.globalName || '').toLowerCase().includes(q))
      .slice(0, limit);
    res.json({ members: filtered.map((m) => serializeMember(m)) });
  }),
);

router.patch(
  '/:id/members/:userId',
  asyncHandler(async (req, res) => {
    const ctx = await guildCtx(req);
    if (!ctx) return apiError(res, 404, 'Unknown Guild', 10004);
    const targetId = req.params.userId;
    const target = await prisma.guildMember.findUnique({ where: { guildId_userId: { guildId: ctx.guild.id, userId: targetId } }, include: { roles: true, user: true } });
    if (!target) return apiError(res, 404, 'Unknown Member', 10007);
    const b = req.body || {};
    const isSelf = targetId === req.user!.id;
    const data: any = {};
    const changes: any[] = [];
    if (b.nick !== undefined) {
      const allowed = (isSelf && hasPermission(ctx.base, Permissions.CHANGE_NICKNAME)) || hasPermission(ctx.base, Permissions.MANAGE_NICKNAMES);
      if (!allowed) return apiError(res, 403, 'Missing Permissions', 50013);
      if (!isSelf && !canActOnMember(ctx, target.roles.map((r) => r.roleId), ctx.guild.ownerId === targetId, Boolean((target as any).user?.platformOwner))) return apiError(res, 403, 'Missing Permissions', 50013);
      data.nick = b.nick ? String(b.nick).slice(0, 32) : null;
      changes.push({ key: 'nick', oldValue: target.nick, newValue: data.nick });
    }
    if (b.avatar !== undefined) data.avatar = b.avatar || null;
    if (b.banner !== undefined) data.banner = b.banner || null;
    if (b.mute !== undefined || b.deaf !== undefined) {
      if (!hasPermission(ctx.base, Permissions.MUTE_MEMBERS) && !hasPermission(ctx.base, Permissions.DEAFEN_MEMBERS)) return apiError(res, 403, 'Missing Permissions', 50013);
      if (b.mute !== undefined) data.mute = Boolean(b.mute);
      if (b.deaf !== undefined) data.deaf = Boolean(b.deaf);
      const { getUserVoiceState, getVoiceStates } = await import('../realtime');
      const vs = getUserVoiceState(targetId);
      if (vs && vs.channelId) {
        if (data.mute !== undefined) vs.serverMute = data.mute;
        if (data.deaf !== undefined) vs.serverDeaf = data.deaf;
        emitToGuild(ctx.guild.id, 'voice:state:update', { channelId: vs.channelId, guildId: ctx.guild.id, states: getVoiceStates(vs.channelId) });
      }
    }
    if (b.communicationDisabledUntil !== undefined) {
      if (!hasPermission(ctx.base, Permissions.MODERATE_MEMBERS)) return apiError(res, 403, 'Missing Permissions', 50013);
      if (!isSelf && !canActOnMember(ctx, target.roles.map((r) => r.roleId), ctx.guild.ownerId === targetId, Boolean((target as any).user?.platformOwner))) return apiError(res, 403, 'Missing Permissions', 50013);
      if (b.communicationDisabledUntil === null) data.communicationDisabledUntil = null;
      else {
        const until = new Date(b.communicationDisabledUntil);
        if (isNaN(until.getTime()) || until.getTime() > Date.now() + TIMEOUT_MAX_MS) return apiError(res, 400, 'Timeout duration is invalid.', 50035);
        data.communicationDisabledUntil = until;
      }
      changes.push({ key: 'communication_disabled_until', oldValue: target.communicationDisabledUntil, newValue: data.communicationDisabledUntil });
    }
    if (Array.isArray(b.roles)) {
      if (!hasPermission(ctx.base, Permissions.MANAGE_ROLES)) return apiError(res, 403, 'Missing Permissions', 50013);
      if (!canActOnMember(ctx, target.roles.map((r) => r.roleId), ctx.guild.ownerId === targetId, Boolean((target as any).user?.platformOwner))) return apiError(res, 403, 'Missing Permissions', 50013);
      const guildRoles = new Map(ctx.guild.roles.map((r: any) => [r.id, r]));
      const wanted = new Set<string>(b.roles.filter((id: string) => guildRoles.has(id) && id !== ctx.guild.id));
      for (const rid of wanted) {
        const role: any = guildRoles.get(rid);
        if (!ctx.isOwner && role.position >= ctx.highestPosition && !hasPermission(ctx.base, Permissions.ADMINISTRATOR)) {
          return apiError(res, 403, 'Missing Permissions', 50013);
        }
      }
      const before = target.roles.map((r) => r.roleId).filter((id) => id !== ctx.guild.id);
      await prisma.memberRole.deleteMany({ where: { guildId: ctx.guild.id, userId: targetId } });
      if (wanted.size) await prisma.memberRole.createMany({ data: [...wanted].map((roleId) => ({ id: generateSnowflake(), guildId: ctx.guild.id, userId: targetId, roleId })) });
      await writeAudit({
        guildId: ctx.guild.id,
        actionType: AuditTypes.MEMBER_ROLE_UPDATE,
        actorId: req.user!.id,
        targetId,
        changes: [
          { key: '$added', newValue: [...wanted].filter((r) => !before.includes(r)).map((id) => ({ id, name: (guildRoles.get(id) as any)?.name })) },
          { key: '$removed', newValue: before.filter((r) => !wanted.has(r)).map((id) => ({ id, name: (guildRoles.get(id) as any)?.name })) },
        ],
      });
    }
    if (Object.keys(data).length) {
      await prisma.guildMember.update({ where: { guildId_userId: { guildId: ctx.guild.id, userId: targetId } }, data });
      if (changes.length) await writeAudit({ guildId: ctx.guild.id, actionType: AuditTypes.MEMBER_UPDATE, actorId: req.user!.id, targetId, changes });
    }
    const updated = await prisma.guildMember.findUniqueOrThrow({ where: { guildId_userId: { guildId: ctx.guild.id, userId: targetId } }, include: { user: true, roles: true } });
    const serialized = serializeMember(updated);
    emitToGuild(ctx.guild.id, 'guild:member:update', { guildId: ctx.guild.id, userId: targetId, member: serialized });
    res.json({ member: serialized });
  }),
);

router.delete(
  '/:id/members/:userId',
  asyncHandler(async (req, res) => {
    const ctx = await guildCtx(req);
    if (!ctx) return apiError(res, 404, 'Unknown Guild', 10004);
    if (!hasPermission(ctx.base, Permissions.KICK_MEMBERS)) return apiError(res, 403, 'Missing Permissions', 50013);
    const targetId = req.params.userId;
    const target = await prisma.guildMember.findUnique({ where: { guildId_userId: { guildId: ctx.guild.id, userId: targetId } }, include: { roles: true, user: true } });
    if (!target) return apiError(res, 404, 'Unknown Member', 10007);
    if (targetId === req.user!.id) return apiError(res, 400, 'You cannot kick yourself.', 50035);
    if (!canActOnMember(ctx, target.roles.map((r) => r.roleId), ctx.guild.ownerId === targetId, Boolean((target as any).user?.platformOwner))) return apiError(res, 403, 'Missing Permissions', 50013);
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.slice(0, 512) : typeof req.query.reason === 'string' ? req.query.reason.slice(0, 512) : null;
    await prisma.guildMember.delete({ where: { guildId_userId: { guildId: ctx.guild.id, userId: targetId } } });
    await writeAudit({ guildId: ctx.guild.id, actionType: AuditTypes.MEMBER_KICK, actorId: req.user!.id, targetId, reason });
    emitToGuild(ctx.guild.id, 'guild:member:remove', { guildId: ctx.guild.id, userId: targetId, kick: true });
    emitToUser(targetId, 'guild:delete', { guildId: ctx.guild.id, kicked: true });
    getIO()?.in(`user:${targetId}`).socketsLeave([`guild:${ctx.guild.id}`]);
    const { kickFromVoice } = await import('../realtime');
    kickFromVoice(targetId);
    res.json({ ok: true });
  }),
);

// ---------- Bans ----------

router.get(
  '/:id/bans',
  asyncHandler(async (req, res) => {
    const ctx = await guildCtx(req);
    if (!ctx) return apiError(res, 404, 'Unknown Guild', 10004);
    if (!hasPermission(ctx.base, Permissions.BAN_MEMBERS)) return apiError(res, 403, 'Missing Permissions', 50013);
    const q = String(req.query.q || '').toLowerCase();
    const bans = await prisma.ban.findMany({ where: { guildId: ctx.guild.id }, include: { user: true, moderator: true }, orderBy: { createdAt: 'desc' } });
    const filtered = q ? bans.filter((b) => b.user.username.includes(q) || (b.user.globalName || '').toLowerCase().includes(q) || b.user.id === q) : bans;
    res.json({
      bans: filtered.map((b) => ({
        user: publicUser(b.user),
        reason: b.reason,
        createdAt: b.createdAt.toISOString(),
        moderator: b.moderator ? publicUser(b.moderator) : null,
      })),
    });
  }),
);

router.put(
  '/:id/bans/:userId',
  asyncHandler(async (req, res) => {
    const ctx = await guildCtx(req);
    if (!ctx) return apiError(res, 404, 'Unknown Guild', 10004);
    if (!hasPermission(ctx.base, Permissions.BAN_MEMBERS)) return apiError(res, 403, 'Missing Permissions', 50013);
    const targetId = req.params.userId;
    if (targetId === req.user!.id) return apiError(res, 400, 'You cannot ban yourself.', 50035);
    const target = await prisma.guildMember.findUnique({ where: { guildId_userId: { guildId: ctx.guild.id, userId: targetId } }, include: { roles: true, user: true } });
    if (target && !canActOnMember(ctx, target.roles.map((r) => r.roleId), ctx.guild.ownerId === targetId, Boolean((target as any).user?.platformOwner))) return apiError(res, 403, 'Missing Permissions', 50013);
    const targetUser = (target as any)?.user ?? (await prisma.user.findUnique({ where: { id: targetId }, select: { platformOwner: true } }));
    if (targetUser?.platformOwner) return apiError(res, 403, 'The Nova Owner can not be banned.', 50013);
    if (ctx.guild.ownerId === targetId) return apiError(res, 403, 'Missing Permissions', 50013);
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.slice(0, 512) : null;
    await prisma.ban.upsert({
      where: { guildId_userId: { guildId: ctx.guild.id, userId: targetId } },
      create: { id: generateSnowflake(), guildId: ctx.guild.id, userId: targetId, reason, moderatorId: req.user!.id },
      update: { reason, moderatorId: req.user!.id },
    });
    if (target) {
      const deleteSec = Math.min(7 * 86400, Math.max(0, Number(req.body?.delete_message_seconds || req.body?.deleteMessageSeconds) || 0));
      if (deleteSec > 0) {
        const since = new Date(Date.now() - deleteSec * 1000);
        const msgs = await prisma.message.findMany({ where: { guildId: ctx.guild.id, authorId: targetId, createdAt: { gte: since } }, select: { id: true, channelId: true } });
        await prisma.message.deleteMany({ where: { id: { in: msgs.map((m) => m.id) } } });
      }
      await prisma.guildMember.delete({ where: { guildId_userId: { guildId: ctx.guild.id, userId: targetId } } });
      emitToGuild(ctx.guild.id, 'guild:member:remove', { guildId: ctx.guild.id, userId: targetId, banned: true });
      emitToUser(targetId, 'guild:delete', { guildId: ctx.guild.id, banned: true });
      getIO()?.in(`user:${targetId}`).socketsLeave([`guild:${ctx.guild.id}`]);
      const { kickFromVoice } = await import('../realtime');
      kickFromVoice(targetId);
    }
    await writeAudit({ guildId: ctx.guild.id, actionType: AuditTypes.MEMBER_BAN_ADD, actorId: req.user!.id, targetId, reason });
    res.json({ ok: true });
  }),
);

router.delete(
  '/:id/bans/:userId',
  asyncHandler(async (req, res) => {
    const ctx = await guildCtx(req);
    if (!ctx) return apiError(res, 404, 'Unknown Guild', 10004);
    if (!hasPermission(ctx.base, Permissions.BAN_MEMBERS)) return apiError(res, 403, 'Missing Permissions', 50013);
    await prisma.ban.deleteMany({ where: { guildId: ctx.guild.id, userId: req.params.userId } });
    await writeAudit({ guildId: ctx.guild.id, actionType: AuditTypes.MEMBER_BAN_REMOVE, actorId: req.user!.id, targetId: req.params.userId, reason: typeof req.query.reason === 'string' ? req.query.reason : null });
    res.json({ ok: true });
  }),
);

// ---------- Roles ----------

router.get(
  '/:id/roles',
  asyncHandler(async (req, res) => {
    const ctx = await guildCtx(req);
    if (!ctx) return apiError(res, 404, 'Unknown Guild', 10004);
    res.json({ roles: ctx.guild.roles.sort((a: any, b: any) => b.position - a.position).map(serializeRole) });
  }),
);

router.post(
  '/:id/roles',
  asyncHandler(async (req, res) => {
    const ctx = await guildCtx(req);
    if (!ctx) return apiError(res, 404, 'Unknown Guild', 10004);
    if (!hasPermission(ctx.base, Permissions.MANAGE_ROLES)) return apiError(res, 403, 'Missing Permissions', 50013);
    const { name, color, hoist, mentionable, permissions, icon, unicodeEmoji } = req.body || {};
    const maxPos = Math.max(0, ...ctx.guild.roles.map((r: any) => r.position));
    const role = await prisma.role.create({
      data: {
        id: generateSnowflake(),
        guildId: ctx.guild.id,
        name: String(name || 'new role').slice(0, 100),
        color: color && /^#[0-9a-fA-F]{6}$/.test(color) ? color : null,
        hoist: Boolean(hoist),
        mentionable: Boolean(mentionable),
        permissions: BigInt(permissions || '0'),
        position: Math.min(maxPos + 1, Math.max(1, ctx.isOwner ? maxPos + 1 : ctx.highestPosition > 0 ? ctx.highestPosition : 1)),
        icon: icon || null,
        unicodeEmoji: unicodeEmoji || null,
      },
    });
    await writeAudit({ guildId: ctx.guild.id, actionType: AuditTypes.ROLE_CREATE, actorId: req.user!.id, targetId: role.id, changes: [{ key: 'name', newValue: role.name }] });
    const full = await getFullGuild(ctx.guild.id, req.user!.id);
    emitToGuild(ctx.guild.id, 'guild:roles_dirty', { guildId: ctx.guild.id });
    res.status(201).json({ role: serializeRole(role), guild: full?.guild });
  }),
);

router.patch(
  '/:id/roles/:roleId',
  asyncHandler(async (req, res) => {
    const ctx = await guildCtx(req);
    if (!ctx) return apiError(res, 404, 'Unknown Guild', 10004);
    if (!hasPermission(ctx.base, Permissions.MANAGE_ROLES)) return apiError(res, 403, 'Missing Permissions', 50013);
    const role = ctx.guild.roles.find((r: any) => r.id === req.params.roleId);
    if (!role) return apiError(res, 404, 'Unknown Role', 10011);
    if ((role as any).managed) return apiError(res, 400, 'Managed roles can not be updated.', 50035);
    if (!ctx.isOwner && role.id !== ctx.guild.id && role.position >= ctx.highestPosition && !hasPermission(ctx.base, Permissions.ADMINISTRATOR)) return apiError(res, 403, 'Missing Permissions', 50013);
    const b = req.body || {};
    const data: any = {};
    const changes: any[] = [];
    for (const f of ['name', 'color', 'hoist', 'mentionable', 'icon', 'unicodeEmoji'] as const) {
      if (b[f] !== undefined) {
        if (f === 'color') data[f] = b[f] && /^#[0-9a-fA-F]{6}$/.test(b[f]) ? b[f] : null;
        else if (f === 'name') data[f] = String(b[f]).slice(0, 100);
        else data[f] = b[f] ?? null;
        changes.push({ key: f, oldValue: (role as any)[f], newValue: data[f] });
      }
    }
    if (b.permissions !== undefined) {
      if (!ctx.isOwner && role.position >= ctx.highestPosition) return apiError(res, 403, 'Missing Permissions', 50013);
      const newPerms = BigInt(String(b.permissions));
      data.permissions = newPerms;
      changes.push({ key: 'permissions', oldValue: role.permissions.toString(), newValue: newPerms.toString() });
    }
    if (b.position !== undefined) {
      data.position = Math.max(0, Number(b.position) || 0);
    }
    const updated = await prisma.role.update({ where: { id: role.id }, data });
    await writeAudit({ guildId: ctx.guild.id, actionType: AuditTypes.ROLE_UPDATE, actorId: req.user!.id, targetId: role.id, changes });
    emitToGuild(ctx.guild.id, 'guild:roles_dirty', { guildId: ctx.guild.id });
    res.json({ role: serializeRole(updated) });
  }),
);

router.patch(
  '/:id/roles',
  asyncHandler(async (req, res) => {
    // Reorder roles: body = [{ id, position }]
    const ctx = await guildCtx(req);
    if (!ctx) return apiError(res, 404, 'Unknown Guild', 10004);
    if (!hasPermission(ctx.base, Permissions.MANAGE_ROLES)) return apiError(res, 403, 'Missing Permissions', 50013);
    const positions: { id: string; position: number }[] = Array.isArray(req.body) ? req.body : Array.isArray(req.body?.positions) ? req.body.positions : [];
    const valid = new Set(ctx.guild.roles.map((r: any) => r.id));
    for (const p of positions) {
      if (!valid.has(p.id) || p.id === ctx.guild.id) continue;
      await prisma.role.update({ where: { id: p.id }, data: { position: Math.max(0, Number(p.position) || 0) } }).catch(() => null);
    }
    await writeAudit({ guildId: ctx.guild.id, actionType: AuditTypes.ROLE_UPDATE, actorId: req.user!.id, changes: [{ key: 'positions', newValue: positions }] });
    emitToGuild(ctx.guild.id, 'guild:roles_dirty', { guildId: ctx.guild.id });
    const roles = await prisma.role.findMany({ where: { guildId: ctx.guild.id }, orderBy: { position: 'desc' } });
    res.json({ roles: roles.map(serializeRole) });
  }),
);

router.delete(
  '/:id/roles/:roleId',
  asyncHandler(async (req, res) => {
    const ctx = await guildCtx(req);
    if (!ctx) return apiError(res, 404, 'Unknown Guild', 10004);
    if (!hasPermission(ctx.base, Permissions.MANAGE_ROLES)) return apiError(res, 403, 'Missing Permissions', 50013);
    const role = ctx.guild.roles.find((r: any) => r.id === req.params.roleId);
    if (!role) return apiError(res, 404, 'Unknown Role', 10011);
    if (role.id === ctx.guild.id) return apiError(res, 400, 'Cannot delete the @everyone role', 50035);
    if (role.position >= ctx.highestPosition && !ctx.isOwner && !hasPermission(ctx.base, Permissions.ADMINISTRATOR)) return apiError(res, 403, 'Missing Permissions', 50013);
    await prisma.role.delete({ where: { id: role.id } });
    await writeAudit({ guildId: ctx.guild.id, actionType: AuditTypes.ROLE_DELETE, actorId: req.user!.id, targetId: role.id, changes: [{ key: 'name', oldValue: role.name }] });
    emitToGuild(ctx.guild.id, 'guild:roles_dirty', { guildId: ctx.guild.id });
    res.json({ ok: true });
  }),
);

// ---------- Invites ----------

router.post(
  '/:id/channels/:channelId/invites',
  asyncHandler(async (req, res) => {
    const { getChannelAccess } = await import('../permissions');
    const access = await getChannelAccess(req.params.channelId, req.user!.id);
    if (!access || access.channel.guildId !== req.params.id) return apiError(res, 404, 'Unknown Channel', 10003);
    if (!hasPermission(access.permissions, Permissions.CREATE_INSTANT_INVITE)) return apiError(res, 403, 'Missing Permissions', 50013);
    const { maxAge, maxUses, temporary } = req.body || {};
    const age = Math.min(604800, Math.max(0, Number(maxAge ?? 86400)));
    const uses = Math.min(100, Math.max(0, Number(maxUses ?? 0)));
    const invite = await prisma.invite.create({
      data: {
        id: generateSnowflake(),
        code: nanoid(8),
        guildId: req.params.id,
        channelId: req.params.channelId,
        inviterId: req.user!.id,
        maxAge: age,
        maxUses: uses,
        temporary: Boolean(temporary),
        expiresAt: age ? new Date(Date.now() + age * 1000) : null,
      },
      include: { guild: true, channel: true, inviter: true },
    });
    await writeAudit({ guildId: req.params.id, actionType: AuditTypes.INVITE_CREATE, actorId: req.user!.id, targetId: invite.code, changes: [{ key: 'code', newValue: invite.code }] });
    const { serializeInvite } = await import('../serialize');
    res.status(201).json(serializeInvite(invite));
  }),
);

router.get(
  '/:id/invites',
  asyncHandler(async (req, res) => {
    const ctx = await guildCtx(req);
    if (!ctx) return apiError(res, 404, 'Unknown Guild', 10004);
    if (!hasPermission(ctx.base, Permissions.MANAGE_GUILD)) return apiError(res, 403, 'Missing Permissions', 50013);
    const invites = await prisma.invite.findMany({ where: { guildId: ctx.guild.id }, include: { guild: true, channel: true, inviter: true }, orderBy: { createdAt: 'desc' } });
    const { serializeInvite } = await import('../serialize');
    res.json({ invites: invites.map(serializeInvite) });
  }),
);

// ---------- Audit log ----------

router.get(
  '/:id/audit-logs',
  asyncHandler(async (req, res) => {
    const ctx = await guildCtx(req);
    if (!ctx) return apiError(res, 404, 'Unknown Guild', 10004);
    if (!hasPermission(ctx.base, Permissions.VIEW_AUDIT_LOG)) return apiError(res, 403, 'Missing Permissions', 50013);
    const limit = Math.min(100, Number(req.query.limit) || 50);
    const actionType = req.query.action_type ? Number(req.query.action_type) : undefined;
    const userId = req.query.user_id ? String(req.query.user_id) : undefined;
    const logs = await prisma.auditLog.findMany({
      where: {
        guildId: ctx.guild.id,
        ...(actionType ? (actionType === 20 ? { actionType: { in: [20, 21] } } : { actionType }) : {}),
        ...(userId ? { OR: [{ actorId: userId }, { targetId: userId }] } : {}),
      },
      include: { actor: true },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
    res.json({
      audit_log_entries: logs.map((l) => ({
        id: l.id,
        guildId: l.guildId,
        actionType: l.actionType,
        targetId: l.targetId,
        actorId: l.actorId,
        actor: l.actor ? publicUser(l.actor) : null,
        reason: l.reason,
        changes: (l.changes as any) || [],
        options: l.options,
        createdAt: l.createdAt.toISOString(),
      })),
    });
  }),
);

// ---------- AutoMod ----------

router.get(
  '/:id/automod/rules',
  asyncHandler(async (req, res) => {
    const ctx = await guildCtx(req);
    if (!ctx) return apiError(res, 404, 'Unknown Guild', 10004);
    if (!hasPermission(ctx.base, Permissions.MANAGE_GUILD)) return apiError(res, 403, 'Missing Permissions', 50013);
    const rules = await prisma.automodRule.findMany({ where: { guildId: ctx.guild.id }, orderBy: { createdAt: 'asc' } });
    res.json({ rules });
  }),
);

const AUTO_ACTIONS = [1, 2, 3]; // 1 block message, 2 send alert, 3 timeout
const AUTO_TRIGGERS = [1, 2, 3, 4, 5]; // 1 keyword, 2 harmful link, 3 spam, 4 keyword preset, 5 mention spam

function validateAutomod(b: any) {
  if (!b?.name || String(b.name).length < 2) return 'Rule name must be at least 2 characters.';
  if (!AUTO_TRIGGERS.includes(Number(b.triggerType))) return 'Invalid trigger type.';
  if (!Array.isArray(b.actions) || !b.actions.length) return 'At least one action is required.';
  for (const a of b.actions) if (!AUTO_ACTIONS.includes(Number(a.type))) return 'Invalid action type.';
  const meta = b.triggerMetadata || {};
  if (Number(b.triggerType) === 1 && (!Array.isArray(meta.keywordFilter) || !meta.keywordFilter.length)) return 'Keyword filter requires at least one keyword.';
  if (Number(b.triggerType) === 3 && (!Array.isArray(meta.keywordFilter) || !meta.keywordFilter.length)) return 'Mention spam requires keywords.';
  if (Number(b.triggerType) === 3 && !(Number(meta.mentionTotalLimit) > 0)) return 'Mention limit must be greater than 0.';
  return null;
}

router.post(
  '/:id/automod/rules',
  asyncHandler(async (req, res) => {
    const ctx = await guildCtx(req);
    if (!ctx) return apiError(res, 404, 'Unknown Guild', 10004);
    if (!hasPermission(ctx.base, Permissions.MANAGE_GUILD)) return apiError(res, 403, 'Missing Permissions', 50013);
    const err = validateAutomod(req.body);
    if (err) return apiError(res, 400, err, 50035);
    const b = req.body;
    const rule = await prisma.automodRule.create({
      data: {
        id: generateSnowflake(),
        guildId: ctx.guild.id,
        name: String(b.name).slice(0, 100),
        eventType: Number(b.eventType) === 2 ? 2 : 1,
        triggerType: Number(b.triggerType),
        triggerMetadata: b.triggerMetadata || {},
        actions: b.actions,
        enabled: b.enabled !== false,
        exemptRoles: Array.isArray(b.exemptRoles) ? b.exemptRoles : [],
        exemptChannels: Array.isArray(b.exemptChannels) ? b.exemptChannels : [],
        creatorId: req.user!.id,
      },
    });
    await writeAudit({ guildId: ctx.guild.id, actionType: AuditTypes.AUTOMOD_RULE_CREATE, actorId: req.user!.id, targetId: rule.id, changes: [{ key: 'name', newValue: rule.name }] });
    res.status(201).json({ rule });
  }),
);

router.patch(
  '/:id/automod/rules/:ruleId',
  asyncHandler(async (req, res) => {
    const ctx = await guildCtx(req);
    if (!ctx) return apiError(res, 404, 'Unknown Guild', 10004);
    if (!hasPermission(ctx.base, Permissions.MANAGE_GUILD)) return apiError(res, 403, 'Missing Permissions', 50013);
    const existing = await prisma.automodRule.findFirst({ where: { id: req.params.ruleId, guildId: ctx.guild.id } });
    if (!existing) return apiError(res, 404, 'Unknown AutoMod rule', 30000);
    const b = req.body || {};
    const data: any = {};
    for (const f of ['name', 'triggerType', 'triggerMetadata', 'actions', 'enabled', 'eventType', 'exemptRoles', 'exemptChannels']) {
      if (b[f] !== undefined) data[f] = b[f];
    }
    const rule = await prisma.automodRule.update({ where: { id: existing.id }, data });
    await writeAudit({ guildId: ctx.guild.id, actionType: AuditTypes.AUTOMOD_RULE_UPDATE, actorId: req.user!.id, targetId: rule.id, changes: Object.keys(data).map((k) => ({ key: k, oldValue: (existing as any)[k], newValue: (data as any)[k] })) });
    res.json({ rule });
  }),
);

router.delete(
  '/:id/automod/rules/:ruleId',
  asyncHandler(async (req, res) => {
    const ctx = await guildCtx(req);
    if (!ctx) return apiError(res, 404, 'Unknown Guild', 10004);
    if (!hasPermission(ctx.base, Permissions.MANAGE_GUILD)) return apiError(res, 403, 'Missing Permissions', 50013);
    const existing = await prisma.automodRule.findFirst({ where: { id: req.params.ruleId, guildId: ctx.guild.id } });
    if (!existing) return apiError(res, 404, 'Unknown AutoMod rule', 30000);
    await prisma.automodRule.delete({ where: { id: existing.id } });
    await writeAudit({ guildId: ctx.guild.id, actionType: AuditTypes.AUTOMOD_RULE_DELETE, actorId: req.user!.id, targetId: existing.id, changes: [{ key: 'name', oldValue: existing.name }] });
    res.json({ ok: true });
  }),
);

// ---------- Emojis, stickers, soundboard ----------

router.get(
  '/:id/emojis',
  asyncHandler(async (req, res) => {
    const ctx = await guildCtx(req);
    if (!ctx) return apiError(res, 404, 'Unknown Guild', 10004);
    const emojis = await prisma.emoji.findMany({ where: { guildId: ctx.guild.id } });
    res.json({ emojis: emojis.map(serializeEmoji) });
  }),
);

router.post(
  '/:id/emojis',
  smallUpload.single('file'),
  asyncHandler(async (req, res) => {
    const ctx = await guildCtx(req);
    if (!ctx) return apiError(res, 404, 'Unknown Guild', 10004);
    if (!hasPermission(ctx.base, Permissions.MANAGE_GUILD_EXPRESSIONS)) return apiError(res, 403, 'Missing Permissions', 50013);
    const count = await prisma.emoji.count({ where: { guildId: ctx.guild.id } });
    if (count >= MAX_EMOJI_SLOTS) return apiError(res, 400, 'Maximum number of emoji reached.', 30008);
    const name = String(req.body?.name || '').trim();
    if (!/^[a-zA-Z0-9_]{2,32}$/.test(name)) return apiError(res, 400, 'Emoji name must be 2–32 letters, numbers or underscores.', 50035);
    let url: string | null = req.body?.url || null;
    let animated = req.body?.animated === 'true' || req.body?.animated === true;
    if (req.file) {
      if (!/^image\/(png|jpe?g|gif|webp|avif)$/i.test(req.file.mimetype)) return apiError(res, 400, 'Unsupported image type', 50035);
      if (req.file.size > 512 * 1024) return apiError(res, 400, 'Emoji files must be 512 KB or smaller.', 50035);
      const stored = await storeBuffer('emojis', name, req.file.mimetype, req.file.buffer);
      url = stored.url;
      animated = req.file.mimetype === 'image/gif';
    }
    if (!url) return apiError(res, 400, 'Emoji image is required', 50035);
    const emoji = await prisma.emoji.create({ data: { id: generateSnowflake(), guildId: ctx.guild.id, name, animated, url, creatorId: req.user!.id } });
    await writeAudit({ guildId: ctx.guild.id, actionType: AuditTypes.EMOJI_CREATE, actorId: req.user!.id, targetId: emoji.id, changes: [{ key: 'name', newValue: name }] });
    emitToGuild(ctx.guild.id, 'guild:emojis_dirty', { guildId: ctx.guild.id });
    res.status(201).json({ emoji: serializeEmoji(emoji) });
  }),
);

router.patch(
  '/:id/emojis/:emojiId',
  asyncHandler(async (req, res) => {
    const ctx = await guildCtx(req);
    if (!ctx) return apiError(res, 404, 'Unknown Guild', 10004);
    if (!hasPermission(ctx.base, Permissions.MANAGE_GUILD_EXPRESSIONS)) return apiError(res, 403, 'Missing Permissions', 50013);
    const existing = await prisma.emoji.findFirst({ where: { id: req.params.emojiId, guildId: ctx.guild.id } });
    if (!existing) return apiError(res, 404, 'Unknown Emoji', 10014);
    const name = String(req.body?.name || existing.name).trim();
    if (!/^[a-zA-Z0-9_]{2,32}$/.test(name)) return apiError(res, 400, 'Emoji name must be 2–32 letters, numbers or underscores.', 50035);
    const emoji = await prisma.emoji.update({ where: { id: existing.id }, data: { name } });
    await writeAudit({ guildId: ctx.guild.id, actionType: AuditTypes.EMOJI_UPDATE, actorId: req.user!.id, targetId: emoji.id, changes: [{ key: 'name', oldValue: existing.name, newValue: name }] });
    emitToGuild(ctx.guild.id, 'guild:emojis_dirty', { guildId: ctx.guild.id });
    res.json({ emoji: serializeEmoji(emoji) });
  }),
);

router.delete(
  '/:id/emojis/:emojiId',
  asyncHandler(async (req, res) => {
    const ctx = await guildCtx(req);
    if (!ctx) return apiError(res, 404, 'Unknown Guild', 10004);
    if (!hasPermission(ctx.base, Permissions.MANAGE_GUILD_EXPRESSIONS)) return apiError(res, 403, 'Missing Permissions', 50013);
    const existing = await prisma.emoji.findFirst({ where: { id: req.params.emojiId, guildId: ctx.guild.id } });
    if (!existing) return apiError(res, 404, 'Unknown Emoji', 10014);
    await prisma.emoji.delete({ where: { id: existing.id } });
    await writeAudit({ guildId: ctx.guild.id, actionType: AuditTypes.EMOJI_DELETE, actorId: req.user!.id, targetId: existing.id, changes: [{ key: 'name', oldValue: existing.name }] });
    emitToGuild(ctx.guild.id, 'guild:emojis_dirty', { guildId: ctx.guild.id });
    res.json({ ok: true });
  }),
);

router.get(
  '/:id/stickers',
  asyncHandler(async (req, res) => {
    const ctx = await guildCtx(req);
    if (!ctx) return apiError(res, 404, 'Unknown Guild', 10004);
    const stickers = await prisma.sticker.findMany({ where: { guildId: ctx.guild.id } });
    res.json({ stickers: stickers.map(serializeSticker) });
  }),
);

router.post(
  '/:id/stickers',
  smallUpload.single('file'),
  asyncHandler(async (req, res) => {
    const ctx = await guildCtx(req);
    if (!ctx) return apiError(res, 404, 'Unknown Guild', 10004);
    if (!hasPermission(ctx.base, Permissions.MANAGE_GUILD_EXPRESSIONS)) return apiError(res, 403, 'Missing Permissions', 50013);
    const name = String(req.body?.name || '').trim();
    if (name.length < 2 || name.length > 30) return apiError(res, 400, 'Sticker name must be 2–30 characters.', 50035);
    let url: string | null = req.body?.url || null;
    let format = req.body?.format || 'png';
    if (req.file) {
      if (!/^image\/(png|gif|webp|apng)$/i.test(req.file.mimetype)) return apiError(res, 400, 'Unsupported sticker file type', 50035);
      if (req.file.size > 512 * 1024) return apiError(res, 400, 'Stickers must be 500 KB or smaller.', 50035);
      const stored = await storeBuffer('stickers', name, req.file.mimetype, req.file.buffer);
      url = stored.url;
      format = req.file.mimetype === 'image/gif' ? 'gif' : req.file.mimetype === 'image/webp' ? 'webp' : 'png';
    }
    if (!url) return apiError(res, 400, 'Sticker file is required', 50035);
    const sticker = await prisma.sticker.create({ data: { id: generateSnowflake(), guildId: ctx.guild.id, name, description: req.body?.description || null, format, url, creatorId: req.user!.id } });
    await writeAudit({ guildId: ctx.guild.id, actionType: AuditTypes.STICKER_CREATE, actorId: req.user!.id, targetId: sticker.id, changes: [{ key: 'name', newValue: name }] });
    emitToGuild(ctx.guild.id, 'guild:stickers_dirty', { guildId: ctx.guild.id });
    res.status(201).json({ sticker: serializeSticker(sticker) });
  }),
);

router.delete(
  '/:id/stickers/:stickerId',
  asyncHandler(async (req, res) => {
    const ctx = await guildCtx(req);
    if (!ctx) return apiError(res, 404, 'Unknown Guild', 10004);
    if (!hasPermission(ctx.base, Permissions.MANAGE_GUILD_EXPRESSIONS)) return apiError(res, 403, 'Missing Permissions', 50013);
    const existing = await prisma.sticker.findFirst({ where: { id: req.params.stickerId, guildId: ctx.guild.id } });
    if (!existing) return apiError(res, 404, 'Unknown Sticker', 10014);
    await prisma.sticker.delete({ where: { id: existing.id } });
    await writeAudit({ guildId: ctx.guild.id, actionType: AuditTypes.STICKER_DELETE, actorId: req.user!.id, targetId: existing.id, changes: [{ key: 'name', oldValue: existing.name }] });
    emitToGuild(ctx.guild.id, 'guild:stickers_dirty', { guildId: ctx.guild.id });
    res.json({ ok: true });
  }),
);

router.get(
  '/:id/sounds',
  asyncHandler(async (req, res) => {
    const ctx = await guildCtx(req);
    if (!ctx) return apiError(res, 404, 'Unknown Guild', 10004);
    const sounds = await prisma.soundboardSound.findMany({ where: { OR: [{ guildId: ctx.guild.id }, { guildId: null }] } });
    res.json({ sounds: sounds.map(serializeSound) });
  }),
);

router.post(
  '/:id/sounds',
  smallUpload.single('file'),
  asyncHandler(async (req, res) => {
    const ctx = await guildCtx(req);
    if (!ctx) return apiError(res, 404, 'Unknown Guild', 10004);
    if (!hasPermission(ctx.base, Permissions.MANAGE_GUILD_EXPRESSIONS)) return apiError(res, 403, 'Missing Permissions', 50013);
    const name = String(req.body?.name || '').trim();
    if (name.length < 2 || name.length > 32) return apiError(res, 400, 'Sound name must be 2–32 characters.', 50035);
    let url: string | null = req.body?.url || null;
    if (req.file) {
      if (!/^audio\/(mpeg|ogg|wav|mp4|webm)/i.test(req.file.mimetype)) return apiError(res, 400, 'Unsupported audio type. Use MP3 or OGG.', 50035);
      if (req.file.size > 1024 * 1024) return apiError(res, 400, 'Sounds must be 1 MB or smaller.', 50035);
      const stored = await storeBuffer('sounds', name, req.file.mimetype, req.file.buffer);
      url = stored.url;
    }
    if (!url) return apiError(res, 400, 'Sound file is required', 50035);
    const sound = await prisma.soundboardSound.create({
      data: { id: generateSnowflake(), guildId: ctx.guild.id, name, url, emoji: req.body?.emoji || '🔊', volume: Math.min(1, Math.max(0, Number(req.body?.volume ?? 1))), creatorId: req.user!.id },
    });
    await writeAudit({ guildId: ctx.guild.id, actionType: AuditTypes.SOUNDBOARD_CREATE, actorId: req.user!.id, targetId: sound.id, changes: [{ key: 'name', newValue: name }] });
    emitToGuild(ctx.guild.id, 'guild:sounds_dirty', { guildId: ctx.guild.id });
    res.status(201).json({ sound: serializeSound(sound) });
  }),
);

router.delete(
  '/:id/sounds/:soundId',
  asyncHandler(async (req, res) => {
    const ctx = await guildCtx(req);
    if (!ctx) return apiError(res, 404, 'Unknown Guild', 10004);
    if (!hasPermission(ctx.base, Permissions.MANAGE_GUILD_EXPRESSIONS)) return apiError(res, 403, 'Missing Permissions', 50013);
    const existing = await prisma.soundboardSound.findFirst({ where: { id: req.params.soundId, guildId: ctx.guild.id } });
    if (!existing) return apiError(res, 404, 'Unknown Sound', 10014);
    await prisma.soundboardSound.delete({ where: { id: existing.id } });
    await writeAudit({ guildId: ctx.guild.id, actionType: AuditTypes.SOUNDBOARD_DELETE, actorId: req.user!.id, targetId: existing.id, changes: [{ key: 'name', oldValue: existing.name }] });
    emitToGuild(ctx.guild.id, 'guild:sounds_dirty', { guildId: ctx.guild.id });
    res.json({ ok: true });
  }),
);

// ---------- Vanity URL & templates ----------

router.get(
  '/:id/vanity-url',
  asyncHandler(async (req, res) => {
    const ctx = await guildCtx(req);
    if (!ctx) return apiError(res, 404, 'Unknown Guild', 10004);
    if (!hasPermission(ctx.base, Permissions.MANAGE_GUILD)) return apiError(res, 403, 'Missing Permissions', 50013);
    const code = String(req.query.code || '').toLowerCase();
    if (code) {
      if (!VANITY_REGEX.test(code)) return res.json({ available: false, code, reason: 'Invalid code' });
      const taken = await prisma.guild.findUnique({ where: { vanityUrlCode: code } });
      return res.json({ available: !taken || taken.id === ctx.guild.id, code });
    }
    const uses = await store().get(`vanity:uses:${ctx.guild.id}`);
    res.json({ code: ctx.guild.vanityUrlCode, uses: Number(uses || 0) });
  }),
);

router.patch(
  '/:id/vanity-url',
  asyncHandler(async (req, res) => {
    const ctx = await guildCtx(req);
    if (!ctx) return apiError(res, 404, 'Unknown Guild', 10004);
    if (!hasPermission(ctx.base, Permissions.MANAGE_GUILD)) return apiError(res, 403, 'Missing Permissions', 50013);
    const code = String(req.body?.code || '').toLowerCase().trim();
    if (code && !VANITY_REGEX.test(code)) return apiError(res, 400, 'Vanity URL must be 2–32 characters (letters, numbers, dashes).', 50035);
    if (code) {
      const taken = await prisma.guild.findUnique({ where: { vanityUrlCode: code } });
      if (taken && taken.id !== ctx.guild.id) return apiError(res, 400, 'Vanity URL is already taken.', 50035);
    }
    const features = new Set(ctx.guild.features);
    if (code) features.add('VANITY_URL');
    else features.delete('VANITY_URL');
    const updated = await prisma.guild.update({ where: { id: ctx.guild.id }, data: { vanityUrlCode: code || null, features: [...features] as string[] } });
    await writeAudit({ guildId: ctx.guild.id, actionType: AuditTypes.GUILD_UPDATE, actorId: req.user!.id, changes: [{ key: 'vanity_url_code', oldValue: ctx.guild.vanityUrlCode, newValue: code || null }] });
    res.json({ code: updated.vanityUrlCode });
  }),
);

router.get(
  '/:id/template',
  asyncHandler(async (req, res) => {
    const ctx = await guildCtx(req);
    if (!ctx) return apiError(res, 404, 'Unknown Guild', 10004);
    if (!hasPermission(ctx.base, Permissions.MANAGE_GUILD)) return apiError(res, 403, 'Missing Permissions', 50013);
    const guild = await prisma.guild.findUniqueOrThrow({ where: { id: ctx.guild.id }, include: { roles: true, channels: { include: { overwrites: true }, orderBy: [{ position: 'asc' }] } } });
    const roleName = new Map(guild.roles.map((r) => [r.id, r.name]));
    const channelIndex = new Map(guild.channels.map((c, i) => [c.id, i]));
    const snapshot: TemplateSnapshot = {
      name: guild.name,
      description: guild.description,
      roles: guild.roles.sort((a, b) => a.position - b.position).map((r) => ({ name: r.name, color: r.color, hoist: r.hoist, mentionable: r.mentionable, permissions: r.permissions.toString(), position: r.position })),
      channels: guild.channels.map((c, i) => ({
        name: c.name || 'channel',
        type: c.type,
        topic: c.topic,
        position: c.position,
        nsfw: c.nsfw,
        rateLimitPerUser: c.rateLimitPerUser,
        userLimit: c.userLimit,
        bitrate: c.bitrate,
        parentIndex: c.parentId != null ? channelIndex.get(c.parentId) ?? null : null,
        overwrites: c.overwrites
          .filter((o) => o.targetType === 'ROLE')
          .map((o) => ({ targetType: 'ROLE', targetRoleName: roleName.get(o.targetId) || '@everyone', allow: o.allow.toString(), deny: o.deny.toString() })),
        index: i,
      })) as any,
    } as any;
    const code = nanoid(10);
    const payload = { code, name: guild.name, description: guild.description, usageCount: 0, serializedSourceGuild: snapshot, createdAt: new Date().toISOString() };
    await store().set(`template:${code}`, JSON.stringify({ payload, snapshot }), 60 * 60 * 24 * 30);
    await writeAudit({ guildId: ctx.guild.id, actionType: AuditTypes.GUILD_UPDATE, actorId: req.user!.id, changes: [{ key: 'template', newValue: code }] });
    res.json(payload);
  }),
);

// ---------- Moderation helpers ----------

router.post(
  '/:id/prune',
  asyncHandler(async (req, res) => {
    const ctx = await guildCtx(req);
    if (!ctx) return apiError(res, 404, 'Unknown Guild', 10004);
    if (!hasPermission(ctx.base, Permissions.KICK_MEMBERS)) return apiError(res, 403, 'Missing Permissions', 50013);
    res.json({ pruned: 0 });
  }),
);

// Placeholder hook to keep helpers referenced for future extension
void serializePosition;
void serializeChannel;
void makeSocketsLeaveChannel;
void makeSocketsJoinChannel;
void isTextLike;
void getUserGuildIds;

export default router;
export { serializeChannel, makeSocketsJoinChannel };
