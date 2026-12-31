import React, { useEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import { CHANNEL_TYPES, Permissions, hasPermission, type Channel, type Message } from '@discord-clone/shared';
import { useStore, findChannelInGuild, isThreadChannel, channelDisplayName, isChannelUnread } from '../store/useStore';
import { api, errMessage } from '../lib/api';
import { MessageList, TypingIndicator, openMessageAt } from './MessageList';
import { Composer } from './Composer';
import { ChannelIcon } from './ChannelSidebar';
import { Avatar, Spinner, formatMessageTime } from './common';
import { MemberList } from './MemberList';
import { voice } from '../lib/voice';
import { sounds } from '../lib/sounds';
import { ThreadPanel } from './ThreadPanel';
import { VoiceChannelView } from './VoiceChannelView';

export function ChannelView() {
  const activeChannelId = useStore((s) => s.activeChannelId);
  const activeGuildId = useStore((s) => s.activeGuildId);
  const guild = useStore((s) => (s.activeGuildId ? s.guilds[s.activeGuildId] : null));
  const dm = useStore((s) => (activeChannelId ? s.dms[activeChannelId] : null));
  const channel = useMemo(() => {
    if (!activeChannelId) return null;
    if (dm) return dm;
    return findChannelInGuild(guild || undefined, activeChannelId);
  }, [activeChannelId, guild, dm]);

  const view = useStore((s) => s.view);

  if (!channel) {
    if (view === 'friends' || !activeGuildId) return null;
    return <GuildHome />;
  }
  if (isThreadChannel(channel)) {
    // Opened thread directly as active channel (e.g. from search): show parent + thread panel
    return (
      <div className="flex min-h-0 flex-1">
        <div className="hidden min-h-0 flex-1 md:flex">
          <TextChannelView channel={parentOf(channel) || channel} />
        </div>
        <ThreadPanel thread={channel} />
      </div>
    );
  }
  if (channel.type === CHANNEL_TYPES.VOICE || channel.type === CHANNEL_TYPES.STAGE) {
    return <VoiceChannelView channel={channel} guildId={channel.guildId} />;
  }
  if (channel.type === CHANNEL_TYPES.CATEGORY) return <GuildHome />;
  return <TextChannelView channel={channel} />;
}

function parentOf(thread: Channel): Channel | null {
  const s = useStore.getState();
  for (const g of Object.values(s.guilds)) {
    for (const c of g.channels) {
      if (c.threads?.some((t) => t.id === thread.id)) return c;
    }
  }
  return null;
}

function GuildHome() {
  const guild = useStore((s) => (s.activeGuildId ? s.guilds[s.activeGuildId] : null));
  const openModal = useStore((s) => s.openModal);
  if (!guild) return null;
  const first = guild.channels.find((c) => c.type === CHANNEL_TYPES.TEXT && !c.locked) || guild.channels.find((c) => c.type === CHANNEL_TYPES.TEXT);
  return (
    <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
      <div className="mb-4 h-20 w-20 overflow-hidden rounded-2xl bg-dc-channel text-3xl font-bold text-dc-header">
        {guild.icon ? <img src={guild.icon} alt="" className="h-full w-full object-cover" /> : <div className="flex h-full w-full items-center justify-center">{guild.name.slice(0, 2)}</div>}
      </div>
      <h2 className="mb-1 text-2xl font-bold text-dc-header">Welcome to {guild.name}!</h2>
      <p className="mb-5 max-w-md text-[15px] text-dc-textMuted">{guild.description || 'Pick a channel to start chatting, or invite your friends.'}</p>
      <div className="flex gap-2">
        {first && (
          <button className="dc-btn dc-btn-primary" onClick={() => useStore.getState().selectChannel(first.id, { guildId: guild.id })}>
            Start chatting in #{first.name}
          </button>
        )}
        <button className="dc-btn dc-btn-secondary" onClick={() => openModal('invite', { guildId: guild.id })}>
          Invite friends
        </button>
      </div>
    </div>
  );
}

function TextChannelView({ channel }: { channel: Channel }) {
  const me = useStore((s) => s.user)!;
  const guild = useStore((s) => (channel.guildId ? s.guilds[channel.guildId] : null));
  const dm = useStore((s) => s.dms[channel.id]);
  const isDM = !channel.guildId;
  const threadChannelId = useStore((s) => s.threadChannelId);
  const thread = threadChannelId ? findChannelInGuild(guild || undefined, threadChannelId) || useStore.getState().messages[threadChannelId] ? findChannelInGuild(guild || undefined, threadChannelId) : null : null;
  const memberListOpen = useStore((s) => s.memberListOpen);
  const toggleMemberList = useStore((s) => s.toggleMemberList);
  const openModal = useStore((s) => s.openModal);
  const setMobileNavOpen = useStore((s) => s.setMobileNavOpen);
  const setMobileMembersOpen = useStore((s) => s.setMobileMembersOpen);
  const presence = useStore((s) => s.presence);
  const readStates = useStore((s) => s.readStates);
  const dms = useStore((s) => s.dms);
  const [floatMenu, setFloatMenu] = useState<null | 'pins' | 'threads' | 'inbox'>(null);
  const [pins, setPins] = useState<Message[] | null>(null);
  const [threads, setThreads] = useState<Channel[] | null>(null);
  const [loadingPins, setLoadingPins] = useState(false);
  const headerRef = useRef<HTMLDivElement>(null);

  const perms = useMemo(() => {
    if (isDM) return BigInt('0xffffffffffffffff');
    const g = guild;
    return BigInt(channel.permissions || g?.permissions || '0');
  }, [channel.permissions, guild, isDM]);
  const canManagePins = isDM || hasPermission(perms, Permissions.MANAGE_MESSAGES);
  const canSend = isDM || hasPermission(perms, Permissions.SEND_MESSAGES);

  // Close popovers on outside click
  useEffect(() => {
    if (!floatMenu) return;
    const onDown = (e: MouseEvent) => {
      if (headerRef.current && !headerRef.current.contains(e.target as Node)) setFloatMenu(null);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [floatMenu]);

  // Reset panels when channel changes
  useEffect(() => {
    setFloatMenu(null);
    setPins(null);
    setThreads(null);
  }, [channel.id]);

  // Group DM: join recipients on open? nothing needed

  const openPins = async () => {
    if (floatMenu === 'pins') return setFloatMenu(null);
    setFloatMenu('pins');
    setLoadingPins(true);
    try {
      const res = await api(`/api/channels/${channel.id}/pins`);
      setPins(res.messages || []);
    } catch (e) {
      useStore.getState().toast(errMessage(e), 'error');
      setPins([]);
    } finally {
      setLoadingPins(false);
    }
  };

  const openThreads = async () => {
    if (floatMenu === 'threads') return setFloatMenu(null);
    setFloatMenu('threads');
    try {
      const res = await api(`/api/channels/${channel.id}/threads`);
      setThreads(res.threads || []);
    } catch {
      setThreads([]);
    }
  };

  const dmOther = isDM && dm ? (dm.recipients || []).find((u) => u.id !== me.id) : null;
  const dmStatus = dmOther ? presence[dmOther.id]?.status || 'offline' : 'offline';
  const dmIsGroup = dm?.type === CHANNEL_TYPES.GROUP_DM;
  const dmTitle = isDM ? channelDisplayName(dm || channel, me.id) : '';

  const startDMCall = async (video: boolean) => {
    if (!dm) return;
    if (voice.channelId !== dm.id) await voice.join(dm.id);
    if (video) await voice.toggleCamera();
    try {
      await api(`/api/channels/${dm.id}/call/ring`, { method: 'POST', body: {} });
      voice.startOutgoingRing();
      window.setTimeout(() => voice.stopRing(), 30000);
    } catch {
      /* ringing is best-effort */
    }
  };

  const header = (
    <div ref={headerRef} className="relative flex h-12 shrink-0 items-center gap-2 border-b border-black/20 px-2 shadow-[0_1px_0_rgba(0,0,0,0.2)] sm:px-4">
      <button onClick={() => setMobileNavOpen(true)} className="flex h-8 w-8 items-center justify-center rounded text-dc-textMuted hover:text-dc-header md:hidden" title="Channels">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M4 6h16M4 12h16M4 18h16" /></svg>
      </button>
      {isDM ? (
        <>
          <Avatar user={dmOther || { id: dm.id, username: dmTitle }} size={24} showStatus={!dmIsGroup} status={dmStatus} ringColor="#313338" />
          <h1 className="min-w-0 truncate text-[15px] font-semibold text-dc-header">{dmTitle}</h1>
          {dmIsGroup && <span className="hidden truncate text-[13px] text-dc-textMuted sm:inline">· {(dm?.recipients?.length || 0) + 1} members</span>}
          {!dmIsGroup && dmOther && (
            <span className="hidden truncate text-[13px] text-dc-textMuted sm:inline">
              {presence[dmOther.id]?.customStatus?.text || (dmStatus === 'online' ? 'Online' : dmStatus === 'idle' ? 'Idle' : dmStatus === 'dnd' ? 'Do Not Disturb' : 'Offline')}
            </span>
          )}
          <div className="ml-auto flex items-center gap-1">
            {!dmIsGroup && (
              <>
                <button title="Start Voice Call" onClick={() => void startDMCall(false)} className="flex h-8 w-8 items-center justify-center rounded text-dc-textMuted hover:text-dc-header">
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.58 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.6a1 1 0 0 1-.25 1l-2.22 2.2Z" /></svg>
                </button>
                <button title="Start Video Call" onClick={() => void startDMCall(true)} className="flex h-8 w-8 items-center justify-center rounded text-dc-textMuted hover:text-dc-header">
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M3 6a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v3.5l4.3-2.9A1 1 0 0 1 22 7.4v9.2a1 1 0 0 1-1.7.8L16 14.5V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6Z" /></svg>
                </button>
              </>
            )}
            {dmIsGroup && (
              <button title="Add Friends to DM" onClick={() => openModal('add-to-group-dm', { channelId: dm!.id })} className="flex h-8 w-8 items-center justify-center rounded text-dc-textMuted hover:text-dc-header">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M15 8a4 4 0 1 0-8 0 4 4 0 0 0 8 0Zm-2 5h-4a5 5 0 0 0-5 5v2h14v-2a5 5 0 0 0-5-5ZM19 11V8h-2v3h-3v2h3v3h2v-3h3v-2h-3Z" /></svg>
              </button>
            )}
            <button title="Toggle Member List" onClick={() => setMobileMembersOpen(true)} className="flex h-8 w-8 items-center justify-center rounded text-dc-textMuted hover:text-dc-header lg:hidden">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M16 11a3 3 0 1 0-3-3 3 3 0 0 0 3 3Zm-8 1a3 3 0 1 0-3-3 3 3 0 0 0 3 3Zm0 2c-2.33 0-7 1.17-7 3.5V19h8v-1.5c0-.86.54-1.62 1.36-2.22C9.5 14.6 8.3 14 8 14Zm8 0c-2.67 0-8 1.33-8 4v1h16v-1c0-2.67-5.33-4-8-4Z" /></svg>
            </button>
          </div>
        </>
      ) : (
        <>
          <ChannelIcon type={channel.type} locked={channel.locked} className="h-6 w-6 shrink-0 !text-dc-textMuted" />
          <h1 className="min-w-0 shrink-0 truncate text-[15px] font-semibold text-dc-header">{channel.name}</h1>
          {channel.topic && (
            <>
              <div className="mx-1 hidden h-6 w-px bg-dc-divider sm:block" />
              <span className="hidden min-w-0 flex-1 truncate text-[14px] text-dc-textMuted sm:block" title={channel.topic}>
                {channel.topic}
              </span>
            </>
          )}
          <div className="ml-auto flex shrink-0 items-center gap-1">
            <button title="Threads" onClick={() => void openThreads()} className={clsx('flex h-8 w-8 items-center justify-center rounded hover:text-dc-header', floatMenu === 'threads' ? 'text-dc-header' : 'text-dc-textMuted')}>
              <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M4 4h16a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1h-4v3.3a.7.7 0 0 1-1.14.54L10.5 17H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Zm4 5a1 1 0 1 0 0 2 1 1 0 0 0 0-2Zm4 0a1 1 0 1 0 0 2 1 1 0 0 0 0-2Zm4 0a1 1 0 1 0 0 2 1 1 0 0 0 0-2Z" /></svg>
            </button>
            <button title="Pinned Messages" onClick={() => void openPins()} className={clsx('flex h-8 w-8 items-center justify-center rounded hover:text-dc-header', floatMenu === 'pins' ? 'text-dc-header' : 'text-dc-textMuted')}>
              <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M16 3l5 5-2 1-3.5 3.5.5 4-2 2-4-4-5.5 5.5-1-1L9 13.5l-4-4 2-2 4 .5L14.5 4.5 16 3Z" /></svg>
            </button>
            <button title="Search" onClick={() => openModal('search', { channelId: channel.id, guildId: channel.guildId })} className="flex h-8 w-8 items-center justify-center rounded text-dc-textMuted hover:text-dc-header">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
            </button>
            <button title="Inbox" onClick={() => setFloatMenu(floatMenu === 'inbox' ? null : 'inbox')} className={clsx('flex h-8 w-8 items-center justify-center rounded hover:text-dc-header', floatMenu === 'inbox' ? 'text-dc-header' : 'text-dc-textMuted')}>
              <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm-1 13-4-4 1.4-1.4L11 13.2l4.6-4.6L17 10l-6 6Z" /></svg>
            </button>
            <button title={memberListOpen ? 'Hide Member List' : 'Show Member List'} onClick={toggleMemberList} className={clsx('hidden h-8 w-8 items-center justify-center rounded hover:text-dc-header lg:flex', memberListOpen ? 'text-dc-header' : 'text-dc-textMuted')}>
              <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M16 11a3 3 0 1 0-3-3 3 3 0 0 0 3 3Zm-8 1a3 3 0 1 0-3-3 3 3 0 0 0 3 3Zm0 2c-2.33 0-7 1.17-7 3.5V19h8v-1.5c0-.86.54-1.62 1.36-2.22C9.5 14.6 8.3 14 8 14Zm8 0c-2.67 0-8 1.33-8 4v1h16v-1c0-2.67-5.33-4-8-4Z" /></svg>
            </button>
          </div>
        </>
      )}

      {/* Popovers */}
      {floatMenu === 'pins' && (
        <div className="absolute right-2 top-[52px] z-40 flex max-h-[70vh] w-[min(420px,calc(100vw-16px))] flex-col overflow-hidden rounded-lg bg-dc-modal shadow-dc-elevation-high animate-dc-pop">
          <div className="border-b border-dc-divider px-4 py-3 text-sm font-semibold text-dc-header">Pinned Messages</div>
          <div className="dc-scroll-thin min-h-0 flex-1 overflow-y-auto p-2">
            {loadingPins ? (
              <div className="flex justify-center py-6"><Spinner /></div>
            ) : !pins?.length ? (
              <div className="px-2 py-4 text-center text-sm text-dc-textMuted">This channel doesn't have any pinned messages… yet.</div>
            ) : (
              pins.map((m) => (
                <div key={m.id} className="group mb-1 flex items-start gap-2 rounded px-2 py-2 hover:bg-dc-channelHover">
                  <Avatar user={m.author} size={32} showStatus={false} />
                  <button className="min-w-0 flex-1 text-left" onClick={() => { setFloatMenu(null); openMessageAt(channel.id, m.id, channel.guildId); }}>
                    <div className="flex items-baseline gap-2">
                      <span className="text-sm font-semibold text-dc-header">{m.member?.nick || m.author.globalName || m.author.username}</span>
                      <span className="text-[11px] text-dc-textMuted">{formatMessageTime(m.createdAt)}</span>
                    </div>
                    <div className="line-clamp-2 text-sm text-dc-text">{m.content || 'Attachment'}</div>
                  </button>
                  {canManagePins && (
                    <button
                      title="Unpin"
                      onClick={async () => {
                        try {
                          await api(`/api/channels/${channel.id}/pins/${m.id}`, { method: 'DELETE' });
                          setPins((cur) => (cur || []).filter((x) => x.id !== m.id));
                        } catch (e) {
                          useStore.getState().toast(errMessage(e), 'error');
                        }
                      }}
                      className="hidden shrink-0 rounded p-1 text-dc-textMuted hover:text-dc-header group-hover:block"
                    >
                      ✕
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}
      {floatMenu === 'threads' && (
        <div className="absolute right-2 top-[52px] z-40 flex max-h-[70vh] w-[min(340px,calc(100vw-16px))] flex-col overflow-hidden rounded-lg bg-dc-modal shadow-dc-elevation-high animate-dc-pop">
          <div className="border-b border-dc-divider px-4 py-3 text-sm font-semibold text-dc-header">Threads</div>
          <div className="dc-scroll-thin min-h-0 flex-1 overflow-y-auto p-2">
            {!threads ? (
              <div className="flex justify-center py-6"><Spinner /></div>
            ) : !threads.length ? (
              <div className="px-2 py-4 text-center text-sm text-dc-textMuted">There are no active threads in this channel.</div>
            ) : (
              threads.map((t) => (
                <button key={t.id} onClick={() => { setFloatMenu(null); useStore.getState().openThread(t.id); }} className="mb-1 flex w-full items-center gap-2 rounded px-2 py-2 text-left hover:bg-dc-channelHover">
                  <ChannelIcon type={t.type} className="h-5 w-5" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold text-dc-header">{t.name}</div>
                    <div className="truncate text-xs text-dc-textMuted">Started by {t.ownerId === me.id ? 'you' : 'a member'}</div>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      )}
      {floatMenu === 'inbox' && <InboxPopover onClose={() => setFloatMenu(null)} />}
    </div>
  );

  const center = (
    <>
      {header}
      <div className="flex min-h-0 flex-1 flex-col">
        <MessageList channelId={channel.id} guildId={channel.guildId} emptyTitle={isDM ? `This is the beginning of your direct message history with ${dmTitle}` : `Welcome to #${channel.name}!`} emptySubtitle={isDM ? (dmIsGroup ? 'Add friends to this group DM.' : 'Say hi to start the conversation.') : channel.topic || 'This is the start of the channel.'} />
        <TypingIndicator channelId={channel.id} guildId={channel.guildId} />
        <Composer channel={channel} guildId={channel.guildId} placeholder={isDM ? `Message @${dmTitle}` : undefined} />
      </div>
    </>
  );

  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      <div className={clsx('flex min-h-0 min-w-0 flex-1 flex-col bg-dc-chat', thread && 'hidden md:flex')}>{center}</div>
      {thread && <ThreadPanel thread={thread} />}
      {!isDM && guild && (
        <>
          <div className="hidden lg:flex">
            <MemberList guildId={guild.id} channelId={channel.id} />
          </div>
          <MobileMembers guildId={guild.id} channelId={channel.id} />
        </>
      )}
    </div>
  );
}

function InboxPopover({ onClose }: { onClose: () => void }) {
  const readStates = useStore((s) => s.readStates);
  const dms = useStore((s) => s.dms);
  const guilds = useStore((s) => s.guilds);
  const selectChannel = useStore((s) => s.selectChannel);
  const items: { channel: Channel; mentionCount: number; unread: boolean; guildId: string | null }[] = [];
  for (const g of Object.values(guilds)) {
    for (const c of g.channels) {
      if (c.type === CHANNEL_TYPES.CATEGORY) continue;
      const unread = isChannelUnread(c, readStates);
      const mentionCount = readStates[c.id]?.mentionCount || 0;
      if (unread || mentionCount) items.push({ channel: c, mentionCount, unread, guildId: g.id });
      for (const t of c.threads || []) {
        const tu = isChannelUnread(t, readStates);
        const tm = readStates[t.id]?.mentionCount || 0;
        if (tu || tm) items.push({ channel: t, mentionCount: tm, unread: tu, guildId: g.id });
      }
    }
  }
  for (const d of Object.values(dms)) {
    const unread = isChannelUnread(d, readStates);
    const mentionCount = readStates[d.id]?.mentionCount || 0;
    if (unread || mentionCount) items.push({ channel: d, mentionCount, unread, guildId: null });
  }
  const me = useStore.getState().user?.id || null;
  return (
    <div className="absolute right-2 top-[52px] z-40 flex max-h-[70vh] w-[min(380px,calc(100vw-16px))] flex-col overflow-hidden rounded-lg bg-dc-modal shadow-dc-elevation-high animate-dc-pop">
      <div className="flex items-center justify-between border-b border-dc-divider px-4 py-3">
        <span className="text-sm font-semibold text-dc-header">Inbox</span>
        <span className="text-xs text-dc-textMuted">{items.length} unread</span>
      </div>
      <div className="dc-scroll-thin min-h-0 flex-1 overflow-y-auto p-2">
        {!items.length ? (
          <div className="px-2 py-4 text-center text-sm text-dc-textMuted">You're all caught up!</div>
        ) : (
          items.map(({ channel, mentionCount, guildId }) => (
            <button
              key={channel.id}
              onClick={() => {
                onClose();
                if (guildId) {
                  useStore.setState({ activeGuildId: guildId, view: 'guild' });
                }
                selectChannel(channel.id, { guildId });
              }}
              className="mb-1 flex w-full items-center gap-2 rounded px-2 py-2 text-left hover:bg-dc-channelHover"
            >
              <ChannelIcon type={channel.type} className="h-5 w-5" />
              <span className="min-w-0 flex-1 truncate text-sm font-medium text-dc-header">
                {guildId ? `#${channel.name}` : channelDisplayName(channel, me)}
              </span>
              {mentionCount > 0 && <span className="flex h-4 min-w-[16px] items-center justify-center rounded-full bg-dc-danger px-1 text-[11px] font-bold text-white">{mentionCount}</span>}
            </button>
          ))
        )}
      </div>
    </div>
  );
}

function MobileMembers({ guildId, channelId }: { guildId: string; channelId: string }) {
  const open = useStore((s) => s.mobileMembersOpen);
  const setOpen = useStore((s) => s.setMobileMembersOpen);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60 lg:hidden" onMouseDown={(e) => { if (e.target === e.currentTarget) setOpen(false); }}>
      <div className="relative flex h-full w-[min(280px,85vw)] bg-dc-member">
        <button onClick={() => setOpen(false)} className="absolute -left-10 top-3 flex h-9 w-9 items-center justify-center rounded-full bg-dc-rail text-dc-textMuted" aria-label="Close members">
          ✕
        </button>
        <MemberList guildId={guildId} channelId={channelId} />
      </div>
    </div>
  );
}

export { sounds, useStore };
