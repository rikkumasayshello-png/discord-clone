import React from 'react';
import clsx from 'clsx';
import { CHANNEL_TYPES, Permissions, hasPermission, type Guild } from '@nova/shared';
import { useStore, isChannelUnread } from '../store/useStore';
import { useMenu } from './ContextMenu';
import { del, errMessage } from '../lib/api';
import { socket } from '../lib/socket';
import { ConfirmModal } from './common';

function guildUnread(g: Guild, readStates: ReturnType<typeof useStore.getState>['readStates']) {
  let unread = false;
  let mentions = 0;
  for (const c of g.channels) {
    if (c.type === CHANNEL_TYPES.CATEGORY) continue;
    if (isChannelUnread(c, readStates)) unread = true;
    mentions += readStates[c.id]?.mentionCount || 0;
    for (const t of c.threads || []) {
      if (isChannelUnread(t, readStates)) unread = true;
      mentions += readStates[t.id]?.mentionCount || 0;
    }
  }
  return { unread, mentions };
}

export function ServerRail() {
  const guilds = useStore((s) => s.guilds);
  const guildOrder = useStore((s) => s.guildOrder);
  const activeGuildId = useStore((s) => s.activeGuildId);
  const view = useStore((s) => s.view);
  const readStates = useStore((s) => s.readStates);
  const selectGuild = useStore((s) => s.selectGuild);
  const openFriends = useStore((s) => s.openFriends);
  const openModal = useStore((s) => s.openModal);
  const user = useStore((s) => s.user)!;
  const menu = useMenu();

  const openGuildMenu = (e: React.MouseEvent, g: Guild) => {
    const perms = BigInt(g.permissions || '0');
    const isOwner = g.ownerId === user.id || g.owner;
    const isPlatformOwner = Boolean(user.platformOwner);
    const items: any[] = [
      { label: 'Mark as Read', onClick: () => void markGuildRead(g.id) },
      { label: 'Invite People', onClick: () => openModal('invite', { guildId: g.id }) },
      { label: 'Mute Server', onClick: () => openModal('notification-settings', { guildId: g.id }) },
      { label: 'Notification Settings', onClick: () => openModal('notification-settings', { guildId: g.id }) },
      { label: 'Privacy Settings', onClick: () => openModal('server-settings', { guildId: g.id, tab: 'overview' }) },
      { label: 'Change Nickname', onClick: () => openModal('edit-server-profile', { guildId: g.id }) },
      { separator: true, label: '' },
      { label: 'Server Settings', disabled: !hasPermission(perms, Permissions.MANAGE_GUILD), onClick: () => openModal('server-settings', { guildId: g.id }) },
      { label: 'Create Channel', disabled: !hasPermission(perms, Permissions.MANAGE_CHANNELS), onClick: () => openModal('create-channel', { guildId: g.id, type: CHANNEL_TYPES.TEXT }) },
      { label: 'Create Category', disabled: !hasPermission(perms, Permissions.MANAGE_CHANNELS), onClick: () => openModal('create-channel', { guildId: g.id, type: CHANNEL_TYPES.CATEGORY }) },
      { separator: true, label: '' },
      { label: 'Copy Server ID', onClick: () => void navigator.clipboard?.writeText(g.id) },
      { separator: true, label: '' },
      {
        label: 'Leave Server',
        danger: true,
        onClick: () => openModal('confirm-leave', { guildId: g.id }),
      },
      ...(isOwner && !isPlatformOwner ? [{ label: 'Transfer Ownership', onClick: () => openModal('server-settings', { guildId: g.id, tab: 'owner' }) }] : []),
      ...(isOwner || isPlatformOwner ? [{ label: 'Delete Server', danger: true, onClick: () => openModal('delete-server', { guildId: g.id }) }] : []),
      ...(isPlatformOwner
        ? [
            { separator: true, label: '' },
            {
              label: 'Owner Actions',
              submenu: [
                { label: 'Open Owner Console', onClick: () => openModal('owner-console', { section: 'guilds', guildId: g.id }) },
                { label: 'View as Owner', onClick: () => openModal('owner-console', { section: 'guilds', guildId: g.id, viewGuild: true }) },
                { label: 'Owner Settings Tab', onClick: () => openModal('server-settings', { guildId: g.id, tab: 'overview' }) },
                { label: 'Copy Server ID', onClick: () => void navigator.clipboard?.writeText(g.id) },
              ],
            },
          ]
        : []),
    ];
    menu.open(e, items);
  };

  return (
    <nav className="flex h-full w-[72px] shrink-0 flex-col items-center gap-2 overflow-y-auto bg-dc-rail py-3 dc-no-scrollbar" aria-label="Servers">
      <button
        onClick={() => openFriends()}
        title="Direct Messages"
        className={clsx(
          'group relative flex h-12 w-12 items-center justify-center rounded-[24px] bg-dc-chat text-dc-text transition-all duration-150 hover:rounded-[16px] hover:bg-dc-blurple hover:text-white',
          view !== 'guild' && '!rounded-[16px] !bg-dc-blurple text-white',
        )}
      >
        {view !== 'guild' && <span className="absolute -left-[15px] top-1/2 h-10 w-1 -translate-y-1/2 rounded-r-full bg-white" />}
        <NovaLogo size={28} />
      </button>
      <div className="h-0.5 w-8 rounded bg-[#35363c]" />
      {guildOrder.map((id) => {
        const g = guilds[id];
        if (!g) return null;
        const { unread, mentions } = guildUnread(g, readStates);
        const active = activeGuildId === id && view === 'guild';
        return (
          <div key={id} className="group relative flex h-12 w-full items-center justify-center">
            <span className={clsx('absolute left-0 w-1 rounded-r-full bg-white transition-all duration-150', active ? 'h-10' : unread ? 'h-2 group-hover:h-5' : 'h-0 group-hover:h-5')} />
            <button
              onClick={() => selectGuild(id)}
              onContextMenu={(e) => openGuildMenu(e, g)}
              title={g.name}
              className={clsx(
                'relative flex h-12 w-12 items-center justify-center overflow-hidden bg-dc-chat text-[15px] font-semibold text-dc-header transition-all duration-150 hover:rounded-[16px] hover:bg-dc-blurple hover:text-white',
                active ? 'rounded-[16px] !bg-dc-blurple text-white' : 'rounded-[24px]',
              )}
            >
              {g.icon ? <img src={g.icon} alt={g.name} className="h-full w-full object-cover" draggable={false} /> : <span>{g.name.split(/\s+/).map((w) => w[0]).join('').slice(0, 3).toUpperCase() || 'S'}</span>}
            </button>
            {mentions > 0 && (
              <span className="pointer-events-none absolute -bottom-0.5 -right-0.5 flex h-5 min-w-[20px] items-center justify-center rounded-full border-[3px] border-dc-rail bg-dc-danger px-1 text-[11px] font-bold leading-none text-white">
                {mentions > 99 ? '99+' : mentions}
              </span>
            )}
          </div>
        );
      })}
      <button
        onClick={() => openModal('create-server')}
        title="Add a Server"
        className="flex h-12 w-12 items-center justify-center rounded-[24px] bg-dc-chat text-dc-success transition-all duration-150 hover:rounded-[16px] hover:bg-dc-success hover:text-white"
      >
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
          <path d="M12 5v14M5 12h14" />
        </svg>
      </button>
      <button
        onClick={() => openModal('discover')}
        title="Explore Public Servers"
        className="flex h-12 w-12 items-center justify-center rounded-[24px] bg-dc-chat text-dc-success transition-all duration-150 hover:rounded-[16px] hover:bg-dc-success hover:text-white"
      >
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="9" />
          <polygon points="15.5 8.5 13.5 13.5 8.5 15.5 10.5 10.5 15.5 8.5" fill="currentColor" stroke="none" />
        </svg>
      </button>
      {user.platformOwner && (
        <button
          onClick={() => openModal('owner-console')}
          title="Owner Console"
          aria-label="Owner Console"
          className="flex h-12 w-12 items-center justify-center rounded-[24px] bg-dc-chat text-dc-idle transition-all duration-150 hover:rounded-[16px] hover:bg-dc-idle hover:text-[#1e1f22]"
        >
          <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M3 18h18v2H3v-2Zm0-9 4.5 3.5L12 6l4.5 6.5L21 9l-1.5 7h-15L3 9Z" />
            <circle cx="3" cy="8" r="1.6" /><circle cx="12" cy="5" r="1.6" /><circle cx="21" cy="8" r="1.6" />
          </svg>
        </button>
      )}
      {menu.element}
    </nav>
  );
}

/** Original Nova mark: a blurple rounded square with a white speech-bubble glyph. */
export function NovaLogo({ size = 28, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" className={className} aria-hidden="true">
      <rect width="48" height="48" rx="12" fill="#5865f2" />
      <path
        d="M24 10.5c-8.1 0-14.5 5.2-14.5 11.6 0 3.7 2.1 7 5.5 9.2l-1.7 6.2 6.9-4.2c1.2.2 2.5.4 3.8.4 8.1 0 14.5-5.2 14.5-11.6S32.1 10.5 24 10.5Z"
        fill="#ffffff"
      />
      <circle cx="17.6" cy="22.2" r="2.1" fill="#5865f2" />
      <circle cx="24" cy="22.2" r="2.1" fill="#5865f2" />
      <circle cx="30.4" cy="22.2" r="2.1" fill="#5865f2" />
    </svg>
  );
}

function markGuildRead(guildId: string) {
  const s = useStore.getState();
  const g = s.guilds[guildId];
  if (!g || !socket.connected) return;
  const mark = (channelId: string, messageId: string | null) => {
    if (!messageId) return;
    socket.emit('read:ack', { channelId, messageId });
    s.setReadState(channelId, { lastMessageId: messageId, mentionCount: 0 });
  };
  for (const c of g.channels) {
    if (c.type === CHANNEL_TYPES.CATEGORY) continue;
    mark(c.id, c.lastMessageId);
    for (const t of c.threads || []) mark(t.id, t.lastMessageId);
  }
}

export function LeaveGuildConfirm({ guildId, onClose }: { guildId: string; onClose: () => void }) {
  const toast = useStore((s) => s.toast);
  const removeGuild = useStore((s) => s.removeGuild);
  const [busy, setBusy] = React.useState(false);
  const g = useStore((s) => s.guilds[guildId]);
  if (!g) return null;
  const isOwner = useStore.getState().user?.id === g.ownerId;
  return (
    <ConfirmModal
      title={`Leave '${g.name}'`}
      confirmLabel={isOwner ? 'Transfer Ownership & Leave' : 'Leave Server'}
      danger
      loading={busy}
      onClose={onClose}
      onConfirm={async () => {
        setBusy(true);
        try {
          await del(`/api/guilds/${guildId}/leave`);
          removeGuild(guildId);
          onClose();
        } catch (e) {
          toast(errMessage(e), 'error');
        } finally {
          setBusy(false);
        }
      }}
    >
      {isOwner
        ? 'You are the server owner. Ownership will be transferred to the next member with the highest role.'
        : `Are you sure you want to leave ${g.name}? You won't be able to rejoin unless you are invited again.`}
    </ConfirmModal>
  );
}
