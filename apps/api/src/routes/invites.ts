import { Router } from 'express';
import { CHANNEL_TYPES, MESSAGE_TYPES, generateSnowflake } from '@discord-clone/shared';
import { prisma } from '../db';
import { requireAuth, verifyAccessToken, ACCESS_COOKIE } from '../auth';
import { asyncHandler, apiError, rateLimit } from '../middleware';
import { getFullGuild, serializeInvite, serializeMessage, serializeMember } from '../serialize';
import { emitToChannel, emitToGuild, emitToUser, getIO, onlineSocketsForGuild } from '../realtime';
import { AuditTypes, writeAudit } from '../audit';
import { store } from '../redis';

const router = Router();

async function findInvite(code: string) {
  const invite = await prisma.invite.findUnique({
    where: { code },
    include: { guild: { include: { _count: { select: { members: true } } } }, channel: { include: { recipients: { include: { user: true } } } }, inviter: true },
  });
  if (!invite) {
    const guild = await prisma.guild.findUnique({ where: { vanityUrlCode: code }, include: { _count: { select: { members: true } }, channels: { where: { type: CHANNEL_TYPES.TEXT }, orderBy: { position: 'asc' }, take: 1 } } });
    if (!guild) return null;
    let inviter = null;
    if (guild.ownerId) inviter = await prisma.user.findUnique({ where: { id: guild.ownerId } });
    return {
      code,
      guildId: guild.id,
      channelId: guild.systemChannelId || guild.channels[0]?.id || null,
      inviterId: inviter?.id ?? null,
      uses: Number((await store().get(`vanity:uses:${guild.id}`)) || 0),
      maxUses: 0,
      maxAge: 0,
      temporary: false,
      createdAt: guild.createdAt,
      expiresAt: null,
      guild,
      channel: guild.channels[0] || null,
      inviter,
      vanity: true,
    } as any;
  }
  return invite;
}

router.get(
  '/:code',
  asyncHandler(async (req, res) => {
    const invite = await findInvite(req.params.code);
    if (!invite) return apiError(res, 404, 'Unknown Invite', 10006);
    if (invite.expiresAt && invite.expiresAt < new Date()) return apiError(res, 404, 'Invite is expired.', 10006);
    if (invite.maxUses && invite.uses >= invite.maxUses && invite.maxUses > 0) return apiError(res, 404, 'Invite is expired.', 10006);
    const payload = serializeInvite(invite);
    const online = (await onlineSocketsForGuild(invite.guildId)).length;
    payload.approximateMemberCount = invite.guild?._count?.members ?? 0;
    payload.approximatePresenceCount = online;
    res.json(payload);
  }),
);

router.post(
  '/:code',
  rateLimit('invite-accept', 30, 60),
  asyncHandler(async (req, res) => {
    const token = req.cookies?.[ACCESS_COOKIE];
    const payload = verifyAccessToken(token || '');
    if (!payload) return apiError(res, 401, '401: Unauthorized', 0);
    const user = await prisma.user.findUnique({ where: { id: payload.sub } });
    if (!user) return apiError(res, 401, '401: Unauthorized', 0);
    const invite = await findInvite(req.params.code);
    if (!invite) return apiError(res, 404, 'Unknown Invite', 10006);
    if (invite.expiresAt && invite.expiresAt < new Date()) return apiError(res, 404, 'Invite is expired.', 10006);
    if (invite.maxUses && invite.uses >= invite.maxUses && invite.maxUses > 0) return apiError(res, 404, 'Invite is expired.', 10006);
    const guildId = invite.guildId!;
    if (!guildId) return apiError(res, 404, 'Unknown Invite', 10006);

    if (invite.temporary) {
      // Temporary membership: remove after disconnect; we track that elsewhere.
      await store().sadd(`guild:${guildId}:temp_members`, user.id);
    }

    const existing = await prisma.guildMember.findUnique({ where: { guildId_userId: { guildId, userId: user.id } } });
    if (!existing) {
      const ban = await prisma.ban.findUnique({ where: { guildId_userId: { guildId, userId: user.id } } });
      if (ban) return apiError(res, 403, 'You are banned from this server.', 40004);
      await prisma.guildMember.create({ data: { id: generateSnowflake(), guildId, userId: user.id, deaf: invite.temporary, mute: invite.temporary } });
      if (!invite.vanity) {
        await prisma.invite.update({ where: { code: invite.code }, data: { uses: { increment: 1 } } }).catch(() => null);
      }
      const guild = await prisma.guild.findUnique({ where: { id: guildId } });
      const bot = await prisma.user.findFirst({ where: { system: true } });
      if (bot && guild?.systemChannelId) {
        const msg = await prisma.message.create({
          data: { id: generateSnowflake(), channelId: guild.systemChannelId, guildId, authorId: bot.id, type: MESSAGE_TYPES.USER_JOIN, content: `<@${user.id}> joined the party.`, mentions: [user.id] },
          include: { author: true, attachments: true, reactions: true, thread: true },
        });
        await prisma.channel.update({ where: { id: guild.systemChannelId }, data: { lastMessageId: msg.id } }).catch(() => null);
        emitToChannel(guild.systemChannelId, 'message:create', { message: serializeMessage(msg, user.id) });
      }
    }

    const full = await getFullGuild(guildId, user.id);
    if (!full) return apiError(res, 404, 'Unknown Guild', 10004);
    const io = getIO();
    if (io) {
      io.in(`user:${user.id}`).socketsJoin(`guild:${guildId}`);
      for (const ch of full.guild.channels) if (ch.type !== CHANNEL_TYPES.CATEGORY) io.in(`user:${user.id}`).socketsJoin(`channel:${ch.id}`);
    }
    const member = full.guild.members?.find((m) => m.user.id === user.id);
    if (member && !existing) {
      for (const s of await onlineSocketsForGuild(guildId)) {
        if (s.data.user?.id !== user.id) s.emit('guild:member:add', { guildId, member });
      }
    }
    emitToUser(user.id, 'guild:create', { guild: full.guild });
    res.json({ guild: full.guild, channel: full.guild.channels.find((c) => c.id === invite.channelId) || full.guild.channels.find((c) => c.type === CHANNEL_TYPES.TEXT) });
  }),
);

router.delete(
  '/:code',
  requireAuth,
  asyncHandler(async (req, res) => {
    const invite = await prisma.invite.findUnique({ where: { code: req.params.code } });
    if (!invite) return apiError(res, 404, 'Unknown Invite', 10006);
    const { getMemberContext } = await import('../permissions');
    const { hasPermission, Permissions } = await import('@discord-clone/shared');
    let allowed = invite.inviterId === req.user!.id;
    if (!allowed && invite.guildId) {
      const ctx = await getMemberContext(invite.guildId, req.user!.id);
      allowed = Boolean(ctx && hasPermission(ctx.base, Permissions.MANAGE_GUILD));
    }
    if (!allowed) return apiError(res, 403, 'Missing Permissions', 50013);
    await prisma.invite.delete({ where: { code: invite.code } }).catch(() => null);
    if (invite.guildId) {
      await writeAudit({ guildId: invite.guildId, actionType: AuditTypes.INVITE_DELETE, actorId: req.user!.id, targetId: invite.code });
      emitToGuild(invite.guildId, 'invite:delete', { code: invite.code });
    }
    res.json({ ok: true });
  }),
);

void serializeMember;

export default router;
