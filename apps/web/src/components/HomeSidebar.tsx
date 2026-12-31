import React from 'react';
import clsx from 'clsx';
import { CHANNEL_TYPES } from '@discord-clone/shared';
import { useStore, channelDisplayName, isChannelUnread } from '../store/useStore';
import { UserPanel } from './UserPanel';
import { Avatar } from './common';
import { useMenu } from './ContextMenu';
import { del, errMessage } from '../lib/api';

export function HomeSidebar() {
  const user = useStore((s) => s.user)!;
  const dms = useStore((s) => s.dms);
  const dmOrder = useStore((s) => s.dmOrder);
  const view = useStore((s) => s.view);
  const activeChannelId = useStore((s) => s.activeChannelId);
  const relationships = useStore((s) => s.relationships);
  const presence = useStore((s) => s.presence);
  const readStates = useStore((s) => s.readStates);
  const friendsTab = useStore((s) => s.friendsTab);
  const selectChannel = useStore((s) => s.selectChannel);
  const openFriends = useStore((s) => s.openFriends);
  const openModal = useStore((s) => s.openModal);
  const removeDM = useStore((s) => s.removeDM);
  const toast = useStore((s) => s.toast);
  const menu = useMenu();

  const pendingCount = relationships.filter((r) => r.type === 3).length;
  const onlineFriends = relationships.filter((r) => r.type === 1 && (presence[r.id]?.status || 'offline') !== 'offline').length;

  const dmList = dmOrder.map((id) => dms[id]).filter(Boolean);

  return (
    <div className="flex h-full w-60 shrink-0 flex-col bg-dc-channel">
      <div className="flex h-12 shrink-0 items-center px-2.5 shadow-[0_1px_0_rgba(0,0,0,0.2)]">
        <button onClick={() => openModal('quick-switcher')} className="w-full rounded bg-dc-inputBg px-2 py-[6px] text-left text-[13px] text-dc-textMuted transition-colors hover:text-dc-text">
          Find or start a conversation
        </button>
      </div>
      <div className="dc-scroll-thin dc-scroll min-h-0 flex-1 overflow-y-auto px-2 py-2">
        <button
          onClick={() => openFriends('online')}
          className={clsx('mb-0.5 flex w-full items-center gap-4 rounded px-2 py-[6px] text-left text-[15px] font-medium transition-colors', view === 'friends' && friendsTab === 'online' ? 'bg-dc-channelActive text-dc-header' : 'text-dc-textMuted hover:bg-dc-channelHover hover:text-dc-text')}
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M14 8a4 4 0 1 0-4-4 4 4 0 0 0 4 4Zm-8 2a3 3 0 1 0-3-3 3 3 0 0 0 3 3Zm16 0a3 3 0 1 0-3-3 3 3 0 0 0 3 3ZM8 12a3 3 0 1 0 0 6 3 3 0 0 0 0-6Zm8 0a3 3 0 1 0 0 6 3 3 0 0 0 0-6Zm-8 3.5c-2.33 0-7 1.17-7 3.5V21h6v-2c0-.9.4-1.72 1.05-2.3-.02-.07-.05-.13-.05-.2Zm8 0c-.5 0-1.1.06-1.73.18.7.62 1.13 1.42 1.13 2.32v2h6v-2c0-2.33-4.67-3.5-7.4-3.5Z" /></svg>
          <span className="flex-1">Friends</span>
          {pendingCount > 0 && <span className="flex h-4 min-w-[16px] items-center justify-center rounded-full bg-dc-danger px-1 text-[11px] font-bold text-white">{pendingCount}</span>}
        </button>
        <button
          onClick={() => openModal('nitro')}
          className="mb-0.5 flex w-full items-center gap-4 rounded px-2 py-[6px] text-left text-[15px] font-medium text-dc-textMuted transition-colors hover:bg-dc-channelHover hover:text-dc-text"
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2 3 6v6c0 5 3.8 9.3 9 10 5.2-.7 9-5 9-10V6l-9-4Zm0 5 5.5 2.5-2 1-3.5-1.6L8.5 10.5l-2-1L12 7Zm0 10c-2.2 0-4.1-1.3-5-3.2h10c-.9 1.9-2.8 3.2-5 3.2Z" /></svg>
          <span className="flex-1">Nitro</span>
        </button>
        <button
          onClick={() => openModal('shop')}
          className="mb-0.5 flex w-full items-center gap-4 rounded px-2 py-[6px] text-left text-[15px] font-medium text-dc-textMuted transition-colors hover:bg-dc-channelHover hover:text-dc-text"
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M7 4h10l3 5-8 11L4 9l3-5Zm1.2 2L6.3 9h3.2L10.7 6H8.2Zm4.5 0-1.2 3h3l-1.2-3h-.6Zm3.9 3-.9-3h-2.5l1.2 3h2.2ZM8.6 11l2.4 6.3L13.4 11h-4.8Z" /></svg>
          <span className="flex-1">Shop</span>
        </button>

        <div className="mb-1 mt-4 flex items-center justify-between px-2">
          <span className="text-[11px] font-bold uppercase tracking-wide text-dc-textMuted">Direct Messages</span>
          <button
            title="Create DM"
            onClick={(e) =>
              menu.open(e, [
                { label: 'Create Group DM', onClick: () => openModal('create-group-dm') },
                { label: 'Add Friend', onClick: () => openFriends('add') },
              ])
            }
            className="flex h-4 w-4 items-center justify-center rounded text-dc-textMuted hover:text-dc-header"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
          </button>
        </div>

        {dmList.length === 0 && <div className="px-2 py-2 text-[13px] text-dc-textMuted">No direct messages yet. Start a conversation from Friends.</div>}

        {dmList.map((dm) => {
          const name = channelDisplayName(dm, user.id);
          const other = dm.type === CHANNEL_TYPES.DM ? dm.recipients?.find((u) => u.id !== user.id) : null;
          const status = other ? presence[other.id]?.status || 'offline' : dm.ownerId === user.id ? 'online' : 'offline';
          const active = activeChannelId === dm.id;
          const unread = isChannelUnread(dm, readStates);
          const mentions = readStates[dm.id]?.mentionCount || 0;
          const group = dm.type === CHANNEL_TYPES.GROUP_DM;
          return (
            <div key={dm.id} className="group relative">
              <button
                onClick={() => selectChannel(dm.id)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  menu.open(e, [
                    { label: 'Close DM', danger: true, onClick: async () => { try { await del(`/api/channels/${dm.id}/recipients/${user.id}`); removeDM(dm.id); } catch (err) { toast(errMessage(err), 'error'); } } },
                    { label: 'Copy Channel ID', onClick: () => void navigator.clipboard?.writeText(dm.id) },
                  ]);
                }}
                className={clsx('mb-0.5 flex w-full items-center gap-3 rounded px-2 py-[6px] text-left transition-colors', active ? 'bg-dc-channelActive text-dc-header' : 'text-dc-textMuted hover:bg-dc-channelHover hover:text-dc-text')}
              >
                {group ? (
                  <Avatar name={name} user={{ id: dm.id, username: name }} size={32} showStatus={false} ringColor="#2b2d31" />
                ) : (
                  <Avatar user={other || { id: dm.id, username: name }} size={32} status={status} ringColor="#2b2d31" />
                )}
                <span className="min-w-0 flex-1 truncate">
                  <span className={clsx('block truncate text-[15px] leading-5', (active || unread) && 'font-semibold text-dc-header')}>{name}</span>
                  {group && <span className="block truncate text-[12px] text-dc-textMuted">{(dm.recipients?.length || 0) + 1} members</span>}
                  {other?.globalName && <span className="hidden" />}
                </span>
                {mentions > 0 && <span className="flex h-4 min-w-[16px] items-center justify-center rounded-full bg-dc-danger px-1 text-[11px] font-bold leading-none text-white">{mentions > 99 ? '99+' : mentions}</span>}
                {unread && mentions === 0 && <span className="h-2 w-2 shrink-0 rounded-full bg-white" />}
              </button>
              <button
                title="Close DM"
                onClick={async (e) => {
                  e.stopPropagation();
                  try {
                    await del(`/api/channels/${dm.id}/recipients/${user.id}`);
                    removeDM(dm.id);
                  } catch (err) {
                    toast(errMessage(err), 'error');
                  }
                }}
                className="absolute right-2 top-1/2 hidden h-5 w-5 -translate-y-1/2 items-center justify-center rounded text-dc-textMuted hover:text-dc-header group-hover:flex"
              >
                ✕
              </button>
            </div>
          );
        })}
        {onlineFriends === 0 && pendingCount === 0 && null}
      </div>
      <UserPanel ringColor="#2b2d31" />
      {menu.element}
    </div>
  );
}
