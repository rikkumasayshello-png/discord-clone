import React from 'react';
import clsx from 'clsx';
import { CHANNEL_TYPES, Permissions, hasPermission, type Guild } from '@discord-clone/shared';
import { useStore, isChannelUnread } from '../store/useStore';
import { useMenu } from './ContextMenu';
import { del, errMessage } from '../lib/api';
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
    const items: any[] = [
      { label: 'Invite People', onClick: () => openModal('invite', { guildId: g.id }) },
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
      ...(isOwner ? [{ label: 'Delete Server', danger: true, onClick: () => openModal('delete-server', { guildId: g.id }) }] : []),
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
        <DiscordLogo size={28} />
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
      {menu.element}
    </nav>
  );
}

export function DiscordLogo({ size = 28, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 127.14 96.36" fill="currentColor" className={className} aria-hidden="true">
      <path d="M107.7 8.07A105.15 105.15 0 0 0 81.47 0a72.06 72.06 0 0 0-3.36 6.83 97.68 97.68 0 0 0-29.11 0A72.37 72.37 0 0 0 45.64 0a105.89 105.89 0 0 0-26.25 8.09C2.79 32.65-1.71 56.6.54 80.21a105.73 105.73 0 0 0 32.17 16.15 77.7 77.7 0 0 0 6.89-11.11 68.42 68.42 0 0 1-10.85-5.18c.91-.66 1.8-1.34 2.66-2a75.57 75.57 0 0 0 64.32 0c.87.71 1.76 1.39 2.66 2a68.68 68.68 0 0 1-10.87 5.19 77 77 0 0 0 6.89 11.1 105.25 105.25 0 0 0 32.19-16.14c2.64-27.38-4.51-51.11-18.9-72.15ZM42.45 65.69C36.18 65.69 31 60 31 53s5-12.74 11.43-12.74S54 46 53.89 53s-5.05 12.69-11.44 12.69Zm42.24 0C78.41 65.69 73.25 60 73.25 53s5-12.74 11.44-12.74S96.23 46 96.12 53s-5.04 12.69-11.43 12.69Z" />
    </svg>
  );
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
