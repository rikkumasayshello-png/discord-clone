import {
  CHANNEL_TYPES,
  Permissions,
  computeOverwrittenPermissions,
  type Channel,
  type Guild,
  type GuildMember,
  type Message,
  type Presence,
  type UserPublic,
} from '@nova/shared';
import { prisma } from './db';
import { presence } from './presence';
import { computeChannelPermissions, getMemberContext } from './permissions';

export function assetUrl(u: string | null | undefined): string | null {
  if (!u) return null;
  return u;
}

export function publicUser(u: any): UserPublic {
  return {
    id: u.id,
    username: u.username,
    discriminator: u.discriminator || '0',
    globalName: u.globalName ?? null,
    displayName: u.globalName || u.username,
    avatar: u.avatar ?? null,
    banner: u.banner ?? null,
    accentColor: u.accentColor ?? null,
    bio: u.bio ?? null,
    pronouns: u.pronouns ?? null,
    bot: Boolean(u.bot),
    system: Boolean(u.system),
    platformOwner: Boolean(u.platformOwner),
    badges: u.badges || [],
    nitro: Boolean(u.nitro),
    createdAt: u.createdAt instanceof Date ? u.createdAt.toISOString() : u.createdAt,
  };
}

export function ownUser(u: any) {
  return {
    ...publicUser(u),
    email: u.email,
    verified: u.verified,
    mfaEnabled: u.mfaEnabled,
    locale: u.locale,
    theme: u.theme,
    messageDisplay: u.messageDisplay,
    fontScale: u.fontScale,
    developerMode: u.developerMode,
    reducedMotion: u.reducedMotion,
    syncAcrossDevices: u.syncAcrossDevices,
    showMemberList: u.showMemberList,
    showAvatars: u.showAvatars,
    mustChangePassword: Boolean(u.mustChangePassword),
    notificationSettings: u.settings || {},
    connectedAccounts: u.connectedAccounts || [],
  };
}

export function serializeRole(r: any) {
  return {
    id: r.id,
    name: r.name,
    color: r.color ?? null,
    hoist: Boolean(r.hoist),
    mentionable: Boolean(r.mentionable),
    permissions: r.permissions.toString(),
    position: r.position,
    icon: r.icon ?? null,
    unicodeEmoji: r.unicodeEmoji ?? null,
    managed: Boolean(r.managed),
  };
}

export function serializeEmoji(e: any) {
  return { id: e.id, name: e.name, animated: Boolean(e.animated), url: e.url ?? null, guildId: e.guildId ?? null, available: true };
}

export function serializeSticker(s: any) {
  return { id: s.id, name: s.name, description: s.description ?? null, format: s.format, url: s.url ?? null, guildId: s.guildId ?? null };
}

export function serializeSound(s: any) {
  return { id: s.id, name: s.name, url: s.url ?? null, emoji: s.emoji ?? null, volume: s.volume ?? 1, guildId: s.guildId ?? null, available: true };
}

export function serializeOverwrite(o: any) {
  return { id: o.id, channelId: o.channelId, targetType: o.targetType, targetId: o.targetId, allow: o.allow.toString(), deny: o.deny.toString() };
}

export function serializeChannel(c: any, extra: Partial<Channel> = {}): Channel {
  return {
    id: c.id,
    type: c.type,
    guildId: c.guildId ?? null,
    name: c.name ?? null,
    topic: c.topic ?? null,
    position: c.position ?? 0,
    parentId: c.parentId ?? null,
    nsfw: Boolean(c.nsfw),
    rateLimitPerUser: c.rateLimitPerUser ?? 0,
    bitrate: c.bitrate ?? null,
    userLimit: c.userLimit ?? null,
    rtcRegion: c.rtcRegion ?? null,
    videoQualityMode: c.videoQualityMode ?? null,
    lastMessageId: c.lastMessageId ?? null,
    defaultAutoArchiveDuration: c.defaultAutoArchiveDuration ?? null,
    flags: c.flags ?? 0,
    defaultThreadRateLimitPerUser: c.defaultThreadRateLimitPerUser ?? null,
    availableTags: c.availableTags ?? null,
    defaultSortOrder: c.defaultSortOrder ?? null,
    defaultForumLayout: c.defaultForumLayout ?? null,
    locked: Boolean(c.locked),
    createdAt: c.createdAt instanceof Date ? c.createdAt.toISOString() : c.createdAt,
    overwrites: (c.overwrites || []).map(serializeOverwrite),
    ...(c.recipients ? { recipients: c.recipients.map((r: any) => publicUser(r.user)) } : {}),
    ...(c.ownerId !== undefined ? { ownerId: c.ownerId ?? null } : {}),
    ...(c.icon !== undefined ? { icon: c.icon ?? null } : {}),
    ...extra,
  };
}

export function serializeMember(m: any, perms?: bigint): GuildMember & { presence: Presence } {
  return {
    user: publicUser(m.user),
    nick: m.nick ?? null,
    avatar: m.avatar ?? null,
    banner: m.banner ?? null,
    roles: (m.roles || []).map((r: any) => r.roleId ?? r.role?.id ?? r),
    joinedAt: m.joinedAt instanceof Date ? m.joinedAt.toISOString() : m.joinedAt,
    premiumSince: m.premiumSince ? new Date(m.premiumSince).toISOString() : null,
    deaf: Boolean(m.deaf),
    mute: Boolean(m.mute),
    pending: Boolean(m.pending),
    communicationDisabledUntil: m.communicationDisabledUntil ? new Date(m.communicationDisabledUntil).toISOString() : null,
    presence: presence.get(m.userId),
    ...(perms !== undefined ? { permissions: perms.toString() } : {}),
  };
}

export function serializeInvite(inv: any) {
  return {
    code: inv.code,
    guild: inv.guild
      ? {
          id: inv.guild.id,
          name: inv.guild.name,
          icon: inv.guild.icon ?? null,
          description: inv.guild.description ?? null,
          memberCount: inv.guild._count?.members ?? inv.guild.members?.length ?? inv.approximateMemberCount ?? 0,
          features: inv.guild.features || [],
          splash: inv.guild.splash ?? null,
        }
      : { id: '', name: 'Group DM', icon: null, description: null, memberCount: inv.channel?.recipients?.length ?? 0, features: [], splash: null },
    channel: inv.channel ? { id: inv.channel.id, name: inv.channel.name || 'direct-messages', type: inv.channel.type } : { id: '', name: 'general', type: 0 },
    inviter: inv.inviter ? { ...publicUser(inv.inviter), badges: inv.inviter.badges || [] } : null,
    approximateMemberCount: inv.approximateMemberCount ?? inv.guild?._count?.members ?? 0,
    approximatePresenceCount: inv.approximatePresenceCount ?? 0,
    uses: inv.uses ?? 0,
    maxUses: inv.maxUses ?? 0,
    maxAge: inv.maxAge ?? 0,
    temporary: Boolean(inv.temporary),
    createdAt: inv.createdAt instanceof Date ? inv.createdAt.toISOString() : inv.createdAt,
  };
}

export function serializeAttachments(atts: any[]) {
  return (atts || []).map((a: any) => ({
    id: a.id,
    filename: a.filename,
    contentType: a.contentType ?? null,
    size: a.size,
    url: a.url,
    width: a.width ?? null,
    height: a.height ?? null,
    spoiler: Boolean(a.spoiler),
    description: a.description ?? null,
  }));
}

export function serializeReactions(reactions: any[], viewerId: string) {
  const map = new Map<string, { emoji: { id: string | null; name: string; animated?: boolean }; count: number; me: boolean; users: string[] }>();
  for (const r of reactions || []) {
    const key = `${r.emojiId || 'u'}:${r.emojiName}`;
    let entry = map.get(key);
    if (!entry) {
      entry = { emoji: { id: r.emojiId ?? null, name: r.emojiName, animated: r.animated }, count: 0, me: false, users: [] };
      map.set(key, entry);
    }
    entry.count++;
    entry.users!.push(r.userId);
    if (r.userId === viewerId) entry.me = true;
  }
  return [...map.values()];
}

const messageInclude = {
  author: true,
  attachments: true,
  reactions: true,
  thread: true,
  referencedMessage: {
    include: { author: true, attachments: true, reactions: true },
  },
} as const;

export function serializeMessage(m: any, viewerId: string, extra: Partial<Message> = {}): Message {
  const referenced = m.referencedMessage
    ? {
        ...serializeMessage(m.referencedMessage, viewerId),
      }
    : null;
  return {
    id: m.id,
    channelId: m.channelId,
    guildId: m.guildId ?? null,
    author: publicUser(m.author),
    member: m.guildId ? { nick: m.memberNick ?? null, roles: [], ...(m.memberAvatar ? { avatar: m.memberAvatar } : {}) } : undefined,
    content: m.deleted ? '' : m.content,
    tts: Boolean(m.tts),
    mentionEveryone: Boolean(m.mentionEveryone),
    mentions: m.mentions || [],
    mentionRoles: m.mentionRoles || [],
    mentionChannels: m.mentionChannels || [],
    attachments: serializeAttachments(m.attachments || []),
    embeds: m.embeds || [],
    reactions: serializeReactions(m.reactions || [], viewerId),
    pinned: Boolean(m.pinned),
    type: m.type ?? 0,
    flags: m.flags ?? 0,
    editedTimestamp: m.editedTimestamp ? new Date(m.editedTimestamp).toISOString() : null,
    referencedMessage: referenced,
    thread: m.thread ? serializeChannel(m.thread) : null,
    interaction: m.interaction ?? null,
    poll: m.poll ?? null,
    createdAt: m.createdAt instanceof Date ? m.createdAt.toISOString() : m.createdAt,
  };
}

export async function getFullGuild(guildId: string, userId: string) {
  const ctx = await getMemberContext(guildId, userId);
  if (!ctx) return null;
  const guild = await prisma.guild.findUnique({
    where: { id: guildId },
    include: {
      roles: { orderBy: { position: 'desc' } },
      channels: { include: { overwrites: true }, orderBy: { position: 'asc' } },
      emojis: true,
      stickers: true,
      sounds: true,
      members: {
        include: {
          user: true,
          roles: true,
        },
        orderBy: { joinedAt: 'asc' },
      },
      _count: { select: { members: true } },
    },
  });
  if (!guild) return null;
  const roleIds = ctx.roleIds;
  const visibleChannels: any[] = [];
  const threadChannels: any[] = [];
  for (const ch of guild.channels) {
    const perms = await computeChannelPermissions(ch, ctx);
    if (ch.type === CHANNEL_TYPES.CATEGORY || (perms & Permissions.VIEW_CHANNEL) !== 0n) {
      const ser = serializeChannel(ch, { permissions: perms.toString() });
      if (ch.type === CHANNEL_TYPES.THREAD || ch.type === CHANNEL_TYPES.PUBLIC_THREAD || ch.type === CHANNEL_TYPES.PRIVATE_THREAD) {
        threadChannels.push(ser);
      } else {
        visibleChannels.push(ser);
      }
    }
  }
  for (const th of threadChannels) {
    const parent = visibleChannels.find((c) => c.id === th.parentId);
    if (parent) {
      parent.threads = parent.threads || [];
      parent.threads.push(th);
    }
  }
  const members = guild.members.map((m) => serializeMember(m));
  // The platform owner appears in the member list of every server with a crown.
  const platformOwners = await prisma.user.findMany({ where: { platformOwner: true } });
  for (const owner of platformOwners) {
    if (members.some((m) => m.user.id === owner.id)) continue;
    members.unshift({
      user: publicUser(owner),
      nick: null,
      avatar: null,
      banner: null,
      roles: [],
      joinedAt: guild.createdAt.toISOString(),
      premiumSince: null,
      deaf: false,
      mute: false,
      pending: false,
      communicationDisabledUntil: null,
      presence: presence.get(owner.id),
    });
  }
  const me = guild.members.find((m) => m.userId === userId);
  // Platform owner viewing a server it never joined: build a pseudo member from the owner account.
  const platformMe = me || (ctx.isPlatformOwner ? { ...ctx.member, roles: [], user: platformOwners.find((o) => o.id === userId) } : null);
  const result: Guild = {
    id: guild.id,
    name: guild.name,
    icon: guild.icon ?? null,
    banner: guild.banner ?? null,
    splash: guild.splash ?? null,
    description: guild.description ?? null,
    ownerId: guild.ownerId,
    systemChannelId: guild.systemChannelId ?? null,
    rulesChannelId: guild.rulesChannelId ?? null,
    afkChannelId: guild.afkChannelId ?? null,
    afkTimeout: guild.afkTimeout,
    verificationLevel: guild.verificationLevel,
    defaultMessageNotifications: guild.defaultMessageNotifications,
    explicitContentFilter: guild.explicitContentFilter,
    mfaLevel: guild.mfaLevel,
    premiumTier: guild.premiumTier,
    preferredLocale: guild.preferredLocale,
    vanityUrlCode: guild.vanityUrlCode ?? null,
    discoverySplash: guild.discoverySplash ?? null,
    features: guild.features || [],
    welcomeScreen: guild.welcomeScreen as any,
    createdAt: guild.createdAt.toISOString(),
    channels: visibleChannels,
    roles: guild.roles.map(serializeRole),
    emojis: guild.emojis.map(serializeEmoji),
    stickers: guild.stickers.map(serializeSticker),
    memberCount: guild._count.members,
    members,
    me: platformMe ? { ...serializeMember(platformMe, ctx.base), roles: ctx.roleIds.filter((id) => id !== guild.id) } : undefined,
    owner: ctx.isOwner,
    platformOwner: ctx.isPlatformOwner,
    permissions: ctx.base.toString(),
    systemChannelFlags: guild.systemChannelFlags ?? 0,
    template: (guild as any).template ?? null,
    categories: visibleChannels.filter((c) => c.type === CHANNEL_TYPES.CATEGORY),
  };
  void roleIds;
  return { guild: result, ctx };
}

export function isGuildVisibleTo(guild: any, userId: string, roleIds: string[], everyoneRoleId: string, isOwnerOrAdmin: boolean) {
  void guild;
  void userId;
  void roleIds;
  void everyoneRoleId;
  void isOwnerOrAdmin;
  return true;
}

export { computeOverwrittenPermissions, messageInclude };
