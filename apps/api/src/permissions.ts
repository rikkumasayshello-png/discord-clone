import {
  ALL_PERMISSIONS,
  CHANNEL_TYPES,
  Permissions,
  computeOverwrittenPermissions,
  hasPermission,
  toBigInt,
} from '@discord-clone/shared';
import { prisma } from './db';

export interface MemberPermContext {
  member: any;
  guild: any;
  roleIds: string[];
  roles: { id: string; permissions: bigint; position: number }[];
  base: bigint;
  isOwner: boolean;
  everyoneRoleId: string;
  highestPosition: number;
}

export async function getMemberContext(guildId: string, userId: string): Promise<MemberPermContext | null> {
  const guild = await prisma.guild.findUnique({ where: { id: guildId }, include: { roles: true } });
  if (!guild) return null;
  const member = await prisma.guildMember.findUnique({
    where: { guildId_userId: { guildId, userId } },
    include: { roles: true },
  });
  if (!member) return null;
  const roleIds = member.roles.map((r) => r.roleId);
  const roles = guild.roles.map((r) => ({ id: r.id, permissions: r.permissions, position: r.position }));
  const everyone = guild.roles.find((r) => r.id === guild.id) || guild.roles.find((r) => r.position === 0);
  const everyoneRoleId = everyone?.id || guild.id;
  const isOwner = guild.ownerId === userId;
  let base = 0n;
  if (isOwner) base = ALL_PERMISSIONS;
  else {
    for (const r of roles) {
      if (roleIds.includes(r.id) || r.id === everyoneRoleId) base |= r.permissions;
    }
    if ((base & Permissions.ADMINISTRATOR) !== 0n) base = ALL_PERMISSIONS;
  }
  const highestPosition = isOwner ? Infinity : Math.max(0, ...roles.filter((r) => roleIds.includes(r.id)).map((r) => r.position));
  return { member, guild, roleIds, roles, base, isOwner, everyoneRoleId, highestPosition };
}

export async function computeChannelPermissions(channel: any, ctx: MemberPermContext): Promise<bigint> {
  if (ctx.isOwner || (ctx.base & Permissions.ADMINISTRATOR) !== 0n) return ALL_PERMISSIONS;
  // Threads inherit from parent channel
  const overwriteChannelId = channel.type >= 10 && channel.type <= 12 && channel.parentId ? channel.parentId : channel.id;
  let overwrites = channel.overwrites || [];
  if (overwriteChannelId !== channel.id) {
    overwrites = await prisma.permissionOverwrite.findMany({ where: { channelId: overwriteChannelId } });
  }
  const mapped = overwrites.map((o: any) => ({ targetType: o.targetType, targetId: o.targetId, allow: o.allow, deny: o.deny }));
  let perms = computeOverwrittenPermissions(ctx.base, mapped, ctx.member.userId, ctx.roleIds, ctx.everyoneRoleId);
  // Private thread: only members can view
  if (channel.type === CHANNEL_TYPES.PRIVATE_THREAD && overwriteChannelId === channel.id) {
    const tm = await prisma.threadMember.findUnique({ where: { threadId_userId: { threadId: channel.id, userId: ctx.member.userId } } });
    if (!tm && ctx.guild.ownerId !== ctx.member.userId) perms &= ~Permissions.VIEW_CHANNEL;
  }
  return perms;
}

export async function getChannelAccess(channelId: string, userId: string) {
  const channel = await prisma.channel.findUnique({ where: { id: channelId }, include: { overwrites: true, guild: { include: { roles: true } } } });
  if (!channel) return null;
  if (!channel.guildId) {
    // DM channel
    const isRecipient = await prisma.channelRecipient.findUnique({ where: { channelId_userId: { channelId, userId } } });
    if (!isRecipient && channel.ownerId !== userId) return null;
    return { channel, guild: null, ctx: null, permissions: ALL_PERMISSIONS as bigint };
  }
  const ctx = await getMemberContext(channel.guildId, userId);
  if (!ctx) return null;
  const permissions = await computeChannelPermissions(channel, ctx);
  return { channel, guild: ctx.guild, ctx, permissions };
}

export function can(permissions: bigint, perm: bigint) {
  return hasPermission(permissions, perm);
}

export function permsToString(p: bigint) {
  return p.toString();
}

/** Role hierarchy check: actor must be higher than target's highest role, or owner. */
export function canActOnMember(actor: MemberPermContext, targetRoleIds: string[], targetIsOwner = false): boolean {
  if (actor.isOwner) return true;
  if (targetIsOwner) return false;
  const actorTop = actor.highestPosition;
  const roles = actor.guild.roles.filter((r: any) => targetRoleIds.includes(r.id));
  const targetTop = roles.length ? Math.max(...roles.map((r: any) => r.position)) : 0;
  return actorTop > targetTop;
}

export function hasGuildPerm(ctx: MemberPermContext, perm: bigint) {
  return (ctx.base & Permissions.ADMINISTRATOR) !== 0n || (ctx.base & perm) === perm;
}

export { Permissions, toBigInt, ALL_PERMISSIONS };
