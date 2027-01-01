import React, { useEffect, useMemo, useState } from 'react';
import clsx from 'clsx';
import { CHANNEL_TYPES, type Channel, type Message } from '@nova/shared';
import { useStore, channelDisplayName, isChannelUnread } from '../store/useStore';
import { Modal, Spinner, Avatar, formatMessageTime } from '../components/common';
import { ChannelIcon } from '../components/ChannelSidebar';
import { socket } from '../lib/socket';
import { api, errMessage } from '../lib/api';
import { openMessageAt } from '../components/MessageList';

const SHORTCUTS: { group: string; items: [string, string][] }[] = [
  {
    group: 'General',
    items: [
      ['Ctrl + K', 'Quick switcher'],
      ['Ctrl + /', 'Keyboard shortcuts'],
      ['Ctrl + Shift + I', 'Inbox'],
      ['Ctrl + Shift + P', 'Pinned messages'],
      ['Shift + Esc', 'Mark channel as read'],
      ['Alt + ↑ / Alt + ↓', 'Switch channel'],
    ],
  },
  {
    group: 'Voice',
    items: [
      ['Ctrl + Shift + M', 'Toggle mute'],
      ['Ctrl + Shift + D', 'Toggle deafen'],
    ],
  },
  {
    group: 'Chat',
    items: [
      ['Enter', 'Send message'],
      ['Shift + Enter', 'New line'],
      ['↑ (empty box)', 'Edit last message'],
      ['Esc', 'Cancel reply / edit'],
      ['+', 'Upload a file'],
      ['@', 'Mention a user or role'],
      ['#', 'Link a channel'],
      [':', 'Emoji autocomplete'],
      ['/', 'Slash commands'],
    ],
  },
];

export function ShortcutsModal({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Keyboard Shortcuts" onClose={onClose} width={560}>
      <div className="dc-scroll-thin max-h-[62vh] overflow-y-auto pr-1">
        {SHORTCUTS.map((g) => (
          <div key={g.group} className="mb-4 last:mb-0">
            <div className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-dc-textMuted">{g.group}</div>
            {g.items.map(([keys, label]) => (
              <div key={keys} className="flex items-center justify-between gap-3 rounded px-2 py-1.5 hover:bg-dc-channelHover">
                <span className="text-sm text-dc-text">{label}</span>
                <kbd className="rounded bg-[#1e1f22] px-2 py-0.5 font-sans text-xs font-semibold text-dc-text">{keys}</kbd>
              </div>
            ))}
          </div>
        ))}
      </div>
    </Modal>
  );
}

export function InboxModal({ onClose }: { onClose: () => void }) {
  const readStates = useStore((s) => s.readStates);
  const dms = useStore((s) => s.dms);
  const guilds = useStore((s) => s.guilds);
  const selectChannel = useStore((s) => s.selectChannel);
  const me = useStore((s) => s.user);
  const toast = useStore((s) => s.toast);
  const [busy, setBusy] = useState(false);

  const items = useMemo(() => {
    const out: { channel: Channel; mentionCount: number; guildId: string | null; guildName: string | null }[] = [];
    for (const g of Object.values(guilds)) {
      for (const c of g.channels) {
        if (c.type === CHANNEL_TYPES.CATEGORY) continue;
        if (isChannelUnread(c, readStates) || (readStates[c.id]?.mentionCount || 0) > 0) out.push({ channel: c, mentionCount: readStates[c.id]?.mentionCount || 0, guildId: g.id, guildName: g.name });
        for (const t of c.threads || []) {
          if (isChannelUnread(t, readStates) || (readStates[t.id]?.mentionCount || 0) > 0) out.push({ channel: t, mentionCount: readStates[t.id]?.mentionCount || 0, guildId: g.id, guildName: g.name });
        }
      }
    }
    for (const d of Object.values(dms)) {
      if (isChannelUnread(d, readStates) || (readStates[d.id]?.mentionCount || 0) > 0) out.push({ channel: d, mentionCount: readStates[d.id]?.mentionCount || 0, guildId: null, guildName: null });
    }
    // Mentions first, then by most recent activity
    out.sort((a, b) => b.mentionCount - a.mentionCount || String(b.channel.lastMessageId || '').localeCompare(String(a.channel.lastMessageId || '')));
    return out;
  }, [guilds, dms, readStates]);

  const markAllRead = () => {
    if (!socket.connected) return toast('Not connected.', 'error');
    setBusy(true);
    const s = useStore.getState();
    for (const it of items) {
      if (!it.channel.lastMessageId) continue;
      socket.emit('read:ack', { channelId: it.channel.id, messageId: it.channel.lastMessageId });
      s.setReadState(it.channel.id, { lastMessageId: it.channel.lastMessageId, mentionCount: 0 });
    }
    setBusy(false);
    toast('All caught up!', 'success');
    onClose();
  };

  return (
    <Modal
      title="Inbox"
      onClose={onClose}
      width={520}
      noPadding
      footer={
        <>
          <span className="mr-auto text-xs text-dc-textMuted">{items.length} unread</span>
          <button className="dc-btn dc-btn-primary !py-1.5" disabled={!items.length || busy} onClick={markAllRead}>Mark All Read</button>
        </>
      }
    >
      <div className="dc-scroll-thin max-h-[56vh] overflow-y-auto p-2">
        {items.length === 0 ? (
          <div className="px-2 py-8 text-center text-sm text-dc-textMuted">You're all caught up! No unread messages or mentions.</div>
        ) : (
          items.map(({ channel, mentionCount, guildId, guildName }) => (
            <button
              key={channel.id}
              onClick={() => {
                onClose();
                if (guildId) useStore.setState({ activeGuildId: guildId, view: 'guild' });
                selectChannel(channel.id, { guildId });
              }}
              className="mb-0.5 flex w-full items-center gap-3 rounded px-2 py-2 text-left hover:bg-dc-channelHover"
            >
              <ChannelIcon type={channel.type} className="h-5 w-5 shrink-0" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold text-dc-header">{guildId ? `#${channel.name}` : channelDisplayName(channel, me?.id || null)}</span>
                <span className="block truncate text-xs text-dc-textMuted">{guildName || 'Direct Message'}</span>
              </span>
              {mentionCount > 0 && <span className="flex h-4 min-w-[16px] items-center justify-center rounded-full bg-dc-danger px-1 text-[11px] font-bold leading-none text-white">{mentionCount > 99 ? '99+' : mentionCount}</span>}
            </button>
          ))
        )}
      </div>
    </Modal>
  );
}

export function PinsModal({ onClose }: { onClose: () => void }) {
  const channel = useStore((s) => {
    if (s.activeChannelId && s.dms[s.activeChannelId]) return s.dms[s.activeChannelId];
    if (s.activeGuildId && s.activeChannelId) {
      const g = s.guilds[s.activeGuildId];
      for (const c of g?.channels || []) {
        if (c.id === s.activeChannelId) return c;
        for (const t of c.threads || []) if (t.id === s.activeChannelId) return t;
      }
    }
    return null;
  });
  const [pins, setPins] = useState<Message[] | null>(null);
  const [q, setQ] = useState('');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!channel) return;
    api(`/api/channels/${channel.id}/pins`)
      .then((res) => setPins(res.messages || []))
      .catch((e) => { setError(errMessage(e)); setPins([]); });
  }, [channel]);
  if (!channel) {
    return (
      <Modal title="Pinned Messages" onClose={onClose} width={480}>
        <div className="py-4 text-center text-sm text-dc-textMuted">Open a channel to see its pinned messages.</div>
      </Modal>
    );
  }
  const filtered = (pins || []).filter((m) => !q.trim() || m.content.toLowerCase().includes(q.toLowerCase()) || (m.author.globalName || m.author.username).toLowerCase().includes(q.toLowerCase()));
  return (
    <Modal title={`Pinned Messages — #${channel.name || 'channel'}`} onClose={onClose} width={520} noPadding>
      <div className="border-b border-dc-divider p-3">
        <input className="dc-input" placeholder="Search pinned messages" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
      </div>
      <div className="dc-scroll-thin max-h-[56vh] overflow-y-auto p-2">
        {error && <div className="p-3 text-sm text-dc-danger">{error}</div>}
        {!pins && !error && <div className="flex justify-center py-6"><Spinner /></div>}
        {pins && filtered.length === 0 && <div className="px-2 py-8 text-center text-sm text-dc-textMuted">{pins.length === 0 ? "This channel doesn't have any pinned messages… yet." : 'No pinned messages match your search.'}</div>}
        {filtered.map((m) => (
          <button
            key={m.id}
            onClick={() => { onClose(); openMessageAt(channel.id, m.id, channel.guildId); }}
            className="mb-1 flex w-full items-start gap-2 rounded px-2 py-2 text-left hover:bg-dc-channelHover"
          >
            <Avatar user={m.author} size={30} showStatus={false} />
            <span className="min-w-0 flex-1">
              <span className="flex items-baseline gap-2">
                <span className="text-sm font-semibold text-dc-header">{m.member?.nick || m.author.globalName || m.author.username}</span>
                <span className="text-[11px] text-dc-textMuted">{formatMessageTime(m.createdAt)}</span>
              </span>
              <span className="line-clamp-2 block text-sm text-dc-text">{m.content || 'Attachment'}</span>
            </span>
          </button>
        ))}
      </div>
    </Modal>
  );
}

export { clsx };
