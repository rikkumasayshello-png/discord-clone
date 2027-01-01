import React, { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { useStore } from '../store/useStore';
import { api, del, errMessage, post, put } from '../lib/api';
import { Avatar, Spinner, formatLongDate } from '../components/common';
import { useMenu, type MenuItem } from '../components/ContextMenu';

const BADGE_META: Record<string, { label: string; emoji: string; color: string }> = {
  staff: { label: 'Nova Staff', emoji: '🛠️', color: '#5865f2' },
  partner: { label: 'Partnered Server Owner', emoji: '🤝', color: '#5865f2' },
  hypesquad_bravery: { label: 'HypeSquad Bravery', emoji: '🦁', color: '#f04747' },
  hypesquad_brilliance: { label: 'HypeSquad Brilliance', emoji: '💡', color: '#f0b232' },
  hypesquad_balance: { label: 'HypeSquad Balance', emoji: '⚖️', color: '#23a55a' },
  early_supporter: { label: 'Early Supporter', emoji: '🌱', color: '#3ba55c' },
  bug_hunter: { label: 'Bug Hunter', emoji: '🐛', color: '#3ba55c' },
  bug_hunter_level_2: { label: 'Bug Hunter Gold', emoji: '🏅', color: '#f0b232' },
  active_developer: { label: 'Active Developer', emoji: '⌨️', color: '#5865f2' },
  verified_developer: { label: 'Verified Bot Developer', emoji: '🤖', color: '#23a55a' },
  nitro: { label: 'Nitro Subscriber', emoji: '💎', color: '#ff73fa' },
  server_booster: { label: 'Server Booster', emoji: '🚀', color: '#ff73fa' },
  owner: { label: 'Nova Owner', emoji: '👑', color: '#f0b232' },
};

export function OwnerCrown({ size = 14, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="#f0b232" className={className} aria-hidden="true">
      <path d="M3 18h18v2H3v-2Zm0-9 4.5 3.5L12 6l4.5 6.5L21 9l-1.5 7h-15L3 9Z" />
      <circle cx="3" cy="8" r="1.6" /><circle cx="12" cy="5" r="1.6" /><circle cx="21" cy="8" r="1.6" />
    </svg>
  );
}

export function ProfileModal({ data, onClose }: { data: { userId: string; guildId?: string | null; x?: number; y?: number }; onClose: () => void }) {
  const me = useStore((s) => s.user)!;
  const toast = useStore((s) => s.toast);
  const openModal = useStore((s) => s.openModal);
  const [profile, setProfile] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const menu = useMenu();
  const isSelf = data.userId === me.id;
  const presence = useStore((s) => s.presence[data.userId]);
  const rel = useStore((s) => s.relationships.find((r) => r.id === data.userId));

  const load = () => {
    setError(null);
    api(`/api/users/${data.userId}/profile${data.guildId ? `?guildId=${data.guildId}` : ''}`)
      .then(setProfile)
      .catch((e) => setError(errMessage(e)));
  };
  useEffect(() => {
    load();
  }, [data.userId, data.guildId]);

  const openMenu = (e: React.MouseEvent) => {
    const relType = rel?.type ?? profile?.relationshipType ?? 0;
    const items: MenuItem[] = [];
    if (relType === 1) items.push({ label: 'Remove Friend', danger: true, onClick: async () => { try { await del(`/api/users/@me/relationships/${data.userId}`); load(); } catch (err) { toast(errMessage(err), 'error'); } } });
    if (relType === 3) items.push({ label: 'Accept Friend Request', onClick: async () => { try { await put(`/api/users/@me/relationships/${data.userId}`, { type: 1 }); load(); } catch (err) { toast(errMessage(err), 'error'); } } });
    if (relType === 4) items.push({ label: 'Cancel Friend Request', danger: true, onClick: async () => { try { await del(`/api/users/@me/relationships/${data.userId}`); load(); } catch (err) { toast(errMessage(err), 'error'); } } });
    if (relType === 2) items.push({ label: 'Unblock', onClick: async () => { try { await del(`/api/users/@me/relationships/${data.userId}`); load(); } catch (err) { toast(errMessage(err), 'error'); } } });
    else items.push({ label: 'Block', danger: true, onClick: async () => { try { await put(`/api/users/@me/relationships/${data.userId}`, { type: 2 }); toast('User blocked.', 'success'); load(); } catch (err) { toast(errMessage(err), 'error'); } } });
    items.push({ separator: true, label: '' });
    items.push({ label: 'Copy User ID', onClick: () => { void navigator.clipboard?.writeText(data.userId); toast('User ID copied.', 'success'); } });
    menu.open(e, items);
  };

  const sendMessage = async () => {
    try {
      if (me.id === data.userId) return;
      const res = await post<{ channel: any }>('/api/users/@me/channels', { recipientId: data.userId });
      if (res?.channel) {
        useStore.getState().addOrUpdateDM(res.channel);
        useStore.getState().selectChannel(res.channel.id);
      }
      onClose();
    } catch (e) {
      toast(errMessage(e), 'error');
    }
  };

  const addFriend = async () => {
    if (!profile?.user?.username) return;
    try {
      await post('/api/users/@me/relationships', { username: profile.user.username });
      toast(`Friend request sent to ${profile.user.username}.`, 'success');
      load();
    } catch (e) {
      toast(errMessage(e), 'error');
    }
  };

  const user = profile?.user;
  const member = profile?.member;
  const accent = user?.accentColor || '#5865f2';
  const banner = user?.banner || member?.banner || null;
  const roles: { id: string; name: string; color: string | null }[] = (profile?.roles || []).filter((r: any) => r.id !== data.guildId);
  const relType = rel?.type ?? profile?.relationshipType ?? 0;

  const card = (
    <div className="w-full max-w-[360px] overflow-hidden rounded-xl bg-[#232428] shadow-dc-elevation-high animate-dc-pop" onContextMenu={openMenu}>
      <div className="relative h-[100px]" style={{ background: banner ? undefined : `linear-gradient(135deg, ${accent}, #232428)` }}>
        {banner && <img src={banner} alt="" className="h-full w-full object-cover" />}
        <div className="absolute -bottom-9 left-4 rounded-full border-[6px] border-[#232428]">
          <Avatar user={user || { id: data.userId, username: '?' }} size={80} showStatus ringColor="#232428" status={presence?.status || 'offline'} />
        </div>
      </div>
      <div className="px-4 pb-4 pt-11">
        {error && <div className="text-sm text-dc-danger">{error}</div>}
        {!user && !error && <div className="flex justify-center py-4"><Spinner /></div>}
        {user && (
          <>
            <div className="rounded-lg bg-[#111214] p-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-xl font-bold leading-6 text-dc-header">
                    {member?.nick && <span>{member.nick}</span>}
                    {member?.nick && user.globalName && <span className="block text-sm font-medium text-dc-text">{user.globalName}</span>}
                    {!member?.nick && (user.globalName || user.username)}
                  </div>
                  <div className="flex items-center gap-1.5 truncate text-sm text-dc-text">
                    {user.platformOwner && <OwnerCrown size={14} />}
                    <span className="truncate">
                      {user.username}
                      {user.discriminator && user.discriminator !== '0' ? `#${user.discriminator}` : ''}
                    </span>
                  </div>
                </div>
                {!isSelf && <button onClick={sendMessage} className="dc-btn dc-btn-primary !px-3 !py-1.5 text-[13px]">Message</button>}
              </div>
              {user.pronouns && <div className="mt-2 text-xs text-dc-textMuted">{user.pronouns}</div>}
              {user.bio && <p className="mt-2 whitespace-pre-wrap text-sm leading-5 text-dc-text">{user.bio}</p>}
              {presence?.customStatus?.text && (
                <div className="mt-2 text-xs text-dc-textMuted">
                  {presence.customStatus.emoji ? `${presence.customStatus.emoji} ` : ''}
                  {presence.customStatus.text}
                </div>
              )}
            </div>

            <div className="mt-3 flex flex-wrap gap-1.5">
              {user.platformOwner && !(user.badges || []).includes('owner') && (
                <span title="Nova Owner" className="flex h-7 w-7 items-center justify-center rounded-full" style={{ background: '#f0b23233' }}>
                  <OwnerCrown size={16} />
                </span>
              )}
              {(user.badges || []).map((b: string) => {
                const meta = BADGE_META[b] || { label: b, emoji: '🏅', color: '#5865f2' };
                return (
                  <span key={b} title={meta.label} className="flex h-7 w-7 items-center justify-center rounded-full text-sm" style={{ background: `${meta.color}33` }}>
                    {meta.emoji}
                  </span>
                );
              })}
              {user.nitro && !(user.badges || []).includes('nitro') && (
                <span title="Nitro Subscriber" className="flex h-7 w-7 items-center justify-center rounded-full text-sm" style={{ background: '#ff73fa33' }}>💎</span>
              )}
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-lg bg-[#111214] p-2.5">
                <div className="font-bold uppercase tracking-wide text-dc-textMuted">Member Since</div>
                <div className="mt-1 text-dc-text">{formatLongDate(member?.joinedAt || user.createdAt)}</div>
              </div>
              <div className="rounded-lg bg-[#111214] p-2.5">
                <div className="font-bold uppercase tracking-wide text-dc-textMuted">Nova Member Since</div>
                <div className="mt-1 text-dc-text">{formatLongDate(user.createdAt)}</div>
              </div>
            </div>

            {roles.length > 0 && (
              <div className="mt-3">
                <div className="mb-1.5 text-xs font-bold uppercase tracking-wide text-dc-textMuted">Roles</div>
                <div className="flex flex-wrap gap-1.5">
                  {roles.map((r) => (
                    <span key={r.id} className="flex items-center gap-1.5 rounded bg-[#111214] px-2 py-0.5 text-xs font-medium text-dc-text">
                      <span className="h-2.5 w-2.5 rounded-full" style={{ background: r.color || '#99aab5' }} />
                      {r.name}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {data.guildId && member && (
              <button
                className="mt-3 w-full rounded bg-[#111214] px-3 py-2 text-left text-xs text-dc-textMuted hover:bg-[#2b2d31]"
                onClick={() => {
                  onClose();
                  openModal('edit-server-profile', { guildId: data.guildId });
                }}
                style={{ display: isSelf ? 'block' : 'none' }}
              >
                Edit Server Profile →
              </button>
            )}

            {!isSelf && (
              <div className="mt-3 flex items-center gap-2">
                {relType === 0 && <button className="dc-btn dc-btn-primary flex-1 !py-2 text-[13px]" onClick={() => void addFriend()}>Add Friend</button>}
                {relType === 3 && <button className="dc-btn dc-btn-primary flex-1 !py-2 text-[13px]" onClick={async () => { try { await put(`/api/users/@me/relationships/${data.userId}`, { type: 1 }); toast('Friend request accepted.', 'success'); load(); } catch (e) { toast(errMessage(e), 'error'); } }}>Accept Friend Request</button>}
                {relType === 4 && <button className="dc-btn dc-btn-secondary flex-1 !py-2 text-[13px]" onClick={async () => { try { await del(`/api/users/@me/relationships/${data.userId}`); load(); } catch (e) { toast(errMessage(e), 'error'); } }}>Cancel Request</button>}
                {relType === 1 && <span className="flex-1 text-center text-xs font-medium text-dc-success">✓ Friends</span>}
                {relType === 2 && <button className="dc-btn dc-btn-secondary flex-1 !py-2 text-[13px]" onClick={async () => { try { await del(`/api/users/@me/relationships/${data.userId}`); load(); } catch (e) { toast(errMessage(e), 'error'); } }}>Unblock</button>}
                <button className="dc-btn dc-btn-secondary !px-3 !py-2" onClick={(e) => { e.preventDefault(); menu.open(e, [{ label: 'Copy User ID', onClick: () => { void navigator.clipboard?.writeText(data.userId); toast('User ID copied.', 'success'); } }]); }} title="More">
                  ⋯
                </button>
              </div>
            )}
            {profile?.mutualGuilds?.length > 0 && (
              <div className="mt-3 text-xs text-dc-textMuted">
                {profile.mutualGuilds.length} mutual server{profile.mutualGuilds.length === 1 ? '' : 's'}
                {profile.mutualFriends > 0 ? ` · ${profile.mutualFriends} mutual friend${profile.mutualFriends === 1 ? '' : 's'}` : ''}
              </div>
            )}
          </>
        )}
      </div>
      {menu.element}
    </div>
  );

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/60 p-4 animate-dc-fade" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="relative max-h-[92vh] w-full max-w-[360px] overflow-y-auto dc-scroll-thin">
        <button onClick={onClose} className="absolute right-2 top-2 z-10 flex h-7 w-7 items-center justify-center rounded-full bg-black/40 text-white hover:bg-black/70" aria-label="Close profile">✕</button>
        {card}
      </div>
    </div>
  );
}

export { clsx };
