import React, { useMemo } from 'react';
import clsx from 'clsx';
import { Permissions, TIMEOUT_MAX_MS, hasPermission, type Guild, type GuildMember } from '@nova/shared';
import { useStore } from '../store/useStore';
import { Avatar } from './common';
import { OwnerCrown } from '../modals/ProfileModal';
import { useMenu, type MenuItem } from './ContextMenu';
import { api, errMessage, post, put, del } from '../lib/api';

function memberName(m: GuildMember) {
  return m.nick || m.user.globalName || m.user.username;
}

function topRole(guild: Guild, m: GuildMember) {
  return guild.roles.filter((r) => m.roles.includes(r.id) && r.color).sort((a, b) => b.position - a.position)[0] || null;
}

export function MemberList({ guildId, channelId }: { guildId: string; channelId?: string | null }) {
  const guild = useStore((s) => s.guilds[guildId]);
  const presence = useStore((s) => s.presence);
  const me = useStore((s) => s.user)!;
  const openModal = useStore((s) => s.openModal);
  const toast = useStore((s) => s.toast);
  const menu = useMenu();

  const perms = useMemo(() => {
    const ch = guild?.channels.find((c) => c.id === channelId);
    return BigInt(ch?.permissions || guild?.permissions || '0');
  }, [guild, channelId]);

  if (!guild) return null;
  const roles = [...guild.roles].sort((a, b) => b.position - a.position);
  const members = guild.members || [];

  const groups: { label: string; members: GuildMember[]; offline?: boolean }[] = [];
  const online: GuildMember[] = [];
  const offline: GuildMember[] = [];
  for (const m of members) {
    const st = presence[m.user.id]?.status || m.presence?.status || 'offline';
    if (st === 'offline') offline.push(m);
    else online.push(m);
  }
  // Group online members by hoisted role
  const hoisted = roles.filter((r) => r.hoist);
  const used = new Set<string>();
  for (const role of hoisted) {
    const list = online.filter((m) => m.roles.includes(role.id) && !used.has(m.user.id));
    for (const m of list) used.add(m.user.id);
    if (list.length) groups.push({ label: role.name, members: list });
  }
  const rest = online.filter((m) => !used.has(m.user.id));
  if (rest.length) groups.push({ label: hoisted.length ? 'Online' : 'Members', members: rest });
  const offlineList = offline;

  const openDM = async (userId: string) => {
    try {
      const res = await post<{ channel: any }>('/api/users/@me/channels', { recipientId: userId });
      if (res?.channel) {
        useStore.getState().addOrUpdateDM(res.channel);
        useStore.getState().selectChannel(res.channel.id);
      }
    } catch (e) {
      toast(errMessage(e), 'error');
    }
  };

  const memberMenu = (e: React.MouseEvent, m: GuildMember) => {
    if (m.user.id === me.id) {
      menu.open(e, [{ label: 'Profile', onClick: () => openModal('profile', { userId: m.user.id, guildId }) }, { label: 'Edit Server Profile', onClick: () => openModal('edit-server-profile', { guildId }) }]);
      return;
    }
    const isAdmin = hasPermission(perms, Permissions.ADMINISTRATOR);
    const items: MenuItem[] = [
      { label: 'Profile', onClick: () => openModal('profile', { userId: m.user.id, guildId }) },
      { label: 'Message', onClick: () => void openDM(m.user.id) },
      { label: 'Add Friend', onClick: async () => { try { await post('/api/users/@me/relationships', { username: m.user.username }); toast(`Friend request sent to @${m.user.username}.`, 'success'); } catch (err) { toast(errMessage(err), 'error'); } } },
    ];
    if (hasPermission(perms, Permissions.MANAGE_ROLES)) {
      const manageable = roles.filter((r) => r.id !== guild.id && r.position < (isAdmin ? Infinity : Math.max(0, ...roles.filter((x) => m.roles.includes(x.id)).map(() => 0)) + 9999));
      items.push({ separator: true, label: '' });
      items.push({
        label: 'Roles',
        submenu: manageable.map((r) => ({
          label: r.name,
          checked: m.roles.includes(r.id),
          onClick: async () => {
            const next = m.roles.includes(r.id) ? m.roles.filter((id) => id !== r.id) : [...m.roles.filter((id) => id !== guild.id), r.id];
            try {
              await api(`/api/guilds/${guildId}/members/${m.user.id}`, { method: 'PATCH', body: { roles: next } });
            } catch (err) {
              toast(errMessage(err), 'error');
            }
          },
        })),
      });
    }
    if (hasPermission(perms, Permissions.MUTE_MEMBERS) || hasPermission(perms, Permissions.DEAFEN_MEMBERS)) {
      items.push({
        label: 'Server Mute',
        onClick: async () => { try { await api(`/api/voice/guilds/${guildId}/members/${m.user.id}/mute`, { method: 'POST', body: { mute: !m.mute } }); } catch (err) { toast(errMessage(err), 'error'); } },
      });
      items.push({
        label: 'Server Deafen',
        onClick: async () => { try { await api(`/api/voice/guilds/${guildId}/members/${m.user.id}/deafen`, { method: 'POST', body: { deafen: !m.deaf } }); } catch (err) { toast(errMessage(err), 'error'); } },
      });
    }
    if (hasPermission(perms, Permissions.MODERATE_MEMBERS)) {
      if (m.communicationDisabledUntil && new Date(m.communicationDisabledUntil).getTime() > Date.now()) {
        items.push({
          label: 'Remove Timeout',
          onClick: async () => { try { await api(`/api/guilds/${guildId}/members/${m.user.id}`, { method: 'PATCH', body: { communicationDisabledUntil: null } }); toast('Timeout removed.', 'success'); } catch (err) { toast(errMessage(err), 'error'); } },
        });
      } else {
        items.push({
          label: 'Timeout (5 minutes)',
          onClick: async () => { try { await api(`/api/guilds/${guildId}/members/${m.user.id}`, { method: 'PATCH', body: { communicationDisabledUntil: new Date(Date.now() + 5 * 60_000).toISOString() } }); toast(`${memberName(m)} was timed out for 5 minutes.`, 'success'); } catch (err) { toast(errMessage(err), 'error'); } },
        });
      }
    }
    if (hasPermission(perms, Permissions.KICK_MEMBERS)) {
      items.push({ separator: true, label: '' });
      items.push({
        label: 'Kick',
        danger: true,
        onClick: () => openModal('confirm', { title: `Kick '${memberName(m)}'`, body: `Are you sure you want to kick ${memberName(m)} from ${guild.name}?`, confirmLabel: 'Kick', danger: true, onConfirm: async () => { await del(`/api/guilds/${guildId}/members/${m.user.id}`); toast(`${memberName(m)} was kicked.`, 'success'); } }),
      });
    }
    if (hasPermission(perms, Permissions.BAN_MEMBERS)) {
      items.push({
        label: 'Ban',
        danger: true,
        onClick: () => openModal('confirm', { title: `Ban '${memberName(m)}'`, body: `Are you sure you want to ban ${memberName(m)} from ${guild.name}?`, confirmLabel: 'Ban', danger: true, onConfirm: async () => { await put(`/api/guilds/${guildId}/bans/${m.user.id}`, { reason: null }); toast(`${memberName(m)} was banned.`, 'success'); } }),
      });
    }
    menu.open(e, items);
  };

  const renderMember = (m: GuildMember) => {
    const status = presence[m.user.id]?.status || m.presence?.status || 'offline';
    const role = topRole(guild, m);
    const custom = presence[m.user.id]?.customStatus;
    const activity = presence[m.user.id]?.activities?.[0];
    return (
      <button
        key={m.user.id}
        onClick={(e) => openModal('profile', { userId: m.user.id, guildId, x: e.clientX, y: e.clientY })}
        onContextMenu={(e) => memberMenu(e, m)}
        className={clsx('group flex w-full items-center gap-3 rounded px-2 py-[5px] text-left transition-colors hover:bg-dc-channelHover', status === 'offline' && 'opacity-40 hover:opacity-100')}
      >
        <Avatar user={m.user} size={32} status={status} ringColor="#232428" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="truncate text-[15px] font-medium leading-5" style={{ color: role?.color || undefined }}>
              {memberName(m)}
            </span>
            {m.user.platformOwner && (
              <span className="flex shrink-0 items-center gap-0.5" title="Nova Owner">
                <OwnerCrown size={13} />
                <span className="rounded bg-gradient-to-r from-[#f0b232] to-[#ff73fa] px-1 text-[10px] font-bold uppercase leading-4 text-black">Owner</span>
              </span>
            )}
            {m.user.bot && <span className="rounded bg-dc-blurple px-1 text-[10px] font-semibold uppercase leading-4 text-white">BOT</span>}
            {m.communicationDisabledUntil && new Date(m.communicationDisabledUntil).getTime() > Date.now() && <span className="text-[11px] text-dc-danger">Timed out</span>}
          </div>
          {custom?.text && (
            <div className="truncate text-[12px] leading-4 text-dc-textMuted">
              {custom.emoji ? `${custom.emoji} ` : ''}
              {custom.text}
            </div>
          )}
          {activity && !custom?.text && (
            <div className="truncate text-[12px] leading-4 text-dc-textMuted">{activity.name}</div>
          )}
        </div>
      </button>
    );
  };

  return (
    <aside className="dc-scroll-thin flex h-full w-[240px] shrink-0 flex-col overflow-y-auto bg-dc-member px-2 py-4">
      {groups.map((g) => (
        <div key={g.label} className="mb-4">
          <div className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-dc-textMuted">
            {g.label} — {g.members.length}
          </div>
          {g.members.map(renderMember)}
        </div>
      ))}
      {offlineList.length > 0 && (
        <div className="mb-4">
          <div className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-dc-textMuted">Offline — {offlineList.length}</div>
          {offlineList.map(renderMember)}
        </div>
      )}
      {menu.element}
    </aside>
  );
}
