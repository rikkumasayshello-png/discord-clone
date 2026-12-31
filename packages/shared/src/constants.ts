export const CHANNEL_TYPES = {
  TEXT: 0,
  DM: 1,
  VOICE: 2,
  GROUP_DM: 3,
  CATEGORY: 4,
  ANNOUNCEMENT: 5,
  THREAD: 10,
  PUBLIC_THREAD: 11,
  PRIVATE_THREAD: 12,
  STAGE: 13,
  DIRECTORY: 14,
  FORUM: 15,
  RULES: 16,
} as const;
export type ChannelType = (typeof CHANNEL_TYPES)[keyof typeof CHANNEL_TYPES];

export const CHANNEL_TYPE_NAMES: Record<number, string> = {
  0: 'Text',
  1: 'DM',
  2: 'Voice',
  3: 'Group DM',
  4: 'Category',
  5: 'Announcement',
  10: 'Thread',
  11: 'Public Thread',
  12: 'Private Thread',
  13: 'Stage',
  14: 'Directory',
  15: 'Forum',
  16: 'Rules',
};

export const MESSAGE_TYPES = {
  DEFAULT: 0,
  REPLY: 1,
  CHANNEL_PINNED_MESSAGE: 2,
  USER_JOIN: 3,
  SERVER_BOOST: 4,
  CHANNEL_FOLLOW_ADD: 5,
  THREAD_CREATED: 6,
  RECIPIENT_ADD: 7,
  RECIPIENT_REMOVE: 8,
  CALL: 9,
} as const;

export const MESSAGE_FLAGS = {
  CROSSPOSTED: 1 << 0,
  SUPPRESS_EMBEDS: 1 << 2,
  SUPPRESS_NOTIFICATIONS: 1 << 12,
  EPHEMERAL: 1 << 6,
  HAS_THREAD: 1 << 5,
} as const;

export const STATUSES = ['online', 'idle', 'dnd', 'invisible', 'offline'] as const;
export type PresenceStatus = (typeof STATUSES)[number];

export const DEFAULT_AVATAR_COLORS = ['#5865f2', '#3ba55c', '#faa61a', '#ed4245', '#eb459e', '#57f287'] as const;

export const MAX_PINS = 50;
export const MAX_GROUP_DM_RECIPIENTS = 10;
export const MAX_MESSAGE_LENGTH = 2000;
export const MAX_MESSAGE_LENGTH_NITRO = 4000;
export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024; // Nitro-style raised limit, free tier
export const MAX_UPLOAD_BYTES_NITRO = 500 * 1024 * 1024;
export const MAX_ATTACHMENTS = 10;
export const MESSAGE_GROUP_WINDOW_MS = 7 * 60 * 1000;
export const MAX_AVATAR_BYTES = 10 * 1024 * 1024;
export const MAX_EMOJI_SLOTS = 250;
export const MAX_STICKER_SLOTS = 60;
export const MAX_SOUNDBOARD_SLOTS = 48;

export const INVITE_REGEX = /(?:discord\.gg\/|discord\.com\/invite\/|discord-clone\.gg\/)([a-zA-Z0-9-]{2,32})/;
export const VANITY_REGEX = /^[a-zA-Z0-9-]{2,32}$/;
export const USERNAME_REGEX = /^[a-z0-9_.]{2,32}$/;

export const EPOCH = 1420070400000; // Discord epoch (2015-01-01)

export const SLOWMODE_MAX = 21600; // 6 hours
export const TIMEOUT_MAX_MS = 28 * 24 * 60 * 60 * 1000;

export const LOCALES = [
  { code: 'en-US', name: 'English, US', flag: '🇺🇸' },
  { code: 'en-GB', name: 'English, UK', flag: '🇬🇧' },
  { code: 'es-ES', name: 'Español', flag: '🇪🇸' },
  { code: 'fr', name: 'Français', flag: '🇫🇷' },
  { code: 'de', name: 'Deutsch', flag: '🇩🇪' },
  { code: 'pt-BR', name: 'Português do Brasil', flag: '🇧🇷' },
  { code: 'it', name: 'Italiano', flag: '🇮🇹' },
  { code: 'ja', name: '日本語', flag: '🇯🇵' },
  { code: 'ko', name: '한국어', flag: '🇰🇷' },
  { code: 'zh-CN', name: '中文(简体)', flag: '🇨🇳' },
  { code: 'ru', name: 'Русский', flag: '🇷🇺' },
  { code: 'ar', name: 'العربية', flag: '🇸🇦' },
  { code: 'tr', name: 'Türkçe', flag: '🇹🇷' },
  { code: 'hi', name: 'हिन्दी', flag: '🇮🇳' },
  { code: 'pl', name: 'Polski', flag: '🇵🇱' },
] as const;

export const RTL_LOCALES = ['ar', 'he', 'fa', 'ur'];

export const NITRO_FEATURES = [
  'Bigger uploads (500 MB per file)',
  'Custom emoji on every server',
  'Animated avatars and banners',
  'Global emoji and stickers',
  'Custom soundboard sounds',
  '4,000 character messages',
];

/** Built-in slash commands like Discord's. */
export const BUILTIN_COMMANDS = [
  { name: 'gif', description: 'Share a GIF', args: 'search' },
  { name: 'shrug', description: 'Adds ¯\\_(ツ)_/¯ to your message' },
  { name: 'spoiler', description: 'Marks your message as a spoiler' },
  { name: 'tts', description: 'Send a text-to-speech message' },
  { name: 'me', description: 'Display an action' },
  { name: 'tableflip', description: '(╯°□°）╯︵ ┻━┻' },
  { name: 'unflip', description: '┬─┬ノ( º _ ºノ)' },
  { name: 'nick', description: 'Change your nickname on this server', args: 'nickname' },
  { name: 'remind', description: 'Set a reminder for yourself', args: 'time message' },
  { name: 'shrug', description: 'Adds shrug to your message' },
] as const;

export const DEFAULT_NOTIFICATION_SOUNDS = ['message', 'mention', 'call-ringing', 'join', 'leave', 'mute', 'unmute', 'deafen', 'undeafen', 'user-join', 'user-leave', 'stream-started', 'stream-ended'] as const;
