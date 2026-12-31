import { Router } from 'express';
import multer from 'multer';
import {
  CHANNEL_TYPES,
  MESSAGE_TYPES,
  Permissions,
  generateSnowflake,
  hasPermission,
  type Embed,
} from '@discord-clone/shared';
import { prisma } from '../db';
import { requireAuth } from '../auth';
import { asyncHandler, apiError, rateLimit } from '../middleware';
import {
  publicUser,
  serializeAttachments,
  serializeChannel,
  serializeMessage,
  serializeReactions,
  messageInclude,
} from '../serialize';
import { getChannelAccess, getMemberContext } from '../permissions';
import { emitToChannel, emitToGuild, emitToUser, makeSocketsJoinChannel } from '../realtime';
import { AuditTypes, writeAudit } from '../audit';
import { store } from '../redis';
import { imageDimensions, storeBuffer } from '../storage';
import { THREAD_TYPES } from './channels';

const router = Router();
router.use(requireAuth);

const MAX_CONTENT = 2000;

// ---------- helpers ----------

export function parseMentions(content: string) {
  const mentions = new Set<string>();
  const mentionRoles = new Set<string>();
  const mentionChannels = new Set<string>();
  for (const m of content.matchAll(/<@!?(\d+)>/g)) mentions.add(m[1]);
  for (const m of content.matchAll(/<@&(\d+)>/g)) mentionRoles.add(m[1]);
  for (const m of content.matchAll(/<#(\d+)>/g)) mentionChannels.add(m[1]);
  const mentionEveryone = /(^|\s)@(everyone|here)\b/.test(content);
  return {
    mentions: [...mentions],
    mentionRoles: [...mentionRoles],
    mentionChannels: [...mentionChannels],
    mentionEveryone,
  };
}

function applySlashCommands(raw: string): { content: string; tts: boolean; error?: string } {
  const text = raw.trim();
  if (!text.startsWith('/')) return { content: raw, tts: false };
  const m = text.match(/^\/([a-zA-Z0-9_-]+)(?:\s+([\s\S]*))?$/);
  if (!m) return { content: raw, tts: false };
  const cmd = m[1].toLowerCase();
  const arg = (m[2] || '').trim();
  switch (cmd) {
    case 'shrug':
      return { content: `${arg} ¯\\_(ツ)_/¯`.trim(), tts: false };
    case 'spoiler':
      return { content: arg ? `||${arg}||` : raw, tts: false };
    case 'tts':
      return { content: `/tts ${arg}`, tts: true };
    case 'me':
      return { content: `*${arg}*`, tts: false };
    case 'tableflip':
      return { content: `${arg} (╯°□°)╯︵ ┻━┻`.trim(), tts: false };
    case 'unflip':
      return { content: `${arg} ┬─┬ノ( º _ ºノ)`.trim(), tts: false };
    case 'gif': {
      return { content: raw, tts: false, error: arg ? '' : 'Enter a search term for /gif' };
    }
    default:
      return { content: raw, tts: false };
  }
}

const URL_RE = /https?:\/\/[^\s<>"']+/i;

async function buildEmbeds(content: string): Promise<Embed[]> {
  const embeds: Embed[] = [];
  const urls = content.match(/https?:\/\/[^\s<>"']+/gi) || [];
  for (const rawUrl of urls.slice(0, 3)) {
    const url = rawUrl.replace(/[),.!?]+$/, '');
    try {
      if (/\.(png|jpe?g|gif|webp|avif)(\?.*)?$/i.test(url)) {
        embeds.push({ type: 'image', url, image: { url } });
        continue;
      }
      if (/\.(mp4|webm|mov)(\?.*)?$/i.test(url)) {
        embeds.push({ type: 'video', url, video: { url } });
        continue;
      }
      if (/youtube\.com\/watch|youtu\.be\//i.test(url)) {
        const id = url.match(/(?:v=|youtu\.be\/|shorts\/)([\w-]{6,})/)?.[1];
        if (id) embeds.push({ type: 'youtube', url, title: 'YouTube', provider: 'YouTube', image: { url: `https://img.youtube.com/vi/${id}/hqdefault.jpg` } });
        continue;
      }
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 2500);
      const resp = await fetch(url, { signal: ctrl.signal, redirect: 'follow', headers: { 'user-agent': 'Mozilla/5.0 (compatible; DiscordCloneBot/1.0)' } });
      clearTimeout(timer);
      const type = resp.headers.get('content-type') || '';
      if (!type.includes('text/html')) continue;
      const html = (await resp.text()).slice(0, 120_000);
      const pick = (prop: string) => {
        const re = new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]+content=["']([^"']*)["']`, 'i');
        const re2 = new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]+(?:property|name)=["']${prop}["']`, 'i');
        return (html.match(re)?.[1] || html.match(re2)?.[1] || '').trim();
      };
      const title = pick('og:title') || (html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1] || '').trim();
      const description = pick('og:description') || pick('description');
      const image = pick('og:image');
      const siteName = pick('og:site_name');
      if (title || description || image) {
        const decoded = (s: string) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
        embeds.push({
          type: /\.(png|jpe?g|gif|webp)(\?.*)?$/i.test(image) && !description ? 'image' : 'link',
          url,
          title: title ? decoded(title) : undefined,
          description: description ? decoded(description).slice(0, 400) : undefined,
          siteName: siteName ? decoded(siteName) : undefined,
          image: image ? { url: image } : undefined,
        });
      }
    } catch {
      /* network failure: no embed */
    }
  }
  return embeds;
}

/** Returns a block reason when an AutoMod rule blocks the message. */
export async function runAutomod(opts: { guildId: string | null; channelId: string; userId: string; content: string; mentionCount: number }): Promise<{ blocked?: boolean; reason?: string }> {
  if (!opts.guildId) return {};
  const rules = await prisma.automodRule.findMany({ where: { guildId: opts.guildId, enabled: true, eventType: 1 } });
  if (!rules.length) return {};
  const member = await prisma.guildMember.findUnique({ where: { guildId_userId: { guildId: opts.guildId, userId: opts.userId } }, include: { roles: true } });
  if (!member) return {};
  const roleIds = member.roles.map((r) => r.roleId);
  const ctx = await getMemberContext(opts.guildId, opts.userId);
  if (ctx && (ctx.base & Permissions.ADMINISTRATOR) !== 0n) return {};
  const lower = opts.content.toLowerCase();
  for (const rule of rules) {
    if (rule.exemptChannels.includes(opts.channelId)) continue;
    if (rule.exemptRoles.some((r) => roleIds.includes(r))) continue;
    const meta = (rule.triggerMetadata || {}) as any;
    let hit = false;
    if (rule.triggerType === 1) {
      const words: string[] = (meta.keywordFilter || []).map((w: string) => String(w).toLowerCase()).filter(Boolean);
      const allow: string[] = (meta.allowList || []).map((w: string) => String(w).toLowerCase());
      let text = lower;
      for (const a of allow) if (a) text = text.split(a).join('');
      hit = words.some((w) => text.includes(w));
    } else if (rule.triggerType === 4) {
      const presets: number[] = meta.presets || [];
      const presetsMap: Record<number, string[]> = {
        1: ['shit', 'fuck', 'bitch', 'asshole', 'bastard'],
        2: ['nigger', 'faggot', 'retard'],
        3: ['kill yourself', 'kys'],
      };
      hit = presets.some((p) => (presetsMap[p] || []).some((w) => lower.includes(w)));
    } else if (rule.triggerType === 5) {
      const limit = Number(meta.mentionTotalLimit || 5);
      hit = opts.mentionCount >= limit && limit > 0;
    } else if (rule.triggerType === 2) {
      const patterns: string[] = meta.regexPatterns || [];
      hit = patterns.some((p) => {
        try {
          return new RegExp(p, 'i').test(opts.content);
        } catch {
          return false;
        }
      });
    } else if (rule.triggerType === 3) {
      const key = `automod:spam:${opts.guildId}:${opts.userId}`;
      const count = await store().incr(key, 5);
      hit = count > 5;
    }
    if (!hit) continue;
    const actions = (rule.actions || []) as { type: number; metadata?: any }[];
    const block = actions.some((a) => a.type === 1);
    const timeout = actions.find((a) => a.type === 3);
    const alert = actions.find((a) => a.type === 2);
    if (timeout) {
      const secs = Math.min(Number(timeout.metadata?.durationSeconds || 60), 60 * 60 * 24 * 28);
      await prisma.guildMember
        .update({ where: { guildId_userId: { guildId: opts.guildId, userId: opts.userId } }, data: { communicationDisabledUntil: new Date(Date.now() + secs * 1000) } })
        .catch(() => null);
    }
    if (alert && rule.creatorId) {
      emitToUser(rule.creatorId, 'automod:alert', { guildId: opts.guildId, channelId: opts.channelId, ruleName: rule.name, userId: opts.userId, content: opts.content });
    }
    if (block) return { blocked: true, reason: 'Blocked by AutoMod.' };
  }
  return {};
}

async function getMessageForViewer(messageId: string, viewerId: string) {
  const m = await prisma.message.findUnique({ where: { id: messageId }, include: messageInclude });
  return m ? serializeMessage(m, viewerId) : null;
}

async function requireAccess(channelId: string, userId: string, perm: bigint | null) {
  const access = await getChannelAccess(channelId, userId);
  if (!access) return { error: 'Unknown Channel', status: 404, access: null as any };
  if ((access.permissions & Permissions.VIEW_CHANNEL) === 0n) return { error: 'Unknown Channel', status: 404, access: null as any };
  if (perm !== null && (access.permissions & Permissions.ADMINISTRATOR) === 0n && (access.permissions & perm) !== perm) {
    return { error: 'Missing Permissions', status: 403, access };
  }
  return { error: null, status: 200, access };
}

// ============================================================
// Channel-scoped message routes (mounted at /api/channels)
// ============================================================

router.get(
  '/:channelId/messages',
  asyncHandler(async (req, res) => {
    const { error, status, access } = await requireAccess(req.params.channelId, req.user!.id, Permissions.READ_MESSAGE_HISTORY);
    if (error) return apiError(res, status, error, status === 404 ? 10003 : 50013);
    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 100);
    const where: any = { channelId: access.channel.id, deleted: false };
    const before = req.query.before as string | undefined;
    const after = req.query.after as string | undefined;
    const around = req.query.around as string | undefined;
    const anchorId = before || after || around;
    if (anchorId) {
      const anchor = await prisma.message.findUnique({ where: { id: anchorId } });
      if (anchor) {
        if (before) where.createdAt = { lt: anchor.createdAt };
        else if (after) where.createdAt = { gt: anchor.createdAt };
        else where.createdAt = { gte: new Date(anchor.createdAt.getTime() - 1000 * 60 * 60 * 24) };
      }
    }
    const order = around || after ? 'asc' : 'desc';
    const messages = await prisma.message.findMany({ where, orderBy: { createdAt: order }, take: limit, include: messageInclude });
    const list = (order === 'desc' ? messages.reverse() : messages).map((m) => serializeMessage(m, req.user!.id));
    res.json({ messages: list });
  }),
);

router.get(
  '/:channelId/messages/:messageId',
  asyncHandler(async (req, res) => {
    const { error, status } = await requireAccess(req.params.channelId, req.user!.id, null);
    if (error) return apiError(res, status, error, status === 404 ? 10003 : 50013);
    const m = await prisma.message.findFirst({ where: { id: req.params.messageId, channelId: req.params.channelId, deleted: false }, include: messageInclude });
    if (!m) return apiError(res, 404, 'Unknown Message', 10008);
    res.json(serializeMessage(m, req.user!.id));
  }),
);

router.post(
  '/:channelId/messages',
  rateLimit('message-send', 60, 10),
  asyncHandler(async (req, res) => {
    const { error, status, access } = await requireAccess(req.params.channelId, req.user!.id, Permissions.SEND_MESSAGES);
    if (error) return apiError(res, status, error, status === 404 ? 10003 : 50013);
    const ch = access.channel;
    if (ch.guildId && ch.locked && !hasPermission(access.permissions, Permissions.MANAGE_MESSAGES)) return apiError(res, 403, 'Channel is locked', 50013);

    // Slow-mode
    if (ch.rateLimitPerUser && ch.rateLimitPerUser > 0 && !hasPermission(access.permissions, Permissions.MANAGE_MESSAGES) && !hasPermission(access.permissions, Permissions.MANAGE_CHANNELS)) {
      const key = `slowmode:${ch.id}:${req.user!.id}`;
      const existing = await store().get(key);
      if (existing) {
        res.setHeader('Retry-After', String(ch.rateLimitPerUser));
        return res.status(429).json({ message: 'You are being rate limited.', retry_after: ch.rateLimitPerUser, global: false, code: 0 });
      }
    }

    const b = req.body || {};
    let rawContent = typeof b.content === 'string' ? b.content : '';
    const slash = applySlashCommands(rawContent);
    if (slash.error) return apiError(res, 400, slash.error, 50035);
    let content = slash.content;
    let tts = Boolean(b.tts) || slash.tts;
    if (content.length > MAX_CONTENT) return apiError(res, 400, 'Invalid Form Body: Must be 2000 or fewer in length.', 50035);

    const attachmentIds: string[] = Array.isArray(b.attachments)
      ? b.attachments.map((a: any) => (typeof a === 'string' ? a : a?.id)).filter((x: any) => typeof x === 'string')
      : [];
    const attachments = attachmentIds.length
      ? await prisma.attachment.findMany({ where: { id: { in: attachmentIds }, uploaderId: req.user!.id, messageId: null } })
      : [];

    let poll: any = null;
    if (b.poll && typeof b.poll === 'object') {
      const question = String(b.poll.question || '').trim().slice(0, 300);
      const answers = (Array.isArray(b.poll.answers) ? b.poll.answers : [])
        .map((a: any) => String(a?.text ?? a ?? '').trim())
        .filter(Boolean)
        .slice(0, 10)
        .map((text: string, i: number) => ({ id: i + 1, text: text.slice(0, 55), emoji: null }));
      if (!question || answers.length < 2) return apiError(res, 400, 'Invalid Form Body: A poll needs a question and at least 2 answers.', 50035);
      const hours = Math.min(Math.max(Number(b.poll.durationHours) || 24, 1), 768);
      poll = { question, answers, expiresAt: new Date(Date.now() + hours * 3600_000).toISOString(), allowMultiselect: Boolean(b.poll.allowMultiselect), votes: {} };
    }

    if (!content.trim() && !attachments.length && !poll && !Array.isArray(b.embeds)) {
      return apiError(res, 400, 'Cannot send an empty message', 50006);
    }

    const mentionData = parseMentions(content);

    // AutoMod
    const automod = await runAutomod({
      guildId: ch.guildId ?? null,
      channelId: ch.id,
      userId: req.user!.id,
      content,
      mentionCount: mentionData.mentions.length + (mentionData.mentionEveryone ? 5 : 0),
    });
    if (automod.blocked) return apiError(res, 403, automod.reason || 'Blocked by AutoMod.', 50036);

    // Reply reference
    let referencedMessageId: string | null = null;
    if (b.referencedMessageId || b.messageReference?.message_id) {
      const refId = String(b.referencedMessageId || b.messageReference?.message_id);
      const ref = await prisma.message.findFirst({ where: { id: refId, channelId: ch.id, deleted: false } });
      if (!ref) return apiError(res, 400, 'Unknown Message', 10008);
      referencedMessageId = ref.id;
    }

    // Embeds
    let embeds: Embed[] = Array.isArray(b.embeds) ? b.embeds.slice(0, 5) : [];
    if (!embeds.length && content) embeds = await buildEmbeds(content);

    // Server-side /gif via Tenor/Giphy if keys exist
    if (/^\/gif\s+/i.test(rawContent)) {
      const q = rawContent.replace(/^\/gif\s+/i, '').trim();
      const { env } = await import('../env');
      try {
        if (env.TENOR_API_KEY) {
          const r = await fetch(`https://tenor.googleapis.com/v2/search?q=${encodeURIComponent(q)}&key=${env.TENOR_API_KEY}&limit=1&media_filter=gif`);
          const j: any = await r.json();
          const gif = j?.results?.[0]?.media_formats?.gif?.url;
          if (gif) {
            content = gif;
            embeds = [{ type: 'gifv', url: gif, image: { url: gif }, provider: 'Tenor' }];
          } else content = `/gif ${q}`;
        } else if (env.GIPHY_API_KEY) {
          const r = await fetch(`https://api.giphy.com/v1/gifs/search?q=${encodeURIComponent(q)}&api_key=${env.GIPHY_API_KEY}&limit=1`);
          const j: any = await r.json();
          const gif = j?.data?.[0]?.images?.original?.url;
          if (gif) {
            content = gif;
            embeds = [{ type: 'gifv', url: gif, image: { url: gif }, provider: 'GIPHY' }];
          } else content = `/gif ${q}`;
        }
      } catch {
        content = `/gif ${q}`;
      }
      const pm = parseMentions(content);
      mentionData.mentions = pm.mentions;
      mentionData.mentionRoles = pm.mentionRoles;
      mentionData.mentionChannels = pm.mentionChannels;
      mentionData.mentionEveryone = pm.mentionEveryone;
    }

    const member = ch.guildId
      ? await prisma.guildMember.findUnique({ where: { guildId_userId: { guildId: ch.guildId, userId: req.user!.id } } })
      : null;

    const created = await prisma.message.create({
      data: {
        id: generateSnowflake(),
        channelId: ch.id,
        guildId: ch.guildId ?? null,
        authorId: req.user!.id,
        memberNick: member?.nick ?? null,
        memberAvatar: member?.avatar ?? null,
        content: content.slice(0, 4000),
        tts,
        mentionEveryone: mentionData.mentionEveryone,
        mentions: mentionData.mentions,
        mentionRoles: mentionData.mentionRoles,
        mentionChannels: mentionData.mentionChannels,
        embeds: embeds as any,
        referencedMessageId,
        poll: poll ?? undefined,
        type: MESSAGE_TYPES.DEFAULT ?? 0,
        attachments: attachments.length ? { connect: attachments.map((a) => ({ id: a.id })) } : undefined,
      },
      include: messageInclude,
    });
    await prisma.channel.update({ where: { id: ch.id }, data: { lastMessageId: created.id } }).catch(() => null);
    if (ch.rateLimitPerUser && ch.rateLimitPerUser > 0) await store().set(`slowmode:${ch.id}:${req.user!.id}`, '1', ch.rateLimitPerUser);

    const serialized = serializeMessage(created, req.user!.id);
    emitToChannel(ch.id, 'message:create', { message: serialized });

    // Mention notifications for users who can view the channel
    const notifyIds = [...new Set([...mentionData.mentions, ...(mentionData.mentionEveryone && ch.guildId ? (await prisma.guildMember.findMany({ where: { guildId: ch.guildId }, select: { userId: true } })).map((m) => m.userId) : [])])].filter((id) => id !== req.user!.id);
    for (const uid of notifyIds) {
      if (/^\d+$/.test(uid)) emitToUser(uid, 'notification:mention', { channelId: ch.id, guildId: ch.guildId ?? null, messageId: created.id, author: publicUser(req.user) });
    }

    res.status(200).json(serialized);
  }),
);

router.patch(
  '/:channelId/messages/:messageId',
  asyncHandler(async (req, res) => {
    const { error, status } = await requireAccess(req.params.channelId, req.user!.id, null);
    if (error) return apiError(res, status, error, status === 404 ? 10003 : 50013);
    const msg = await prisma.message.findFirst({ where: { id: req.params.messageId, channelId: req.params.channelId, deleted: false } });
    if (!msg) return apiError(res, 404, 'Unknown Message', 10008);
    if (msg.authorId !== req.user!.id) return apiError(res, 403, 'Cannot edit a message from another user.', 50005);
    const content = String(req.body?.content ?? '');
    if (!content.trim()) return apiError(res, 400, 'Cannot send an empty message', 50006);
    if (content.length > MAX_CONTENT) return apiError(res, 400, 'Invalid Form Body: Must be 2000 or fewer in length.', 50035);
    const pm = parseMentions(content);
    const automod = await runAutomod({ guildId: msg.guildId, channelId: msg.channelId, userId: req.user!.id, content, mentionCount: pm.mentions.length });
    if (automod.blocked) return apiError(res, 403, automod.reason || 'Blocked by AutoMod.', 50036);
    const updated = await prisma.message.update({
      where: { id: msg.id },
      data: { content, editedTimestamp: new Date(), ...pm },
      include: messageInclude,
    });
    const serialized = serializeMessage(updated, req.user!.id);
    emitToChannel(msg.channelId, 'message:update', { message: serialized });
    res.json(serialized);
  }),
);

router.delete(
  '/:channelId/messages/:messageId',
  asyncHandler(async (req, res) => {
    const { error, status, access } = await requireAccess(req.params.channelId, req.user!.id, null);
    if (error) return apiError(res, status, error, status === 404 ? 10003 : 50013);
    const msg = await prisma.message.findFirst({ where: { id: req.params.messageId, channelId: req.params.channelId, deleted: false } });
    if (!msg) return apiError(res, 404, 'Unknown Message', 10008);
    const canDelete = msg.authorId === req.user!.id || hasPermission(access.permissions, Permissions.MANAGE_MESSAGES);
    if (!canDelete) return apiError(res, 403, 'Missing Permissions', 50013);
    await prisma.message.update({ where: { id: msg.id }, data: { deleted: true, content: '', embeds: [], pinned: false, poll: undefined } });
    emitToChannel(msg.channelId, 'message:delete', { channelId: msg.channelId, messageId: msg.id, guildId: msg.guildId ?? null });
    if (msg.guildId) {
      await writeAudit({ guildId: msg.guildId, actionType: AuditTypes.MESSAGE_DELETE, actorId: req.user!.id, targetId: msg.authorId, options: { channelId: msg.channelId, messageId: msg.id, content: msg.content.slice(0, 100) } });
    }
    res.status(204).end();
  }),
);

router.post(
  '/:channelId/messages/bulk-delete',
  asyncHandler(async (req, res) => {
    const { error, status, access } = await requireAccess(req.params.channelId, req.user!.id, Permissions.MANAGE_MESSAGES);
    if (error) return apiError(res, status, error, status === 404 ? 10003 : 50013);
    const ids: string[] = Array.isArray(req.body?.messages) ? req.body.messages.filter((x: any) => typeof x === 'string') : [];
    if (ids.length < 2 || ids.length > 100) return apiError(res, 400, 'Invalid Form Body: Must be between 2 and 100 messages.', 50035);
    const msgs = await prisma.message.findMany({ where: { id: { in: ids }, channelId: req.params.channelId, deleted: false } });
    const twoWeeks = Date.now() - 14 * 86400_000;
    if (msgs.some((m) => m.createdAt.getTime() < twoWeeks) && access.channel.guildId) {
      return apiError(res, 400, 'You can only bulk delete messages that are under 14 days old.', 50034);
    }
    await prisma.message.updateMany({ where: { id: { in: msgs.map((m) => m.id) } }, data: { deleted: true, content: '', embeds: [], pinned: false } });
    emitToChannel(req.params.channelId, 'message:delete:bulk', { channelId: req.params.channelId, ids: msgs.map((m) => m.id) });
    res.json({ deleted: msgs.length });
  }),
);

// ---------- Reactions ----------

function parseEmojiParam(raw: string): { emojiId: string | null; emojiName: string; animated: boolean } | null {
  const e = decodeURIComponent(raw);
  if (!e) return null;
  const custom = e.match(/^<?(a)?:?([a-zA-Z0-9_]{2,32}):(\d+)>?$/);
  if (custom) return { emojiId: custom[3], emojiName: custom[2], animated: Boolean(custom[1]) };
  if (/^\d+$/.test(e)) return { emojiId: e, emojiName: 'custom', animated: false };
  if (e.length > 32) return null;
  return { emojiId: null, emojiName: e, animated: false };
}

async function reactionUpdate(messageId: string, channelId: string, viewerId: string) {
  const msg = await prisma.message.findUnique({ where: { id: messageId }, include: { reactions: true } });
  if (!msg) return null;
  const reactions = serializeReactions(msg.reactions, viewerId);
  emitToChannel(channelId, 'message:reaction:update', { channelId, messageId, reactions });
  return reactions;
}

router.put(
  '/:channelId/messages/:messageId/reactions/:emoji/@me',
  asyncHandler(async (req, res) => {
    const { error, status } = await requireAccess(req.params.channelId, req.user!.id, Permissions.ADD_REACTIONS);
    if (error) return apiError(res, status, error, status === 404 ? 10003 : 50013);
    const emoji = parseEmojiParam(req.params.emoji);
    if (!emoji) return apiError(res, 400, 'Invalid Form Body', 50035);
    const msg = await prisma.message.findFirst({ where: { id: req.params.messageId, channelId: req.params.channelId, deleted: false } });
    if (!msg) return apiError(res, 404, 'Unknown Message', 10008);
    const existing = await prisma.reaction.findFirst({ where: { messageId: msg.id, userId: req.user!.id, emojiName: emoji.emojiName, emojiId: emoji.emojiId } });
    if (!existing) {
      await prisma.reaction.create({ data: { id: generateSnowflake(), messageId: msg.id, userId: req.user!.id, emojiId: emoji.emojiId, emojiName: emoji.emojiName, animated: emoji.animated } });
    }
    const reactions = await reactionUpdate(msg.id, msg.channelId, req.user!.id);
    res.status(204).json({ ok: true, reactions });
  }),
);

router.delete(
  '/:channelId/messages/:messageId/reactions/:emoji/@me',
  asyncHandler(async (req, res) => {
    const { error, status } = await requireAccess(req.params.channelId, req.user!.id, Permissions.ADD_REACTIONS);
    if (error) return apiError(res, status, error, status === 404 ? 10003 : 50013);
    const emoji = parseEmojiParam(req.params.emoji);
    if (!emoji) return apiError(res, 400, 'Invalid Form Body', 50035);
    const msg = await prisma.message.findFirst({ where: { id: req.params.messageId, channelId: req.params.channelId } });
    if (!msg) return apiError(res, 404, 'Unknown Message', 10008);
    await prisma.reaction.deleteMany({ where: { messageId: msg.id, userId: req.user!.id, emojiName: emoji.emojiName, emojiId: emoji.emojiId } });
    const reactions = await reactionUpdate(msg.id, msg.channelId, req.user!.id);
    res.json({ ok: true, reactions });
  }),
);

router.delete(
  '/:channelId/messages/:messageId/reactions/:emoji/:userId',
  asyncHandler(async (req, res) => {
    const { error, status, access } = await requireAccess(req.params.channelId, req.user!.id, Permissions.MANAGE_MESSAGES);
    if (error) return apiError(res, status, error, status === 404 ? 10003 : 50013);
    void access;
    const emoji = parseEmojiParam(req.params.emoji);
    if (!emoji) return apiError(res, 400, 'Invalid Form Body', 50035);
    const msg = await prisma.message.findFirst({ where: { id: req.params.messageId, channelId: req.params.channelId } });
    if (!msg) return apiError(res, 404, 'Unknown Message', 10008);
    await prisma.reaction.deleteMany({ where: { messageId: msg.id, userId: req.params.userId, emojiName: emoji.emojiName, emojiId: emoji.emojiId } });
    await reactionUpdate(msg.id, msg.channelId, req.user!.id);
    res.json({ ok: true });
  }),
);

router.delete(
  '/:channelId/messages/:messageId/reactions',
  asyncHandler(async (req, res) => {
    const { error, status } = await requireAccess(req.params.channelId, req.user!.id, Permissions.MANAGE_MESSAGES);
    if (error) return apiError(res, status, error, status === 404 ? 10003 : 50013);
    const msg = await prisma.message.findFirst({ where: { id: req.params.messageId, channelId: req.params.channelId } });
    if (!msg) return apiError(res, 404, 'Unknown Message', 10008);
    await prisma.reaction.deleteMany({ where: { messageId: msg.id } });
    await reactionUpdate(msg.id, msg.channelId, req.user!.id);
    res.json({ ok: true });
  }),
);

router.get(
  '/:channelId/messages/:messageId/reactions/:emoji',
  asyncHandler(async (req, res) => {
    const { error, status } = await requireAccess(req.params.channelId, req.user!.id, null);
    if (error) return apiError(res, status, error, status === 404 ? 10003 : 50013);
    const emoji = parseEmojiParam(req.params.emoji);
    if (!emoji) return apiError(res, 400, 'Invalid Form Body', 50035);
    const reactions = await prisma.reaction.findMany({
      where: { messageId: req.params.messageId, emojiName: emoji.emojiName, emojiId: emoji.emojiId },
      include: { user: true },
      orderBy: { createdAt: 'asc' },
    });
    res.json({ users: reactions.map((r) => publicUser(r.user)) });
  }),
);

// ---------- Pins ----------

router.get(
  '/:channelId/pins',
  asyncHandler(async (req, res) => {
    const { error, status } = await requireAccess(req.params.channelId, req.user!.id, null);
    if (error) return apiError(res, status, error, status === 404 ? 10003 : 50013);
    const messages = await prisma.message.findMany({ where: { channelId: req.params.channelId, pinned: true, deleted: false }, orderBy: { createdAt: 'desc' }, take: 50, include: messageInclude });
    res.json({ messages: messages.map((m) => serializeMessage(m, req.user!.id)) });
  }),
);

router.put(
  '/:channelId/pins/:messageId',
  asyncHandler(async (req, res) => {
    const { error, status } = await requireAccess(req.params.channelId, req.user!.id, Permissions.MANAGE_MESSAGES);
    if (error) return apiError(res, status, error, status === 404 ? 10003 : 50013);
    const msg = await prisma.message.findFirst({ where: { id: req.params.messageId, channelId: req.params.channelId, deleted: false } });
    if (!msg) return apiError(res, 404, 'Unknown Message', 10008);
    const updated = await prisma.message.update({ where: { id: msg.id }, data: { pinned: true }, include: messageInclude });
    emitToChannel(msg.channelId, 'message:update', { message: serializeMessage(updated, req.user!.id) });
    emitToChannel(msg.channelId, 'channel:pins:update', { channelId: msg.channelId, messageId: msg.id, pinned: true });
    if (msg.guildId) await writeAudit({ guildId: msg.guildId, actionType: AuditTypes.MESSAGE_PIN, actorId: req.user!.id, targetId: msg.authorId, options: { channelId: msg.channelId, messageId: msg.id } });
    res.status(204).end();
  }),
);

router.delete(
  '/:channelId/pins/:messageId',
  asyncHandler(async (req, res) => {
    const { error, status } = await requireAccess(req.params.channelId, req.user!.id, Permissions.MANAGE_MESSAGES);
    if (error) return apiError(res, status, error, status === 404 ? 10003 : 50013);
    const msg = await prisma.message.findFirst({ where: { id: req.params.messageId, channelId: req.params.channelId, deleted: false } });
    if (!msg) return apiError(res, 404, 'Unknown Message', 10008);
    const updated = await prisma.message.update({ where: { id: msg.id }, data: { pinned: false }, include: messageInclude });
    emitToChannel(msg.channelId, 'message:update', { message: serializeMessage(updated, req.user!.id) });
    emitToChannel(msg.channelId, 'channel:pins:update', { channelId: msg.channelId, messageId: msg.id, pinned: false });
    if (msg.guildId) await writeAudit({ guildId: msg.guildId, actionType: AuditTypes.MESSAGE_UNPIN, actorId: req.user!.id, targetId: msg.authorId, options: { channelId: msg.channelId, messageId: msg.id } });
    res.status(204).end();
  }),
);

// ---------- Poll votes ----------

router.post(
  '/:channelId/messages/:messageId/poll/vote',
  asyncHandler(async (req, res) => {
    const { error, status } = await requireAccess(req.params.channelId, req.user!.id, Permissions.SEND_MESSAGES);
    if (error) return apiError(res, status, error, status === 404 ? 10003 : 50013);
    const msg = await prisma.message.findFirst({ where: { id: req.params.messageId, channelId: req.params.channelId, deleted: false } });
    if (!msg || !msg.poll) return apiError(res, 404, 'Unknown Message', 10008);
    const poll: any = msg.poll;
    if (new Date(poll.expiresAt).getTime() < Date.now()) return apiError(res, 400, 'Poll has ended', 50035);
    const answerId = Number(req.body?.answerId);
    if (!poll.answers?.some((a: any) => a.id === answerId)) return apiError(res, 400, 'Invalid answer', 50035);
    const votes: Record<string, number[]> = poll.votes || {};
    const mine = new Set<number>(votes[req.user!.id] || []);
    if (mine.has(answerId)) mine.delete(answerId);
    else {
      if (!poll.allowMultiselect) mine.clear();
      mine.add(answerId);
    }
    votes[req.user!.id] = [...mine];
    poll.votes = votes;
    const updated = await prisma.message.update({ where: { id: msg.id }, data: { poll }, include: messageInclude });
    const serialized = serializeMessage(updated, req.user!.id);
    emitToChannel(msg.channelId, 'message:update', { message: serialized });
    res.json(serialized);
  }),
);

// ---------- Forwarding ----------

router.post(
  '/:channelId/messages/:messageId/forward',
  asyncHandler(async (req, res) => {
    const { error, status } = await requireAccess(req.params.channelId, req.user!.id, null);
    if (error) return apiError(res, status, error, status === 404 ? 10003 : 50013);
    const src = await prisma.message.findFirst({ where: { id: req.params.messageId, channelId: req.params.channelId, deleted: false }, include: { attachments: true, author: true } });
    if (!src) return apiError(res, 404, 'Unknown Message', 10008);
    const channelIds: string[] = Array.isArray(req.body?.channelIds) ? req.body.channelIds.filter((x: any) => typeof x === 'string') : [];
    if (!channelIds.length) return apiError(res, 400, 'Invalid Form Body', 50035);
    const out: any[] = [];
    for (const targetId of channelIds.slice(0, 5)) {
      const target = await requireAccess(targetId, req.user!.id, Permissions.SEND_MESSAGES);
      if (target.error) continue;
      const created = await prisma.message.create({
        data: {
          id: generateSnowflake(),
          channelId: targetId,
          guildId: target.access.channel.guildId ?? null,
          authorId: req.user!.id,
          content: src.content,
          embeds: src.embeds as any,
          flags: (src.flags ?? 0) | (1 << 2),
          attachments: {
            create: src.attachments.map((a) => ({
              id: generateSnowflake(),
              uploaderId: req.user!.id,
              filename: a.filename,
              contentType: a.contentType,
              size: a.size,
              url: a.url,
              width: a.width,
              height: a.height,
              spoiler: a.spoiler,
              description: a.description,
            })),
          },
        },
        include: messageInclude,
      });
      await prisma.channel.update({ where: { id: targetId }, data: { lastMessageId: created.id } }).catch(() => null);
      const serialized = serializeMessage(created, req.user!.id);
      emitToChannel(targetId, 'message:create', { message: serialized });
      out.push(serialized);
    }
    if (!out.length) return apiError(res, 403, 'Missing Permissions', 50013);
    res.json({ messages: out });
  }),
);

// ---------- Threads ----------

async function createThread(req: any, res: any, opts: { channelId: string; name: string; messageId?: string | null; type?: number; autoArchiveDuration?: number; rateLimitPerUser?: number }) {
  const chAccess = await getChannelAccess(opts.channelId, req.user!.id);
  if (!chAccess) return apiError(res, 404, 'Unknown Channel', 10003);
  const parent = chAccess.channel;
  if (!parent.guildId || ![CHANNEL_TYPES.TEXT, CHANNEL_TYPES.ANNOUNCEMENT, CHANNEL_TYPES.FORUM, CHANNEL_TYPES.RULES].includes(parent.type as any)) {
    return apiError(res, 400, 'Threads can only be created in text or forum channels', 50035);
  }
  const type = opts.type === CHANNEL_TYPES.PRIVATE_THREAD ? CHANNEL_TYPES.PRIVATE_THREAD : CHANNEL_TYPES.PUBLIC_THREAD;
  const need = type === CHANNEL_TYPES.PRIVATE_THREAD ? Permissions.CREATE_PRIVATE_THREADS : Permissions.CREATE_PUBLIC_THREADS;
  if (!hasPermission(chAccess.permissions, Permissions.SEND_MESSAGES_IN_THREADS) && !hasPermission(chAccess.permissions, Permissions.CREATE_PUBLIC_THREADS)) return apiError(res, 403, 'Missing Permissions', 50013);
  if (type === CHANNEL_TYPES.PRIVATE_THREAD && !hasPermission(chAccess.permissions, need) && !hasPermission(chAccess.permissions, Permissions.MANAGE_THREADS)) return apiError(res, 403, 'Missing Permissions', 50013);
  if (type === CHANNEL_TYPES.PUBLIC_THREAD && !hasPermission(chAccess.permissions, Permissions.CREATE_PUBLIC_THREADS) && !hasPermission(chAccess.permissions, Permissions.MANAGE_THREADS)) return apiError(res, 403, 'Missing Permissions', 50013);

  let srcMessage: any = null;
  if (opts.messageId) {
    srcMessage = await prisma.message.findFirst({ where: { id: opts.messageId, channelId: parent.id, deleted: false } });
    if (!srcMessage) return apiError(res, 404, 'Unknown Message', 10008);
    if (srcMessage.threadId) return apiError(res, 400, 'Message already has a thread', 50035);
  }
  const name = String(opts.name || (srcMessage ? srcMessage.content.slice(0, 40) : '') || 'New Thread').trim().slice(0, 100) || 'New Thread';
  const threadId = generateSnowflake();
  const thread = await prisma.channel.create({
    data: {
      id: threadId,
      guildId: parent.guildId,
      type,
      name,
      parentId: parent.id,
      ownerId: req.user!.id,
      defaultAutoArchiveDuration: opts.autoArchiveDuration ?? parent.defaultAutoArchiveDuration ?? 1440,
      rateLimitPerUser: opts.rateLimitPerUser ?? parent.defaultThreadRateLimitPerUser ?? 0,
      lastMessageId: srcMessage?.id ?? null,
      threadMembers: {
        create: [
          { id: generateSnowflake(), userId: req.user!.id, flags: 1 },
          ...(srcMessage && srcMessage.authorId !== req.user!.id ? [{ id: generateSnowflake(), userId: srcMessage.authorId }] : []),
        ],
      },
    },
    include: { overwrites: true },
  });
  if (srcMessage) {
    await prisma.message.update({ where: { id: srcMessage.id }, data: { threadId: thread.id } }).catch(() => null);
    await prisma.channel.update({ where: { id: parent.id }, data: { lastMessageId: srcMessage.id } }).catch(() => null);
    const updatedMsg = await getMessageForViewer(srcMessage.id, req.user!.id);
    if (updatedMsg) emitToChannel(parent.id, 'message:update', { message: updatedMsg });
  }
  const serialized = serializeChannel(thread, { permissions: chAccess.permissions.toString() });
  emitToGuild(parent.guildId, 'channel:create', { channel: { ...serialized, parentId: parent.id }, guildId: parent.guildId });
  await makeSocketsJoinChannel(thread.id);
  await writeAudit({ guildId: parent.guildId, actionType: AuditTypes.THREAD_CREATE, actorId: req.user!.id, targetId: thread.id, changes: [{ key: 'name', newValue: name }] });
  return res.json({ channel: serialized, new_message: undefined });
}

router.post(
  '/:channelId/threads',
  asyncHandler(async (req, res) => {
    const b = req.body || {};
    return createThread(req, res, { channelId: req.params.channelId, name: b.name, messageId: b.messageId ?? null, type: b.type, autoArchiveDuration: b.autoArchiveDuration });
  }),
);

router.post(
  '/:channelId/messages/:messageId/threads',
  asyncHandler(async (req, res) => {
    const b = req.body || {};
    return createThread(req, res, { channelId: req.params.channelId, name: b.name, messageId: req.params.messageId, type: b.type, autoArchiveDuration: b.autoArchiveDuration });
  }),
);

router.get(
  '/:channelId/threads',
  asyncHandler(async (req, res) => {
    const { error, status } = await requireAccess(req.params.channelId, req.user!.id, null);
    if (error) return apiError(res, status, error, status === 404 ? 10003 : 50013);
    const threads = await prisma.channel.findMany({ where: { parentId: req.params.channelId, type: { in: THREAD_TYPES as any } }, orderBy: { createdAt: 'desc' }, include: { overwrites: true, threadMembers: true } });
    const out = [];
    for (const t of threads) {
      if (t.type === CHANNEL_TYPES.PRIVATE_THREAD && !t.threadMembers.some((m) => m.userId === req.user!.id)) continue;
      const access = await getChannelAccess(t.id, req.user!.id);
      out.push(serializeChannel(t, { permissions: access ? access.permissions.toString() : '0', threads: undefined }));
    }
    res.json({ threads: out });
  }),
);

router.put(
  '/:channelId/thread-members/@me',
  asyncHandler(async (req, res) => {
    const access = await getChannelAccess(req.params.channelId, req.user!.id);
    if (!access) return apiError(res, 404, 'Unknown Channel', 10003);
    const ch = access.channel;
    if (!THREAD_TYPES.includes(ch.type)) return apiError(res, 400, 'Channel is not a thread', 50035);
    if (ch.type === CHANNEL_TYPES.PRIVATE_THREAD && !hasPermission(access.permissions, Permissions.MANAGE_THREADS)) return apiError(res, 403, 'Missing Permissions', 50013);
    await prisma.threadMember.upsert({
      where: { threadId_userId: { threadId: ch.id, userId: req.user!.id } },
      create: { id: generateSnowflake(), threadId: ch.id, userId: req.user!.id },
      update: {},
    });
    await makeSocketsJoinChannel(ch.id);
    res.json({ ok: true });
  }),
);

router.delete(
  '/:channelId/thread-members/@me',
  asyncHandler(async (req, res) => {
    await prisma.threadMember.deleteMany({ where: { threadId: req.params.channelId, userId: req.user!.id } });
    res.json({ ok: true });
  }),
);

export default router;

// ============================================================
// Uploads (mounted at /api/upload)
// ============================================================

export const uploadRouter = Router();
uploadRouter.use(requireAuth);
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024, files: 10 } });

uploadRouter.post(
  '/attachments',
  rateLimit('upload', 40, 60),
  upload.array('files', 10),
  asyncHandler(async (req, res) => {
    const files = (req.files as Express.Multer.File[]) || [];
    if (!files.length) return apiError(res, 400, 'No files uploaded', 50035);
    const out = [];
    for (const f of files) {
      const contentType = f.mimetype || 'application/octet-stream';
      const stored = await storeBuffer('attachments', f.originalname || 'file', contentType, f.buffer);
      const isImage = contentType.startsWith('image/');
      const dims = isImage ? imageDimensions(f.buffer, contentType) : null;
      const spoiler = /^SPOILER_/i.test(f.originalname || '');
      const filename = (f.originalname || 'file').slice(0, 200);
      const row = await prisma.attachment.create({
        data: {
          id: generateSnowflake(),
          uploaderId: req.user!.id,
          filename,
          contentType,
          size: f.size,
          url: stored.url,
          width: dims?.width ?? null,
          height: dims?.height ?? null,
          spoiler,
        },
      });
      out.push({ ...serializeAttachments([row])[0], key: stored.key });
    }
    res.json({ attachments: out });
  }),
);

// ============================================================
// Search (mounted at /api/search)
// ============================================================

export const searchRouter = Router();
searchRouter.use(requireAuth);

searchRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const q = String(req.query.q || '').trim();
    const guildId = req.query.guildId ? String(req.query.guildId) : null;
    const channelId = req.query.channelId ? String(req.query.channelId) : null;
    const authorId = req.query.authorId ? String(req.query.authorId) : null;
    const mentions = req.query.mentions ? String(req.query.mentions) : null;
    const has = req.query.has ? String(req.query.has) : null;
    const before = req.query.before ? String(req.query.before) : null;
    const after = req.query.after ? String(req.query.after) : null;
    const pinned = req.query.pinned === 'true' || req.query.pinned === '1';
    const limit = Math.min(Math.max(Number(req.query.limit) || 25, 1), 50);
    const offset = Math.max(Number(req.query.offset) || 0, 0);

    let channelIds: string[] = [];
    if (channelId) {
      const access = await getChannelAccess(channelId, req.user!.id);
      if (!access || (access.permissions & Permissions.VIEW_CHANNEL) === 0n) return apiError(res, 404, 'Unknown Channel', 10003);
      channelIds = [channelId];
    } else if (guildId) {
      const ctx = await getMemberContext(guildId, req.user!.id);
      if (!ctx) return apiError(res, 404, 'Unknown Guild', 10004);
      const channels = await prisma.channel.findMany({ where: { guildId, type: { not: CHANNEL_TYPES.CATEGORY } }, include: { overwrites: true } });
      const { computeChannelPermissions } = await import('../permissions');
      for (const ch of channels) {
        const perms = await computeChannelPermissions(ch, ctx);
        if ((perms & Permissions.VIEW_CHANNEL) !== 0n) channelIds.push(ch.id);
      }
    } else {
      const memberships = await prisma.guildMember.findMany({ where: { userId: req.user!.id }, select: { guildId: true } });
      const { computeChannelPermissions } = await import('../permissions');
      for (const m of memberships) {
        const ctx = await getMemberContext(m.guildId, req.user!.id);
        if (!ctx) continue;
        const channels = await prisma.channel.findMany({ where: { guildId: m.guildId, type: { not: CHANNEL_TYPES.CATEGORY } }, include: { overwrites: true } });
        for (const ch of channels) {
          const perms = await computeChannelPermissions(ch, ctx);
          if ((perms & Permissions.VIEW_CHANNEL) !== 0n) channelIds.push(ch.id);
        }
      }
      const dms = await prisma.channel.findMany({ where: { type: { in: [CHANNEL_TYPES.DM, CHANNEL_TYPES.GROUP_DM] }, OR: [{ recipients: { some: { userId: req.user!.id } } }, { ownerId: req.user!.id }] }, select: { id: true } });
      channelIds.push(...dms.map((d) => d.id));
    }
    if (!channelIds.length) return res.json({ messages: [], total: 0 });

    const where: any = { channelId: { in: channelIds }, deleted: false };
    if (q) {
      const or: any[] = [{ content: { contains: q, mode: 'insensitive' } }];
      where.OR = or;
    }
    if (authorId) where.authorId = authorId;
    if (pinned) where.pinned = true;
    if (mentions) where.mentions = { has: mentions };
    if (before) {
      const b = await prisma.message.findUnique({ where: { id: before } });
      if (b) where.createdAt = { ...(where.createdAt || {}), lt: b.createdAt };
    }
    if (after) {
      const a = await prisma.message.findUnique({ where: { id: after } });
      if (a) where.createdAt = { ...(where.createdAt || {}), gt: a.createdAt };
    }
    if (has === 'image') where.attachments = { some: { contentType: { startsWith: 'image/' } } };
    else if (has === 'video') where.attachments = { some: { contentType: { startsWith: 'video/' } } };
    else if (has === 'sound' || has === 'audio') where.attachments = { some: { contentType: { startsWith: 'audio/' } } };
    else if (has === 'file') where.attachments = { some: {} };
    else if (has === 'link') where.content = { contains: 'http', mode: 'insensitive' };

    const [total, messages] = await Promise.all([
      prisma.message.count({ where }),
      prisma.message.findMany({ where, orderBy: { createdAt: 'desc' }, skip: offset, take: limit, include: messageInclude }),
    ]);
    const channels = await prisma.channel.findMany({ where: { id: { in: [...new Set(messages.map((m) => m.channelId))] } }, select: { id: true, name: true, guildId: true, type: true, recipients: { include: { user: true } } } });
    res.json({
      total,
      messages: messages.map((m) => serializeMessage(m, req.user!.id)),
      channels: channels.map((c) => serializeChannel(c)),
    });
  }),
);
