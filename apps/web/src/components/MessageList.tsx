import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Virtuoso, type VirtuosoHandle } from 'react-virtuoso';
import { MESSAGE_GROUP_WINDOW_MS, type Message } from '@discord-clone/shared';
import { useStore } from '../store/useStore';
import { api, errMessage } from '../lib/api';
import { markChannelRead, loadOlderMessages } from '../store/bindings';
import { MessageItem } from './MessageItem';
import { Spinner } from './common';

function sameDay(a: string, b: string) {
  return new Date(a).toDateString() === new Date(b).toDateString();
}

export function MessageList({ channelId, guildId, emptyTitle, emptySubtitle }: { channelId: string; guildId?: string | null; emptyTitle?: string; emptySubtitle?: string }) {
  const messages = useStore((s) => s.messages[channelId]);
  const loaded = Boolean(useStore((s) => s.channelLoaded[channelId]));
  const hasMore = Boolean(useStore((s) => s.hasMore[channelId]));
  const jumpId = useStore((s) => s.jumpToMessageId);
  const setJump = useStore((s) => s.setJumpToMessage);
  const toast = useStore((s) => s.toast);
  const virtuoso = useRef<VirtuosoHandle>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const loadingRef = useRef(false);

  // Initial history load
  useEffect(() => {
    let cancel = false;
    const s = useStore.getState();
    if (s.channelLoaded[channelId]) return;
    api(`/api/channels/${channelId}/messages?limit=50`)
      .then((res) => {
        if (cancel) return;
        const list: Message[] = res.messages || [];
        useStore.getState().setMessages(channelId, list, list.length >= 50);
        const last = list[list.length - 1];
        if (last) markChannelRead(channelId, last.id);
      })
      .catch((e) => {
        if (!cancel) {
          toast(errMessage(e), 'error');
          useStore.getState().setMessages(channelId, [], false);
        }
      });
    return () => {
      cancel = true;
    };
  }, [channelId, loaded]);

  const lastId = messages && messages.length ? messages[messages.length - 1].id : null;
  // Mark read when new messages arrive in the active channel
  useEffect(() => {
    if (lastId) markChannelRead(channelId, lastId);
  }, [channelId, lastId]);

  const jump = useCallback(
    async (messageId: string) => {
      const cur = useStore.getState().messages[channelId] || [];
      if (!cur.some((m) => m.id === messageId)) {
        try {
          const res = await api(`/api/channels/${channelId}/messages?around=${messageId}&limit=50`);
          const list: Message[] = res.messages || [];
          if (list.length) useStore.getState().setMessages(channelId, list, true);
        } catch {
          /* ignore */
        }
      }
      setJump(messageId);
    },
    [channelId, setJump],
  );

  // Scroll to a jumped-to message once it is in the list
  useEffect(() => {
    if (!jumpId || !messages) return;
    const idx = messages.findIndex((m) => m.id === jumpId);
    if (idx < 0) return;
    virtuoso.current?.scrollToIndex({ index: idx, align: 'center', behavior: 'auto' });
    setHighlightId(jumpId);
    setJump(null);
    const t = window.setTimeout(() => setHighlightId(null), 1800);
    return () => window.clearTimeout(t);
  }, [jumpId, messages, setJump]);

  const onTop = useCallback(() => {
    const s = useStore.getState();
    if (!s.hasMore[channelId] || loadingRef.current) return;
    loadingRef.current = true;
    setLoadingOlder(true);
    const cur = s.messages[channelId] || [];
    if (!cur.length) {
      loadingRef.current = false;
      setLoadingOlder(false);
      return;
    }
    api(`/api/channels/${channelId}/messages?limit=50&before=${cur[0].id}`)
      .then((res) => {
        const list: Message[] = res.messages || [];
        useStore.getState().prependMessages(channelId, list, list.length >= 50);
      })
      .catch(() => null)
      .finally(() => {
        loadingRef.current = false;
        setLoadingOlder(false);
      });
  }, [channelId]);

  const list = messages || [];

  if (!loaded) {
    return (
      <div className="flex flex-1 items-center justify-center text-dc-textMuted">
        <Spinner size={28} />
      </div>
    );
  }

  if (!list.length) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center px-6 pb-10 text-center">
        <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-dc-channel text-3xl">👋</div>
        <h3 className="mb-1 text-2xl font-bold text-dc-header">{emptyTitle || 'Welcome!'}</h3>
        <p className="max-w-md text-[15px] text-dc-textMuted">{emptySubtitle || 'This is the start of the channel. Say something nice!'}</p>
      </div>
    );
  }

  return (
    <div className="relative min-h-0 flex-1">
      <Virtuoso
        key={channelId}
        ref={virtuoso}
        data={list}
        style={{ height: '100%' }}
        className="dc-scroll"
        computeItemKey={(_, m) => m.id}
        initialTopMostItemIndex={Math.max(0, list.length - 1)}
        followOutput={(isAtBottom) => (isAtBottom ? 'smooth' : false)}
        atTopThreshold={200}
        atTopStateChange={(top) => {
          if (top) onTop();
        }}
        increaseViewportBy={{ top: 600, bottom: 400 }}
        components={{
          Header: () => (
            <div className="flex flex-col items-start gap-3 px-4 pb-2 pt-2">
              {loadingOlder && (
                <div className="flex w-full justify-center py-2 text-dc-textMuted">
                  <Spinner size={18} />
                </div>
              )}
              {!hasMore && (
                <div className="flex w-full flex-col items-start gap-1 border-b border-dc-divider pb-4 pt-6">
                  <div className="flex h-16 w-16 items-center justify-center rounded-full bg-dc-channel text-3xl">#</div>
                  <h3 className="mt-2 text-[28px] font-bold leading-tight text-dc-header">{emptyTitle || 'Welcome!'}</h3>
                  <p className="text-[15px] text-dc-textMuted">{emptySubtitle || 'This is the start of the channel.'}</p>
                </div>
              )}
            </div>
          ),
        }}
        itemContent={(index, m) => {
          const prev = index > 0 ? list[index - 1] : null;
          const showDate = !prev || !sameDay(prev.createdAt, m.createdAt);
          const grouped =
            Boolean(prev) &&
            !showDate &&
            prev!.author.id === m.author.id &&
            prev!.type === 0 &&
            m.type === 0 &&
            !m.referencedMessage &&
            !prev!.referencedMessage &&
            new Date(m.createdAt).getTime() - new Date(prev!.createdAt).getTime() < MESSAGE_GROUP_WINDOW_MS;
          return (
            <div className="px-0">
              <MessageItem message={m} channelId={channelId} grouped={grouped} showDate={showDate} onJump={(id) => void jump(id)} highlight={highlightId === m.id} />
            </div>
          );
        }}
      />
    </div>
  );
}

/** Typing indicator bar shown above the composer. */
export function TypingIndicator({ channelId, guildId }: { channelId: string; guildId?: string | null }) {
  const typing = useStore((s) => s.typing[channelId]);
  const me = useStore((s) => s.user?.id);
  const guild = useStore((s) => (guildId ? s.guilds[guildId] : null));
  const dms = useStore((s) => s.dms);
  const now = Date.now();
  const active = (typing || []).filter((t) => t.userId !== me && now - t.at < 8000);
  if (!active.length) return <div className="h-[22px] shrink-0" aria-hidden />;
  const names = active.map((t) => {
    if (guild) {
      const mem = guild.members?.find((m) => m.user.id === t.userId);
      return mem?.nick || mem?.user.globalName || mem?.user.username || t.username;
    }
    const dm = dms[channelId];
    const u = dm?.recipients?.find((u) => u.id === t.userId);
    return u?.globalName || u?.username || t.username;
  });
  const text =
    names.length === 1
      ? `${names[0]} is typing`
      : names.length === 2
        ? `${names[0]} and ${names[1]} are typing`
        : names.length === 3
          ? `${names[0]}, ${names[1]} and ${names[2]} are typing`
          : 'Several people are typing';
  return (
    <div className="flex h-[22px] shrink-0 items-center gap-1.5 px-4 text-[13px] font-medium text-dc-text" aria-live="polite">
      <span className="flex items-end gap-[3px] pb-[3px]">
        <span className="dc-typing-dot" style={{ animationDelay: '0ms' }} />
        <span className="dc-typing-dot" style={{ animationDelay: '160ms' }} />
        <span className="dc-typing-dot" style={{ animationDelay: '320ms' }} />
      </span>
      <span className="truncate">{text}…</span>
    </div>
  );
}

/** Jump helper usable from other components (e.g. search results). */
export function openMessageAt(channelId: string, messageId: string, guildId?: string | null) {
  const s = useStore.getState();
  if (s.activeChannelId !== channelId) {
    s.selectChannel(channelId, { guildId: guildId ?? null });
  } else if (s.threadChannelId) {
    s.openThread(null);
  }
  setTimeout(() => useStore.getState().setJumpToMessage(messageId), 60);
}

export { loadOlderMessages, useMemo };
