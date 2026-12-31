import type { Server as HttpServer } from 'node:http';
import { Server, type Socket } from 'socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import { CHANNEL_TYPES, Permissions, hasPermission, type VoiceState } from '@discord-clone/shared';
import { parse as parseCookie } from 'cookie';
import { prisma } from './db';
import { ACCESS_COOKIE, verifyAccessToken } from './auth';
import { presence } from './presence';
import { env } from './env';
import { getRedis, getRedisSub } from './redis';
import { getChannelAccess, getMemberContext } from './permissions';

let io: Server | null = null;

interface SocketUser {
  id: string;
  username: string;
}

const voiceStates = new Map<string, Map<string, VoiceState>>(); // channelId -> userId -> state
const typingTimers = new Map<string, NodeJS.Timeout>();

export function getIO() {
  return io;
}

export function emitToUser(userId: string, event: string, payload: unknown) {
  io?.to(`user:${userId}`).emit(event, payload);
}
export function emitToUsers(userIds: string[], event: string, payload: unknown) {
  if (!io || !userIds.length) return;
  io.to(userIds.map((id) => `user:${id}`)).emit(event, payload);
}
export function emitToChannel(channelId: string, event: string, payload: unknown, exceptUserId?: string) {
  if (!io) return;
  if (exceptUserId) io.to(`channel:${channelId}`).except(`user:${exceptUserId}`).emit(event, payload);
  else io.to(`channel:${channelId}`).emit(event, payload);
}
export function emitToGuild(guildId: string, event: string, payload: unknown) {
  io?.to(`guild:${guildId}`).emit(event, payload);
}

export async function onlineSocketsForGuild(guildId: string) {
  return io ? io.in(`guild:${guildId}`).fetchSockets() : [];
}

export async function getUserGuildIds(userId: string) {
  const memberships = await prisma.guildMember.findMany({ where: { userId }, select: { guildId: true } });
  return memberships.map((m) => m.guildId);
}

export async function getUserFriendIds(userId: string) {
  const rels = await prisma.relationship.findMany({ where: { type: 1, OR: [{ fromId: userId }, { toId: userId }] } });
  return rels.map((r) => (r.fromId === userId ? r.toId : r.fromId));
}

/** Broadcast a user's presence to everyone who can see it (own sessions, shared guilds, friends, DM partners). */
export async function broadcastPresence(userId: string) {
  if (!io) return;
  const p = presence.get(userId);
  const guildIds = await getUserGuildIds(userId);
  const friendIds = await getUserFriendIds(userId);
  const recipients = new Set<string>([userId, ...friendIds]);
  const dmRecipients = await prisma.channelRecipient.findMany({
    where: { userId, channel: { type: { in: [CHANNEL_TYPES.DM, CHANNEL_TYPES.GROUP_DM] } } },
    include: { channel: { include: { recipients: true } } },
  });
  for (const r of dmRecipients) for (const rec of r.channel.recipients) recipients.add(rec.userId);
  const rooms = [...guildIds.map((g) => `guild:${g}`), ...[...recipients].map((id) => `user:${id}`)];
  io.to(rooms).emit('presence:update', { userId, presence: p });
}

export async function makeSocketsJoinChannel(channelId: string) {
  if (!io) return;
  const channel = await prisma.channel.findUnique({ where: { id: channelId }, include: { overwrites: true, guild: { include: { roles: true } } } });
  if (!channel) return;
  if (!channel.guildId) {
    const recs = await prisma.channelRecipient.findMany({ where: { channelId } });
    if (channel.ownerId) io.in(`user:${channel.ownerId}`).socketsJoin(`channel:${channelId}`);
    for (const r of recs) io.in(`user:${r.userId}`).socketsJoin(`channel:${channelId}`);
    return;
  }
  const members = await prisma.guildMember.findMany({ where: { guildId: channel.guildId }, include: { roles: true } });
  const guild = channel.guild!;
  const everyone = guild.roles.find((r) => r.position === 0 || r.id === guild.id);
  const everyoneRoleId = everyone?.id || guild.id;
  for (const m of members) {
    const ctx = await getMemberContext(channel.guildId, m.userId);
    if (!ctx) continue;
    const access = await getChannelAccess(channelId, m.userId);
    if (access && (access.permissions & Permissions.VIEW_CHANNEL) !== 0n) {
      io.in(`user:${m.userId}`).socketsJoin(`channel:${channelId}`);
    }
    void everyoneRoleId;
  }
}

export async function makeSocketsLeaveChannel(channelId: string) {
  io?.in(`channel:${channelId}`).socketsLeave(`channel:${channelId}`);
}

/** Broadcast updated channel list to everyone affected (simplest: guild room). */
export function broadcastGuildChannelsDirty(guildId: string) {
  emitToGuild(guildId, 'guild:channels_dirty', { guildId });
}

// ---------- Voice state ----------

export function getVoiceStates(channelId: string): VoiceState[] {
  return [...(voiceStates.get(channelId)?.values() || [])];
}

export function getGuildVoiceStates(guildId: string): Record<string, VoiceState[]> {
  const out: Record<string, VoiceState[]> = {};
  for (const [channelId, users] of voiceStates) {
    const first = users.values().next().value as VoiceState | undefined;
    if (first && first.guildId === guildId) out[channelId] = [...users.values()];
  }
  return out;
}

export function getUserVoiceState(userId: string): VoiceState | null {
  for (const users of voiceStates.values()) if (users.has(userId)) return users.get(userId)!;
  return null;
}

function broadcastVoice(channelId: string) {
  const states = getVoiceStates(channelId);
  const first = states[0];
  const payload = { channelId, guildId: first?.guildId ?? null, states };
  if (first?.guildId) {
    io?.to(`guild:${first.guildId}`).emit('voice:state:update', payload);
    io?.to(`channel:${channelId}`).emit('voice:state:update', payload);
  } else {
    io?.to(`channel:${channelId}`).emit('voice:state:update', payload);
  }
}

export function leaveVoice(userId: string): VoiceState | null {
  const existing = getUserVoiceState(userId);
  if (!existing || !existing.channelId) return null;
  const chId = existing.channelId;
  const ch = voiceStates.get(chId);
  ch?.delete(userId);
  if (ch && ch.size === 0) voiceStates.delete(chId);
  broadcastVoice(chId);
  const remaining = getVoiceStates(chId);
  io?.to(`channel:${chId}`).emit('voice:leave', { channelId: chId, userId, remaining });
  return existing;
}

export function kickFromVoice(targetUserId: string) {
  const st = leaveVoice(targetUserId);
  if (st) emitToUser(targetUserId, 'voice:disconnected', { channelId: st.channelId, reason: 'disconnected' });
  return st;
}

export function moveVoiceMember(targetUserId: string, channelId: string): VoiceState | null {
  const old = getUserVoiceState(targetUserId);
  if (!old || !old.channelId) return null;
  const oldChannelId = old.channelId;
  const map = voiceStates.get(oldChannelId);
  map?.delete(targetUserId);
  broadcastVoice(oldChannelId);
  const moved: VoiceState = { ...old, channelId, joinedAt: new Date().toISOString(), suppress: false };
  let target = voiceStates.get(channelId);
  if (!target) {
    target = new Map();
    voiceStates.set(channelId, target);
  }
  target.set(targetUserId, moved);
  broadcastVoice(channelId);
  io?.to(`channel:${oldChannelId}`).emit('voice:leave', { channelId: oldChannelId, userId: targetUserId, remaining: getVoiceStates(oldChannelId) });
  emitToUser(targetUserId, 'voice:moved', { channelId, from: oldChannelId });
  return moved;
}

function joinVoiceState(channelId: string, guildId: string | null, socket: Socket, user: SocketUser, data: { selfMute?: boolean; selfDeaf?: boolean }): VoiceState {
  const existing = getUserVoiceState(user.id);
  const existingChannelId = existing?.channelId ?? null;
  if (existing && existingChannelId && existingChannelId !== channelId) {
    const oldMap = voiceStates.get(existingChannelId);
    oldMap?.delete(user.id);
    if (oldMap && oldMap.size === 0) voiceStates.delete(existingChannelId);
    broadcastVoice(existingChannelId);
    io?.to(`channel:${existingChannelId}`).emit('voice:leave', { channelId: existingChannelId, userId: user.id, remaining: getVoiceStates(existingChannelId) });
  }
  let map = voiceStates.get(channelId);
  if (!map) {
    map = new Map();
    voiceStates.set(channelId, map);
  }
  const state: VoiceState = {
    userId: user.id,
    channelId,
    guildId,
    sessionId: socket.id,
    selfMute: Boolean(data.selfMute),
    selfDeaf: Boolean(data.selfDeaf),
    selfVideo: false,
    selfStream: false,
    serverMute: existing && existingChannelId === channelId ? existing.serverMute : false,
    serverDeaf: existing && existingChannelId === channelId ? existing.serverDeaf : false,
    suppress: false,
    requestToSpeak: false,
    joinedAt: new Date().toISOString(),
  };
  map.set(user.id, state);
  socket.join(`voice:${channelId}`);
  broadcastVoice(channelId);
  return state;
}

// ---------- Socket gateway ----------

export async function initRealtime(httpServer: HttpServer) {
  io = new Server(httpServer, {
    cors: { origin: true, credentials: true },
    maxHttpBufferSize: 5e6,
    transports: ['websocket', 'polling'],
  });
  const pub = getRedis();
  const sub = getRedisSub();
  if (pub && sub) {
    io.adapter(createAdapter(pub, sub));
    console.log('[socket.io] using Redis adapter');
  }

  io.use(async (socket, next) => {
    try {
      const cookieHeader = socket.handshake.headers.cookie || '';
      const cookies = parseCookie(cookieHeader);
      let token = cookies[ACCESS_COOKIE];
      if (!token && socket.handshake.auth?.token) token = String(socket.handshake.auth.token);
      const payload = token ? verifyAccessToken(token) : null;
      if (!payload) return next(new Error('unauthorized'));
      const session = await prisma.session.findUnique({ where: { id: payload.sid }, include: { user: true } });
      if (!session || session.revokedAt || session.expiresAt < new Date()) return next(new Error('unauthorized'));
      socket.data.user = { id: session.userId, username: session.user.username } satisfies SocketUser;
      socket.data.sessionId = session.id;
      next();
    } catch (err) {
      next(new Error('unauthorized'));
    }
  });

  io.on('connection', async (socket) => {
    const user = socket.data.user as SocketUser;
    socket.join(`user:${user.id}`);

    // Join guild, channel and DM rooms
    const memberships = await prisma.guildMember.findMany({ where: { userId: user.id }, select: { guildId: true } });
    for (const m of memberships) socket.join(`guild:${m.guildId}`);
    const dmChannels = await prisma.channel.findMany({
      where: {
        type: { in: [CHANNEL_TYPES.DM, CHANNEL_TYPES.GROUP_DM] },
        OR: [{ recipients: { some: { userId: user.id } } }, { ownerId: user.id }],
      },
      select: { id: true },
    });
    for (const c of dmChannels) socket.join(`channel:${c.id}`);
    for (const m of memberships) {
      const guild = await prisma.guild.findUnique({ where: { id: m.guildId }, include: { channels: true } });
      if (!guild) continue;
      for (const ch of guild.channels) {
        if (ch.type === CHANNEL_TYPES.CATEGORY) continue;
        const access = await getChannelAccess(ch.id, user.id);
        if (access && (access.permissions & Permissions.VIEW_CHANNEL) !== 0n) socket.join(`channel:${ch.id}`);
      }
    }
    const threadMemberships = await prisma.threadMember.findMany({ where: { userId: user.id }, select: { threadId: true } });
    for (const t of threadMemberships) socket.join(`channel:${t.threadId}`);

    presence.connect(user.id, socket.id);
    await broadcastPresence(user.id);
    emitToUser(user.id, 'voice:sync', { states: Object.fromEntries([...voiceStates.entries()]) });

    // Send the current presence snapshot for guilds and friends
    const friendIds = await getUserFriendIds(user.id);
    emitToUser(
      user.id,
      'presence:snapshot',
      friendIds.map((id) => ({ userId: id, presence: presence.get(id) })),
    );
    for (const m of memberships) {
      const members = await prisma.guildMember.findMany({ where: { guildId: m.guildId }, select: { userId: true } });
      emitToUser(
        user.id,
        'presence:snapshot',
        members.filter((mm) => presence.isOnline(mm.userId)).map((mm) => ({ userId: mm.userId, presence: presence.get(mm.userId) })),
      );
    }

    socket.on('presence:update', async (data: any, ack?: (res: any) => void) => {
      const allowed = ['online', 'idle', 'dnd', 'invisible'];
      const status = allowed.includes(data?.status) ? data.status : undefined;
      const customStatus = data?.customStatus === undefined ? undefined : data.customStatus && (data.customStatus.text || data.customStatus.emoji)
        ? { text: data.customStatus.text || null, emoji: data.customStatus.emoji || null, expiresAt: data.customStatus.expiresAt || null }
        : null;
      const activities = Array.isArray(data?.activities) ? data.activities.slice(0, 3) : undefined;
      presence.set(user.id, { status, customStatus, activities });
      await broadcastPresence(user.id);
      ack?.({ ok: true, presence: presence.get(user.id) });
    });

    socket.on('typing:start', async (data: { channelId?: string }) => {
      if (!data?.channelId) return;
      const access = await getChannelAccess(data.channelId, user.id);
      if (!access || (access.permissions & Permissions.SEND_MESSAGES) === 0n) return;
      const key = `${data.channelId}:${user.id}`;
      if (typingTimers.has(key)) return;
      typingTimers.set(
        key,
        setTimeout(() => typingTimers.delete(key), 8000),
      );
      emitToChannel(data.channelId, 'typing:start', { channelId: data.channelId, userId: user.id, username: user.username }, user.id);
    });

    socket.on('read:ack', async (data: { channelId?: string; messageId?: string }) => {
      if (!data?.channelId) return;
      try {
        await prisma.readState.upsert({
          where: { userId_channelId: { userId: user.id, channelId: data.channelId } },
          create: { id: `${Date.now()}${Math.floor(Math.random() * 1000)}`, userId: user.id, channelId: data.channelId, lastMessageId: data.messageId ?? null, mentionCount: 0 },
          update: { lastMessageId: data.messageId ?? null, mentionCount: 0 },
        });
        emitToUser(user.id, 'read_state:update', { channelId: data.channelId, lastMessageId: data.messageId ?? null, mentionCount: 0 });
      } catch {
        /* ignore */
      }
    });

    socket.on('voice:join', async (data: { channelId?: string; selfMute?: boolean; selfDeaf?: boolean }, ack?: (res: any) => void) => {
      try {
        const channelId = data?.channelId;
        if (!channelId) return ack?.({ error: 'Invalid channel' });
        const access = await getChannelAccess(channelId, user.id);
        if (!access) return ack?.({ error: 'Unknown Channel' });
        const ch = access.channel;
        if (![CHANNEL_TYPES.VOICE, CHANNEL_TYPES.STAGE, CHANNEL_TYPES.DM, CHANNEL_TYPES.GROUP_DM].includes(ch.type as any)) {
          return ack?.({ error: 'Channel is not a voice channel' });
        }
        if (ch.guildId && !hasPermission(access.permissions, Permissions.CONNECT)) return ack?.({ error: 'Missing Permissions' });
        if (ch.userLimit && ch.userLimit > 0) {
          const cur = getVoiceStates(channelId);
          if (cur.length >= ch.userLimit && !cur.some((s) => s.userId === user.id)) return ack?.({ error: 'Channel is full' });
        }
        const prev = getUserVoiceState(user.id);
        if (prev && !hasPermission(access.permissions, Permissions.SPEAK) && ch.type === CHANNEL_TYPES.VOICE) {
          // still allow listen-only join
        }
        const state = joinVoiceState(channelId, ch.guildId ?? null, socket, user, data);
        if (ch.type === CHANNEL_TYPES.STAGE) {
          state.suppress = !hasPermission(access.permissions, Permissions.PRIORITY_SPEAKER) && ch.ownerId !== user.id;
          broadcastVoice(channelId);
        }
        ack?.({ ok: true, channelId, guildId: ch.guildId ?? null, states: getVoiceStates(channelId), type: ch.type, rtcRegion: ch.rtcRegion ?? null, livekit: livekitInfo() });
      } catch (err) {
        ack?.({ error: (err as Error).message });
      }
    });

    socket.on('voice:leave', (data: { channelId?: string }, ack?: (res: any) => void) => {
      leaveVoice(user.id);
      ack?.({ ok: true });
    });

    socket.on('voice:state', (data: any) => {
      const st = getUserVoiceState(user.id);
      if (!st) return;
      if (typeof data.selfMute === 'boolean') st.selfMute = data.selfMute;
      if (typeof data.selfDeaf === 'boolean') st.selfDeaf = data.selfDeaf;
      if (typeof data.selfVideo === 'boolean') st.selfVideo = data.selfVideo;
      if (typeof data.selfStream === 'boolean') st.selfStream = data.selfStream;
      if (typeof data.suppress === 'boolean') {
        // Only moderators or the member themselves leaving the audience can change suppress on stage.
        if (!data.suppress) st.suppress = false;
      }
      if (typeof data.requestToSpeak === 'boolean') st.requestToSpeak = data.requestToSpeak;
      if (st.channelId) broadcastVoice(st.channelId);
    });

    socket.on('voice:speaking', (data: { speaking?: boolean }) => {
      const st = getUserVoiceState(user.id);
      if (!st) return;
      io?.to(`channel:${st.channelId}`).emit('voice:speaking', { userId: user.id, channelId: st.channelId, speaking: Boolean(data?.speaking) });
    });

    socket.on('voice:signal', (data: { to?: string; channelId?: string; data?: unknown }) => {
      if (!data?.to) return;
      const sender = getUserVoiceState(user.id);
      if (!sender) return;
      io?.to(`user:${data.to}`).emit('voice:signal', { from: user.id, channelId: sender.channelId, data: data.data });
    });

    socket.on('disconnect', async () => {
      presence.disconnect(user.id, socket.id);
      await broadcastPresence(user.id);
      leaveVoice(user.id);
    });
  });

  // Periodic cleanup helper for stale Redis entries is not needed for in-memory.
  setInterval(() => {
    for (const [key, t] of typingTimers) if (!t) typingTimers.delete(key);
  }, 60_000).unref();

  return io;
}

export function livekitInfo() {
  if (!env.LIVEKIT_URL) return null;
  return { url: env.LIVEKIT_URL };
}

export { voiceStates, env as realtimeEnv };
