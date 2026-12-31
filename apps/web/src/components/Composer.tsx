import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import { CHANNEL_TYPES, EMOJI_LIST, Permissions, formatBytes, hasPermission, searchEmoji, type Channel, type Message } from '@discord-clone/shared';
import { useStore } from '../store/useStore';
import { socket } from '../lib/socket';
import { api, errMessage, uploadAttachments } from '../lib/api';
import { sendMessage } from '../store/bindings';
import { EmojiPicker, type PickedEmoji } from './EmojiPicker';
import { Avatar, Spinner } from './common';

interface PendingFile {
  file: File;
  preview?: string;
}

const COMMANDS = [
  { name: 'shrug', args: '[message]', description: 'Appends ¯\\_(ツ)_/¯ to your message' },
  { name: 'tableflip', args: '[message]', description: 'Appends (╯°□°)╯︵ ┻━┻ to your message' },
  { name: 'unflip', args: '[message]', description: 'Appends ┬─┬ノ( º _ ºノ) to your message' },
  { name: 'spoiler', args: '<text>', description: 'Wraps your message in a spoiler' },
  { name: 'me', args: '<text>', description: 'Italicizes your message' },
  { name: 'tts', args: '<text>', description: 'Sends a text-to-speech message' },
  { name: 'gif', args: '<search>', description: 'Search for a GIF (needs TENOR_API_KEY or GIPHY_API_KEY)' },
];

interface ACItem {
  key: string;
  label: string;
  sub?: string;
  icon?: React.ReactNode;
  insert: string;
}

export function Composer({ channel, guildId, compact, placeholder }: { channel: Channel; guildId?: string | null; compact?: boolean; placeholder?: string }) {
  const me = useStore((s) => s.user)!;
  const guild = useStore((s) => (guildId ? s.guilds[guildId] : null));
  const replyTo = useStore((s) => s.replyTo);
  const editingId = useStore((s) => s.editingId);
  const editingMessage = useStore((s) => (editingId ? (s.messages[channel.id] || []).find((m) => m.id === editingId) || null : null));
  const setReplyTo = useStore((s) => s.setReplyTo);
  const setEditingId = useStore((s) => s.setEditingId);
  const toast = useStore((s) => s.toast);
  const dms = useStore((s) => s.dms);

  const [text, setText] = useState('');
  const [files, setFiles] = useState<PendingFile[]>([]);
  const [sending, setSending] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [acIndex, setAcIndex] = useState(0);
  const [acDismissed, setAcDismissed] = useState(false);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const lastTyping = useRef(0);

  const perms = useMemo(() => {
    if (!guildId) return BigInt('0xffffffffffffffff');
    const g = guild;
    const ch = g?.channels.find((c) => c.id === channel.id) || g?.channels.flatMap((c) => c.threads || []).find((t) => t.id === channel.id);
    return BigInt(ch?.permissions || g?.permissions || '0');
  }, [guildId, guild, channel.id]);
  const isDM = !guildId || !!dms[channel.id];
  const canSend = isDM || hasPermission(perms, Permissions.SEND_MESSAGES) || hasPermission(perms, Permissions.ADMINISTRATOR);
  const locked = Boolean(channel.locked) && !isDM && !hasPermission(perms, Permissions.MANAGE_MESSAGES);
  const disabled = !canSend || locked || sending;

  // Load editing message text
  useEffect(() => {
    if (editingMessage) {
      setText(editingMessage.content);
      setFiles([]);
      requestAnimationFrame(() => {
        taRef.current?.focus();
        const len = editingMessage.content.length;
        taRef.current?.setSelectionRange(len, len);
      });
    }
  }, [editingId]);

  // Clear composer when switching channel
  useEffect(() => {
    setText('');
    setFiles([]);
    setEmojiOpen(false);
    setEditingId(null);
  }, [channel.id]);

  // Autosize
  useEffect(() => {
    const ta = taRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = Math.min(ta.scrollHeight, 220) + 'px';
  }, [text]);

  const emitTyping = () => {
    const now = Date.now();
    if (now - lastTyping.current > 3500) {
      lastTyping.current = now;
      if (socket.connected) socket.emit('typing:start', { channelId: channel.id });
    }
  };

  const addFiles = (list: FileList | File[]) => {
    const arr = Array.from(list);
    const next: PendingFile[] = [];
    for (const f of arr) {
      if (f.size > 25 * 1024 * 1024) {
        toast(`${f.name} is larger than 25 MB.`, 'error');
        continue;
      }
      next.push({ file: f, preview: f.type.startsWith('image/') ? URL.createObjectURL(f) : undefined });
    }
    if (next.length) setFiles((cur) => [...cur, ...next].slice(0, 10));
  };

  const onPaste = (e: React.ClipboardEvent) => {
    const items = e.clipboardData?.files;
    if (items && items.length) {
      addFiles(items);
      e.preventDefault();
    }
  };

  const submit = useCallback(async () => {
    if (sending) return;
    const content = text.trim();
    if (editingMessage) {
      if (!content) return;
      setSending(true);
      try {
        const updated = await api<Message>(`/api/channels/${channel.id}/messages/${editingMessage.id}`, { method: 'PATCH', body: { content: text } });
        useStore.getState().upsertMessage(updated);
        setEditingId(null);
        setText('');
      } catch (e) {
        toast(errMessage(e), 'error');
      } finally {
        setSending(false);
      }
      return;
    }
    if (!content && !files.length) return;
    setSending(true);
    try {
      let attachments: { id: string }[] = [];
      if (files.length) {
        const uploaded = await uploadAttachments(files.map((f) => f.file));
        attachments = uploaded.map((u) => ({ id: u.id }));
      }
      const body: any = { content: text };
      if (attachments.length) body.attachments = attachments;
      if (replyTo) body.referencedMessageId = replyTo.id;
      await sendMessage(channel.id, body);
      setText('');
      setFiles([]);
      setReplyTo(null);
      setEmojiOpen(false);
      lastTyping.current = 0;
    } catch (e) {
      toast(errMessage(e), 'error');
    } finally {
      setSending(false);
    }
  }, [sending, text, editingMessage, files, replyTo, channel.id, setEditingId, setReplyTo, toast]);

  // ---------- Autocomplete ----------
  const acQuery = useMemo(() => {
    if (acDismissed) return null;
    const ta = taRef.current;
    const pos = ta?.selectionStart ?? text.length;
    const before = text.slice(0, pos);
    if (editingId) return null;
    // Slash commands
    const slash = before.match(/^\/([a-zA-Z0-9_-]*)$/);
    if (slash) {
      const q = slash[1].toLowerCase();
      const items: ACItem[] = COMMANDS.filter((c) => c.name.startsWith(q)).map((c) => ({ key: 'cmd:' + c.name, label: `/${c.name}`, sub: `${c.args} — ${c.description}`, insert: `/${c.name} ` }));
      if (items.length) return { kind: 'command' as const, query: slash[0], start: 0, end: pos, items };
      return null;
    }
    const m = before.match(/(^|\s)([@#:])([\w.\-+]*)$/);
    if (!m) return null;
    const [, , sigil, q] = m;
    const start = pos - (1 + q.length);
    const end = pos;
    if (sigil === '@') {
      if (isDM) {
        const ch = dms[channel.id];
        const items: ACItem[] = (ch?.recipients || [])
          .filter((u) => (u.globalName || u.username).toLowerCase().includes(q.toLowerCase()) || u.username.toLowerCase().includes(q.toLowerCase()))
          .map((u) => ({ key: 'u:' + u.id, label: u.globalName || u.username, sub: '@' + u.username, icon: <Avatar user={u} size={20} showStatus={false} />, insert: `<@${u.id}> ` }));
        return items.length ? { kind: 'mention' as const, query: '@' + q, start, end, items } : null;
      }
      const members = guild?.members || [];
      const items: ACItem[] = members
        .filter((mem) => {
          const nm = (mem.nick || mem.user.globalName || mem.user.username).toLowerCase();
          return nm.includes(q.toLowerCase()) || mem.user.username.toLowerCase().includes(q.toLowerCase());
        })
        .slice(0, 8)
        .map((mem) => ({ key: 'u:' + mem.user.id, label: mem.nick || mem.user.globalName || mem.user.username, sub: '@' + mem.user.username, icon: <Avatar user={mem.user} size={20} showStatus={false} />, insert: `<@${mem.user.id}> ` }));
      const extras: ACItem[] = ['everyone', 'here'].filter((w) => w.startsWith(q.toLowerCase())).map((w) => ({ key: 'ev:' + w, label: '@' + w, sub: 'Notify everyone', insert: `@${w} ` }));
      const all = [...items, ...extras];
      return all.length ? { kind: 'mention' as const, query: '@' + q, start, end, items: all } : null;
    }
    if (sigil === '#') {
      if (isDM || !guild) return null;
      const items: ACItem[] = guild.channels
        .filter((c) => c.type !== CHANNEL_TYPES.CATEGORY && (c.name || '').toLowerCase().includes(q.toLowerCase()))
        .slice(0, 8)
        .map((c) => ({ key: 'c:' + c.id, label: '#' + c.name, sub: c.topic || 'Text channel', insert: `<#${c.id}> ` }));
      return items.length ? { kind: 'channel' as const, query: '#' + q, start, end, items } : null;
    }
    // ':' emoji shortcode
    const emojiItems: ACItem[] = [];
    if (!isDM && guild) {
      for (const e of guild.emojis || []) {
        if (e.name.toLowerCase().includes(q.toLowerCase())) emojiItems.push({ key: 'ce:' + e.id, label: `:${e.name}:`, sub: 'Server emoji', icon: e.url ? <img src={e.url} alt="" className="h-5 w-5" /> : undefined, insert: `<:${e.name}:${e.id}> ` });
      }
    }
    for (const e of searchEmoji(q).slice(0, 8)) emojiItems.push({ key: 'ue:' + e.name, label: `${e.emoji} :${e.name}:`, insert: e.emoji + ' ' });
    return emojiItems.length ? { kind: 'emoji' as const, query: ':' + q, start, end, items: emojiItems.slice(0, 10) } : null;
  }, [text, acDismissed, editingId, guild, isDM, dms, channel.id]);

  useEffect(() => {
    setAcIndex(0);
  }, [acQuery?.query]);

  const applyAC = (item: ACItem) => {
    if (!acQuery) return;
    const ta = taRef.current;
    const next = text.slice(0, acQuery.start) + item.insert + text.slice(acQuery.end);
    setText(next);
    setAcDismissed(true);
    setTimeout(() => {
      const pos = acQuery.start + item.insert.length;
      ta?.focus();
      ta?.setSelectionRange(pos, pos);
    }, 0);
  };

  const insertEmoji = (e: PickedEmoji) => {
    const ta = taRef.current;
    const pos = ta?.selectionStart ?? text.length;
    const insert = e.id ? `<${e.animated ? 'a' : ''}:${e.name}:${e.id}> ` : e.value;
    const next = text.slice(0, pos) + insert + text.slice(pos);
    setText(next);
    setTimeout(() => {
      ta?.focus();
      ta?.setSelectionRange(pos + insert.length, pos + insert.length);
    }, 0);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (acQuery && acQuery.items.length) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setAcIndex((i) => (i + 1) % acQuery.items.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setAcIndex((i) => (i - 1 + acQuery.items.length) % acQuery.items.length);
        return;
      }
      if (e.key === 'Tab' || e.key === 'Enter') {
        e.preventDefault();
        applyAC(acQuery.items[Math.min(acIndex, acQuery.items.length - 1)]);
        return;
      }
      if (e.key === 'Escape') {
        setAcDismissed(true);
        return;
      }
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void submit();
    }
    if (e.key === 'Escape') {
      if (editingId) {
        setEditingId(null);
        setText('');
      } else if (replyTo) {
        setReplyTo(null);
      }
    }
    if (e.key === 'ArrowUp' && !text && !editingId && replyTo) {
      setReplyTo(null);
    }
  };

  if (disabled) {
    return (
      <div className="px-4 pb-6 pt-1">
        <div className="flex items-center gap-2 rounded-lg bg-dc-chatInput px-4 py-3 text-[15px] text-dc-textMuted">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a5 5 0 0 0-5 5v3H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8a2 2 0 0 0-2-2h-1V7a5 5 0 0 0-5-5ZM9 7a3 3 0 1 1 6 0v3H9V7Z" /></svg>
          {locked ? 'This channel is locked. Only moderators can send messages.' : 'You do not have permission to send messages in this channel.'}
        </div>
      </div>
    );
  }

  const replyAuthor = replyTo ? (() => {
    const mem = replyTo.member || (replyTo.guildId ? (guild?.members || []).find((m) => m.user.id === replyTo.author.id) : null);
    return mem?.nick || replyTo.author.globalName || replyTo.author.username;
  })() : '';

  return (
    <div className={clsx('relative px-4 pb-6', compact ? 'pt-1' : 'pt-1')}>
      {/* Reply / Edit banner */}
      {(replyTo || editingMessage) && (
        <div className="flex items-center justify-between gap-2 rounded-t-lg bg-dc-chatInput px-4 py-2 text-[13px] text-dc-textMuted">
          <div className="min-w-0 truncate">
            {editingMessage ? (
              <>
                Editing message <span className="font-medium text-dc-text">“{editingMessage.content.slice(0, 80)}”</span>
              </>
            ) : (
              <>
                Replying to <span className="font-semibold text-dc-header">{replyAuthor}</span>
                <span className="ml-2 truncate opacity-80">{replyTo?.content.slice(0, 80) || 'Attachment'}</span>
              </>
            )}
          </div>
          <button
            onClick={() => {
              if (editingMessage) {
                setEditingId(null);
                setText('');
              } else setReplyTo(null);
            }}
            className="shrink-0 rounded p-1 hover:text-dc-header"
            title="Cancel"
          >
            ✕
          </button>
        </div>
      )}

      {/* Pending files */}
      {files.length > 0 && (
        <div className={clsx('flex flex-wrap gap-2 border-x border-t border-black/20 bg-dc-chatInput px-3 py-2', !(replyTo || editingMessage) && 'rounded-t-lg')}>
          {files.map((f, i) => (
            <div key={i} className="relative flex items-center gap-2 rounded-lg border border-dc-divider bg-dc-channel p-2 pr-7">
              {f.preview ? <img src={f.preview} alt="" className="h-14 w-14 rounded object-cover" /> : <span className="flex h-14 w-14 items-center justify-center rounded bg-dc-chat text-xs text-dc-textMuted">{formatBytes(f.file.size)}</span>}
              <div className="max-w-[140px]">
                <div className="truncate text-xs font-medium text-dc-header">{f.file.name}</div>
                <div className="text-[11px] text-dc-textMuted">{formatBytes(f.file.size)}</div>
              </div>
              <button
                onClick={() => setFiles((cur) => cur.filter((_, j) => j !== i))}
                className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-black/50 text-xs text-white hover:bg-dc-danger"
                title="Remove attachment"
              >
                ✕
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Autocomplete popup */}
      {acQuery && acQuery.items.length > 0 && (
        <div className="absolute bottom-full left-4 right-4 z-40 mb-1 max-h-[260px] overflow-y-auto rounded-lg bg-[#111214] py-2 shadow-dc-elevation-high dc-scroll-thin">
          <div className="px-3 pb-1 text-xs font-bold uppercase tracking-wide text-dc-textMuted">{acQuery.kind === 'command' ? 'Commands' : acQuery.kind === 'mention' ? 'Members' : acQuery.kind === 'channel' ? 'Channels' : 'Emoji'}</div>
          {acQuery.items.map((it, i) => (
            <button
              key={it.key}
              onMouseEnter={() => setAcIndex(i)}
              onMouseDown={(e) => {
                e.preventDefault();
                applyAC(it);
              }}
              className={clsx('flex w-full items-center gap-3 px-3 py-1.5 text-left text-sm', i === acIndex ? 'bg-dc-channelHover' : '')}
            >
              {it.icon}
              <span className="font-medium text-dc-header">{it.label}</span>
              {it.sub && <span className="truncate text-xs text-dc-textMuted">{it.sub}</span>}
            </button>
          ))}
        </div>
      )}

      {/* Emoji picker */}
      {emojiOpen && (
        <div className="absolute bottom-full right-4 z-50 mb-2">
          <EmojiPicker guildId={guildId} onPick={(e) => insertEmoji(e)} onClose={() => setEmojiOpen(false)} />
        </div>
      )}

      <div
        className={clsx('flex items-end gap-2 border-x border-black/20 bg-dc-chatInput px-4 py-2.5', !(replyTo || editingMessage) && 'rounded-t-lg', !files.length && 'rounded-t-lg')}
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          if (e.dataTransfer.files?.length) addFiles(e.dataTransfer.files);
        }}
      >
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          title="Upload a file"
          className="mb-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-dc-textMuted text-dc-chatInput transition-colors hover:bg-dc-header"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
        </button>
        <input
          ref={fileRef}
          type="file"
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files) addFiles(e.target.files);
            e.target.value = '';
          }}
        />
        <textarea
          ref={taRef}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setAcDismissed(false);
            emitTyping();
          }}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
          onBlur={() => setTimeout(() => { if (document.activeElement !== taRef.current) setEmojiOpen(false); }, 150)}
          rows={1}
          maxLength={4000}
          placeholder={placeholder || `Message ${channel.type === CHANNEL_TYPES.DM || channel.type === CHANNEL_TYPES.GROUP_DM ? '@' : '#'}${channel.name || 'channel'}`}
          className="dc-scroll-thin max-h-[220px] min-h-[24px] flex-1 resize-none bg-transparent py-[3px] text-[15px] leading-[22px] text-dc-text placeholder:text-[#6d6f78]"
          aria-label="Message"
        />
        <div className="mb-0.5 flex shrink-0 items-center gap-1">
          <button
            type="button"
            title="Emoji"
            onClick={() => setEmojiOpen((v) => !v)}
            className={clsx('flex h-7 w-7 items-center justify-center rounded transition-colors hover:text-dc-header', emojiOpen ? 'text-dc-header' : 'text-dc-textMuted')}
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="9" />
              <path d="M8.5 14.5s1.3 1.8 3.5 1.8 3.5-1.8 3.5-1.8" />
              <circle cx="9" cy="9.5" r="1" fill="currentColor" stroke="none" />
              <circle cx="15" cy="9.5" r="1" fill="currentColor" stroke="none" />
            </svg>
          </button>
        </div>
      </div>
      {dragOver && (
        <div className="absolute inset-0 z-50 flex items-center justify-center rounded-lg border-2 border-dashed border-dc-blurple bg-dc-chat/90 text-lg font-semibold text-dc-header">
          Drop files to upload
        </div>
      )}
      <div className="flex items-center justify-between px-1 pt-1 text-[11px] text-dc-textMuted">
        <span>
          {editingMessage ? (
            <>
              press <kbd className="font-sans font-semibold">Enter</kbd> to save · <kbd className="font-sans font-semibold">Esc</kbd> to cancel
            </>
          ) : (
            <>
              <span className="font-semibold">Enter</span> to send · <span className="font-semibold">Shift+Enter</span> for a new line
              {channel.rateLimitPerUser ? ` · slow mode ${channel.rateLimitPerUser}s` : ''}
            </>
          )}
        </span>
        <span className="flex items-center gap-2">
          <span className={clsx(text.length > 1800 && 'text-[#f0b232]', text.length >= 2000 && 'text-dc-danger')}>{text.length}/2000</span>
          {sending && <Spinner size={14} />}
        </span>
      </div>
    </div>
  );
}
