import { generateSnowflake } from '@discord-clone/shared';
import { prisma } from './db';

/** Discord audit log action types (subset used by this app, numbers match Discord's). */
export const AuditTypes = {
  GUILD_UPDATE: 1,
  CHANNEL_CREATE: 10,
  CHANNEL_UPDATE: 11,
  CHANNEL_DELETE: 12,
  CHANNEL_OVERWRITE_CREATE: 13,
  CHANNEL_OVERWRITE_UPDATE: 14,
  CHANNEL_OVERWRITE_DELETE: 15,
  MEMBER_KICK: 20,
  MEMBER_PRUNE: 21,
  MEMBER_BAN_ADD: 22,
  MEMBER_BAN_REMOVE: 23,
  MEMBER_UPDATE: 24,
  MEMBER_ROLE_UPDATE: 25,
  MEMBER_MOVE: 26,
  MEMBER_DISCONNECT: 27,
  MEMBER_VERIFICATION: 28,
  ROLE_CREATE: 30,
  ROLE_UPDATE: 31,
  ROLE_DELETE: 32,
  INVITE_CREATE: 40,
  INVITE_UPDATE: 41,
  INVITE_DELETE: 42,
  EMOJI_CREATE: 60,
  EMOJI_UPDATE: 61,
  EMOJI_DELETE: 62,
  MESSAGE_DELETE: 72,
  MESSAGE_BULK_DELETE: 73,
  MESSAGE_PIN: 74,
  MESSAGE_UNPIN: 75,
  STICKER_CREATE: 90,
  STICKER_UPDATE: 91,
  STICKER_DELETE: 92,
  THREAD_CREATE: 110,
  THREAD_UPDATE: 111,
  THREAD_DELETE: 112,
  SOUNDBOARD_CREATE: 130,
  SOUNDBOARD_UPDATE: 131,
  SOUNDBOARD_DELETE: 132,
  AUTOMOD_RULE_CREATE: 140,
  AUTOMOD_RULE_UPDATE: 141,
  AUTOMOD_RULE_DELETE: 142,
} as const;

export const AuditTypeLabels: Record<number, string> = {
  1: 'Server updated',
  10: 'Channel created',
  11: 'Channel updated',
  12: 'Channel deleted',
  13: 'Channel overwrite created',
  14: 'Channel overwrite updated',
  15: 'Channel overwrite deleted',
  20: 'Member kicked',
  21: 'Members pruned',
  22: 'Member banned',
  23: 'Member unbanned',
  24: 'Member updated',
  25: 'Member roles updated',
  26: 'Member moved',
  27: 'Member disconnected',
  28: 'Member verified',
  30: 'Role created',
  31: 'Role updated',
  32: 'Role deleted',
  40: 'Invite created',
  41: 'Invite updated',
  42: 'Invite deleted',
  60: 'Emoji created',
  61: 'Emoji updated',
  62: 'Emoji deleted',
  72: 'Message deleted',
  73: 'Messages deleted',
  74: 'Message pinned',
  75: 'Message unpinned',
  90: 'Sticker created',
  91: 'Sticker updated',
  92: 'Sticker deleted',
  110: 'Thread created',
  111: 'Thread updated',
  112: 'Thread deleted',
  130: 'Sound created',
  131: 'Sound updated',
  132: 'Sound deleted',
  140: 'AutoMod rule created',
  141: 'AutoMod rule updated',
  142: 'AutoMod rule deleted',
};

export async function writeAudit(entry: {
  guildId: string;
  actionType: number;
  actorId?: string | null;
  targetId?: string | null;
  reason?: string | null;
  changes?: { key: string; oldValue?: unknown; newValue?: unknown }[];
  options?: Record<string, unknown> | null;
}) {
  try {
    await prisma.auditLog.create({
      data: {
        id: generateSnowflake(),
        guildId: entry.guildId,
        actionType: entry.actionType,
        actorId: entry.actorId ?? null,
        targetId: entry.targetId ?? null,
        reason: entry.reason ?? null,
        changes: (entry.changes || []) as any,
        options: (entry.options ?? undefined) as any,
      },
    });
  } catch (err) {
    console.warn('[audit] failed to write entry', (err as Error).message);
  }
}
