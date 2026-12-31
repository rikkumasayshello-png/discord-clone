import { Router } from 'express';
import { CHANNEL_TYPES, Permissions, generateSnowflake, hasPermission, type Channel } from '@discord-clone/shared';
import { prisma } from '../db';
import { requireAuth } from '../auth';
import { asyncHandler, apiError, rateLimit } from '../middleware';
import { serializeChannel, publicUser } from '../serialize';
import { getChannelAccess, getMemberContext } from '../permissions';
import { emitToChannel, emitToGuild, emitToUser, getVoiceStates, makeSocketsJoinChannel, makeSocketsLeaveChannel, getIO } from '../realtime';
import { AuditTypes, writeAudit } from '../audit';

const router = Router();
router.use(requireAuth);

const THREAD_TYPES: number[] = [CHANNEL_TYPES.THREAD, CHANNEL_TYPES.PUBLIC_THREAD, CHANNEL_TYPES.PRIVATE_THREAD];

function cleanName(name: unknown) {
  return String(name ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9\-_]/g, '')
    .slice(0, 100);
}

export async function getSerializedChannel(channelId: string, viewerId?: string): Promise<Channel | null> {
  const c = await prisma.channel.findUnique({
    where: { id: channelId },
    include: { overwrites: true, recipients: { include: { user: true } } },
  });
  if (!c) return null;
  const extra: Partial<Channel> = {};
  if (viewerId) {
    const access = await getChannelAccess(channelId, viewerId);
    if (access) extra.permissions = access.permissions.toString();
  }
  if ([CHANNEL_TYPES.VOICE, CHANNEL_TYPES.STAGE].includes(c.type as any)) extra.voiceStates = getVoiceStates(c.id);
  return serializeChannel(c, extra);
}

async function broadcastChannelToGuild(channelId: string, event: string, payload: any) {
  const c = await prisma.channel.findUnique({ where: { id: channelId }, include: { recipients: true } });
  if (!c) return;
  if (c.guildId) {
    emitToGuild(c.guildId, event, payload);
  } else {
    for (const r of c.recipients) emitToUser(r.userId, event, payload);
    if (c.ownerId) emitToUser(c.ownerId, event, payload);
  }
}

// ---------- GET / PATCH / DELETE channel ----------

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const access = await getChannelAccess(req.params.id, req.user!.id);
    if (!access || (access.permissions & Permissions.VIEW_CHANNEL) === 0n) return apiError(res, 404, 'Unknown Channel', 10003);
    const channel = await getSerializedChannel(req.params.id, req.user!.id);
    res.json(channel);
  }),
);

router.patch(
  '/:id',
  rateLimit('channel-update', 30, 60),
  asyncHandler(async (req, res) => {
    const access = await getChannelAccess(req.params.id, req.user!.id);
    if (!access) return apiError(res, 404, 'Unknown Channel', 10003);
    const ch = access.channel;
    const isDM = !ch.guildId;
    if (isDM) {
      if (ch.ownerId !== req.user!.id) return apiError(res, 403, 'Missing Permissions', 50013);
    } else if (!hasPermission(access.permissions, Permissions.MANAGE_CHANNELS)) {
      return apiError(res, 403, 'Missing Permissions', 50013);
    }
    const b = req.body || {};
    const data: any = {};
    if (b.name !== undefined) {
      if (isDM) data.name = String(b.name).slice(0, 100);
      else {
        let n = cleanName(b.name);
        if (THREAD_TYPES.includes(ch.type)) n = String(b.name).trim().slice(0, 100);
        if (!n) return apiError(res, 400, 'Invalid Form Body', 50035);
        data.name = n;
      }
    }
    for (const k of ['topic', 'nsfw', 'rateLimitPerUser', 'bitrate', 'userLimit', 'rtcRegion', 'videoQualityMode', 'position', 'parentId', 'defaultAutoArchiveDuration', 'flags', 'defaultThreadRateLimitPerUser', 'availableTags', 'defaultSortOrder', 'defaultForumLayout', 'locked', 'icon', 'defaultReactionEmoji']) {
      if (b[k] === undefined) continue;
      if (['icon', 'defaultReactionEmoji'].includes(k)) continue;
      data[k] = b[k];
    }
    if (data.parentId && data.parentId === ch.id) return apiError(res, 400, 'Invalid Form Body', 50035);
    if (data.parentId) {
      const parent = await prisma.channel.findUnique({ where: { id: data.parentId } });
      if (!parent || parent.guildId !== ch.guildId || parent.type !== CHANNEL_TYPES.CATEGORY) data.parentId = null;
    }
    const updated = await prisma.channel.update({
      where: { id: ch.id },
      data,
      include: { overwrites: true, recipients: { include: { user: true } } },
    });
    if (ch.guildId) {
      await writeAudit({
        guildId: ch.guildId,
        actionType: AuditTypes.CHANNEL_UPDATE,
        actorId: req.user!.id,
        targetId: ch.id,
        changes: Object.keys(data).map((k) => ({ key: k, newValue: data[k] })),
      });
    }
    const payload = { channel: serializeChannel(updated, { permissions: access.permissions.toString() }), guildId: ch.guildId ?? null };
    await broadcastChannelToGuild(ch.id, 'channel:update', payload);
    res.json(payload.channel);
  }),
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const access = await getChannelAccess(req.params.id, req.user!.id);
    if (!access) return apiError(res, 404, 'Unknown Channel', 10003);
    const ch = access.channel;
    const isDM = !ch.guildId;
    if (isDM) {
      if (ch.ownerId !== req.user!.id) return apiError(res, 403, 'Missing Permissions', 50013);
    } else if (!hasPermission(access.permissions, Permissions.MANAGE_CHANNELS)) {
      return apiError(res, 403, 'Missing Permissions', 50013);
    }
    if (!isDM && ch.type === CHANNEL_TYPES.CATEGORY) {
      // Move children out of the deleted category.
      await prisma.channel.updateMany({ where: { parentId: ch.id }, data: { parentId: null } });
    }
    await prisma.channel.delete({ where: { id: ch.id } }).catch(() => null);
    if (ch.guildId) {
      await writeAudit({ guildId: ch.guildId, actionType: AuditTypes.CHANNEL_DELETE, actorId: req.user!.id, targetId: ch.id, changes: [{ key: 'name', oldValue: ch.name }] });
    }
    await broadcastChannelToGuild(ch.id, 'channel:delete', { channelId: ch.id, guildId: ch.guildId ?? null });
    makeSocketsLeaveChannel(ch.id);
    res.json({ ok: true });
  }),
);

// ---------- Permission overwrites ----------

router.put(
  '/:id/permissions/:targetId',
  asyncHandler(async (req, res) => {
    const access = await getChannelAccess(req.params.id, req.user!.id);
    if (!access) return apiError(res, 404, 'Unknown Channel', 10003);
    if (!hasPermission(access.permissions, Permissions.MANAGE_ROLES)) return apiError(res, 403, 'Missing Permissions', 50013);
    const ch = access.channel;
    if (!ch.guildId) return apiError(res, 400, 'Cannot set overwrites on a DM', 50035);
    const b = req.body || {};
    const typeRaw = String(b.type || 'role').toLowerCase();
    const targetType = typeRaw.startsWith('m') ? 'MEMBER' : 'ROLE';
    const targetId = req.params.targetId;
    if (targetType === 'ROLE') {
      const role = await prisma.role.findFirst({ where: { id: targetId, guildId: ch.guildId } });
      if (!role) return apiError(res, 404, 'Unknown Role', 10011);
    } else {
      const member = await prisma.guildMember.findUnique({ where: { guildId_userId: { guildId: ch.guildId, userId: targetId } } });
      if (!member) return apiError(res, 404, 'Unknown Member', 10007);
    }
    let allow = 0n;
    let deny = 0n;
    try {
      allow = BigInt(b.allow ?? '0');
      deny = BigInt(b.deny ?? '0');
    } catch {
      return apiError(res, 400, 'Invalid Form Body', 50035);
    }
    const existing = await prisma.permissionOverwrite.findUnique({ where: { channelId_targetType_targetId: { channelId: ch.id, targetType, targetId } } });
    await prisma.permissionOverwrite.upsert({
      where: { channelId_targetType_targetId: { channelId: ch.id, targetType, targetId } },
      create: { id: generateSnowflake(), channelId: ch.id, targetType, targetId, allow, deny },
      update: { allow, deny },
    });
    await writeAudit({
      guildId: ch.guildId,
      actionType: existing ? AuditTypes.CHANNEL_OVERWRITE_UPDATE : AuditTypes.CHANNEL_OVERWRITE_CREATE,
      actorId: req.user!.id,
      targetId: ch.id,
      options: { targetType, targetId },
      changes: [
        { key: 'allow', oldValue: existing?.allow.toString(), newValue: allow.toString() },
        { key: 'deny', oldValue: existing?.deny.toString(), newValue: deny.toString() },
      ],
    });
    const updated = await prisma.channel.findUniqueOrThrow({ where: { id: ch.id }, include: { overwrites: true } });
    emitToGuild(ch.guildId, 'channel:update', { channel: serializeChannel(updated), guildId: ch.guildId });
    res.json(serializeChannel(updated));
  }),
);

router.delete(
  '/:id/permissions/:targetId',
  asyncHandler(async (req, res) => {
    const access = await getChannelAccess(req.params.id, req.user!.id);
    if (!access) return apiError(res, 404, 'Unknown Channel', 10003);
    if (!hasPermission(access.permissions, Permissions.MANAGE_ROLES)) return apiError(res, 403, 'Missing Permissions', 50013);
    const ch = access.channel;
    const typeRaw = String(req.query.type || 'role').toLowerCase();
    const targetType = typeRaw.startsWith('m') ? 'MEMBER' : 'ROLE';
    await prisma.permissionOverwrite.deleteMany({ where: { channelId: ch.id, targetType, targetId: req.params.targetId } });
    if (ch.guildId) {
      await writeAudit({ guildId: ch.guildId, actionType: AuditTypes.CHANNEL_OVERWRITE_DELETE, actorId: req.user!.id, targetId: ch.id, options: { targetType, targetId: req.params.targetId } });
      const updated = await prisma.channel.findUniqueOrThrow({ where: { id: ch.id }, include: { overwrites: true } });
      emitToGuild(ch.guildId, 'channel:update', { channel: serializeChannel(updated), guildId: ch.guildId });
      await makeSocketsJoinChannel(ch.id);
    }
    res.json({ ok: true });
  }),
);

// ---------- Typing ----------

router.post(
  '/:id/typing',
  asyncHandler(async (req, res) => {
    const access = await getChannelAccess(req.params.id, req.user!.id);
    if (!access || !hasPermission(access.permissions, Permissions.SEND_MESSAGES)) return apiError(res, 403, 'Missing Permissions', 50013);
    emitToChannel(req.params.id, 'typing:start', { channelId: req.params.id, userId: req.user!.id, username: req.user!.username }, req.user!.id);
    res.status(204).end();
  }),
);

// ---------- Group DM recipients ----------

router.put(
  '/:id/recipients/:userId',
  asyncHandler(async (req, res) => {
    const access = await getChannelAccess(req.params.id, req.user!.id);
    if (!access) return apiError(res, 404, 'Unknown Channel', 10003);
    const ch = access.channel;
    if (ch.type !== CHANNEL_TYPES.GROUP_DM) return apiError(res, 400, 'Channel is not a group DM', 50035);
    const existingRecs = await prisma.channelRecipient.count({ where: { channelId: ch.id } });
    if (ch.ownerId !== req.user!.id && existingRecs < 10) return apiError(res, 403, 'Missing Permissions', 50013);
    const target = await prisma.user.findUnique({ where: { id: req.params.userId } });
    if (!target) return apiError(res, 404, 'Unknown User', 10013);
    if (existingRecs >= 9) return apiError(res, 400, 'Group DMs can have at most 10 recipients', 50035);
    await prisma.channelRecipient.upsert({
      where: { channelId_userId: { channelId: ch.id, userId: target.id } },
      create: { id: generateSnowflake(), channelId: ch.id, userId: target.id },
      update: {},
    });
    const channel = await getSerializedChannel(ch.id, req.user!.id);
    emitToUser(target.id, 'channel:create', { channel });
    if (ch.ownerId) emitToUser(ch.ownerId, 'channel:update', { channel, guildId: null });
    emitToChannel(ch.id, 'channel:update', { channel, guildId: null });
    await makeSocketsJoinChannel(ch.id);
    res.json(channel);
  }),
);

router.delete(
  '/:id/recipients/:userId',
  asyncHandler(async (req, res) => {
    const access = await getChannelAccess(req.params.id, req.user!.id);
    if (!access) return apiError(res, 404, 'Unknown Channel', 10003);
    const ch = access.channel;
    if (ch.type !== CHANNEL_TYPES.GROUP_DM && ch.type !== CHANNEL_TYPES.DM) return apiError(res, 400, 'Channel is not a DM', 50035);
    const leaving = req.params.userId === req.user!.id;
    if (!leaving && ch.ownerId !== req.user!.id) return apiError(res, 403, 'Missing Permissions', 50013);
    if (ch.type === CHANNEL_TYPES.DM) {
      // Closing a 1:1 DM hides it for the caller (Discord keeps the channel; we delete if empty otherwise just leave the recipient).
      if (!ch.ownerId || ch.ownerId === req.user!.id) {
        await prisma.channelRecipient.deleteMany({ where: { channelId: ch.id, userId: req.user!.id } });
        await prisma.channel.delete({ where: { id: ch.id } }).catch(() => null);
        emitToUser(req.user!.id, 'channel:delete', { channelId: ch.id, guildId: null });
        return res.json({ ok: true });
      }
      await prisma.channelRecipient.deleteMany({ where: { channelId: ch.id, userId: req.user!.id } });
      emitToUser(req.user!.id, 'channel:delete', { channelId: ch.id, guildId: null });
      return res.json({ ok: true });
    }
    await prisma.channelRecipient.deleteMany({ where: { channelId: ch.id, userId: req.params.userId } });
    if (leaving) emitToUser(req.user!.id, 'channel:delete', { channelId: ch.id, guildId: null });
    else emitToUser(req.params.userId, 'channel:delete', { channelId: ch.id, guildId: null });
    const remaining = await prisma.channelRecipient.findMany({ where: { channelId: ch.id } });
    for (const r of remaining.filter((r) => r.userId !== req.params.userId)) {
      const channel = await getSerializedChannel(ch.id, r.userId);
      emitToUser(r.userId, 'channel:update', { channel, guildId: null });
    }
    if (ch.ownerId === req.params.userId) {
      const next = remaining.find((r) => r.userId !== req.params.userId);
      if (next) await prisma.channel.update({ where: { id: ch.id }, data: { ownerId: next.userId } });
    }
    res.json({ ok: true });
  }),
);

// ---------- DM call ringing ----------

router.post(
  '/:id/call/ring',
  asyncHandler(async (req, res) => {
    const access = await getChannelAccess(req.params.id, req.user!.id);
    if (!access) return apiError(res, 404, 'Unknown Channel', 10003);
    const ch = access.channel;
    const recipients = await prisma.channelRecipient.findMany({ where: { channelId: ch.id }, include: { user: true } });
    const caller = publicUser(req.user);
    for (const r of recipients) {
      if (r.userId === req.user!.id) continue;
      emitToUser(r.userId, 'call:ring', { channelId: ch.id, guildId: ch.guildId ?? null, caller, channel: serializeChannel({ ...ch, recipients }) });
    }
    res.json({ ok: true, ringing: recipients.filter((r) => r.userId !== req.user!.id).length });
  }),
);

export default router;
export { THREAD_TYPES, cleanName };

// ---------- Channel creation (mounted at /api/guilds) ----------

export const guildChannelCreateRouter = Router();
guildChannelCreateRouter.use(requireAuth);

guildChannelCreateRouter.post(
  '/:id/channels',
  asyncHandler(async (req, res) => {
    const ctx = await getMemberContext(req.params.id, req.user!.id);
    if (!ctx) return apiError(res, 404, 'Unknown Guild', 10004);
    if (!hasPermission(ctx.base, Permissions.MANAGE_CHANNELS)) return apiError(res, 403, 'Missing Permissions', 50013);
    const b = req.body || {};
    const type = Number.isFinite(Number(b.type)) ? Number(b.type) : CHANNEL_TYPES.TEXT;
    const allowed: number[] = [CHANNEL_TYPES.TEXT, CHANNEL_TYPES.VOICE, CHANNEL_TYPES.CATEGORY, CHANNEL_TYPES.ANNOUNCEMENT, CHANNEL_TYPES.STAGE, CHANNEL_TYPES.FORUM, CHANNEL_TYPES.RULES];
    if (!allowed.includes(type)) return apiError(res, 400, 'Invalid channel type', 50035);
    let name = type === CHANNEL_TYPES.CATEGORY ? String(b.name ?? '').trim().slice(0, 100) : cleanName(b.name);
    if (!name) return apiError(res, 400, 'Invalid Form Body: channel name is required.', 50035);
    let parentId: string | null = null;
    if (b.parentId) {
      const parent = await prisma.channel.findFirst({ where: { id: String(b.parentId), guildId: ctx.guild.id, type: CHANNEL_TYPES.CATEGORY } });
      if (!parent) return apiError(res, 400, 'Unknown parent category', 50035);
      parentId = parent.id;
    }
    if (type !== CHANNEL_TYPES.CATEGORY && !parentId) {
      const existing = await prisma.channel.findFirst({ where: { guildId: ctx.guild.id, name, type } });
      if (existing) name = `${name}-${Math.floor(Math.random() * 9000 + 1000)}`;
    }
    const maxPos = await prisma.channel.aggregate({ where: { guildId: ctx.guild.id, parentId, type: type === CHANNEL_TYPES.CATEGORY ? CHANNEL_TYPES.CATEGORY : undefined }, _max: { position: true } });
    const created = await prisma.channel.create({
      data: {
        id: generateSnowflake(),
        guildId: ctx.guild.id,
        type,
        name,
        topic: b.topic !== undefined ? (b.topic ? String(b.topic).slice(0, 1024) : null) : null,
        position: (maxPos._max.position ?? -1) + 1,
        parentId,
        nsfw: Boolean(b.nsfw),
        rateLimitPerUser: Math.min(21600, Math.max(0, Number(b.rateLimitPerUser) || 0)),
        userLimit: type === CHANNEL_TYPES.VOICE || type === CHANNEL_TYPES.STAGE ? Math.min(99, Math.max(0, Number(b.userLimit) || 0)) : null,
        bitrate: type === CHANNEL_TYPES.VOICE || type === CHANNEL_TYPES.STAGE ? Math.min(384000, Math.max(8000, Number(b.bitrate) || 64000)) : null,
        locked: Boolean(b.locked),
        flags: type === CHANNEL_TYPES.RULES || type === CHANNEL_TYPES.TEXT ? (b.requireTag ? 1 : 0) : 0,
        overwrites: { create: [{ id: generateSnowflake(), targetType: 'ROLE', targetId: ctx.everyoneRoleId, allow: BigInt(0), deny: BigInt(0) }] },
      },
      include: { overwrites: true },
    });
    const serialized = serializeChannel(created, { permissions: ctx.base.toString() });
    await writeAudit({ guildId: ctx.guild.id, actionType: AuditTypes.CHANNEL_CREATE, actorId: req.user!.id, targetId: created.id, changes: [{ key: 'name', newValue: created.name }, { key: 'type', newValue: type }] });
    if (type === CHANNEL_TYPES.TEXT && !ctx.guild.systemChannelId) {
      await prisma.guild.update({ where: { id: ctx.guild.id }, data: { systemChannelId: created.id } }).catch(() => null);
    }
    emitToGuild(ctx.guild.id, 'channel:create', { channel: serialized, guildId: ctx.guild.id });
    await makeSocketsJoinChannel(created.id);
    res.status(201).json({ channel: serialized });
  }),
);
