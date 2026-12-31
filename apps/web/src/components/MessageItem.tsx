import React, { useMemo, useState } from 'react';
import clsx from 'clsx';
import { CHANNEL_TYPES, MESSAGE_TYPES, Permissions, formatBytes, hasPermission, shortcodeToEmoji, type Embed, type Message, type UserPublic } from '@discord-clone/shared';
import { useStore } from '../store/useStore';
import { toggleReaction } from '../store/bindings';
import { MessageMarkdown } from './Markdown';
import { Avatar, formatMessageTime, dayLabel } from './common';
import { ContextMenu, type MenuItem } from './ContextMenu';
import { EmojiPicker, type PickedEmoji } from './EmojiPicker';
import { api, del, errMessage } from '../lib/api';
import { voice } from '../lib/voice';

function memberInfo(guildId: string | null | undefined, userId: string) {
  if (!guildId) return null;
  const g = useStore.getState().guilds[guildId];
  if (!g?.members) return null;
  return g.members.find((m) => m.user.id === userId) || null;
}

function topRoleColor(guildId: string | null | undefined, roleIds: string[]) {
  if (!guildId) return null;
  const g = useStore.getState().guilds[guildId];
  if (!g) return null;
  const role = g.roles.filter((r) => roleIds.includes(r.id) && r.color).sort((a, b) => b.position - a.position)[0];
  return role?.color || null;
}

export function displayNameFor(msg: Message) {
  const m = msg.member || memberInfo(msg.guildId, msg.author.id);
  return m?.nick || msg.author.globalName || msg.author.username;
}

export function useChannelPerms(guildId: string | null | undefined, channelId: string | null | undefined) {
  return useMemo(() => {
    const s = useStore.getState();
    if (!guildId) return BigInt('0xffffffffffffffff');
    const g = s.guilds[guildId];
    const ch = g?.channels.find((c) => c.id === channelId) || g?.channels.flatMap((c) => c.threads || []).find((t) => t.id === channelId);
    return BigInt(ch?.permissions || g?.permissions || '0');
  }, [guildId, channelId, useStore.getState().guilds]);
}

function EmojiView({ emoji, guildId, size = 22 }: { emoji: { id: string | null; name: string; animated?: boolean }; guildId?: string | null; size?: number }) {
  const g = guildId ? useStore.getState().guilds[guildId] : null;
  const custom = emoji.id ? g?.emojis.find((e) => e.id === emoji.id) : null;
  if (emoji.id && custom?.url) return <img src={custom.url} alt={emoji.name} title={`:${emoji.name}:`} className="inline-block" style={{ width: size, height: size }} />;
  if (!emoji.id) {
    const uni = shortcodeToEmoji(emoji.name);
    if (uni) return <span style={{ fontSize: size - 2, lineHeight: 1 }}>{uni}</span>;
  }
  return <span className="text-xs">{emoji.id ? `:${emoji.name}:` : emoji.name}</span>;
}

function ReactionBar({ message, channelId }: { message: Message; channelId: string }) {
  const [picker, setPicker] = useState(false);
  const guildId = message.guildId;
  const user = useStore((s) => s.user);
  const guild = useStore((s) => (guildId ? s.guilds[guildId] : null));
  const reactions = message.reactions || [];
  const canReact = true;
  const addReaction = async (e: PickedEmoji) => {
    setPicker(false);
    const existing = reactions.find((r) => (r.emoji.id || null) === (e.id || null) && r.emoji.name === e.name);
    await toggleReaction(channelId, message.id, { id: e.id, name: e.name }, Boolean(existing?.me));
  };
  if (!reactions.length && !canReact) return null;
  return (
    <div className="relative mt-1 flex flex-wrap items-center gap-1">
      {reactions.map((r) => {
        const key = `${r.emoji.id || 'u'}:${r.emoji.name}`;
        const users = r.users || [];
        const names = users
          .slice(0, 8)
          .map((uid) => {
            const m = message.guildId ? memberInfo(message.guildId, uid) : null;
            const rel = useStore.getState().relationships.find((x) => x.id === uid);
            return m?.nick || m?.user.globalName || m?.user.username || rel?.user.globalName || rel?.user.username || 'Someone';
          })
          .join(', ');
        return (
          <button
            key={key}
            onClick={async (e) => {
              e.stopPropagation();
              await toggleReaction(channelId, message.id, { id: r.emoji.id, name: r.emoji.name }, r.me);
            }}
            onContextMenu={(e) => {
              e.preventDefault();
            }}
            title={`${names}${users.length > 8 ? ` and ${users.length - 8} more` : ''} reacted with :${r.emoji.name}:`}
            className={clsx(
              'flex h-[26px] min-w-[34px] items-center gap-1 rounded border px-[6px] text-[13px] font-semibold transition-colors',
              r.me ? 'border-dc-blurple bg-dc-blurple/20 text-[#c9cdfb]' : 'border-transparent bg-white/[0.06] text-dc-textMuted hover:border-dc-blurple/60 hover:bg-white/10',
            )}
          >
            <EmojiView emoji={r.emoji} guildId={guildId} size={16} />
            <span>{r.count}</span>
          </button>
        );
      })}
      <button
        title="Add Reaction"
        onClick={(e) => {
          e.stopPropagation();
          setPicker((v) => !v);
        }}
        className="flex h-[26px] w-[30px] items-center justify-center rounded border border-transparent bg-white/[0.06] text-dc-textMuted hover:border-dc-blurple/60 hover:text-dc-header"
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="9" />
          <path d="M8.5 14.5s1.3 1.8 3.5 1.8 3.5-1.8 3.5-1.8" />
          <circle cx="9" cy="9.5" r="1" fill="currentColor" stroke="none" />
          <circle cx="15" cy="9.5" r="1" fill="currentColor" stroke="none" />
        </svg>
      </button>
      {picker && (
        <div className="absolute left-0 top-8 z-50">
          <EmojiPicker guildId={guildId} onPick={(e) => void addReaction(e)} onClose={() => setPicker(false)} />
        </div>
      )}
      <span className="hidden">{guild?.name}{user?.id}</span>
    </div>
  );
}

function Attachments({ message }: { message: Message }) {
  const setLightbox = useStore((s) => s.setLightbox);
  if (!message.attachments?.length) return null;
  const images = message.attachments.filter((a) => (a.contentType || '').startsWith('image/'));
  const others = message.attachments.filter((a) => !(a.contentType || '').startsWith('image/'));
  return (
    <div className="mt-2 space-y-2">
      {images.length > 0 && (
        <div className={clsx('flex flex-wrap gap-2', images.length === 1 ? '' : 'max-w-[560px]')}>
          {images.map((a) => (
            <button key={a.id} onClick={() => setLightbox(a.url)} className="group relative overflow-hidden rounded-lg" title={a.filename}>
              <img
                src={a.url}
                alt={a.filename}
                loading="lazy"
                className={clsx('block max-h-[360px] max-w-[min(100%,460px)] rounded-lg bg-black/30 object-contain', a.spoiler && 'blur-2xl hover:blur-2xl')}
                style={{ minWidth: 80, minHeight: 60 }}
                onError={(e) => ((e.target as HTMLImageElement).style.display = 'none')}
              />
              {a.spoiler && <span className="absolute inset-0 flex items-center justify-center bg-black/50 text-xs font-bold uppercase text-white">Spoiler — click to view</span>}
            </button>
          ))}
        </div>
      )}
      {others.map((a) => {
        const isVideo = (a.contentType || '').startsWith('video/');
        const isAudio = (a.contentType || '').startsWith('audio/');
        if (isVideo)
          return (
            <video key={a.id} src={a.url} controls className="max-h-[360px] max-w-[min(100%,460px)] rounded-lg bg-black" preload="metadata">
              <a href={a.url}>{a.filename}</a>
            </video>
          );
        if (isAudio)
          return (
            <div key={a.id} className="max-w-[460px] rounded-lg bg-dc-embed p-3">
              <div className="mb-2 text-[13px] font-medium text-dc-header">{a.filename}</div>
              <audio src={a.url} controls className="w-full" preload="metadata" />
            </div>
          );
        return (
          <a key={a.id} href={a.url} target="_blank" rel="noreferrer" download className="flex max-w-[420px] items-center gap-3 rounded-lg border border-dc-divider bg-dc-embed px-3 py-2.5 hover:border-dc-textMuted">
            <svg width="28" height="28" viewBox="0 0 24 24" fill="currentColor" className="shrink-0 text-dc-textMuted">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6Zm0 2.5L17.5 8H14V4.5Z" />
            </svg>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[15px] font-medium text-dc-header">{a.filename}</div>
              <div className="text-xs text-dc-textMuted">{formatBytes(a.size)}</div>
            </div>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-dc-textMuted">
              <path d="M12 3v12m0 0 4-4m-4 4-4-4M4 21h16" />
            </svg>
          </a>
        );
      })}
    </div>
  );
}

function EmbedCard({ embed }: { embed: Embed }) {
  const color = embed.color || '#5865f2';
  const mediaUrl = embed.video?.url || embed.image?.url;
  const isVideo = embed.video?.url && /\.(mp4|webm|mov)/i.test(embed.video.url);
  return (
    <div className="mt-2 max-w-[520px] rounded border-l-4 bg-dc-embed p-3" style={{ borderColor: color }}>
      {(embed.provider || embed.siteName || embed.author) && (
        <div className="mb-1 flex items-center gap-2 text-xs text-dc-text">
          {embed.author?.iconUrl && <img src={embed.author.iconUrl} alt="" className="h-5 w-5 rounded-full" />}
          <span className="font-medium">{embed.author?.name || embed.siteName || embed.provider}</span>
        </div>
      )}
      {embed.title && (
        <div className="mb-1 text-[15px] font-semibold leading-snug">
          {embed.url ? (
            <a href={embed.url} target="_blank" rel="noreferrer" className="text-[#00a8fc] hover:underline">
              {embed.title}
            </a>
          ) : (
            embed.title
          )}
        </div>
      )}
      {embed.description && <div className="whitespace-pre-wrap break-words text-[13px] leading-[18px] text-dc-text">{embed.description}</div>}
      {embed.fields && embed.fields.length > 0 && (
        <div className="mt-2 grid grid-cols-3 gap-x-4 gap-y-2">
          {embed.fields.map((f, i) => (
            <div key={i} className={f.inline ? 'col-span-1' : 'col-span-3'}>
              <div className="text-[13px] font-semibold text-dc-header">{f.name}</div>
              <div className="whitespace-pre-wrap text-[13px] text-dc-text">{f.value}</div>
            </div>
          ))}
        </div>
      )}
      {mediaUrl && (
        <div className="mt-2">
          {isVideo ? (
            <video src={mediaUrl} controls className="max-h-[300px] max-w-full rounded" />
          ) : (
            <a href={embed.url || mediaUrl} target="_blank" rel="noreferrer">
              <img src={mediaUrl} alt={embed.title || 'embed'} className="max-h-[300px] max-w-full rounded object-contain" onError={(e) => ((e.target as HTMLImageElement).style.display = 'none')} />
            </a>
          )}
        </div>
      )}
      {embed.footer?.text && <div className="mt-2 text-xs text-dc-textMuted">{embed.footer.text}</div>}
    </div>
  );
}

function PollCard({ message, channelId }: { message: Message; channelId: string }) {
  const poll = message.poll!;
  const user = useStore((s) => s.user);
  const upsert = useStore((s) => s.upsertMessage);
  const toast = useStore((s) => s.toast);
  const votes = poll.votes || {};
  const myVotes = user ? votes[user.id] || [] : [];
  const totalVotes = Object.values(votes).reduce((a, b) => a + b.length, 0);
  const ended = new Date(poll.expiresAt).getTime() < Date.now();
  const vote = async (answerId: number) => {
    try {
      const updated = await api<Message>(`/api/channels/${channelId}/messages/${message.id}/poll/vote`, { method: 'POST', body: { answerId } });
      upsert(updated);
    } catch (e) {
      toast(errMessage(e), 'error');
    }
  };
  return (
    <div className="mt-2 max-w-[480px] rounded-lg border border-dc-divider bg-dc-embed p-4">
      <div className="mb-1 text-[15px] font-semibold text-dc-header">{poll.question}</div>
      <div className="mb-3 text-xs text-dc-textMuted">
        {ended ? 'Final results' : 'Vote in the poll'} · {totalVotes} vote{totalVotes === 1 ? '' : 's'}
      </div>
      <div className="space-y-2">
        {poll.answers.map((a) => {
          const count = Object.values(votes).filter((v) => v.includes(a.id)).length;
          const pct = totalVotes ? Math.round((count / totalVotes) * 100) : 0;
          const mine = myVotes.includes(a.id);
          return (
            <button
              key={a.id}
              disabled={ended}
              onClick={() => void vote(a.id)}
              className={clsx('relative flex w-full items-center justify-between overflow-hidden rounded border px-3 py-2 text-left text-sm', mine ? 'border-dc-blurple text-dc-header' : 'border-dc-divider text-dc-text hover:border-dc-textMuted', ended && 'cursor-default')}
            >
              {(ended || mine) && <span className="absolute inset-y-0 left-0 bg-dc-blurple/25" style={{ width: `${pct}%` }} />}
              <span className="relative z-10 flex items-center gap-2">
                {mine && <span className="text-dc-blurple">●</span>}
                {a.text}
              </span>
              {(ended || mine) && <span className="relative z-10 text-xs font-medium text-dc-textMuted">{pct}% · {count}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}

interface MessageItemProps {
  message: Message;
  channelId: string;
  grouped: boolean;
  showDate?: boolean;
  onJump?: (messageId: string) => void;
  highlight?: boolean;
  compact?: boolean;
}

export function MessageItem({ message, channelId, grouped, showDate, onJump, highlight, compact }: MessageItemProps) {
  const currentUser = useStore((s) => s.user)!;
  const guild = useStore((s) => (message.guildId ? s.guilds[message.guildId] : null));
  const openModal = useStore((s) => s.openModal);
  const setReplyTo = useStore((s) => s.setReplyTo);
  const setEditingId = useStore((s) => s.setEditingId);
  const openThread = useStore((s) => s.openThread);
  const toast = useStore((s) => s.toast);
  const setThreadChannel = useStore((s) => s.openThread);
  const [floatMenu, setFloatMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
  const [quickReact, setQuickReact] = useState(false);
  const [threadBusy, setThreadBusy] = useState(false);

  const isSystem = ![0, 19].includes(message.type);
  const member = message.member || memberInfo(message.guildId, message.author.id);
  const name = member?.nick || message.author.globalName || message.author.username;
  const color = topRoleColor(message.guildId, member?.roles || []);
  const perms = guild ? BigInt((guild.channels.find((c) => c.id === channelId) || guild.channels.flatMap((c) => c.threads || []).find((t) => t.id === channelId))?.permissions || guild.permissions || '0') : null;
  const isAdmin = Boolean(perms !== null && hasPermission(perms!, Permissions.ADMINISTRATOR));
  const canManage = perms === null || isAdmin || hasPermission(perms, Permissions.MANAGE_MESSAGES);
  const isOwn = message.author.id === currentUser.id;
  const canDelete = isOwn || canManage;
  const canPin = perms === null || isAdmin || hasPermission(perms, Permissions.MANAGE_MESSAGES);
  const canThread = guild ? isAdmin || hasPermission(perms || 0n, Permissions.CREATE_PUBLIC_THREADS) : false;
  const mentionedMe = Boolean(currentUser && (message.mentions.includes(currentUser.id) || (message.mentionEveryone && !isOwn)));

  const copyText = () => {
    void navigator.clipboard?.writeText(message.content || '');
    toast('Message copied.', 'success');
  };

  const startThread = async () => {
    if (threadBusy) return;
    setThreadBusy(true);
    try {
      const res = await api<{ channel: any }>(`/api/channels/${channelId}/messages/${message.id}/threads`, { method: 'POST', body: { name: (message.content || 'New Thread').slice(0, 60) || 'New Thread' } });
      if (res.channel) setThreadChannel(res.channel.id);
    } catch (e) {
      toast(errMessage(e), 'error');
    } finally {
      setThreadBusy(false);
    }
  };

  const menuItems = (): MenuItem[] => {
    const items: MenuItem[] = [];
    items.push({ label: 'Reply', onClick: () => setReplyTo(message) });
    items.push({ label: 'Add Reaction', onClick: () => setQuickReact(true) });
    if (isOwn && !message.interaction) items.push({ label: 'Edit Message', onClick: () => setEditingId(message.id) });
    if (message.thread) items.push({ label: 'View Thread', onClick: () => setThreadChannel(message.thread!.id) });
    else if (canThread && message.type === 0) items.push({ label: 'Create Thread', onClick: () => void startThread() });
    items.push({ separator: true, label: '' });
    items.push({
      label: 'Forward Message',
      onClick: () => openModal('forward', { message, channelId }),
    });
    items.push({ label: 'Copy Text', onClick: copyText });
    items.push({ label: 'Copy Message Link', onClick: () => { void navigator.clipboard?.writeText(`${window.location.origin}/channels/${message.guildId || '@me'}/${channelId}/${message.id}`); toast('Link copied.', 'success'); } });
    items.push({ label: 'Copy Message ID', onClick: () => void navigator.clipboard?.writeText(message.id) });
    if (canPin) {
      items.push({
        label: message.pinned ? 'Unpin Message' : 'Pin Message',
        onClick: async () => {
          try {
            if (message.pinned) await api(`/api/channels/${channelId}/pins/${message.id}`, { method: 'DELETE' });
            else await api(`/api/channels/${channelId}/pins/${message.id}`, { method: 'PUT' });
            toast(message.pinned ? 'Message unpinned.' : 'Message pinned.', 'success');
          } catch (e) {
            toast(errMessage(e), 'error');
          }
        },
      });
    }
    if (canDelete) {
      items.push({ separator: true, label: '' });
      items.push({
        label: 'Delete Message',
        danger: true,
        onClick: async () => {
          try {
            await api(`/api/channels/${channelId}/messages/${message.id}`, { method: 'DELETE' });
          } catch (e) {
            toast(errMessage(e), 'error');
          }
        },
      });
    }
    return items;
  };

  const openMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    setFloatMenu({ x: e.clientX, y: e.clientY, items: menuItems() });
  };

  const [hoverY, setHoverY] = useState(0);
  void hoverY;

  // System messages (join, boost, pinned notice, thread created)
  if (isSystem) {
    return (
      <div className={clsx('dc-msg relative py-1 pl-[72px] pr-12 text-[15px] leading-[22px] text-dc-textMuted hover:bg-dc-chatHover/40', highlight && 'dc-jump-highlight')} onContextMenu={openMenu}>
        {showDate && <DateDivider iso={message.createdAt} />}
        <span className="mr-2 inline-flex h-[18px] align-middle text-dc-textMuted">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2 3 6v6c0 5 3.8 9.3 9 10 5.2-.7 9-5 9-10V6l-9-4Z" /></svg>
        </span>
        <span className="mr-1.5 inline-flex items-center gap-1 align-middle">
          <Avatar user={message.author} size={16} showStatus={false} />
          <span className="font-medium text-dc-text" style={{ color: color || undefined }} onClick={(e) => openModal('profile', { userId: message.author.id, guildId: message.guildId })}>
            {name}
          </span>
        </span>
        <MessageMarkdown content={message.content} guildId={message.guildId} className="inline" />
        <span className="ml-1.5 text-xs text-dc-textMuted">{formatMessageTime(message.createdAt)}</span>
        {floatMenu && <FloatingMenu menu={floatMenu} onClose={() => setFloatMenu(null)} />}
      </div>
    );
  }

  return (
    <>
      {showDate && <DateDivider iso={message.createdAt} />}
      <div
        className={clsx(
          'dc-msg group relative py-[2px] pl-[72px] pr-12 transition-colors hover:bg-dc-chatHover/60',
          grouped ? '' : 'mt-[14px]',
          mentionedMe && 'border-l-2 border-[#f0b232] bg-[#f0b232]/[0.06] hover:bg-[#f0b232]/[0.1]',
          highlight && 'dc-jump-highlight',
        )}
        onContextMenu={openMenu}
      >
        {/* Hover toolbar */}
        <div className="dc-msg-actions absolute -top-4 right-4 z-20 flex items-center overflow-hidden rounded-lg border border-black/20 bg-dc-channel shadow-dc-elevation-low">
          <button title="Add Reaction" onClick={() => setQuickReact((v) => !v)} className="flex h-[32px] w-[34px] items-center justify-center text-dc-textMuted hover:bg-dc-channelHover hover:text-dc-header">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="9" />
              <path d="M8.5 14.5s1.3 1.8 3.5 1.8 3.5-1.8 3.5-1.8" />
              <circle cx="9" cy="9.5" r="1" fill="currentColor" stroke="none" />
              <circle cx="15" cy="9.5" r="1" fill="currentColor" stroke="none" />
            </svg>
          </button>
          <button title="Reply" onClick={() => setReplyTo(message)} className="flex h-[32px] w-[34px] items-center justify-center text-dc-textMuted hover:bg-dc-channelHover hover:text-dc-header">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
              <path d="M10 4 2 11l8 7v-4.5c5 0 8.5 1.5 11 5-1-6-4-11-11-12V4Z" />
            </svg>
          </button>
          {message.thread && (
            <button title="View Thread" onClick={() => setThreadChannel(message.thread!.id)} className="flex h-[32px] w-[34px] items-center justify-center text-dc-textMuted hover:bg-dc-channelHover hover:text-dc-header">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M4 4h16a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1h-4v3.3a.7.7 0 0 1-1.14.54L10.5 17H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Z" /></svg>
            </button>
          )}
          {isOwn && (
            <button title="Edit" onClick={() => setEditingId(message.id)} className="flex h-[32px] w-[34px] items-center justify-center text-dc-textMuted hover:bg-dc-channelHover hover:text-dc-header">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25ZM20.71 7.04a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83Z" /></svg>
            </button>
          )}
          <button title="More" onClick={(e) => { e.preventDefault(); const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); setFloatMenu({ x: r.right, y: r.bottom, items: menuItems() }); }} className="flex h-[32px] w-[34px] items-center justify-center text-dc-textMuted hover:bg-dc-channelHover hover:text-dc-header">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" /></svg>
          </button>
        </div>

        {quickReact && (
          <div className="absolute right-4 top-8 z-50">
            <EmojiPicker
              guildId={message.guildId}
              onClose={() => setQuickReact(false)}
              onPick={async (e) => {
                setQuickReact(false);
                const existing = (message.reactions || []).find((r) => (r.emoji.id || null) === (e.id || null) && r.emoji.name === e.name);
                await toggleReaction(channelId, message.id, { id: e.id, name: e.name }, Boolean(existing?.me));
              }}
            />
          </div>
        )}

        {/* Avatar for first message of a group */}
        {!grouped ? (
          <button className="absolute left-4 top-[3px] h-10 w-10" onClick={(e) => openModal('profile', { userId: message.author.id, guildId: message.guildId, x: e.clientX, y: e.clientY })} title={name}>
            <Avatar user={message.author} size={40} showStatus={false} />
          </button>
        ) : (
          <span className="absolute left-4 top-[3px] hidden w-10 text-right text-[11px] leading-[22px] text-dc-textMuted group-hover:inline">{new Date(message.createdAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</span>
        )}

        <div className="min-w-0">
          {!grouped && (
            <div className="flex flex-wrap items-baseline gap-x-2">
              <button
                onClick={(e) => openModal('profile', { userId: message.author.id, guildId: message.guildId, x: e.clientX, y: e.clientY })}
                className="text-[16px] font-medium leading-[22px] hover:underline"
                style={{ color: color || '#f2f3f5' }}
              >
                {name}
              </button>
              {message.author.bot && <span className="rounded bg-dc-blurple px-1 text-[10px] font-semibold uppercase leading-4 text-white">BOT</span>}
              {message.author.system && !message.author.bot && <span className="rounded bg-dc-blurple px-1 text-[10px] font-semibold uppercase leading-4 text-white">SYSTEM</span>}
              <span className="text-xs text-dc-textMuted" title={new Date(message.createdAt).toLocaleString()}>
                {formatMessageTime(message.createdAt)}
              </span>
              {message.tts && <span className="rounded bg-white/10 px-1 text-[10px] font-semibold uppercase text-dc-textMuted">TTS</span>}
            </div>
          )}

          {message.referencedMessage && (
            <button
              onClick={() => {
                const targetId = message.referencedMessage!.id;
                if (onJump) onJump(targetId);
              }}
              className="mb-1 ml-0 flex max-w-full items-center gap-1.5 text-[13px] text-dc-textMuted hover:text-dc-text"
            >
              <span className="relative flex h-4 w-6 shrink-0">
                <svg width="24" height="16" viewBox="0 0 24 16" fill="none" className="text-dc-textMuted">
                  <path d="M2 15V8a4 4 0 0 1 4-4h14" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                  <path d="M16 1l5 3-5 3" fill="currentColor" />
                </svg>
              </span>
              <Avatar user={message.referencedMessage.author} size={16} showStatus={false} />
              <span className="font-medium text-dc-text">{displayNameFor(message.referencedMessage)}</span>
              <span className="truncate text-dc-textMuted hover:text-dc-text">{message.referencedMessage.content || (message.referencedMessage.attachments?.length ? 'Click to see attachment' : 'Original message was deleted')}</span>
            </button>
          )}

          {message.content && (
            <div className="text-[15px] leading-[22px] text-dc-text" style={{ fontSize: `calc(1rem * var(--dc-font-scale))` }}>
              <MessageMarkdown content={message.content} guildId={message.guildId} />
              {message.editedTimestamp && (
                <span className="ml-1 select-none align-baseline text-[10px] text-dc-textMuted" title={`Edited ${new Date(message.editedTimestamp).toLocaleString()}`}>
                  (edited)
                </span>
              )}
            </div>
          )}

          <Attachments message={message} />
          {(message.embeds || []).map((em, i) => (
            <EmbedCard key={i} embed={em} />
          ))}
          {message.poll && <PollCard message={message} channelId={channelId} />}

          {message.thread && (
            <button
              onClick={() => setThreadChannel(message.thread!.id)}
              className="mt-1.5 flex items-center gap-2 rounded border border-dc-divider bg-dc-embed px-2 py-1.5 text-[13px] font-medium text-dc-text hover:border-dc-textMuted"
            >
              <span className="text-dc-textMuted">↳</span>
              <span className="text-dc-header">{message.thread.name}</span>
              <span className="text-dc-textMuted">View Thread</span>
            </button>
          )}

          <ReactionBar message={message} channelId={channelId} />

          {message.flags && (message.flags & (1 << 2)) !== 0 ? <div className="mt-1 text-[11px] text-dc-textMuted">Forwarded</div> : null}
        </div>

        {floatMenu && <FloatingMenu menu={floatMenu} onClose={() => setFloatMenu(null)} />}
      </div>
    </>
  );
}

function DateDivider({ iso }: { iso: string }) {
  return (
    <div className="relative my-4 flex items-center px-4" role="separator">
      <div className="h-px flex-1 bg-dc-divider" />
      <span className="mx-2 rounded-full bg-dc-chat px-1 text-[11px] font-semibold text-dc-textMuted">{dayLabel(iso)}</span>
      <div className="h-px flex-1 bg-dc-divider" />
    </div>
  );
}

function FloatingMenu({ menu, onClose }: { menu: { x: number; y: number; items: MenuItem[] }; onClose: () => void }) {
  return <ContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={onClose} />;
}

export { voice as _voice };
