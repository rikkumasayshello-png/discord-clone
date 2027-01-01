// Shared API types used by both the API and the web client.

export interface UserPublic {
  id: string;
  username: string;
  discriminator: string;
  globalName: string | null;
  displayName: string | null;
  avatar: string | null;
  banner: string | null;
  accentColor: string | null;
  bio: string | null;
  pronouns: string | null;
  bot: boolean;
  system: boolean;
  badges: string[];
  nitro: boolean;
  /** Platform owner tier (PLATFORM_OWNER). Outranks server owners and roles. */
  platformOwner?: boolean;
  createdAt: string;
  /** Anonymous presence stub for privacy. */
  premiumType?: number;
}

export interface OwnUser extends UserPublic {
  platformOwner?: boolean;
  mustChangePassword?: boolean;
  email: string;
  verified: boolean;
  mfaEnabled: boolean;
  locale: string;
  theme: string;
  messageDisplay: string;
  fontScale: number;
  developerMode: boolean;
  reducedMotion: boolean;
  syncAcrossDevices: boolean;
  showMemberList: boolean;
  showAvatars: boolean;
  notificationSettings: Record<string, unknown>;
  connectedAccounts: { type: string; name: string; id: string }[];
  createdAt: string;
}

export interface GuildRole {
  id: string;
  name: string;
  color: string | null;
  hoist: boolean;
  mentionable: boolean;
  permissions: string;
  position: number;
  icon: string | null;
  unicodeEmoji: string | null;
  managed: boolean;
}

export interface Emoji {
  id: string;
  name: string;
  animated: boolean;
  url: string | null;
  guildId: string | null;
  available: boolean;
}

export interface Sticker {
  id: string;
  name: string;
  description: string | null;
  format: string;
  url: string | null;
  guildId: string | null;
}

export interface SoundboardSound {
  id: string;
  name: string;
  url: string | null;
  emoji: string | null;
  volume: number;
  guildId: string | null;
  available: boolean;
}

export interface PermissionOverwrite {
  id: string;
  channelId: string;
  targetType: 'ROLE' | 'MEMBER';
  targetId: string;
  allow: string;
  deny: string;
}

export interface Channel {
  id: string;
  type: number;
  guildId: string | null;
  name: string | null;
  topic: string | null;
  position: number;
  parentId: string | null;
  nsfw: boolean;
  rateLimitPerUser: number;
  bitrate: number | null;
  userLimit: number | null;
  rtcRegion: string | null;
  videoQualityMode: number | null;
  lastMessageId: string | null;
  defaultAutoArchiveDuration: number | null;
  flags: number;
  defaultThreadRateLimitPerUser: number | null;
  availableTags: { id: string; name: string; moderated: boolean; emoji: string | null }[] | null;
  defaultSortOrder: number | null;
  defaultForumLayout: number | null;
  locked: boolean;
  createdAt: string;
  overwrites: PermissionOverwrite[];
  recipients?: UserPublic[];
  ownerId?: string | null;
  icon?: string | null;
  /** Computed for the current user. */
  permissions?: string;
  /** Members currently in a voice/stage channel. */
  voiceStates?: VoiceState[];
  /** Active threads that belong to this channel. */
  threads?: Channel[];
}

export interface VoiceState {
  userId: string;
  channelId: string | null;
  guildId: string | null;
  sessionId: string;
  selfMute: boolean;
  selfDeaf: boolean;
  selfVideo: boolean;
  selfStream: boolean;
  serverMute: boolean;
  serverDeaf: boolean;
  suppress: boolean;
  requestToSpeak: boolean;
  joinedAt: string;
}

export interface Attachment {
  id: string;
  filename: string;
  contentType: string | null;
  size: number;
  url: string;
  width: number | null;
  height: number | null;
  spoiler: boolean;
  description: string | null;
}

export interface EmbedField {
  name: string;
  value: string;
  inline?: boolean;
}

export interface Embed {
  title?: string;
  description?: string;
  url?: string;
  type?: 'link' | 'image' | 'video' | 'gifv' | 'rich' | 'article' | 'youtube' | 'twitter' | 'spotify';
  siteName?: string;
  color?: string;
  thumbnail?: { url: string };
  image?: { url: string; width?: number; height?: number };
  video?: { url: string; width?: number; height?: number };
  author?: { name: string; url?: string; iconUrl?: string };
  fields?: EmbedField[];
  footer?: { text: string; iconUrl?: string };
  timestamp?: string;
  provider?: string;
}

export interface Reaction {
  emoji: { id: string | null; name: string; animated?: boolean };
  count: number;
  me: boolean;
  users?: string[];
}

export interface Message {
  id: string;
  channelId: string;
  guildId: string | null;
  author: UserPublic;
  member?: { nick: string | null; roles: string[]; joinedAt?: string };
  content: string;
  tts: boolean;
  mentionEveryone: boolean;
  mentions: string[];
  mentionRoles: string[];
  mentionChannels: string[];
  attachments: Attachment[];
  embeds: Embed[];
  reactions: Reaction[];
  pinned: boolean;
  type: number;
  flags: number;
  editedTimestamp: string | null;
  referencedMessage: Message | null;
  thread: Channel | null;
  interaction?: { name: string; user: UserPublic } | null;
  components?: unknown[];
  stickers?: Sticker[];
  poll?: Poll | null;
  createdAt: string;
  scheduledFor?: string | null;
}

export interface Poll {
  question: string;
  answers: { id: number; text: string; emoji?: string | null }[];
  expiresAt: string;
  allowMultiselect: boolean;
  votes: Record<string, number[]>; // userId -> answer ids
}

export interface Guild {
  id: string;
  name: string;
  icon: string | null;
  banner: string | null;
  splash: string | null;
  description: string | null;
  ownerId: string;
  /** True when the signed-in user is the platform-level owner (PLATFORM_OWNER tier). */
  platformOwner?: boolean;
  systemChannelId: string | null;
  rulesChannelId: string | null;
  afkChannelId: string | null;
  afkTimeout: number;
  verificationLevel: number;
  defaultMessageNotifications: number;
  explicitContentFilter: number;
  mfaLevel: number;
  premiumTier: number;
  preferredLocale: string;
  vanityUrlCode: string | null;
  discoverySplash: string | null;
  features: string[];
  welcomeScreen: { enabled: boolean; description: string | null; channels: { channelId: string; description: string; emoji: string | null }[] } | null;
  createdAt: string;
  channels: Channel[];
  roles: GuildRole[];
  emojis: Emoji[];
  stickers: Sticker[];
  memberCount: number;
  members?: GuildMember[];
  me?: GuildMember;
  owner?: boolean;
  permissions?: string;
  systemChannelFlags?: number;
  template?: string | null;
  categories?: Channel[];
}

export interface GuildMember {
  user: UserPublic;
  nick: string | null;
  avatar: string | null;
  banner: string | null;
  roles: string[];
  joinedAt: string;
  premiumSince: string | null;
  deaf: boolean;
  mute: boolean;
  pending: boolean;
  communicationDisabledUntil: string | null;
  presence?: Presence;
  permissions?: string;
}

export interface Presence {
  status: 'online' | 'idle' | 'dnd' | 'offline';
  customStatus: { text: string | null; emoji: string | null; expiresAt: string | null } | null;
  activities: Activity[];
}

export interface Activity {
  type: number; // 0 playing, 1 streaming, 2 listening (Spotify-style), 3 watching, 4 custom, 5 competing
  name: string;
  details?: string | null;
  state?: string | null;
  url?: string | null;
  assets?: { largeText?: string | null; smallText?: string | null; largeImage?: string | null; smallImage?: string | null } | null;
  timestamps?: { start?: number; end?: number } | null;
  syncId?: string | null;
}

export interface Relationship {
  id: string;
  type: 1 | 2 | 3 | 4; // 1 friend, 2 blocked, 3 incoming request, 4 outgoing request
  user: UserPublic;
  presence?: Presence;
}

export interface Invite {
  code: string;
  guild: { id: string; name: string; icon: string | null; description: string | null; memberCount: number; features: string[]; splash: string | null };
  channel: { id: string; name: string; type: number };
  inviter: UserPublic | null;
  approximateMemberCount?: number;
  approximatePresenceCount?: number;
  uses?: number;
  maxUses?: number | null;
  maxAge?: number | null;
  temporary?: boolean;
  createdAt?: string;
}

export interface AuditLogEntry {
  id: string;
  guildId: string;
  actionType: number;
  targetId: string | null;
  actorId: string | null;
  actor?: UserPublic | null;
  reason: string | null;
  changes: { key: string; oldValue?: unknown; newValue?: unknown }[];
  options?: Record<string, unknown> | null;
  createdAt: string;
}

export interface AutomodRule {
  id: string;
  guildId: string;
  name: string;
  eventType: number;
  triggerType: number;
  triggerMetadata: Record<string, unknown>;
  actions: { type: number; metadata?: Record<string, unknown> }[];
  enabled: boolean;
  exemptRoles: string[];
  exemptChannels: string[];
  creatorId: string | null;
  createdAt: string;
}

export interface Ban {
  user: UserPublic;
  reason: string | null;
  createdAt: string;
  moderator?: UserPublic | null;
}

export interface SessionInfo {
  id: string;
  current: boolean;
  device: string;
  os: string;
  browser: string;
  ip: string;
  location: string;
  createdAt: string;
  lastSeenAt: string;
}

export type SocketEventMap = Record<string, (...args: any[]) => void>;
