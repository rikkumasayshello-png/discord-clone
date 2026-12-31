/**
 * Discord's real permission bitfield. Bit positions match Discord's documented
 * values so the bitfield can be shared, exported and reasoned about 1:1.
 */
export const Permissions = {
  CREATE_INSTANT_INVITE: 1n << 0n,
  KICK_MEMBERS: 1n << 1n,
  BAN_MEMBERS: 1n << 2n,
  ADMINISTRATOR: 1n << 3n,
  MANAGE_CHANNELS: 1n << 4n,
  MANAGE_GUILD: 1n << 5n,
  ADD_REACTIONS: 1n << 6n,
  VIEW_AUDIT_LOG: 1n << 7n,
  PRIORITY_SPEAKER: 1n << 8n,
  STREAM: 1n << 9n,
  VIEW_CHANNEL: 1n << 10n,
  SEND_MESSAGES: 1n << 11n,
  SEND_TTS_MESSAGES: 1n << 12n,
  MANAGE_MESSAGES: 1n << 13n,
  EMBED_LINKS: 1n << 14n,
  ATTACH_FILES: 1n << 15n,
  READ_MESSAGE_HISTORY: 1n << 16n,
  MENTION_EVERYONE: 1n << 17n,
  USE_EXTERNAL_EMOJIS: 1n << 18n,
  VIEW_GUILD_INSIGHTS: 1n << 19n,
  CONNECT: 1n << 20n,
  SPEAK: 1n << 21n,
  MUTE_MEMBERS: 1n << 22n,
  DEAFEN_MEMBERS: 1n << 23n,
  MOVE_MEMBERS: 1n << 24n,
  USE_VAD: 1n << 25n,
  CHANGE_NICKNAME: 1n << 26n,
  MANAGE_NICKNAMES: 1n << 27n,
  MANAGE_ROLES: 1n << 28n,
  MANAGE_WEBHOOKS: 1n << 29n,
  MANAGE_GUILD_EXPRESSIONS: 1n << 30n,
  USE_APPLICATION_COMMANDS: 1n << 31n,
  REQUEST_TO_SPEAK: 1n << 32n,
  MANAGE_EVENTS: 1n << 33n,
  MANAGE_THREADS: 1n << 34n,
  CREATE_PUBLIC_THREADS: 1n << 35n,
  CREATE_PRIVATE_THREADS: 1n << 36n,
  USE_EXTERNAL_STICKERS: 1n << 37n,
  SEND_MESSAGES_IN_THREADS: 1n << 38n,
  USE_EMBEDDED_ACTIVITIES: 1n << 39n,
  MODERATE_MEMBERS: 1n << 40n,
  VIEW_CREATOR_MONETIZATION_ANALYTICS: 1n << 41n,
  USE_SOUNDBOARD: 1n << 42n,
  CREATE_GUILD_EXPRESSIONS: 1n << 43n,
  CREATE_EVENTS: 1n << 44n,
  USE_EXTERNAL_SOUNDS: 1n << 45n,
  SEND_VOICE_MESSAGES: 1n << 46n,
  SEND_POLLS: 1n << 47n,
  USE_EXTERNAL_APPS: 1n << 48n,
} as const;

export type PermissionName = keyof typeof Permissions;

export interface PermissionMeta {
  name: PermissionName;
  label: string;
  description: string;
  /** Grouping used by the role editor, like Discord's permission categories. */
  group: 'General Server' | 'Membership' | 'Text' | 'Voice' | 'Stage' | 'Advanced';
  /** Implied by ADMINISTRATOR. */
  admin?: boolean;
}

export const PERMISSION_LIST: PermissionMeta[] = [
  { name: 'VIEW_CHANNEL', label: 'View Channels', description: 'Allows members to view channels by default (excluding private channels).', group: 'General Server' },
  { name: 'MANAGE_CHANNELS', label: 'Manage Channels', description: 'Allows members to create, edit, or delete channels.', group: 'General Server' },
  { name: 'MANAGE_ROLES', label: 'Manage Roles', description: 'Allows members to create new roles and edit or delete roles lower than their highest role.', group: 'General Server' },
  { name: 'MANAGE_GUILD_EXPRESSIONS', label: 'Manage Expressions', description: 'Allows members to add or remove custom emoji, stickers and soundboard sounds.', group: 'General Server' },
  { name: 'VIEW_AUDIT_LOG', label: 'View Audit Log', description: 'Allows members to view a record of who did what and when.', group: 'General Server' },
  { name: 'VIEW_GUILD_INSIGHTS', label: 'View Server Insights', description: 'Allows members to view server insights.', group: 'General Server' },
  { name: 'MANAGE_WEBHOOKS', label: 'Manage Webhooks', description: 'Allows members to create, edit or delete webhooks.', group: 'General Server' },
  { name: 'MANAGE_GUILD', label: 'Manage Server', description: 'Allows members to change the server name, icon, or vanity URL.', group: 'General Server' },
  { name: 'MANAGE_EVENTS', label: 'Manage Events', description: 'Allows members to create, edit and cancel events.', group: 'General Server' },
  { name: 'CREATE_EVENTS', label: 'Create Events', description: 'Allows members to create events.', group: 'General Server' },
  { name: 'VIEW_CREATOR_MONETIZATION_ANALYTICS', label: 'View Creator Monetization Analytics', description: 'Allows members to view creator monetization analytics.', group: 'General Server' },

  { name: 'KICK_MEMBERS', label: 'Kick Members', description: 'Allows members to remove other members from the server.', group: 'Membership' },
  { name: 'BAN_MEMBERS', label: 'Ban Members', description: 'Allows members to permanently remove other members from the server.', group: 'Membership' },
  { name: 'MODERATE_MEMBERS', label: 'Timeout Members', description: 'Allows members to timeout other members.', group: 'Membership' },
  { name: 'CREATE_INSTANT_INVITE', label: 'Create Invite', description: 'Allows members to invite new people to this server.', group: 'Membership' },
  { name: 'CHANGE_NICKNAME', label: 'Change Nickname', description: 'Allows members to change their own nickname.', group: 'Membership' },
  { name: 'MANAGE_NICKNAMES', label: 'Manage Nicknames', description: 'Allows members to change the nicknames of other members.', group: 'Membership' },

  { name: 'SEND_MESSAGES', label: 'Send Messages', description: 'Allows members to send messages in text channels.', group: 'Text' },
  { name: 'EMBED_LINKS', label: 'Embed Links', description: 'Allows links posted by members to be shown with a preview.', group: 'Text' },
  { name: 'ATTACH_FILES', label: 'Attach Files', description: 'Allows members to upload files.', group: 'Text' },
  { name: 'ADD_REACTIONS', label: 'Add Reactions', description: 'Allows members to add new emoji reactions to a message.', group: 'Text' },
  { name: 'USE_EXTERNAL_EMOJIS', label: 'Use External Emoji', description: 'Allows members to use emoji from other servers.', group: 'Text' },
  { name: 'USE_EXTERNAL_STICKERS', label: 'Use External Stickers', description: 'Allows members to use stickers from other servers.', group: 'Text' },
  { name: 'MENTION_EVERYONE', label: 'Mention @everyone', description: 'Allows members to use @everyone and @here.', group: 'Text' },
  { name: 'MANAGE_MESSAGES', label: 'Manage Messages', description: 'Allows members to delete messages by other members or pin any message.', group: 'Text' },
  { name: 'READ_MESSAGE_HISTORY', label: 'Read Message History', description: 'Allows members to read previous messages in channels.', group: 'Text' },
  { name: 'SEND_TTS_MESSAGES', label: 'Send Text-to-Speech Messages', description: 'Allows members to send text-to-speech messages.', group: 'Text' },
  { name: 'MANAGE_THREADS', label: 'Manage Threads', description: 'Allows members to delete or archive any thread.', group: 'Text' },
  { name: 'CREATE_PUBLIC_THREADS', label: 'Create Public Threads', description: 'Allows members to create public threads.', group: 'Text' },
  { name: 'CREATE_PRIVATE_THREADS', label: 'Create Private Threads', description: 'Allows members to create private threads.', group: 'Text' },
  { name: 'SEND_MESSAGES_IN_THREADS', label: 'Send Messages in Threads', description: 'Allows members to send messages in threads.', group: 'Text' },
  { name: 'USE_APPLICATION_COMMANDS', label: 'Use Application Commands', description: 'Allows members to use slash commands.', group: 'Text' },
  { name: 'SEND_VOICE_MESSAGES', label: 'Send Voice Messages', description: 'Allows members to send voice messages.', group: 'Text' },
  { name: 'SEND_POLLS', label: 'Create Polls', description: 'Allows members to create polls.', group: 'Text' },
  { name: 'USE_EXTERNAL_APPS', label: 'Use External Apps', description: 'Allows members to use external apps.', group: 'Text' },

  { name: 'CONNECT', label: 'Connect', description: 'Allows members to connect to voice and stage channels.', group: 'Voice' },
  { name: 'SPEAK', label: 'Speak', description: 'Allows members to talk in voice channels.', group: 'Voice' },
  { name: 'STREAM', label: 'Video', description: 'Allows members to share their video and screen.', group: 'Voice' },
  { name: 'USE_VAD', label: 'Use Voice Activity', description: 'Allows members to use voice activity input mode.', group: 'Voice' },
  { name: 'PRIORITY_SPEAKER', label: 'Priority Speaker', description: 'Allows members to be more easily heard when speaking.', group: 'Voice' },
  { name: 'MUTE_MEMBERS', label: 'Mute Members', description: 'Allows members to mute other members in voice channels.', group: 'Voice' },
  { name: 'DEAFEN_MEMBERS', label: 'Deafen Members', description: 'Allows members to deafen other members in voice channels.', group: 'Voice' },
  { name: 'MOVE_MEMBERS', label: 'Move Members', description: 'Allows members to move other members between voice channels.', group: 'Voice' },
  { name: 'USE_SOUNDBOARD', label: 'Use Soundboard', description: 'Allows members to use sounds from the soundboard.', group: 'Voice' },
  { name: 'USE_EXTERNAL_SOUNDS', label: 'Use External Sounds', description: 'Allows members to use sounds from other servers.', group: 'Voice' },

  { name: 'REQUEST_TO_SPEAK', label: 'Request to Speak', description: 'Allows members to request to speak in stage channels.', group: 'Stage' },

  { name: 'ADMINISTRATOR', label: 'Administrator', description: 'Allows members to do everything and bypass all channel restrictions.', group: 'Advanced', admin: true },
  { name: 'USE_EMBEDDED_ACTIVITIES', label: 'Use Activities', description: 'Allows members to use activities in the server.', group: 'Advanced' },
];

export const ALL_PERMISSIONS: bigint = PERMISSION_LIST.reduce((acc, p) => acc | Permissions[p.name], 0n);

/** Discord's default @everyone permissions for a public server. */
export const DEFAULT_EVERYONE_PERMISSIONS: bigint =
  Permissions.VIEW_CHANNEL |
  Permissions.SEND_MESSAGES |
  Permissions.EMBED_LINKS |
  Permissions.ATTACH_FILES |
  Permissions.ADD_REACTIONS |
  Permissions.USE_EXTERNAL_EMOJIS |
  Permissions.USE_EXTERNAL_STICKERS |
  Permissions.READ_MESSAGE_HISTORY |
  Permissions.MENTION_EVERYONE |
  Permissions.USE_APPLICATION_COMMANDS |
  Permissions.SEND_VOICE_MESSAGES |
  Permissions.SEND_POLLS |
  Permissions.USE_EXTERNAL_APPS |
  Permissions.CREATE_INSTANT_INVITE |
  Permissions.CHANGE_NICKNAME |
  Permissions.CREATE_PUBLIC_THREADS |
  Permissions.SEND_MESSAGES_IN_THREADS |
  Permissions.CONNECT |
  Permissions.SPEAK |
  Permissions.STREAM |
  Permissions.USE_VAD |
  Permissions.USE_SOUNDBOARD |
  Permissions.USE_EMBEDDED_ACTIVITIES |
  Permissions.REQUEST_TO_SPEAK |
  Permissions.CREATE_EVENTS;

export function hasPermission(bits: bigint | string | number, perm: bigint): boolean {
  const b = toBigInt(bits);
  if ((b & Permissions.ADMINISTRATOR) !== 0n) return true;
  return (b & perm) === perm;
}

export function hasRawPermission(bits: bigint | string | number, perm: bigint): boolean {
  return (toBigInt(bits) & perm) === perm;
}

export function toBigInt(v: bigint | string | number | null | undefined): bigint {
  if (v == null) return 0n;
  if (typeof v === 'bigint') return v;
  if (typeof v === 'number') return BigInt(Math.trunc(v));
  try {
    return BigInt(v);
  } catch {
    return 0n;
  }
}

export function computeBasePermissions(
  guildOwnerId: string | null,
  userId: string,
  roles: { id: string; permissions: bigint | string | number }[],
  everyoneRoleId: string,
): bigint {
  if (guildOwnerId && guildOwnerId === userId) return ALL_PERMISSIONS;
  let perms = 0n;
  for (const role of roles) {
    perms |= toBigInt(role.permissions);
  }
  void everyoneRoleId;
  if ((perms & Permissions.ADMINISTRATOR) !== 0n) return ALL_PERMISSIONS;
  return perms;
}

export interface OverwriteLike {
  targetType: 'ROLE' | 'MEMBER' | string;
  targetId: string;
  allow: bigint | string | number;
  deny: bigint | string | number;
}

/**
 * Discord's exact permission overwrite resolution:
 * base -> @everyone overwrite -> combined role overwrites (deny then allow) -> member overwrite
 */
export function computeOverwrittenPermissions(
  base: bigint,
  overwrites: OverwriteLike[],
  userId: string,
  roleIds: string[],
  everyoneRoleId: string,
): bigint {
  if ((base & Permissions.ADMINISTRATOR) !== 0n) return ALL_PERMISSIONS;
  let perms = base;
  const everyone = overwrites.find((o) => o.targetType === 'ROLE' && o.targetId === everyoneRoleId);
  if (everyone) {
    perms &= ~toBigInt(everyone.deny);
    perms |= toBigInt(everyone.allow);
  }
  let allow = 0n;
  let deny = 0n;
  for (const o of overwrites) {
    if (o.targetType === 'ROLE' && roleIds.includes(o.targetId) && o.targetId !== everyoneRoleId) {
      allow |= toBigInt(o.allow);
      deny |= toBigInt(o.deny);
    }
  }
  perms &= ~deny;
  perms |= allow;
  const member = overwrites.find((o) => o.targetType === 'MEMBER' && o.targetId === userId);
  if (member) {
    perms &= ~toBigInt(member.deny);
    perms |= toBigInt(member.allow);
  }
  return perms;
}

export function permissionNames(bits: bigint | string | number): PermissionName[] {
  const b = toBigInt(bits);
  return PERMISSION_LIST.filter((p) => (b & Permissions[p.name]) === Permissions[p.name]).map((p) => p.name);
}

export function permissionLabels(bits: bigint | string | number): string[] {
  const b = toBigInt(bits);
  if ((b & Permissions.ADMINISTRATOR) !== 0n) return ['Administrator'];
  return PERMISSION_LIST.filter((p) => p.name !== 'ADMINISTRATOR' && (b & Permissions[p.name]) === Permissions[p.name]).map((p) => p.label);
}
