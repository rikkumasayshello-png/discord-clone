import { socket } from '../lib/socket';
import { voice } from '../lib/voice';
import { sounds, setSoundsMuted } from '../lib/sounds';
import { CHANNEL_TYPES, Permissions, hasPermission, type Channel, type Guild, type Message, type VoiceState } from '@nova/shared';
import { useStore, THREAD_TYPES, isThreadChannel } from './useStore';
import { api, errMessage } from '../lib/api';

let bound = false;

function updateGuildChannel(guildId: string | null | undefined, channelId: string, updater: (c: Channel) => Channel | null) {
  if (!guildId) return;
  const s = useStore.getState();
  const g = s.guilds[guildId];
  if (!g) return;
  let changed = false;
  const channels = g.channels.map((c) => {
    if (c.id === channelId) {
      const next = updater(c);
      if (next !== c) changed = true;
      return next ?? c;
    }
    if (c.threads?.some((t) => t.id === channelId)) {
      const threads = c.threads.map((t) => {
        if (t.id !== channelId) return t;
        const next = updater(t);
        if (next !== t) changed = true;
        return next ?? t;
      });
      return { ...c, threads };
    }
    return c;
  });
  if (changed) s.setGuild({ ...g, channels });
}

function addChannelToGuild(channel: Channel) {
  const s = useStore.getState();
  const guildId = channel.guildId;
  if (!guildId) return;
  const g = s.guilds[guildId];
  if (!g) return;
  if (THREAD_TYPES.includes(channel.type)) {
    const channels = g.channels.map((c) => {
      if (c.id !== channel.parentId) return c;
      const threads = c.threads || [];
      if (threads.some((t) => t.id === channel.id)) return c;
      return { ...c, threads: [...threads, channel] };
    });
    s.setGuild({ ...g, channels });
    return;
  }
  if (g.channels.some((c) => c.id === channel.id)) return;
  const channels = [...g.channels, channel];
  s.setGuild({ ...g, channels });
}

function removeChannelFromGuild(channelId: string, guildId?: string | null) {
  const s = useStore.getState();
  const gid = guildId ?? s.activeGuildId;
  if (gid && s.guilds[gid]) {
    const g = s.guilds[gid];
    const channels = g.channels
      .filter((c) => c.id !== channelId)
      .map((c) => (c.threads?.some((t) => t.id === channelId) ? { ...c, threads: c.threads.filter((t) => t.id !== channelId) } : c));
    s.setGuild({ ...g, channels });
  }
  if (s.activeChannelId === channelId) useStore.setState({ activeChannelId: null, threadChannelId: null });
  if (s.threadChannelId === channelId) useStore.setState({ threadChannelId: null });
}

function isActive(channelId: string) {
  const s = useStore.getState();
  return s.activeChannelId === channelId || s.threadChannelId === channelId;
}

function bumpLastMessage(channelId: string, messageId: string) {
  const s = useStore.getState();
  if (s.dms[channelId]) {
    s.addOrUpdateDM({ ...s.dms[channelId], lastMessageId: messageId });
    return;
  }
  for (const g of Object.values(s.guilds)) {
    let found = false;
    const channels = g.channels.map((c) => {
      if (c.id === channelId) {
        found = true;
        return { ...c, lastMessageId: messageId };
      }
      if (c.threads?.some((t) => t.id === channelId)) {
        found = true;
        return { ...c, threads: c.threads.map((t) => (t.id === channelId ? { ...t, lastMessageId: messageId } : t)) };
      }
      return c;
    });
    if (found) {
      s.setGuild({ ...g, channels });
      break;
    }
  }
}

function updateMember(guildId: string, userId: string, updater: (m: any) => any) {
  const s = useStore.getState();
  const g = s.guilds[guildId];
  if (!g?.members) return;
  let changed = false;
  const members = g.members.map((m) => {
    if (m.user.id !== userId) return m;
    changed = true;
    return updater(m);
  });
  if (changed) s.setGuild({ ...g, members });
}

export function bindSocket() {
  if (bound) return;
  bound = true;

  socket.on('message:create', ({ message }: { message: Message }) => {
    const s = useStore.getState();
    const active = isActive(message.channelId);
    s.upsertMessage(message);
    bumpLastMessage(message.channelId, message.id);
    const isMine = message.author.id === s.user?.id;
    if (!isMine) {
      const mentioned = Boolean(s.user && (message.mentions.includes(s.user.id) || message.mentionEveryone));
      if (!active || document.hidden) {
        if (mentioned) {
          sounds.mention();
          const rs = s.readStates[message.channelId];
          s.setReadState(message.channelId, { mentionCount: (rs?.mentionCount || 0) + 1 });
        } else if (!rsMuted(message.channelId)) {
          sounds.message();
        }
      } else if (mentioned && !rsMuted(message.channelId)) {
        sounds.mention();
      }
    }
    // Clear typing indicator from that author
    const cur = s.typing[message.channelId];
    if (cur?.some((t) => t.userId === message.author.id)) {
      useStore.setState({ typing: { ...s.typing, [message.channelId]: cur.filter((t) => t.userId !== message.author.id) } });
    }
  });

  socket.on('message:update', ({ message }: { message: Message }) => {
    useStore.getState().upsertMessage(message);
  });

  socket.on('message:delete', ({ channelId, messageId }: { channelId: string; messageId: string }) => {
    const s = useStore.getState();
    s.removeMessages(channelId, [messageId]);
    if (s.replyTo?.id === messageId) s.setReplyTo(null);
    if (s.editingId === messageId) s.setEditingId(null);
  });

  socket.on('message:delete:bulk', ({ channelId, ids }: { channelId: string; ids: string[] }) => {
    useStore.getState().removeMessages(channelId, ids);
  });

  socket.on('message:reaction:update', ({ channelId, messageId, reactions }: { channelId: string; messageId: string; reactions: Message['reactions'] }) => {
    useStore.getState().setReactions(channelId, messageId, reactions);
  });

  socket.on('channel:create', ({ channel, guildId }: { channel: Channel; guildId?: string | null }) => {
    const s = useStore.getState();
    if (channel.guildId || guildId) {
      addChannelToGuild({ ...channel, guildId: channel.guildId ?? guildId ?? null });
    } else {
      s.addOrUpdateDM(channel);
    }
  });

  socket.on('channel:update', ({ channel, guildId }: { channel: Channel; guildId?: string | null }) => {
    const s = useStore.getState();
    if (channel.guildId || guildId) {
      updateGuildChannel(channel.guildId ?? guildId, channel.id, () => channel);
    } else {
      s.addOrUpdateDM(channel);
    }
  });

  socket.on('channel:delete', ({ channelId, guildId }: { channelId: string; guildId?: string | null }) => {
    const s = useStore.getState();
    if (s.dms[channelId]) {
      s.removeDM(channelId);
    } else {
      removeChannelFromGuild(channelId, guildId);
    }
  });

  socket.on('guild:create', ({ guild }: { guild: Guild }) => {
    useStore.getState().addGuild(guild, true);
  });

  socket.on('guild:update', ({ guild }: { guild: Guild }) => {
    useStore.getState().setGuild(guild);
  });

  socket.on('guild:delete', ({ guildId }: { guildId: string }) => {
    const s = useStore.getState();
    if (s.selfVoice.guildId === guildId) voice.leave(true);
    s.removeGuild(guildId);
  });

  socket.on('guild:channels_dirty', ({ guildId }: { guildId: string }) => void useStore.getState().refetchGuild(guildId));
  socket.on('guild:roles_dirty', ({ guildId }: { guildId: string }) => void useStore.getState().refetchGuild(guildId));
  socket.on('guild:emojis_dirty', ({ guildId }: { guildId: string }) => void useStore.getState().refetchGuild(guildId));
  socket.on('guild:stickers_dirty', ({ guildId }: { guildId: string }) => void useStore.getState().refetchGuild(guildId));
  socket.on('guild:sounds_dirty', ({ guildId }: { guildId: string }) => void useStore.getState().refetchGuild(guildId));

  socket.on('guild:member:add', ({ guildId, member }: { guildId: string; member: any }) => {
    const s = useStore.getState();
    const g = s.guilds[guildId];
    if (!g) return;
    if (g.members?.some((m) => m.user.id === member.user.id)) return;
    s.setGuild({ ...g, members: [...(g.members || []), member], memberCount: (g.memberCount || 0) + 1 });
    if (member.presence) s.setPresence(member.user.id, member.presence);
  });

  socket.on('guild:member:update', (data: { guildId: string; userId: string; member?: any; user?: any; nick?: string | null }) => {
    if (data.member) {
      updateMember(data.guildId, data.userId, () => data.member);
    } else if (data.user) {
      updateMember(data.guildId, data.userId, (m) => ({
        ...m,
        user: { ...m.user, ...data.user },
        ...(data.nick !== undefined ? { nick: data.nick } : {}),
      }));
    }
  });

  socket.on('guild:member:remove', ({ guildId, userId }: { guildId: string; userId: string }) => {
    const s = useStore.getState();
    const g = s.guilds[guildId];
    if (!g?.members) return;
    const members = g.members.filter((m) => m.user.id !== userId);
    s.setGuild({ ...g, members, memberCount: Math.max(0, members.length) });
  });

  socket.on('presence:update', ({ userId, presence }: { userId: string; presence: any }) => {
    useStore.getState().setPresence(userId, presence);
  });

  socket.on('presence:snapshot', (items: { userId: string; presence: any }[]) => {
    if (!Array.isArray(items)) return;
    const s = useStore.getState();
    for (const it of items) if (it?.userId) s.setPresence(it.userId, it.presence || { status: 'offline', customStatus: null, activities: [] });
  });

  socket.on('typing:start', ({ channelId, userId, username }: { channelId: string; userId: string; username: string }) => {
    if (userId === useStore.getState().user?.id) return;
    useStore.getState().addTyping(channelId, userId, username);
    window.setTimeout(() => {
      const s = useStore.getState();
      const cur = s.typing[channelId];
      if (cur?.some((t) => t.userId === userId)) {
        useStore.setState({ typing: { ...s.typing, [channelId]: cur.filter((t) => t.userId !== userId) } });
      }
    }, 8000);
  });

  socket.on('read_state:update', (data: { channelId: string; lastMessageId: string | null; mentionCount: number }) => {
    useStore.getState().setReadState(data.channelId, { lastMessageId: data.lastMessageId, mentionCount: data.mentionCount });
  });

  socket.on('notification:mention', (data: { channelId: string; messageId: string; guildId?: string | null }) => {
    const s = useStore.getState();
    if (isActive(data.channelId) && !document.hidden) return;
    const rs = s.readStates[data.channelId];
    s.setReadState(data.channelId, { mentionCount: (rs?.mentionCount || 0) + 1 });
  });

  // ---------- Voice ----------
  socket.on('voice:sync', ({ states }: { states: Record<string, VoiceState[]> }) => {
    const clean: Record<string, VoiceState[]> = {};
    for (const [cid, list] of Object.entries(states || {})) if (list?.length) clean[cid] = list;
    useStore.getState().setAllVoiceStates(clean);
  });

  socket.on('voice:state:update', (data: { channelId: string; guildId?: string | null; states: VoiceState[] }) => {
    useStore.getState().setVoiceStates(data.channelId, data.states || []);
  });

  socket.on('voice:leave', (data: { channelId: string; userId: string; remaining: VoiceState[] }) => {
    useStore.getState().setVoiceStates(data.channelId, data.remaining || []);
  });

  socket.on('voice:guild:update', ({ states }: { guildId: string; states: Record<string, VoiceState[]> }) => {
    const s = useStore.getState();
    const next = { ...s.voiceStates };
    // Clear old states for this guild's channels, then apply new ones
    const g = s.guilds[Object.keys(s.guilds).find((id) => s.guilds[id].channels.some((c) => s.voiceStates[c.id])) || ''];
    const known = new Set<string>();
    for (const guild of Object.values(s.guilds)) for (const c of guild.channels) if (s.voiceStates[c.id]?.some((v) => v.guildId === guild.id)) known.add(c.id);
    void g;
    for (const cid of known) if (!states[cid]) delete next[cid];
    for (const [cid, list] of Object.entries(states || {})) if (list?.length) next[cid] = list;
    s.setAllVoiceStates(next);
  });

  socket.on('call:ring', (data: { channelId: string; caller: any; channel: Channel }) => {
    const s = useStore.getState();
    s.addOrUpdateDM(data.channel);
    if (s.selfVoice.channelId === data.channelId) return;
    sounds.ringtone();
    window.setTimeout(() => sounds.ringtone(), 1500);
    s.openModal('incoming-call', data);
  });

  socket.on('system:broadcast', (data: { message: string; at: string }) => {
    if (data?.message) useStore.getState().toast(`📣 ${data.message}`, 'info');
  });
  socket.on('automod:alert', (data: { ruleName: string; content: string }) => {
    useStore.getState().toast(`AutoMod (${data.ruleName}): a message was blocked.`, 'info');
  });

  // ---------- Relationships ----------
  socket.on('relationship:update', (data: { relationship?: any; removed?: string }) => {
    const s = useStore.getState();
    if (data.removed) {
      useStore.setState({ relationships: s.relationships.filter((r) => r.id !== data.removed) });
      return;
    }
    if (data.relationship) {
      const rel = data.relationship;
      const rest = s.relationships.filter((r) => r.id !== rel.id);
      if (rel.presence) s.setPresence(rel.id, rel.presence);
      useStore.setState({ relationships: [rel, ...rest] });
    }
  });

  // ---------- Users ----------
  socket.on('user:update', (data: { user?: any; own?: any }) => {
    const s = useStore.getState();
    if (data.own && data.own.id === s.user?.id) {
      s.patchUser(data.own);
      setSoundsMuted(Boolean(data.own.notificationSettings?.soundsMuted));
    }
    if (data.user) {
      for (const g of Object.values(s.guilds)) {
        if (!g.members) continue;
        if (g.members.some((m) => m.user.id === data.user.id)) {
          s.setGuild({ ...g, members: g.members.map((m) => (m.user.id === data.user.id ? { ...m, user: { ...m.user, ...data.user } } : m)) });
        }
      }
      useStore.setState({
        relationships: s.relationships.map((r) => (r.id === data.user.id ? { ...r, user: { ...r.user, ...data.user } } : r)),
      });
    }
  });

  socket.on('disconnect', () => {
    // Voice will be dropped server-side on disconnect; reflect locally.
    if (voice.channelId) voice.leave(true);
  });
}

function rsMuted(channelId: string) {
  const s = useStore.getState();
  if (s.readStates[channelId]?.muted) return true;
  const g = s.activeGuildId ? s.guilds[s.activeGuildId] : null;
  const ch = g?.channels.find((c) => c.id === channelId);
  if (ch && hasPermission(BigInt(ch.permissions || '0'), Permissions.SEND_MESSAGES)) return false;
  return false;
}

/** Mark a channel as read up to the given message id (optimistic + socket ack). */
export function markChannelRead(channelId: string, messageId: string | null) {
  if (!messageId) return;
  const s = useStore.getState();
  const rs = s.readStates[channelId];
  if (rs && rs.lastMessageId && rs.lastMessageId >= messageId && (rs.mentionCount || 0) === 0) return;
  s.setReadState(channelId, { lastMessageId: messageId, mentionCount: 0 });
  if (socket.connected) socket.emit('read:ack', { channelId, messageId });
}

/** Send a message and return the created message (REST). */
export async function sendMessage(channelId: string, body: Record<string, any>): Promise<Message> {
  const msg = await api<Message>(`/api/channels/${channelId}/messages`, { method: 'POST', body });
  useStore.getState().upsertMessage(msg);
  bumpLastMessage(channelId, msg.id);
  return msg;
}

export async function toggleReaction(channelId: string, messageId: string, emoji: { id?: string | null; name: string }, isMine: boolean) {
  const token = emoji.id ? `${emoji.name}:${emoji.id}` : emoji.name;
  const path = `/api/channels/${channelId}/messages/${messageId}/reactions/${encodeURIComponent(token)}/@me`;
  try {
    if (isMine) await api(path, { method: 'DELETE' });
    else await api(path, { method: 'PUT' });
  } catch (e) {
    useStore.getState().toast(errMessage(e), 'error');
  }
}

export function loadOlderMessages(channelId: string) {
  const s = useStore.getState();
  const cur = s.messages[channelId];
  if (!cur || !cur.length || !s.hasMore[channelId]) return;
  const oldest = cur[0];
  api(`/api/channels/${channelId}/messages?limit=50&before=${oldest.id}`)
    .then((res) => {
      useStore.getState().prependMessages(channelId, res.messages || [], (res.messages || []).length >= 50);
    })
    .catch(() => null);
}

export function isTextChannel(ch: Channel | null | undefined) {
  if (!ch) return false;
  return [CHANNEL_TYPES.TEXT, CHANNEL_TYPES.ANNOUNCEMENT, CHANNEL_TYPES.RULES, CHANNEL_TYPES.FORUM, CHANNEL_TYPES.THREAD, CHANNEL_TYPES.PUBLIC_THREAD, CHANNEL_TYPES.PRIVATE_THREAD, CHANNEL_TYPES.DM, CHANNEL_TYPES.GROUP_DM].includes(ch.type as any);
}

export { isThreadChannel };
