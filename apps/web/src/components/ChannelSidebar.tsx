import React, { useMemo, useState } from 'react';
import clsx from 'clsx';
import { CHANNEL_TYPES, Permissions, hasPermission, type Channel, type Guild } from '@discord-clone/shared';
import { useStore, isChannelUnread, THREAD_TYPES } from '../store/useStore';
import { useMenu, type MenuItem } from './ContextMenu';
import { UserPanel } from './UserPanel';
import { Avatar, STATUS_COLORS } from './common';
import { voice } from '../lib/voice';
import { socket } from '../lib/socket';
import { put, del, errMessage } from '../lib/api';
import { sounds } from '../lib/sounds';

export function ChannelIcon({ type, className, locked }: { type: number; className?: string; locked?: boolean }) {
  const c = clsx('h-[18px] w-[18px] shrink-0 text-dc-textMuted', className);
  if (type === CHANNEL_TYPES.VOICE) {
    return (
      <svg className={c} viewBox="0 0 24 24" fill="currentColor">
        <path d="M19.5 9.5a1 1 0 0 1 1 1v3a1 1 0 0 1-2 0v-3a1 1 0 0 1 1-1ZM12 3a7 7 0 0 0-7 7v3.29a3 3 0 0 0-1 2.21v2a3 3 0 0 0 3 3h1.5a1 1 0 0 0 1-1v-7a1 1 0 0 0-1-1H6v-1.5a6 6 0 1 1 12 0V12h-2.5a1 1 0 0 0-1 1v7a1 1 0 0 0 1 1H17a2 2 0 0 0 2-2v-1.7a3 3 0 0 0-1-2.21V10a7 7 0 0 0-7-7Z" />
      </svg>
    );
  }
  if (type === CHANNEL_TYPES.STAGE) {
    return (
      <svg className={c} viewBox="0 0 24 24" fill="currentColor">
        <path d="M12 2a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm-7 18a7 7 0 0 1 14 0v1H5v-1Zm14.5-9.5a1 1 0 0 1 1 1v3a1 1 0 0 1-2 0v-3a1 1 0 0 1 1-1Z" />
      </svg>
    );
  }
  if (type === CHANNEL_TYPES.ANNOUNCEMENT) {
    return (
      <svg className={c} viewBox="0 0 24 24" fill="currentColor">
        <path d="M19.57 2.43a1 1 0 0 1 .43.83v15.48a1 1 0 0 1-1.63.78L13.9 16H10v3.5a1.5 1.5 0 0 1-1.5 1.5h-1A1.5 1.5 0 0 1 6 19.5V16H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h9.9l4.47-3.52a1 1 0 0 1 1.2-.05Z" />
      </svg>
    );
  }
  if (type === CHANNEL_TYPES.FORUM) {
    return (
      <svg className={c} viewBox="0 0 24 24" fill="currentColor">
        <path d="M4 4h16a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H9l-4.6 3.45A1 1 0 0 1 3 19.65V5a1 1 0 0 1 1-1Zm4 4v2h8V8H8Zm0 4v2h5v-2H8Z" />
      </svg>
    );
  }
  if (type === CHANNEL_TYPES.RULES) {
    return (
      <svg className={c} viewBox="0 0 24 24" fill="currentColor">
        <path d="M6 2h9l5 5v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Zm8 1.5V8h4.5L14 3.5ZM7 12v2h10v-2H7Zm0 4v2h7v-2H7Z" />
      </svg>
    );
  }
  if (THREAD_TYPES.includes(type) || type === CHANNEL_TYPES.THREAD) {
    return (
      <svg className={c} viewBox="0 0 24 24" fill="currentColor">
        <path d="M4 4h16a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1h-4v3.3a.7.7 0 0 1-1.14.54L10.5 17H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Z" />
      </svg>
    );
  }
  return (
    <svg className={c} viewBox="0 0 24 24" fill="currentColor">
      <path d="M10.5 4a1 1 0 0 1 .9 1.45L10.4 8h4.15l1.1-2.8a1 1 0 1 1 1.86.72L16.6 8H19a1 1 0 1 1 0 2h-3.3l-1.3 4H17a1 1 0 1 1 0 2h-3.5l-1.05 2.72a1 1 0 0 1-1.86-.72L11.5 16H7.4l-1.05 2.72a1 1 0 0 1-1.86-.72L5.4 16H3a1 1 0 1 1 0-2h3.3l1.3-4H5a1 1 0 1 1 0-2h3.5l1.1-2.83A1 1 0 0 1 10.5 4ZM9.5 10l-1.3 4h4.15l1.3-4H9.5Z" />
    </svg>
  );
}

export function ChannelSidebar() {
  const guild = useStore((s) => (s.activeGuildId ? s.guilds[s.activeGuildId] : null));
  const user = useStore((s) => s.user)!;
  const activeChannelId = useStore((s) => s.activeChannelId);
  const readStates = useStore((s) => s.readStates);
  const voiceStates = useStore((s) => s.voiceStates);
  const selfVoice = useStore((s) => s.selfVoice);
  const selectChannel = useStore((s) => s.selectChannel);
  const openThread = useStore((s) => s.openThread);
  const openModal = useStore((s) => s.openModal);
  const toast = useStore((s) => s.toast);
  const setReadState = useStore((s) => s.setReadState);
  const menu = useMenu();
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [newActivity, setNewActivity] = useState(false);

  if (!guild) return null;
  const perms = BigInt(guild.permissions || '0');
  const canManageChannels = hasPermission(perms, Permissions.MANAGE_CHANNELS);
  const canManageRoles = hasPermission(perms, Permissions.MANAGE_ROLES);

  const categories = guild.channels.filter((c) => c.type === CHANNEL_TYPES.CATEGORY).sort((a, b) => a.position - b.position);
  const loose = guild.channels.filter((c) => c.type !== CHANNEL_TYPES.CATEGORY && !c.parentId).sort((a, b) => a.position - b.position);
  const membersByVoice: Record<string, any> = {};
  for (const m of guild.members || []) membersByVoice[m.user.id] = m;

  const openHeaderMenu = (e: React.MouseEvent) => {
    const items: MenuItem[] = [
      { label: 'Invite People', onClick: () => openModal('invite', { guildId: guild.id }) },
      { label: 'Server Settings', disabled: !hasPermission(perms, Permissions.MANAGE_GUILD), onClick: () => openModal('server-settings', { guildId: guild.id }) },
      { label: 'Create Channel', disabled: !canManageChannels, onClick: () => openModal('create-channel', { guildId: guild.id, type: CHANNEL_TYPES.TEXT }) },
      { label: 'Create Category', disabled: !canManageChannels, onClick: () => openModal('create-channel', { guildId: guild.id, type: CHANNEL_TYPES.CATEGORY }) },
      { separator: true, label: '' },
      { label: 'Notification Settings', onClick: () => openModal('notification-settings', { guildId: guild.id }) },
      { label: 'Server Boost', onClick: () => openModal('boost', { guildId: guild.id }) },
      { separator: true, label: '' },
      { label: 'Leave Server', danger: true, onClick: () => openModal('confirm-leave', { guildId: guild.id }) },
      ...(guild.ownerId === user.id ? [{ label: 'Delete Server', danger: true, onClick: () => openModal('delete-server', { guildId: guild.id }) }] : []),
    ];
    menu.open(e, items);
  };

  const toggleMute = async (ch: Channel) => {
    const muted = Boolean(readStates[ch.id]?.muted);
    try {
      await put('/api/users/@me/notification-settings', { scopeType: 'channel', scopeId: ch.id, muted: !muted });
      setReadState(ch.id, { muted: !muted });
      toast(!muted ? `Muted #${ch.name}` : `Unmuted #${ch.name}`, 'success');
    } catch (e) {
      toast(errMessage(e), 'error');
    }
  };

  const copyLink = (ch: Channel) => {
    const link = `${window.location.origin}/channels/${guild.id}/${ch.id}`;
    void navigator.clipboard?.writeText(link);
    toast('Link copied to clipboard.', 'success');
  };

  const openChannelMenu = (e: React.MouseEvent, ch: Channel) => {
    const items: MenuItem[] = [];
    if (THREAD_TYPES.includes(ch.type)) {
      items.push({ label: 'Copy Link', onClick: () => copyLink(ch) });
      items.push({
        label: 'Delete Thread',
        danger: true,
        onClick: async () => {
          try {
            await del(`/api/channels/${ch.id}`);
          } catch (err) {
            toast(errMessage(err), 'error');
          }
        },
      });
      menu.open(e, items);
      return;
    }
    items.push({ label: 'Edit Channel', disabled: !canManageChannels, onClick: () => openModal('edit-channel', { guildId: guild.id, channelId: ch.id }) });
    items.push({ label: 'Create Invite', disabled: ch.type === CHANNEL_TYPES.CATEGORY || !hasPermission(perms, Permissions.CREATE_INSTANT_INVITE), onClick: () => openModal('invite', { guildId: guild.id, channelId: ch.id }) });
    items.push({ label: readStates[ch.id]?.muted ? 'Unmute Channel' : 'Mute Channel', onClick: () => void toggleMute(ch) });
    items.push({ label: 'Copy Link', onClick: () => copyLink(ch) });
    if (ch.type !== CHANNEL_TYPES.CATEGORY) {
      items.push({ label: 'Copy Channel ID', onClick: () => void navigator.clipboard?.writeText(ch.id) });
    }
    if (ch.type !== CHANNEL_TYPES.CATEGORY) {
      items.push({ separator: true, label: '' });
      items.push({
        label: 'Delete Channel',
        danger: true,
        disabled: !canManageChannels,
        onClick: async () => {
          try {
            await del(`/api/channels/${ch.id}`);
            toast(`#${ch.name} was deleted.`, 'success');
          } catch (err) {
            toast(errMessage(err), 'error');
          }
        },
      });
    }
    menu.open(e, items);
  };

  const openCategoryMenu = (e: React.MouseEvent, cat: Channel) => {
    menu.open(e, [
      { label: 'Create Channel', disabled: !canManageChannels, onClick: () => openModal('create-channel', { guildId: guild.id, type: CHANNEL_TYPES.TEXT, parentId: cat.id }) },
      { label: 'Edit Category', disabled: !canManageChannels, onClick: () => openModal('edit-channel', { guildId: guild.id, channelId: cat.id }) },
      { separator: true, label: '' },
      {
        label: 'Delete Category',
        danger: true,
        disabled: !canManageChannels,
        onClick: async () => {
          try {
            await del(`/api/channels/${cat.id}`);
            toast('Category deleted. Channels were moved out of it.', 'success');
          } catch (err) {
            toast(errMessage(err), 'error');
          }
        },
      },
    ]);
  };

  const openVoiceMenu = (e: React.MouseEvent, userId: string) => {
    const m = membersByVoice[userId];
    const name = m?.nick || m?.user.globalName || m?.user.username || 'Member';
    const isSelf = userId === user.id;
    const items: MenuItem[] = [
      { label: isSelf ? 'Disconnect' : 'Disconnect', onClick: () => (isSelf ? voice.leave() : void fetch(`/api/voice/guilds/${guild.id}/members/${userId}/disconnect`, { method: 'POST', credentials: 'include' })) },
    ];
    if (hasPermission(perms, Permissions.MUTE_MEMBERS) && !isSelf) {
      items.push({ label: 'Server Mute', onClick: () => void fetch(`/api/voice/guilds/${guild.id}/members/${userId}/mute`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include', body: JSON.stringify({ mute: true }) }) });
      items.push({ label: 'Server Deafen', onClick: () => void fetch(`/api/voice/guilds/${guild.id}/members/${userId}/deafen`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include', body: JSON.stringify({ deafen: true }) }) });
    }
    void name;
    menu.open(e, items);
  };

  const clickChannel = (ch: Channel) => {
    if (THREAD_TYPES.includes(ch.type)) {
      if (ch.parentId) {
        useStore.setState({ activeGuildId: guild.id, activeChannelId: ch.parentId, threadChannelId: ch.id, view: 'guild', mobileNavOpen: false });
      }
      return;
    }
    if (ch.type === CHANNEL_TYPES.VOICE || ch.type === CHANNEL_TYPES.STAGE) {
      useStore.getState().setMobileNavOpen(false);
      selectChannel(ch.id, { guildId: guild.id });
      if (selfVoice.channelId === ch.id) voice.leave();
      else void voice.join(ch.id);
      return;
    }
    if (ch.type === CHANNEL_TYPES.CATEGORY) return;
    selectChannel(ch.id, { guildId: guild.id });
  };

  const renderChannel = (ch: Channel, isThread = false) => {
    const active = activeChannelId === ch.id || (isThread && useStore.getState().threadChannelId === ch.id);
    const unread = isChannelUnread(ch, readStates) && !active;
    const mentions = readStates[ch.id]?.mentionCount || 0;
    const isVoice = ch.type === CHANNEL_TYPES.VOICE || ch.type === CHANNEL_TYPES.STAGE;
    const connected = selfVoice.channelId === ch.id;
    const users = isVoice ? voiceStates[ch.id] || [] : [];
    return (
      <React.Fragment key={ch.id}>
        <button
          onClick={() => clickChannel(ch)}
          onContextMenu={(e) => openChannelMenu(e, ch)}
          className={clsx(
            'group mb-0.5 flex w-full items-center gap-1.5 rounded px-2 py-[6px] text-left text-[15px] leading-5 transition-colors',
            active ? 'bg-dc-channelActive text-dc-header' : 'text-dc-textMuted hover:bg-dc-channelHover hover:text-dc-text',
            unread && 'font-semibold text-dc-header',
            isThread && 'ml-3 !w-[calc(100%-0.75rem)] text-[14px]',
            connected && 'text-dc-header',
          )}
        >
          <ChannelIcon type={ch.type} locked={ch.locked} className={clsx('h-[18px] w-[18px]', active || unread ? 'text-dc-header' : '')} />
          <span className="min-w-0 flex-1 truncate">{ch.name}</span>
          {ch.locked && (
            <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" className="shrink-0 text-dc-textMuted">
              <path d="M12 2a5 5 0 0 0-5 5v3H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8a2 2 0 0 0-2-2h-1V7a5 5 0 0 0-5-5Zm-3 8V7a3 3 0 1 1 6 0v3H9Z" />
            </svg>
          )}
          {isVoice && connected && selfVoice.selfMute && <span className="text-[11px] text-dc-textMuted">muted</span>}
          {mentions > 0 && (
            <span className="flex h-4 min-w-[16px] shrink-0 items-center justify-center rounded-full bg-dc-danger px-1 text-[11px] font-bold leading-none text-white">{mentions > 99 ? '99+' : mentions}</span>
          )}
          {!isThread && (
            <span className="hidden shrink-0 items-center gap-0.5 group-hover:flex">
              {hasPermission(perms, Permissions.MANAGE_CHANNELS) && ch.type !== CHANNEL_TYPES.CATEGORY && (
                <span
                  role="button"
                  title="Edit Channel"
                  className="flex h-4 w-4 items-center justify-center rounded text-dc-textMuted hover:text-dc-header"
                  onClick={(e) => {
                    e.stopPropagation();
                    openModal('edit-channel', { guildId: guild.id, channelId: ch.id });
                  }}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25ZM20.71 7.04a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83Z" />
                  </svg>
                </span>
              )}
              {hasPermission(perms, Permissions.CREATE_INSTANT_INVITE) && (
                <span
                  role="button"
                  title="Create Invite"
                  className="flex h-4 w-4 items-center justify-center rounded text-dc-textMuted hover:text-dc-header"
                  onClick={(e) => {
                    e.stopPropagation();
                    openModal('invite', { guildId: guild.id, channelId: ch.id });
                  }}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M10 13a5 5 0 0 0 7.07 0l3-3A5 5 0 0 0 13 3l-1.5 1.5 1.41 1.41L14.5 4.43a3 3 0 0 1 4.24 4.24l-3 3a3 3 0 0 1-4.24 0L10 13Zm4 3a1 1 0 0 1-1.41 0l-1.42 1.42a3 3 0 0 1-4.24-4.24l3-3 1.41-1.42-1.41-1.41L7 8.93a5 5 0 0 0 7.07 7.07L12 14Z" />
                  </svg>
                </span>
              )}
            </span>
          )}
        </button>
        {users.length > 0 && (
          <div className="mb-1 ml-7 space-y-0.5">
            {users.map((st) => {
              const m = membersByVoice[st.userId];
              const u = m?.user || (st.userId === user.id ? user : null);
              const speaking = (globalThis as any).__dcSpeaking?.[st.userId] || (globalThis as any).__dcSpeaking?.[`${ch.id}:${st.userId}`];
              if (!u) return null;
              return (
                <div key={st.userId} onClick={(e) => openVoiceMenu(e, st.userId)} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 hover:bg-dc-channelHover">
                  <div className={clsx('relative rounded-full', speaking && 'ring-2 ring-[#23a55a]')}>
                    <Avatar user={u} size={24} showStatus={false} />
                  </div>
                  <span className="min-w-0 truncate text-[13px] font-medium text-dc-textMuted">
                    {m?.nick || u.globalName || u.username}
                    {st.userId === user.id ? ' (you)' : ''}
                  </span>
                  {(st.selfMute || st.serverMute) && (
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" className="shrink-0 text-dc-textMuted">
                      <path d="M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3Zm6-3a1 1 0 1 0-2 0 4 4 0 0 1-8 0 1 1 0 1 0-2 0 6 6 0 0 0 5 5.92V19H8.5a1 1 0 1 0 0 2h7a1 1 0 1 0 0-2H13v-2.08A6 6 0 0 0 18 11Z" />
                      <path d="M4 4l16 16" stroke="#2b2d31" strokeWidth="3" strokeLinecap="round" />
                    </svg>
                  )}
                  {st.selfDeaf || st.serverDeaf ? (
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" className="shrink-0 text-dc-textMuted">
                      <path d="M12 4a8 8 0 0 0-8 8v5a3 3 0 0 0 3 3h2v-8H5a7 7 0 1 1 14 0h-4v8h2a3 3 0 0 0 3-3v-5a8 8 0 0 0-8-8Z" />
                      <path d="M4 4l16 16" stroke="#2b2d31" strokeWidth="3" strokeLinecap="round" />
                    </svg>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
        {!isVoice && (ch.threads || []).filter((t) => t.lastMessageId || t.ownerId).slice(0, 5).map((t) => renderChannel(t, true))}
      </React.Fragment>
    );
  };

  const renderGroup = (cat: Channel | null, channels: Channel[]) => {
    const key = cat?.id || '__none';
    const isCollapsed = collapsed[key];
    return (
      <div key={key} className="mt-4 first:mt-1">
        {cat ? (
          <div className="group mb-1 flex items-center justify-between px-2 pr-1">
            <button onClick={() => setCollapsed((c) => ({ ...c, [key]: !c[key] }))} onContextMenu={(e) => openCategoryMenu(e, cat)} className="flex flex-1 items-center gap-0.5 truncate text-[11px] font-bold uppercase tracking-[0.02em] text-dc-textMuted hover:text-dc-text">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" className={clsx('transition-transform', isCollapsed && '-rotate-90')}>
                <path d="M5 8l7 8 7-8H5Z" />
              </svg>
              <span className="truncate">{cat.name}</span>
            </button>
            <span className="flex items-center gap-1">
              {hasPermission(perms, Permissions.MANAGE_CHANNELS) && (
                <>
                  <button title="Create Channel" onClick={(e) => { menu.open(e, [{ label: 'Text Channel', onClick: () => openModal('create-channel', { guildId: guild.id, type: CHANNEL_TYPES.TEXT, parentId: cat.id }) }, { label: 'Voice Channel', onClick: () => openModal('create-channel', { guildId: guild.id, type: CHANNEL_TYPES.VOICE, parentId: cat.id }) }, { label: 'Stage Channel', onClick: () => openModal('create-channel', { guildId: guild.id, type: CHANNEL_TYPES.STAGE, parentId: cat.id }) }, { label: 'Forum Channel', onClick: () => openModal('create-channel', { guildId: guild.id, type: CHANNEL_TYPES.FORUM, parentId: cat.id }) }, { label: 'Announcement Channel', onClick: () => openModal('create-channel', { guildId: guild.id, type: CHANNEL_TYPES.ANNOUNCEMENT, parentId: cat.id }) }]); }} className="flex h-4 w-4 items-center justify-center rounded text-dc-textMuted hover:text-dc-header">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
                  </button>
                  <button title="Category Settings" onClick={(e) => openCategoryMenu(e, cat)} className="flex h-4 w-4 items-center justify-center rounded text-dc-textMuted hover:text-dc-header">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm8.94 3-1.7-.3a7.1 7.1 0 0 0-.64-1.54l1-1.4-1.8-1.8-1.4 1a7.1 7.1 0 0 0-1.54-.64l-.3-1.7h-2.54l-.3 1.7a7.1 7.1 0 0 0-1.54.64l-1.4-1-1.8 1.8 1 1.4a7.1 7.1 0 0 0-.64 1.54l-1.7.3v2.54l1.7.3c.14.55.36 1.07.64 1.54l-1 1.4 1.8 1.8 1.4-1c.47.28.99.5 1.54.64l.3 1.7h2.54l.3-1.7c.55-.14 1.07-.36 1.54-.64l1.4 1 1.8-1.8-1-1.4c.28-.47.5-.99.64-1.54l1.7-.3v-2.54Z" /></svg>
                  </button>
                </>
              )}
            </span>
          </div>
        ) : null}
        {!isCollapsed && channels.map((ch) => renderChannel(ch))}
      </div>
    );
  };

  // Unread marker "New" divider helpers happen inside messages, not here.

  return (
    <div className="flex h-full w-60 shrink-0 flex-col bg-dc-channel">
      <button onClick={openHeaderMenu} className="flex h-12 shrink-0 items-center justify-between gap-1 border-b border-black/20 px-4 text-[15px] font-semibold text-dc-header shadow-[0_1px_0_rgba(0,0,0,0.2)] transition-colors hover:bg-dc-channelHover">
        <span className="truncate">{guild.name}</span>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" className="shrink-0 text-dc-textMuted">
          <path d="M5 8l7 8 7-8H5Z" />
        </svg>
      </button>
      <div className="dc-scroll-thin dc-scroll min-h-0 flex-1 overflow-y-auto px-2 pb-4 pt-2">
        {loose.length > 0 && renderGroup(null, loose)}
        {categories.map((cat) => renderGroup(cat, guild.channels.filter((c) => c.parentId === cat.id && c.type !== CHANNEL_TYPES.CATEGORY).sort((a, b) => a.position - b.position)))}
        <button onClick={() => setNewActivity((v) => !v)} className="sr-only" aria-hidden>
          x
        </button>
      </div>
      <UserPanel ringColor="#2b2d31" />
      {menu.element}
    </div>
  );
}

export { STATUS_COLORS };
