import { create } from 'zustand';
import type { Channel, Guild, Message, OwnUser, Presence, Relationship, VoiceState } from '@discord-clone/shared';
import { get, patch, errMessage } from '../lib/api';
import { CHANNEL_TYPES } from '@discord-clone/shared';

export interface ReadState {
  lastMessageId: string | null;
  mentionCount: number;
  muted?: boolean;
}

export interface ToastItem {
  id: number;
  message: string;
  kind: 'error' | 'info' | 'success';
}

export interface ModalState {
  type: string;
  data?: any;
}

export interface SelfVoice {
  channelId: string | null;
  guildId: string | null;
  selfMute: boolean;
  selfDeaf: boolean;
  serverMute?: boolean;
  serverDeaf?: boolean;
  suppress?: boolean;
  requestToSpeak?: boolean;
}

export interface StreamInfo {
  stream: MediaStream | null;
  camera: boolean;
  screen: boolean;
}

export const THREAD_TYPES: number[] = [CHANNEL_TYPES.THREAD, CHANNEL_TYPES.PUBLIC_THREAD, CHANNEL_TYPES.PRIVATE_THREAD];
export const VOICE_TYPES: number[] = [CHANNEL_TYPES.VOICE, CHANNEL_TYPES.STAGE];

let toastSeq = 1;

interface Store {
  ready: boolean;
  bootError: string | null;
  user: OwnUser | null;
  sessionId: string | null;

  guilds: Record<string, Guild>;
  guildOrder: string[];
  dms: Record<string, Channel>;
  dmOrder: string[];
  relationships: Relationship[];
  presence: Record<string, Presence>;
  readStates: Record<string, ReadState>;

  messages: Record<string, Message[]>;
  hasMore: Record<string, boolean>;
  channelLoaded: Record<string, boolean>;
  typing: Record<string, { userId: string; username: string; at: number }[]>;
  voiceStates: Record<string, VoiceState[]>;
  selfVoice: SelfVoice;
  streams: Record<string, StreamInfo>;

  activeGuildId: string | null;
  activeChannelId: string | null;
  view: 'guild' | 'friends' | 'dm';
  friendsTab: 'online' | 'all' | 'pending' | 'blocked' | 'add';

  replyTo: Message | null;
  editingId: string | null;
  threadChannelId: string | null;
  modal: ModalState | null;
  toasts: ToastItem[];
  memberListOpen: boolean;
  mobileNavOpen: boolean;
  mobileMembersOpen: boolean;
  lightboxUrl: string | null;
  jumpToMessageId: string | null;

  // actions
  setUser: (u: OwnUser | null) => void;
  patchUser: (u: OwnUser) => void;
  saveSettings: (partial: Record<string, any>) => Promise<void>;
  bootstrap: () => Promise<boolean>;
  logout: () => Promise<void>;
  addGuild: (g: Guild, select?: boolean) => void;
  removeGuild: (id: string) => void;
  setGuild: (g: Guild) => void;
  refetchGuild: (id: string) => Promise<void>;
  selectGuild: (id: string) => void;
  openFriends: (tab?: Store['friendsTab']) => void;
  setFriendsTab: (tab: Store['friendsTab']) => void;
  selectChannel: (channelId: string, opts?: { guildId?: string | null }) => void;
  addOrUpdateDM: (c: Channel) => void;
  removeDM: (id: string) => void;
  setReadState: (channelId: string, rs: Partial<ReadState>) => void;
  setMessages: (channelId: string, messages: Message[], hasMore: boolean) => void;
  prependMessages: (channelId: string, messages: Message[], hasMore: boolean) => void;
  upsertMessage: (msg: Message) => void;
  removeMessages: (channelId: string, ids: string[]) => void;
  setReactions: (channelId: string, messageId: string, reactions: Message['reactions']) => void;
  setPresence: (userId: string, p: Presence) => void;
  addTyping: (channelId: string, userId: string, username: string) => void;
  setVoiceStates: (channelId: string, states: VoiceState[]) => void;
  setAllVoiceStates: (map: Record<string, VoiceState[]>) => void;
  setSelfVoice: (v: Partial<SelfVoice>) => void;
  setStream: (userId: string, info: StreamInfo | null) => void;
  setReplyTo: (m: Message | null) => void;
  setEditingId: (id: string | null) => void;
  openThread: (channelId: string | null) => void;
  openModal: (type: string, data?: any) => void;
  closeModal: () => void;
  toast: (message: string, kind?: ToastItem['kind']) => void;
  dismissToast: (id: number) => void;
  toggleMemberList: () => void;
  setMobileNavOpen: (v: boolean) => void;
  setMobileMembersOpen: (v: boolean) => void;
  setLightbox: (url: string | null) => void;
  setJumpToMessage: (id: string | null) => void;
}

export function findChannelInGuild(guild: Guild | undefined, channelId: string | null): Channel | null {
  if (!guild || !channelId) return null;
  for (const c of guild.channels) {
    if (c.id === channelId) return c;
    for (const t of c.threads || []) if (t.id === channelId) return t;
  }
  return null;
}

export function isThreadChannel(ch: Channel | null | undefined): boolean {
  return Boolean(ch && THREAD_TYPES.includes(ch.type));
}

export function channelDisplayName(ch: Channel | null | undefined, userId: string | null, users?: Record<string, any>): string {
  if (!ch) return '';
  if (ch.type === CHANNEL_TYPES.DM) {
    const other = (ch.recipients || []).find((u) => u.id !== userId);
    return other ? other.globalName || other.username : 'Direct Message';
  }
  if (ch.type === CHANNEL_TYPES.GROUP_DM) {
    const names = (ch.recipients || []).map((u) => u.globalName || u.username);
    return names.length ? names.join(', ') : ch.name || 'Group DM';
  }
  void users;
  return ch.name || 'unknown';
}

export function applyTheme(user: OwnUser | null) {
  if (typeof document === 'undefined') return;
  const pref = user?.theme || 'dark';
  const prefersLight = typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: light)').matches;
  const light = pref === 'light' || (pref === 'sync' && prefersLight);
  const root = document.documentElement;
  root.classList.toggle('theme-light', light);
  root.classList.toggle('dark', !light);
  if (user?.reducedMotion) root.classList.add('reduce-motion');
  else root.classList.remove('reduce-motion');
  if (user?.fontScale) root.style.setProperty('--dc-font-scale', String(user.fontScale));
}

export const useStore = create<Store>((set, getState) => ({
  ready: false,
  bootError: null,
  user: null,
  sessionId: null,
  guilds: {},
  guildOrder: [],
  dms: {},
  dmOrder: [],
  relationships: [],
  presence: {},
  readStates: {},
  messages: {},
  hasMore: {},
  channelLoaded: {},
  typing: {},
  voiceStates: {},
  selfVoice: { channelId: null, guildId: null, selfMute: false, selfDeaf: false },
  streams: {},
  activeGuildId: null,
  activeChannelId: null,
  view: 'friends',
  friendsTab: 'online',
  replyTo: null,
  editingId: null,
  threadChannelId: null,
  modal: null,
  toasts: [],
  memberListOpen: true,
  mobileNavOpen: false,
  mobileMembersOpen: false,
  lightboxUrl: null,
  jumpToMessageId: null,

  setUser: (u) => {
    applyTheme(u);
    set({ user: u });
  },
  patchUser: (u) => {
    applyTheme(u);
    set({ user: u });
  },
  saveSettings: async (partial) => {
    const u = getState().user;
    if (!u) return;
    // Optimistic local update
    const next = { ...u, ...partial } as OwnUser;
    applyTheme(next);
    set({ user: next });
    try {
      const res = await patch('/api/users/@me/settings', partial);
      if (res?.user) {
        applyTheme(res.user);
        set({ user: res.user });
      }
    } catch (e) {
      getState().toast(errMessage(e), 'error');
    }
  },

  bootstrap: async () => {
    try {
      const data = await get('/api/users/@me/bootstrap');
      applyTheme(data.user);
      const presence: Record<string, Presence> = {};
      const rels: Relationship[] = data.relationships || [];
      for (const r of rels) {
        if (r.presence) presence[r.id] = r.presence;
        else presence[r.id] = { status: 'offline', customStatus: null, activities: [] };
      }
      const readStates: Record<string, ReadState> = {};
      for (const rs of data.readStates || []) readStates[rs.channelId] = { lastMessageId: rs.lastMessageId, mentionCount: rs.mentionCount, muted: rs.muted };
      const dms: Record<string, Channel> = {};
      for (const d of data.dms || []) dms[d.id] = d;
      const guildIds: string[] = data.guildIds || [];
      set({
        user: data.user,
        sessionId: data.sessionId,
        relationships: rels,
        readStates,
        dms,
        dmOrder: (data.dms || []).map((d: Channel) => d.id),
        presence,
        guildOrder: guildIds,
        ready: false,
      });
      // Load guilds in parallel
      const results = await Promise.all(
        guildIds.map(async (id) => {
          try {
            const res = await get(`/api/guilds/${id}`);
            return res.guild as Guild;
          } catch {
            return null;
          }
        }),
      );
      const guilds: Record<string, Guild> = {};
      const order: string[] = [];
      for (const g of results) {
        if (g) {
          guilds[g.id] = g;
          order.push(g.id);
          for (const m of g.members || []) {
            if (m.presence && m.presence.status !== 'offline') presence[m.user.id] = m.presence;
          }
        }
      }
      set({ guilds, guildOrder: order, presence, ready: true, bootError: null });
      return true;
    } catch (e) {
      set({ bootError: errMessage(e), ready: false });
      return false;
    }
  },

  logout: async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
    } catch {
      /* ignore */
    }
    set({
      user: null,
      sessionId: null,
      guilds: {},
      guildOrder: [],
      dms: {},
      dmOrder: [],
      relationships: [],
      messages: {},
      channelLoaded: {},
      readStates: {},
      presence: {},
      activeGuildId: null,
      activeChannelId: null,
      view: 'friends',
      threadChannelId: null,
      modal: null,
      ready: false,
    });
  },

  addGuild: (g, select = true) =>
    set((s) => ({
      guilds: { ...s.guilds, [g.id]: g },
      guildOrder: s.guildOrder.includes(g.id) ? s.guildOrder : [...s.guildOrder, g.id],
      ...(select ? { activeGuildId: g.id, activeChannelId: null, view: 'guild' as const, threadChannelId: null } : {}),
    })),
  removeGuild: (id) =>
    set((s) => {
      const guilds = { ...s.guilds };
      delete guilds[id];
      const guildOrder = s.guildOrder.filter((g) => g !== id);
      const wasActive = s.activeGuildId === id;
      return {
        guilds,
        guildOrder,
        ...(wasActive ? { activeGuildId: null, activeChannelId: null, view: 'friends' as const, threadChannelId: null } : {}),
      };
    }),
  setGuild: (g) =>
    set((s) => ({
      guilds: { ...s.guilds, [g.id]: g },
      guildOrder: s.guildOrder.includes(g.id) ? s.guildOrder : [...s.guildOrder, g.id],
    })),
  refetchGuild: async (id) => {
    try {
      const res = await get(`/api/guilds/${id}`);
      if (res?.guild) getState().setGuild(res.guild);
    } catch {
      /* ignore */
    }
  },

  selectGuild: (id) =>
    set((s) => {
      const guild = s.guilds[id];
      let channelId = s.activeGuildId === id ? s.activeChannelId : null;
      if (!channelId && guild) {
        const prev = s.activeGuildId === id ? s.activeChannelId : null;
        void prev;
        // pick last remembered / first text channel
        const text = guild.channels.find((c) => c.type === CHANNEL_TYPES.TEXT && !c.locked) || guild.channels.find((c) => c.type === CHANNEL_TYPES.TEXT);
        channelId = text?.id ?? null;
      }
      return { activeGuildId: id, activeChannelId: channelId, view: 'guild' as const, threadChannelId: null, replyTo: null, editingId: null, mobileNavOpen: false };
    }),
  openFriends: (tab) => set((s) => ({ view: 'friends', activeGuildId: null, activeChannelId: null, threadChannelId: null, friendsTab: tab ?? s.friendsTab, mobileNavOpen: false })),
  setFriendsTab: (tab) => set({ friendsTab: tab, view: 'friends', activeGuildId: null, activeChannelId: null }),
  selectChannel: (channelId, opts) =>
    set((s) => {
      const isDM = Boolean(s.dms[channelId]);
      return {
        activeChannelId: channelId,
        activeGuildId: isDM ? null : opts?.guildId ?? s.activeGuildId,
        view: isDM ? ('dm' as const) : ('guild' as const),
        threadChannelId: null,
        replyTo: null,
        editingId: null,
        mobileNavOpen: false,
      };
    }),
  addOrUpdateDM: (c) =>
    set((s) => ({
      dms: { ...s.dms, [c.id]: c },
      dmOrder: s.dmOrder.includes(c.id) ? s.dmOrder : [c.id, ...s.dmOrder],
    })),
  removeDM: (id) =>
    set((s) => {
      const dms = { ...s.dms };
      delete dms[id];
      const wasActive = s.activeChannelId === id;
      return {
        dms,
        dmOrder: s.dmOrder.filter((d) => d !== id),
        ...(wasActive ? { activeChannelId: null, view: 'friends' as const } : {}),
      };
    }),
  setReadState: (channelId, rs) =>
    set((s) => ({
      readStates: { ...s.readStates, [channelId]: { ...(s.readStates[channelId] || { lastMessageId: null, mentionCount: 0 }), ...rs } },
    })),
  setMessages: (channelId, messages, hasMore) =>
    set((s) => ({
      messages: { ...s.messages, [channelId]: messages },
      hasMore: { ...s.hasMore, [channelId]: hasMore },
      channelLoaded: { ...s.channelLoaded, [channelId]: true },
    })),
  prependMessages: (channelId, older, hasMore) =>
    set((s) => {
      const cur = s.messages[channelId] || [];
      const seen = new Set(cur.map((m) => m.id));
      const merged = [...older.filter((m) => !seen.has(m.id)), ...cur];
      return { messages: { ...s.messages, [channelId]: merged }, hasMore: { ...s.hasMore, [channelId]: hasMore } };
    }),
  upsertMessage: (msg) =>
    set((s) => {
      const cur = s.messages[msg.channelId];
      if (!cur) {
        // Channel not loaded: keep minimal placeholder list so history load merges cleanly later
        return {};
      }
      const idx = cur.findIndex((m) => m.id === msg.id);
      let next: Message[];
      if (idx >= 0) {
        next = cur.slice();
        next[idx] = msg;
      } else {
        next = [...cur, msg];
        next.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
      }
      return {
        messages: { ...s.messages, [msg.channelId]: next },
        ...(idx < 0 ? { channelLoaded: { ...s.channelLoaded, [msg.channelId]: true } } : {}),
      };
    }),
  removeMessages: (channelId, ids) =>
    set((s) => {
      const cur = s.messages[channelId];
      if (!cur) return {};
      const setIds = new Set(ids);
      return { messages: { ...s.messages, [channelId]: cur.filter((m) => !setIds.has(m.id)) } };
    }),
  setReactions: (channelId, messageId, reactions) =>
    set((s) => {
      const cur = s.messages[channelId];
      if (!cur) return {};
      return {
        messages: { ...s.messages, [channelId]: cur.map((m) => (m.id === messageId ? { ...m, reactions } : m)) },
      };
    }),
  setPresence: (userId, p) => set((s) => ({ presence: { ...s.presence, [userId]: p } })),
  addTyping: (channelId, userId, username) =>
    set((s) => {
      const cur = (s.typing[channelId] || []).filter((t) => t.userId !== userId);
      cur.push({ userId, username, at: Date.now() });
      return { typing: { ...s.typing, [channelId]: cur } };
    }),
  setVoiceStates: (channelId, states) =>
    set((s) => {
      const next = { ...s.voiceStates };
      if (states.length) next[channelId] = states;
      else delete next[channelId];
      return { voiceStates: next };
    }),
  setAllVoiceStates: (map) => set({ voiceStates: map }),
  setSelfVoice: (v) => set((s) => ({ selfVoice: { ...s.selfVoice, ...v } })),
  setStream: (userId, info) =>
    set((s) => {
      const next = { ...s.streams };
      if (info) next[userId] = info;
      else delete next[userId];
      return { streams: next };
    }),
  setReplyTo: (m) => set({ replyTo: m, editingId: null }),
  setEditingId: (id) => set({ editingId: id, replyTo: null }),
  openThread: (channelId) => set({ threadChannelId: channelId }),
  openModal: (type, data) => set({ modal: { type, data }, mobileNavOpen: false }),
  closeModal: () => set({ modal: null }),
  toast: (message, kind = 'info') => {
    const id = toastSeq++;
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id, message, kind }] }));
    setTimeout(() => getState().dismissToast(id), 4500);
  },
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
  toggleMemberList: () => set((s) => ({ memberListOpen: !s.memberListOpen })),
  setMobileNavOpen: (v) => set({ mobileNavOpen: v }),
  setMobileMembersOpen: (v) => set({ mobileMembersOpen: v }),
  setLightbox: (url) => set({ lightboxUrl: url }),
  setJumpToMessage: (id) => set({ jumpToMessageId: id }),
}));

/** Unread state for a channel, derived from lastMessageId vs read state. */
export function isChannelUnread(ch: Channel, readStates: Record<string, ReadState>): boolean {
  if (!ch.lastMessageId) return false;
  const rs = readStates[ch.id];
  if (!rs?.lastMessageId) return true;
  return ch.lastMessageId > rs.lastMessageId;
}
