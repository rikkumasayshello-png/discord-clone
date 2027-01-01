import React, { useEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import { CHANNEL_TYPES, NITRO_FEATURES, type Channel, type Guild, type Message, type UserPublic } from '@nova/shared';
import { useStore, findChannelInGuild, channelDisplayName, isChannelUnread } from '../store/useStore';
import { Modal, Field, Spinner, ConfirmModal, Avatar, formatMessageTime } from '../components/common';
import { api, del, errMessage, patch, post, put, uploadAttachments } from '../lib/api';
import { socket } from '../lib/socket';
import { voice } from '../lib/voice';
import { ChannelIcon } from '../components/ChannelSidebar';
import { openMessageAt } from '../components/MessageList';

// ============================================================
// Search
// ============================================================

function parseSearchQuery(q: string) {
  const params: Record<string, string> = {};
  let text = q.trim();
  text = text.replace(/\b(from|in|has|before|after|mentions|pinned):(\S+)/gi, (_m, k, v) => {
    params[k.toLowerCase()] = v;
    return '';
  });
  const rest = text.replace(/\s+/g, ' ').trim();
  if (rest) params.q = rest;
  return params;
}

export function SearchModal({ data, onClose }: { data: { guildId?: string | null; channelId?: string | null }; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<{ messages: Message[]; channels: Channel[]; total: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const guilds = useStore((s) => s.guilds);
  const activeGuildId = useStore((s) => s.activeGuildId);
  const [guildId, setGuildId] = useState<string>(data.guildId || activeGuildId || '');
  const [offset, setOffset] = useState(0);

  const run = async (q: string, off = 0) => {
    setBusy(true);
    setError(null);
    try {
      const p = parseSearchQuery(q);
      const sp = new URLSearchParams();
      for (const [k, v] of Object.entries(p)) {
        if (k === 'from') sp.set('authorId', resolveUserId(v, guildId));
        else if (k === 'in') sp.set('channelId', resolveChannelId(v, guildId));
        else if (k === 'mentions') sp.set('mentions', v.replace(/^@/, ''));
        else if (k === 'pinned') sp.set('pinned', 'true');
        else if (k === 'before' || k === 'after') sp.set(k, v);
        else sp.set(k, v);
      }
      if (data.channelId && !sp.get('channelId')) sp.set('channelId', data.channelId);
      if (guildId && !sp.get('channelId')) sp.set('guildId', guildId);
      sp.set('limit', '25');
      sp.set('offset', String(off));
      const res = await api(`/api/search?${sp.toString()}`);
      setResults(res);
      setOffset(off);
    } catch (e) {
      setError(errMessage(e));
      setResults(null);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const channelMap = useMemo(() => {
    const map: Record<string, Channel> = {};
    for (const c of results?.channels || []) map[c.id] = c;
    return map;
  }, [results]);

  return (
    <Modal title="Search" onClose={onClose} width={640} noPadding>
      <div className="px-4 pb-3">
        <div className="flex gap-2">
          <input
            ref={inputRef}
            className="dc-input flex-1"
            placeholder="Search messages… try: from:alice has:image pinned:true"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && query.trim()) void run(query);
            }}
          />
          <button className="dc-btn dc-btn-primary" disabled={!query.trim() || busy} onClick={() => void run(query)}>
            {busy ? <Spinner size={16} /> : 'Search'}
          </button>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-dc-textMuted">
          <span>Filters:</span>
          {['from:alice', 'has:image', 'has:file', 'has:link', 'pinned:true', 'in:general', 'mentions:alice'].map((f) => (
            <button key={f} onClick={() => { const next = `${query} ${f}`.trim().replace(/\s+/g, ' '); setQuery(next); void run(next); }} className="rounded bg-dc-channel px-2 py-0.5 font-mono text-[11px] text-dc-text hover:bg-dc-channelHover">
              {f}
            </button>
          ))}
          {Object.keys(guilds).length > 1 && (
            <select className="ml-auto rounded bg-dc-channel px-2 py-1 text-xs text-dc-text" value={guildId} onChange={(e) => setGuildId(e.target.value)}>
              <option value="">All servers</option>
              {Object.values(guilds).map((g) => (
                <option key={g.id} value={g.id}>{g.name}</option>
              ))}
            </select>
          )}
        </div>
      </div>
      <div className="max-h-[52vh] overflow-y-auto border-t border-dc-divider dc-scroll-thin">
        {error && <div className="p-4 text-sm text-dc-danger">{error}</div>}
        {!results && !error && !busy && <div className="p-8 text-center text-sm text-dc-textMuted">Search for messages by text or use one of the filters above.</div>}
        {busy && <div className="flex justify-center p-8"><Spinner /></div>}
        {results && !busy && results.messages.length === 0 && <div className="p-8 text-center text-sm text-dc-textMuted">No messages found.</div>}
        {results && !busy && results.messages.length > 0 && (
          <>
            <div className="px-4 py-2 text-xs font-semibold uppercase tracking-wide text-dc-textMuted">{results.total} result{results.total === 1 ? '' : 's'}</div>
            {results.messages.map((m) => {
              const ch = channelMap[m.channelId];
              const cname = ch ? (ch.guildId ? `#${ch.name}` : channelDisplayName(ch, useStore.getState().user?.id || null)) : 'Direct Message';
              return (
                <button
                  key={m.id}
                  onClick={() => {
                    const gid = ch?.guildId ?? guildId ?? null;
                    onClose();
                    openMessageAt(m.channelId, m.id, ch?.guildId ?? null);
                  }}
                  className="block w-full border-b border-dc-divider px-4 py-2.5 text-left hover:bg-dc-channelHover"
                >
                  <div className="flex items-center gap-2 text-xs text-dc-textMuted">
                    <span className="font-semibold text-dc-text">{cname}</span>
                    <span>·</span>
                    <span>{m.member?.nick || m.author.globalName || m.author.username}</span>
                    <span>·</span>
                    <span>{formatMessageTime(m.createdAt)}</span>
                    {m.pinned && <span className="rounded bg-dc-channel px-1">pinned</span>}
                  </div>
                  <div className="mt-0.5 line-clamp-2 text-sm text-dc-text">{m.content || (m.attachments?.length ? '📎 Attachment' : '')}</div>
                </button>
              );
            })}
            <div className="flex items-center justify-between px-4 py-2 text-xs">
              <button className="dc-btn dc-btn-ghost !px-2 !py-1" disabled={offset === 0} onClick={() => { const p = parseSearchQuery(query); if (p.q) setQuery(p.q); void run(query, Math.max(0, offset - 25)); }}>← Previous</button>
              <button className="dc-btn dc-btn-ghost !px-2 !py-1" disabled={offset + 25 >= results.total} onClick={() => void run(query, offset + 25)}>Next →</button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}

function resolveUserId(v: string, guildId: string): string {
  const s = useStore.getState();
  const g = guildId ? s.guilds[guildId] : null;
  const name = v.replace(/^@/, '').toLowerCase();
  const m = g?.members?.find((m) => m.user.username.toLowerCase() === name || (m.user.globalName || '').toLowerCase() === name || (m.nick || '').toLowerCase() === name);
  if (m) return m.user.id;
  const rel = s.relationships.find((r) => r.user.username.toLowerCase() === name);
  return rel?.id || v;
}

function resolveChannelId(v: string, guildId: string): string {
  const s = useStore.getState();
  const name = v.replace(/^#/, '').toLowerCase();
  for (const g of Object.values(s.guilds)) {
    if (guildId && g.id !== guildId) continue;
    for (const c of g.channels) {
      if ((c.name || '').toLowerCase() === name) return c.id;
      for (const t of c.threads || []) if ((t.name || '').toLowerCase() === name) return t.id;
    }
  }
  return v;
}

// ============================================================
// Quick switcher (Ctrl+K)
// ============================================================

export function QuickSwitcher({ onClose }: { onClose: () => void }) {
  const [q, setQ] = useState('');
  const [index, setIndex] = useState(0);
  const guilds = useStore((s) => s.guilds);
  const guildOrder = useStore((s) => s.guildOrder);
  const dms = useStore((s) => s.dms);
  const dmOrder = useStore((s) => s.dmOrder);
  const me = useStore((s) => s.user);

  const items = useMemo(() => {
    const out: { key: string; label: string; sub: string; icon: React.ReactNode; go: () => void }[] = [];
    const ql = q.toLowerCase().replace(/^[#@]/, '');
    for (const gid of guildOrder) {
      const g = guilds[gid];
      if (!g) continue;
      for (const c of g.channels) {
        if (c.type === CHANNEL_TYPES.CATEGORY) continue;
        if (!ql || (c.name || '').toLowerCase().includes(ql) || g.name.toLowerCase().includes(ql)) {
          out.push({ key: `c:${c.id}`, label: `#${c.name}`, sub: g.name, icon: <ChannelIcon type={c.type} className="h-5 w-5" />, go: () => useStore.getState().selectChannel(c.id, { guildId: g.id }) });
        }
        for (const t of c.threads || []) {
          if (ql && (t.name || '').toLowerCase().includes(ql)) out.push({ key: `t:${t.id}`, label: `#${t.name}`, sub: `${g.name} · thread`, icon: <ChannelIcon type={t.type} className="h-5 w-5" />, go: () => { useStore.setState({ activeGuildId: g.id, activeChannelId: c.id, threadChannelId: t.id, view: 'guild' }); } });
        }
      }
      if (!ql || g.name.toLowerCase().includes(ql)) {
        out.unshift({ key: `g:${g.id}`, label: g.name, sub: 'Server', icon: <span className="flex h-5 w-5 items-center justify-center rounded bg-dc-rail text-[10px] font-bold">{g.name[0]}</span>, go: () => useStore.getState().selectGuild(g.id) });
      }
    }
    for (const did of dmOrder) {
      const d = dms[did];
      if (!d) continue;
      const name = channelDisplayName(d, me?.id || null);
      if (!ql || name.toLowerCase().includes(ql)) out.push({ key: `d:${did}`, label: name, sub: 'Direct Message', icon: <Avatar user={{ id: did, username: name }} size={20} showStatus={false} />, go: () => useStore.getState().selectChannel(did) });
    }
    return out.slice(0, 12);
  }, [q, guilds, guildOrder, dms, dmOrder, me]);

  useEffect(() => setIndex(0), [q]);

  const go = (i: number) => {
    const it = items[i];
    if (!it) return;
    it.go();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[130] flex items-start justify-center bg-black/70 px-4 pt-[12vh] animate-dc-fade" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="w-full max-w-[560px] overflow-hidden rounded-lg bg-dc-modal shadow-dc-elevation-high animate-dc-pop">
        <input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setIndex((i) => Math.min(items.length - 1, i + 1)); }
            if (e.key === 'ArrowUp') { e.preventDefault(); setIndex((i) => Math.max(0, i - 1)); }
            if (e.key === 'Enter') { e.preventDefault(); go(index); }
            if (e.key === 'Escape') onClose();
          }}
          placeholder="Where would you like to go?"
          className="w-full border-b border-dc-divider bg-transparent px-4 py-3.5 text-[16px] text-dc-text placeholder:text-[#6d6f78]"
        />
        <div className="max-h-[50vh] overflow-y-auto p-2 dc-scroll-thin">
          {items.length === 0 && <div className="px-3 py-4 text-center text-sm text-dc-textMuted">No results. Try a channel, server or friend name.</div>}
          {items.map((it, i) => (
            <button key={it.key} onMouseEnter={() => setIndex(i)} onClick={() => go(i)} className={clsx('flex w-full items-center gap-3 rounded px-3 py-2 text-left', i === index ? 'bg-dc-channelHover' : '')}>
              <span className="flex h-7 w-7 shrink-0 items-center justify-center text-dc-textMuted">{it.icon}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-medium text-dc-header">{it.label}</span>
                <span className="block truncate text-xs text-dc-textMuted">{it.sub}</span>
              </span>
            </button>
          ))}
        </div>
        <div className="flex items-center gap-3 border-t border-dc-divider px-4 py-2 text-[11px] text-dc-textMuted">
          <span><kbd className="font-sans font-semibold">↑↓</kbd> navigate</span>
          <span><kbd className="font-sans font-semibold">Enter</kbd> select</span>
          <span><kbd className="font-sans font-semibold">Esc</kbd> close</span>
        </div>
      </div>
    </div>
  );
}

// ============================================================
// Incoming call
// ============================================================

export function IncomingCallModal({ data, onClose }: { data: { channelId: string; caller: UserPublic; channel?: Channel }; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-[140] flex items-center justify-center bg-black/70 animate-dc-fade">
      <div className="w-[min(92vw,340px)] rounded-xl bg-dc-modal p-6 text-center shadow-dc-elevation-high animate-dc-bounce-in">
        <div className="mx-auto mb-3 flex justify-center">
          <Avatar user={data.caller} size={88} showStatus={false} />
        </div>
        <div className="text-xl font-bold text-dc-header">{data.caller.globalName || data.caller.username}</div>
        <div className="mt-0.5 text-sm text-dc-textMuted">is calling you…</div>
        <div className="mt-6 flex items-center justify-center gap-4">
          <button
            className="flex h-14 w-14 items-center justify-center rounded-full bg-dc-danger text-white transition-transform hover:scale-105"
            title="Decline"
            onClick={() => {
              onClose();
            }}
          >
            <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor"><path d="M12 9c-1.6 0-3.15.25-4.6.72v3.1c0 .39-.23.74-.56.9-.98.49-1.87 1.12-2.66 1.85-.18.18-.43.28-.7.28-.28 0-.53-.11-.71-.29L.29 13.08a.956.956 0 0 1-.29-.7c0-.28.11-.53.29-.71C3.34 8.78 7.46 7 12 7s8.66 1.78 11.71 4.67c.18.18.29.43.29.71 0 .28-.11.53-.29.71l-2.48 2.48c-.18.18-.43.29-.71.29-.27 0-.52-.1-.7-.28a11.27 11.27 0 0 0-2.67-1.85.996.996 0 0 1-.56-.9v-3.1C15.15 9.25 13.6 9 12 9Z" /></svg>
          </button>
          <button
            className="flex h-14 w-14 items-center justify-center rounded-full bg-dc-success text-white transition-transform hover:scale-105"
            title="Accept"
            onClick={async () => {
              onClose();
              await voice.join(data.channelId);
            }}
          >
            <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor"><path d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.58 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.6a1 1 0 0 1-.25 1l-2.22 2.2Z" /></svg>
          </button>
        </div>
      </div>
    </div>
  );
}

// ============================================================
// Forward message
// ============================================================

export function ForwardModal({ data, onClose }: { data: { message: Message; channelId: string }; onClose: () => void }) {
  const guilds = useStore((s) => s.guilds);
  const dms = useStore((s) => s.dms);
  const dmOrder = useStore((s) => s.dmOrder);
  const me = useStore((s) => s.user)!;
  const toast = useStore((s) => s.toast);
  const [selected, setSelected] = useState<string[]>([]);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const options: { id: string; label: string; sub: string }[] = [];
  for (const g of Object.values(guilds)) {
    for (const c of g.channels) {
      if (![CHANNEL_TYPES.TEXT, CHANNEL_TYPES.ANNOUNCEMENT, CHANNEL_TYPES.RULES].includes(c.type as any)) continue;
      if (c.id === data.channelId) continue;
      if (q && !`${g.name} ${c.name}`.toLowerCase().includes(q.toLowerCase())) continue;
      options.push({ id: c.id, label: `#${c.name}`, sub: g.name });
    }
  }
  for (const did of dmOrder) {
    const d = dms[did];
    if (!d || d.id === data.channelId) continue;
    const name = channelDisplayName(d, me.id);
    if (q && !name.toLowerCase().includes(q.toLowerCase())) continue;
    options.push({ id: d.id, label: name, sub: 'Direct Message' });
  }
  const send = async () => {
    if (!selected.length) return;
    setBusy(true);
    try {
      await post(`/api/channels/${data.channelId}/messages/${data.message.id}/forward`, { channelIds: selected });
      toast(`Forwarded to ${selected.length} channel${selected.length === 1 ? '' : 's'}.`, 'success');
      onClose();
    } catch (e) {
      toast(errMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title="Forward Message"
      onClose={onClose}
      width={480}
      footer={
        <>
          <button className="dc-btn dc-btn-ghost" onClick={onClose}>Cancel</button>
          <button className="dc-btn dc-btn-primary" disabled={!selected.length || busy} onClick={() => void send()}>{busy ? <Spinner size={16} /> : null}Forward ({selected.length})</button>
        </>
      }
    >
      <div className="mb-2 rounded bg-dc-channel px-3 py-2 text-sm text-dc-textMuted">
        <span className="font-semibold text-dc-text">{data.message.member?.nick || data.message.author.globalName || data.message.author.username}:</span> {data.message.content.slice(0, 120) || '📎 Attachment'}
      </div>
      <input autoFocus className="dc-input mb-2" placeholder="Search channels and DMs" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="max-h-[300px] space-y-0.5 overflow-y-auto dc-scroll-thin">
        {options.slice(0, 80).map((o) => (
          <label key={o.id} className="flex cursor-pointer items-center gap-3 rounded px-2 py-1.5 text-sm hover:bg-dc-channelHover">
            <input
              type="checkbox"
              className="h-4 w-4 accent-dc-blurple"
              checked={selected.includes(o.id)}
              disabled={!selected.includes(o.id) && selected.length >= 5}
              onChange={(e) => setSelected((cur) => (e.target.checked ? [...cur, o.id] : cur.filter((x) => x !== o.id)))}
            />
            <span className="font-medium text-dc-header">{o.label}</span>
            <span className="truncate text-xs text-dc-textMuted">{o.sub}</span>
          </label>
        ))}
      </div>
    </Modal>
  );
}

// ============================================================
// Generic confirm
// ============================================================

export function GenericConfirmModal({ data, onClose }: { data: { title: string; body: string; confirmLabel?: string; danger?: boolean; onConfirm: () => void | Promise<void> }; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <ConfirmModal
      title={data.title}
      confirmLabel={data.confirmLabel || 'Confirm'}
      danger={data.danger}
      loading={busy}
      onClose={onClose}
      onConfirm={async () => {
        setBusy(true);
        setError(null);
        try {
          await data.onConfirm();
          onClose();
        } catch (e) {
          setError(errMessage(e));
          setBusy(false);
        }
      }}
    >
      <div>{data.body}</div>
      {error && <div className="mt-2 text-sm text-dc-danger">{error}</div>}
    </ConfirmModal>
  );
}

// ============================================================
// Custom status
// ============================================================

export function SetStatusModal({ onClose }: { onClose: () => void }) {
  const me = useStore((s) => s.user)!;
  const presence = useStore((s) => s.presence[me.id]);
  const [text, setText] = useState(presence?.customStatus?.text || '');
  const [emoji, setEmoji] = useState(presence?.customStatus?.emoji || '');
  const [status, setStatus] = useState(presence?.status || 'online');
  const quick = ['😀', '😎', '💜', '🔥', '🎮', '🎧', '☕', '🌙', '📚', '🚀', '✨', '🥳'];
  const save = () => {
    socket.emit('presence:update', { status, customStatus: text.trim() || emoji ? { text: text.trim().slice(0, 128) || null, emoji: emoji || null, expiresAt: null } : null });
    onClose();
  };
  return (
    <Modal
      title="Set Custom Status"
      onClose={onClose}
      width={440}
      footer={
        <>
          <button className="dc-btn dc-btn-ghost" onClick={() => { socket.emit('presence:update', { status, customStatus: null }); onClose(); }}>Clear Status</button>
          <button className="dc-btn dc-btn-primary" onClick={save}>Save</button>
        </>
      }
    >
      <Field label="Status">
        <select className="dc-input" value={status} onChange={(e) => setStatus(e.target.value as any)}>
          <option value="online">Online</option>
          <option value="idle">Idle</option>
          <option value="dnd">Do Not Disturb</option>
          <option value="invisible">Invisible</option>
        </select>
      </Field>
      <Field label="What's happening?">
        <input autoFocus className="dc-input" value={text} onChange={(e) => setText(e.target.value)} maxLength={128} placeholder="Leave a message…" />
      </Field>
      <Field label="Emoji">
        <div className="mb-2 flex items-center gap-2">
          <input className="dc-input w-20 text-center text-lg" value={emoji} onChange={(e) => setEmoji(e.target.value.slice(0, 8))} placeholder="😀" />
          {emoji && <button className="dc-btn dc-btn-ghost !px-2 !py-1 text-xs" onClick={() => setEmoji('')}>Clear</button>}
        </div>
        <div className="flex flex-wrap gap-1">
          {quick.map((q) => (
            <button key={q} onClick={() => setEmoji(q)} className={clsx('flex h-9 w-9 items-center justify-center rounded text-xl hover:bg-dc-channelHover', emoji === q && 'bg-dc-channelHover')}>{q}</button>
          ))}
        </div>
      </Field>
    </Modal>
  );
}

// ============================================================
// Notification settings (guild or channel scope)
// ============================================================

export function NotificationSettingsModal({ data, onClose }: { data: { guildId?: string | null; channelId?: string | null }; onClose: () => void }) {
  const toast = useStore((s) => s.toast);
  const guild = useStore((s) => (data.guildId ? s.guilds[data.guildId] : null));
  const scopeType = data.channelId ? 'channel' : 'guild';
  const scopeId = (data.channelId || data.guildId) as string;
  const [muted, setMuted] = useState(Boolean(useStore.getState().readStates[data.channelId || '']?.muted));
  const [level, setLevel] = useState(0);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await put('/api/users/@me/notification-settings', { scopeType, scopeId, level, muted });
      if (data.channelId) useStore.getState().setReadState(data.channelId, { muted });
      toast('Notification settings saved.', 'success');
      onClose();
    } catch (e) {
      toast(errMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title={guild ? `${guild.name} — Notifications` : 'Notifications'}
      onClose={onClose}
      width={440}
      footer={
        <>
          <button className="dc-btn dc-btn-ghost" onClick={onClose}>Cancel</button>
          <button className="dc-btn dc-btn-primary" disabled={busy} onClick={() => void save()}>{busy ? <Spinner size={16} /> : null}Save</button>
        </>
      }
    >
      <div className="mb-3 rounded bg-dc-channel px-3 py-2 text-xs text-dc-textMuted">Scope: {scopeType === 'channel' ? 'This channel only' : 'This server (all channels unless overridden)'}</div>
      <Field label="Notify Me About">
        <select className="dc-input" value={level} onChange={(e) => setLevel(Number(e.target.value))}>
          <option value={0}>All Messages</option>
          <option value={1}>Only @mentions</option>
          <option value={2}>Nothing</option>
        </select>
      </Field>
      <label className="flex items-center justify-between rounded bg-dc-channel px-3 py-2.5">
        <span className="text-sm text-dc-text">Mute {scopeType === 'channel' ? 'Channel' : 'Server'}</span>
        <input type="checkbox" className="h-4 w-4 accent-dc-blurple" checked={muted} onChange={(e) => setMuted(e.target.checked)} />
      </label>
    </Modal>
  );
}

// ============================================================
// Server boost / Nitro / Shop
// ============================================================

export function BoostModal({ data, onClose }: { data: { guildId: string }; onClose: () => void }) {
  const guild = useStore((s) => s.guilds[data.guildId]);
  const openModal = useStore((s) => s.openModal);
  if (!guild) return null;
  const tiers = [
    { level: 0, label: 'Level 0', perks: ['Default server features'] },
    { level: 1, label: 'Level 1 · 2 boosts', perks: ['Animated server icon', 'Custom invite splash', '100 emoji slots', '128 kbps audio'] },
    { level: 2, label: 'Level 2 · 7 boosts', perks: ['50 MB uploads', 'Server banner', 'Role icons'] },
    { level: 3, label: 'Level 3 · 14 boosts', perks: ['100 MB uploads', 'Custom vanity URL', 'Animated banner', '384 kbps audio'] },
  ];
  const tier = guild.premiumTier || 0;
  return (
    <Modal title={`Boost ${guild.name}`} onClose={onClose} width={520}>
      <p className="mb-3 text-sm text-dc-textMuted">Boosts unlock extra perks for everyone in this server. The boost tier is stored on the server (premium tier {tier}).</p>
      <div className="space-y-2">
        {tiers.map((t) => (
          <div key={t.level} className={clsx('rounded-lg border p-3', t.level === tier ? 'border-dc-blurple bg-dc-blurple/10' : 'border-dc-divider bg-dc-channel')}>
            <div className="mb-1 flex items-center justify-between">
              <span className="text-sm font-semibold text-dc-header">{t.label}</span>
              {t.level === tier && <span className="text-xs font-semibold text-dc-blurple">Current level</span>}
            </div>
            <div className="flex flex-wrap gap-1.5 text-xs text-dc-textMuted">
              {t.perks.map((p) => (
                <span key={p} className="rounded bg-black/20 px-2 py-0.5">{p}</span>
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className="mt-4 flex justify-end">
        <button className="dc-btn dc-btn-primary" onClick={() => { onClose(); openModal('nitro'); }}>Get Nitro to Boost</button>
      </div>
    </Modal>
  );
}

export function NitroModal({ onClose }: { onClose: () => void }) {
  const me = useStore((s) => s.user)!;
  const toast = useStore((s) => s.toast);
  const [busy, setBusy] = useState(false);
  const toggle = async () => {
    setBusy(true);
    try {
      await patch('/api/users/@me/settings', { nitro: !me.nitro });
      const res = await api('/api/users/@me');
      if (res?.user) useStore.getState().patchUser(res.user);
      toast(!me.nitro ? 'Nitro activated — enjoy your perks!' : 'Nitro subscription cancelled.', 'success');
    } catch (e) {
      toast(errMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title="Nova Nitro" onClose={onClose} width={520} noPadding>
      {/* Gradient header card */}
      <div className="bg-gradient-to-br from-[#5865f2] via-[#7c3aed] to-[#eb459e] px-6 py-7 text-white">
        <div className="flex items-center gap-3">
          <span className="text-4xl">💎</span>
          <div>
            <h2 className="text-2xl font-extrabold leading-tight">{me.nitro ? 'You have Nitro!' : 'Unlock the full Nova experience'}</h2>
            <p className="mt-0.5 text-sm text-white/80">{me.nitro ? 'Thanks for supporting the project. Your profile shows the Nitro badge.' : 'Nitro is free in this build — activate it with one click.'}</p>
          </div>
        </div>
      </div>
      <div className="p-5">
        {/* Left-aligned feature checklist */}
        <ul className="space-y-1.5">
          {NITRO_FEATURES.map((f: any, i: number) => (
            <li key={i} className="flex items-start gap-2 text-left text-sm text-dc-text">
              <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-dc-blurple text-[10px] font-bold text-white">✓</span>
              <span>{typeof f === 'string' ? f : f.name || f.label || JSON.stringify(f)}</span>
            </li>
          ))}
        </ul>
        {/* Status row + cancel button, right-aligned at the bottom */}
        <div className="mt-5 flex items-center justify-end gap-4 border-t border-dc-divider pt-4">
          <span className="text-sm text-dc-textMuted">Status: <span className={me.nitro ? 'font-semibold text-dc-success' : 'text-dc-text'}>{me.nitro ? 'Active' : 'Not subscribed'}</span></span>
          <button className={clsx('dc-btn', me.nitro ? 'dc-btn-secondary' : 'dc-btn-primary')} disabled={busy} onClick={() => void toggle()}>{busy ? <Spinner size={16} /> : null}{me.nitro ? 'Cancel Subscription' : 'Subscribe (Free)'}</button>
        </div>
      </div>
    </Modal>
  );
}

export function ShopModal({ onClose }: { onClose: () => void }) {
  const me = useStore((s) => s.user)!;
  const toast = useStore((s) => s.toast);
  const presets = ['#5865f2', '#23a55a', '#f0b232', '#f23f43', '#eb459e', '#ff73fa', '#00a8fc', '#f47fff', '#9b59b6', '#e67e22'];
  const apply = async (color: string) => {
    try {
      const res = await patch('/api/users/@me', { accentColor: color });
      if (res?.user) useStore.getState().patchUser(res.user);
      toast('Profile accent color updated.', 'success');
    } catch (e) {
      toast(errMessage(e), 'error');
    }
  };
  return (
    <Modal title="Shop — Profile Themes" onClose={onClose} width={480}>
      <p className="mb-3 text-sm text-dc-textMuted">Pick an accent color for your profile card. It is free in this local build and applies immediately.</p>
      <div className="grid grid-cols-5 gap-3">
        {presets.map((c) => (
          <button key={c} onClick={() => void apply(c)} className={clsx('group relative aspect-square rounded-xl transition-transform hover:scale-105', me.accentColor === c && 'ring-2 ring-white ring-offset-2 ring-offset-dc-modal')} style={{ background: `linear-gradient(135deg, ${c}, #232428)` }} title={c}>
            {me.accentColor === c && <span className="absolute inset-0 flex items-center justify-center text-xl text-white">✓</span>}
          </button>
        ))}
      </div>
      <div className="mt-4 flex items-center justify-between rounded-lg bg-dc-channel px-3 py-2.5">
        <span className="text-sm text-dc-text">Current accent</span>
        <span className="flex items-center gap-2 text-sm text-dc-textMuted"><span className="h-4 w-4 rounded-full" style={{ background: me.accentColor || '#5865f2' }} />{me.accentColor || 'Default'}</span>
      </div>
    </Modal>
  );
}

// ============================================================
// Edit server profile (nickname / avatar)
// ============================================================

export function EditServerProfileModal({ data, onClose }: { data: { guildId: string }; onClose: () => void }) {
  const me = useStore((s) => s.user)!;
  const guild = useStore((s) => s.guilds[data.guildId]);
  const toast = useStore((s) => s.toast);
  const self = guild?.members?.find((m) => m.user.id === me.id);
  const [nick, setNick] = useState(self?.nick || '');
  const [avatar, setAvatar] = useState<string | null>(self?.avatar || null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const save = async () => {
    setBusy(true);
    try {
      await patch(`/api/guilds/${data.guildId}/members/${me.id}`, { nick: nick.trim() || null, avatar });
      toast('Server profile updated.', 'success');
      onClose();
    } catch (e) {
      toast(errMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title="Edit Server Profile"
      onClose={onClose}
      width={440}
      footer={
        <>
          <button className="dc-btn dc-btn-ghost" onClick={onClose}>Cancel</button>
          <button className="dc-btn dc-btn-primary" disabled={busy} onClick={() => void save()}>{busy ? <Spinner size={16} /> : null}Save Changes</button>
        </>
      }
    >
      <div className="mb-3 flex items-center gap-4">
        <button onClick={() => fileRef.current?.click()} className="relative h-16 w-16 overflow-hidden rounded-full bg-dc-channel" title="Upload avatar">
          {avatar ? <img src={avatar} alt="" className="h-full w-full object-cover" /> : <Avatar user={me} size={64} showStatus={false} />}
        </button>
        <div className="text-xs text-dc-textMuted">Click the avatar to upload a server-specific profile picture. (PNG, JPG, GIF up to 10 MB)</div>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            try {
              const up = await uploadAttachments([f]);
              if (up[0]) setAvatar(up[0].url);
            } catch (err) {
              toast(errMessage(err), 'error');
            }
          }}
        />
      </div>
      <Field label="Nickname">
        <input autoFocus className="dc-input" value={nick} onChange={(e) => setNick(e.target.value)} maxLength={32} placeholder={me.globalName || me.username} />
      </Field>
      {avatar && (
        <button className="dc-btn dc-btn-ghost !px-2 text-xs" onClick={() => setAvatar(null)}>Remove avatar</button>
      )}
    </Modal>
  );
}

// ============================================================
// Group DMs
// ============================================================

export function CreateGroupDMModal({ onClose }: { onClose: () => void }) {
  const relationships = useStore((s) => s.relationships);
  const toast = useStore((s) => s.toast);
  const [selected, setSelected] = useState<string[]>([]);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const friends = relationships.filter((r) => r.type === 1 && (r.user.globalName || r.user.username).toLowerCase().includes(q.toLowerCase()));
  const create = async () => {
    if (!selected.length) return;
    setBusy(true);
    try {
      const res = await post<{ channel: Channel }>('/api/users/@me/channels', selected.length === 1 ? { recipientId: selected[0] } : { recipients: selected });
      if (res?.channel) {
        useStore.getState().addOrUpdateDM(res.channel);
        useStore.getState().selectChannel(res.channel.id);
      }
      onClose();
    } catch (e) {
      toast(errMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title="Select Friends"
      onClose={onClose}
      width={440}
      footer={
        <>
          <span className="mr-auto text-xs text-dc-textMuted">You can add up to 9 friends.</span>
          <button className="dc-btn dc-btn-primary" disabled={!selected.length || busy} onClick={() => void create()}>{busy ? <Spinner size={16} /> : null}Create DM{selected.length > 1 ? ' Group' : ''} ({selected.length})</button>
        </>
      }
    >
      <input autoFocus className="dc-input mb-2" placeholder="Search friends" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="max-h-[320px] space-y-0.5 overflow-y-auto dc-scroll-thin">
        {friends.length === 0 && <div className="py-6 text-center text-sm text-dc-textMuted">No friends found. Add friends first on the Friends page.</div>}
        {friends.map((r) => (
          <label key={r.id} className="flex cursor-pointer items-center gap-3 rounded px-2 py-1.5 hover:bg-dc-channelHover">
            <input type="checkbox" className="h-4 w-4 accent-dc-blurple" checked={selected.includes(r.id)} onChange={(e) => setSelected((cur) => (e.target.checked ? [...cur, r.id] : cur.filter((x) => x !== r.id)))} />
            <Avatar user={r.user} size={32} showStatus={false} />
            <span className="text-sm font-medium text-dc-header">{r.user.globalName || r.user.username}</span>
            <span className="text-xs text-dc-textMuted">@{r.user.username}</span>
          </label>
        ))}
      </div>
    </Modal>
  );
}

export function AddToGroupDMModal({ data, onClose }: { data: { channelId: string }; onClose: () => void }) {
  const relationships = useStore((s) => s.relationships);
  const dm = useStore((s) => s.dms[data.channelId]);
  const toast = useStore((s) => s.toast);
  const [busyId, setBusyId] = useState<string | null>(null);
  const existing = new Set((dm?.recipients || []).map((u) => u.id));
  const friends = relationships.filter((r) => r.type === 1 && !existing.has(r.id));
  const add = async (userId: string) => {
    setBusyId(userId);
    try {
      const res = await put<Channel>(`/api/channels/${data.channelId}/recipients/${userId}`);
      if (res?.id) useStore.getState().addOrUpdateDM(res);
      toast('Friend added to the group DM.', 'success');
      onClose();
    } catch (e) {
      toast(errMessage(e), 'error');
    } finally {
      setBusyId(null);
    }
  };
  return (
    <Modal title="Add Friends to DM" onClose={onClose} width={420}>
      {friends.length === 0 && <div className="py-6 text-center text-sm text-dc-textMuted">All your friends are already in this group DM.</div>}
      <div className="max-h-[320px] space-y-0.5 overflow-y-auto dc-scroll-thin">
        {friends.map((r) => (
          <div key={r.id} className="flex items-center gap-3 rounded px-2 py-1.5 hover:bg-dc-channelHover">
            <Avatar user={r.user} size={32} showStatus={false} />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium text-dc-header">{r.user.globalName || r.user.username}</div>
              <div className="truncate text-xs text-dc-textMuted">@{r.user.username}</div>
            </div>
            <button className="dc-btn dc-btn-primary !px-3 !py-1 text-[13px]" disabled={busyId === r.id} onClick={() => void add(r.id)}>Add</button>
          </div>
        ))}
      </div>
    </Modal>
  );
}

export { del };
