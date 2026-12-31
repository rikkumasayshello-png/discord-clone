import { generateSnowflake, CHANNEL_TYPES, Permissions, hasPermission } from '@discord-clone/shared';
import { prisma } from './db';
import { getChannelAccess, getMemberContext } from './permissions';
import { emitToGuild } from './realtime';

export async function requireGuildMember(guildId: string, userId: string) {
  return getMemberContext(guildId, userId);
}

export async function createSystemMessage(opts: {
  channelId: string;
  guildId: string | null;
  authorId: string;
  type: number;
  content?: string;
  mentions?: string[];
}) {
  try {
    const msg = await prisma.message.create({
      data: {
        id: generateSnowflake(),
        channelId: opts.channelId,
        guildId: opts.guildId,
        authorId: opts.authorId,
        type: opts.type,
        content: opts.content ?? '',
        mentions: opts.mentions ?? [],
      },
      include: { author: true, attachments: true, reactions: true, thread: true },
    });
    await prisma.channel.update({ where: { id: opts.channelId }, data: { lastMessageId: msg.id } }).catch(() => null);
    return msg;
  } catch {
    return null;
  }
}

/** Filter a list of user IDs down to users who can view the channel. */
export async function filterVisibleUsers(channelId: string, userIds: string[]) {
  const out: string[] = [];
  for (const id of userIds) {
    const access = await getChannelAccess(channelId, id);
    if (access && hasPermission(access.permissions, Permissions.VIEW_CHANNEL)) out.push(id);
  }
  return out;
}

export async function requireChannelPerm(channelId: string, userId: string, perm: bigint) {
  const access = await getChannelAccess(channelId, userId);
  if (!access) return { error: 'Unknown Channel', status: 404, access: null as any };
  if ((access.permissions & Permissions.ADMINISTRATOR) === 0n && (access.permissions & perm) !== perm) {
    return { error: 'Missing Permissions', status: 403, access };
  }
  return { error: null, status: 200, access };
}

export const ChannelType = CHANNEL_TYPES;

export function isTextLike(type: number) {
  return [CHANNEL_TYPES.TEXT, CHANNEL_TYPES.ANNOUNCEMENT, CHANNEL_TYPES.RULES, CHANNEL_TYPES.FORUM, CHANNEL_TYPES.THREAD, CHANNEL_TYPES.PUBLIC_THREAD, CHANNEL_TYPES.PRIVATE_THREAD].includes(type as any);
}

export function channelRoom(channelId: string) {
  return `channel:${channelId}`;
}

export async function botUserId() {
  const bot = await prisma.user.findFirst({ where: { system: true } });
  return bot?.id ?? null;
}

export { emitToGuild };
