import { Router } from 'express';
import { AccessToken } from 'livekit-server-sdk';
import { CHANNEL_TYPES, Permissions, hasPermission } from '@discord-clone/shared';
import { prisma } from '../db';
import { requireAuth } from '../auth';
import { asyncHandler, apiError } from '../middleware';
import { env } from '../env';
import { getChannelAccess, getMemberContext } from '../permissions';
import { emitToGuild, emitToUser, getGuildVoiceStates, getVoiceStates, kickFromVoice, moveVoiceMember, voiceStates } from '../realtime';
import { AuditTypes, writeAudit } from '../audit';

const router = Router();
router.use(requireAuth);

// ---------- LiveKit SFU token ----------

router.get(
  '/token',
  asyncHandler(async (req, res) => {
    const channelId = String(req.query.channelId || '');
    const access = await getChannelAccess(channelId, req.user!.id);
    if (!access) return apiError(res, 404, 'Unknown Channel', 10003);
    if (!env.LIVEKIT_URL || !env.LIVEKIT_API_KEY || !env.LIVEKIT_API_SECRET) {
      return res.json({ livekit: null, mode: 'mesh' });
    }
    const at = new AccessToken(env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET, {
      identity: req.user!.id,
      name: req.user!.globalName || req.user!.username,
      ttl: '6h',
    });
    at.addGrant({ roomJoin: true, room: `channel-${channelId}`, canPublish: true, canSubscribe: true, canPublishData: true });
    const token = await at.toJwt();
    res.json({ livekit: { url: env.LIVEKIT_URL, token, room: `channel-${channelId}` }, mode: 'sfu' });
  }),
);

router.get('/status', (_req, res) => {
  res.json({ sfu: Boolean(env.LIVEKIT_URL && env.LIVEKIT_API_KEY), url: env.LIVEKIT_URL || null });
});

// ---------- Guild voice states & moderation ----------

async function requireVoiceMod(guildId: string, userId: string, perm: bigint) {
  const ctx = await getMemberContext(guildId, userId);
  if (!ctx) return { error: 'Unknown Guild', status: 404 } as const;
  if (!hasPermission(ctx.base, perm)) return { error: 'Missing Permissions', status: 403 } as const;
  return { error: null, status: 200, ctx } as const;
}

function broadcastGuildVoice(guildId: string) {
  emitToGuild(guildId, 'voice:guild:update', { guildId, states: getGuildVoiceStates(guildId) });
}

router.get(
  '/guilds/:guildId/states',
  asyncHandler(async (req, res) => {
    const access = await prisma.guildMember.findUnique({ where: { guildId_userId: { guildId: req.params.guildId, userId: req.user!.id } } });
    if (!access) return apiError(res, 404, 'Unknown Guild', 10004);
    res.json({ states: getGuildVoiceStates(req.params.guildId) });
  }),
);

router.post(
  '/guilds/:guildId/members/:userId/mute',
  asyncHandler(async (req, res) => {
    const mod = await requireVoiceMod(req.params.guildId, req.user!.id, Permissions.MUTE_MEMBERS);
    if (mod.error) return apiError(res, mod.status, mod.error);
    const muted = Boolean(req.body?.mute);
    for (const states of voiceStates.values()) {
      const st = states.get(req.params.userId);
      if (st && st.guildId === req.params.guildId) {
        st.serverMute = muted;
        emitToUser(req.params.userId, 'voice:state:update:self', { serverMute: muted });
      }
    }
    broadcastGuildVoice(req.params.guildId);
    await writeAudit({ guildId: req.params.guildId, actionType: AuditTypes.MEMBER_UPDATE, actorId: req.user!.id, targetId: req.params.userId, changes: [{ key: 'serverMute', newValue: muted }] });
    res.json({ ok: true });
  }),
);

router.post(
  '/guilds/:guildId/members/:userId/deafen',
  asyncHandler(async (req, res) => {
    const mod = await requireVoiceMod(req.params.guildId, req.user!.id, Permissions.DEAFEN_MEMBERS);
    if (mod.error) return apiError(res, mod.status, mod.error);
    const deaf = Boolean(req.body?.deafen);
    for (const states of voiceStates.values()) {
      const st = states.get(req.params.userId);
      if (st && st.guildId === req.params.guildId) {
        st.serverDeaf = deaf;
        if (deaf) st.serverMute = true;
        emitToUser(req.params.userId, 'voice:state:update:self', { serverDeaf: deaf, serverMute: deaf ? true : st.serverMute });
      }
    }
    broadcastGuildVoice(req.params.guildId);
    res.json({ ok: true });
  }),
);

router.post(
  '/guilds/:guildId/members/:userId/move',
  asyncHandler(async (req, res) => {
    const mod = await requireVoiceMod(req.params.guildId, req.user!.id, Permissions.MOVE_MEMBERS);
    if (mod.error) return apiError(res, mod.status, mod.error);
    const channelId = String(req.body?.channelId || '');
    const target = await prisma.channel.findFirst({ where: { id: channelId, guildId: req.params.guildId, type: { in: [CHANNEL_TYPES.VOICE, CHANNEL_TYPES.STAGE] } } });
    if (!target) return apiError(res, 400, 'Invalid channel', 50035);
    if (!moveVoiceMember(req.params.userId, channelId)) return apiError(res, 400, 'Member is not connected to voice.', 40032);
    broadcastGuildVoice(req.params.guildId);
    await writeAudit({ guildId: req.params.guildId, actionType: AuditTypes.MEMBER_MOVE, actorId: req.user!.id, targetId: req.params.userId, changes: [{ key: 'channelId', newValue: channelId }] });
    res.json({ ok: true });
  }),
);

router.post(
  '/guilds/:guildId/members/:userId/disconnect',
  asyncHandler(async (req, res) => {
    const mod = await requireVoiceMod(req.params.guildId, req.user!.id, Permissions.MOVE_MEMBERS);
    if (mod.error) return apiError(res, mod.status, mod.error);
    const st = kickFromVoice(req.params.userId);
    if (!st) return apiError(res, 400, 'Member is not connected to voice.', 40032);
    broadcastGuildVoice(req.params.guildId);
    await writeAudit({ guildId: req.params.guildId, actionType: AuditTypes.MEMBER_DISCONNECT, actorId: req.user!.id, targetId: req.params.userId });
    res.json({ ok: true });
  }),
);

// ---------- Stage moderation: invite speaker / move to audience ----------

router.post(
  '/channels/:channelId/stage/speakers/:userId',
  asyncHandler(async (req, res) => {
    const access = await getChannelAccess(req.params.channelId, req.user!.id);
    if (!access) return apiError(res, 404, 'Unknown Channel', 10003);
    const ch = access.channel;
    if (ch.type !== CHANNEL_TYPES.STAGE) return apiError(res, 400, 'Channel is not a stage', 50035);
    const suppress = Boolean(req.body?.suppress);
    const canMod = hasPermission(access.permissions, Permissions.MUTE_MEMBERS) || ch.ownerId === req.user!.id;
    if (ch.ownerId !== req.user!.id && !canMod) return apiError(res, 403, 'Missing Permissions', 50013);
    for (const states of voiceStates.values()) {
      const st = states.get(req.params.userId);
      if (st && st.channelId === ch.id) {
        st.suppress = suppress;
        st.requestToSpeak = false;
        emitToUser(req.params.userId, 'voice:state:update:self', { suppress });
      }
    }
    const states = getVoiceStates(ch.id);
    if (ch.guildId) emitToGuild(ch.guildId, 'voice:state:update', { channelId: ch.id, guildId: ch.guildId, states });
    res.json({ ok: true, states });
  }),
);

export default router;
