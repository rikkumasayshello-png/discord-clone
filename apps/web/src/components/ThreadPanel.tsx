import React, { useEffect, useMemo } from 'react';
import type { Channel } from '@discord-clone/shared';
import { useStore } from '../store/useStore';
import { api } from '../lib/api';
import { MessageList, TypingIndicator } from './MessageList';
import { Composer } from './Composer';
import { ChannelIcon } from './ChannelSidebar';

export function ThreadPanel({ thread }: { thread: Channel }) {
  const me = useStore((s) => s.user)!;
  const guild = useStore((s) => (thread.guildId ? s.guilds[thread.guildId] : null));
  const closeThread = useStore((s) => s.openThread);
  const parent = useMemo(() => guild?.channels.find((c) => c.id === thread.parentId) || guild?.channels.find((c) => c.threads?.some((t) => t.id === thread.id)) || null, [guild, thread]);

  useEffect(() => {
    api(`/api/channels/${thread.id}/thread-members/@me`, { method: 'PUT' }).catch(() => null);
  }, [thread.id]);

  return (
    <aside className="flex min-h-0 w-full shrink-0 flex-col border-l border-black/20 bg-dc-chat md:w-[400px] xl:w-[440px]">
      <div className="flex h-12 shrink-0 items-center gap-1 border-b border-black/20 px-3 shadow-[0_1px_0_rgba(0,0,0,0.2)]">
        <button onClick={() => closeThread(null)} className="flex h-8 w-8 items-center justify-center rounded text-dc-textMuted hover:text-dc-header md:hidden" title="Back">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M15 5l-7 7 7 7" /></svg>
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 truncate text-[15px] font-semibold text-dc-header">
            <ChannelIcon type={thread.type} className="h-4 w-4" />
            <span className="truncate">{thread.name}</span>
          </div>
          {parent && (
            <button onClick={() => closeThread(null)} className="block max-w-full truncate text-[12px] text-dc-textMuted hover:text-dc-text">
              {parent.type === 0 ? `#` : ''}
              {parent.name}
            </button>
          )}
        </div>
        <button onClick={() => closeThread(null)} title="Close Thread" className="flex h-8 w-8 items-center justify-center rounded text-dc-textMuted hover:text-dc-header">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col">
        <MessageList channelId={thread.id} guildId={thread.guildId} emptyTitle={`Welcome to ${thread.name}`} emptySubtitle="This is the start of the thread." />
        <TypingIndicator channelId={thread.id} guildId={thread.guildId} />
        <Composer channel={thread} guildId={thread.guildId} compact placeholder={`Reply in ${thread.name}`} />
      </div>
      <span className="hidden">{me.id}</span>
    </aside>
  );
}
