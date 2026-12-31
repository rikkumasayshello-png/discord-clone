import React, { useEffect, useMemo, useState } from 'react';
import clsx from 'clsx';
import { CHANNEL_TYPES, type Relationship, type UserPublic } from '@discord-clone/shared';
import { useStore } from '../store/useStore';
import { Avatar, Spinner } from './common';
import { api, del, errMessage, post, put } from '../lib/api';
import { useMenu, type MenuItem } from './ContextMenu';

const TABS: { key: 'online' | 'all' | 'pending' | 'blocked' | 'add'; label: string }[] = [
  { key: 'online', label: 'Online' },
  { key: 'all', label: 'All' },
  { key: 'pending', label: 'Pending' },
  { key: 'blocked', label: 'Blocked' },
  { key: 'add', label: 'Add Friend' },
];

export function FriendsPage() {
  const me = useStore((s) => s.user)!;
  const relationships = useStore((s) => s.relationships);
  const presence = useStore((s) => s.presence);
  const friendsTab = useStore((s) => s.friendsTab);
  const setFriendsTab = useStore((s) => s.setFriendsTab);
  const toast = useStore((s) => s.toast);
  const openModal = useStore((s) => s.openModal);
  const setMobileNavOpen = useStore((s) => s.setMobileNavOpen);
  const menu = useMenu();
  const [addInput, setAddInput] = useState('');
  const [addMsg, setAddMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [searchResults, setSearchResults] = useState<UserPublic[]>([]);
  const [suggestions, setSuggestions] = useState<{ user: UserPublic; mutualServers: number; presence?: any }[]>([]);
  const [searching, setSearching] = useState(false);

  const friends = relationships.filter((r) => r.type === 1);
  const onlineFriends = friends.filter((r) => (presence[r.id]?.status || r.presence?.status || 'offline') !== 'offline');
  const pending = relationships.filter((r) => r.type === 3 || r.type === 4);
  const blocked = relationships.filter((r) => r.type === 2);

  useEffect(() => {
    api('/api/users/@me/friend-suggestions')
      .then((res) => setSuggestions(res.suggestions || []))
      .catch(() => null);
  }, [relationships.length]);

  useEffect(() => {
    const q = addInput.trim().replace(/^@/, '');
    if (!q) {
      setSearchResults([]);
      return;
    }
    setSearching(true);
    const t = window.setTimeout(() => {
      api(`/api/users/search?q=${encodeURIComponent(q)}`)
        .then((res) => setSearchResults(res.users || []))
        .catch(() => setSearchResults([]))
        .finally(() => setSearching(false));
    }, 250);
    return () => window.clearTimeout(t);
  }, [addInput]);

  const sendRequest = async (username: string) => {
    setAddMsg(null);
    try {
      await post('/api/users/@me/relationships', { username });
      setAddMsg({ text: `Friend request sent to ${username}.`, ok: true });
      setAddInput('');
      setSearchResults([]);
    } catch (e) {
      setAddMsg({ text: errMessage(e), ok: false });
    }
  };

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

  const removeFriend = async (r: Relationship) => {
    try {
      await del(`/api/users/@me/relationships/${r.id}`);
      toast(`Removed ${r.user.globalName || r.user.username}.`, 'success');
    } catch (e) {
      toast(errMessage(e), 'error');
    }
  };

  const acceptRequest = async (r: Relationship) => {
    try {
      await put(`/api/users/@me/relationships/${r.id}`, { type: 1 });
      toast(`You are now friends with ${r.user.globalName || r.user.username}.`, 'success');
    } catch (e) {
      toast(errMessage(e), 'error');
    }
  };

  const blockUser = async (r: Relationship) => {
    try {
      await put(`/api/users/@me/relationships/${r.id}`, { type: 2 });
      toast(`Blocked ${r.user.globalName || r.user.username}.`, 'success');
    } catch (e) {
      toast(errMessage(e), 'error');
    }
  };

  const rowMenu = (e: React.MouseEvent, r: Relationship) => {
    const items: MenuItem[] = [{ label: 'Profile', onClick: () => openModal('profile', { userId: r.id }) }];
    if (r.type !== 2) items.push({ label: 'Message', onClick: () => void openDM(r.id) });
    if (r.type === 1) items.push({ label: 'Remove Friend', danger: true, onClick: () => void removeFriend(r) });
    if (r.type === 4) items.push({ label: 'Cancel Request', danger: true, onClick: () => void removeFriend(r) });
    if (r.type === 2) items.push({ label: 'Unblock', onClick: () => void removeFriend(r) });
    else items.push({ separator: true, label: '' }, { label: 'Block', danger: true, onClick: () => void blockUser(r) });
    menu.open(e, items);
  };

  const tabsCount: Record<string, number | undefined> = { online: onlineFriends.length, all: friends.length, pending: pending.length, blocked: blocked.length };

  const list =
    friendsTab === 'online' ? onlineFriends : friendsTab === 'all' ? friends : friendsTab === 'pending' ? pending : friendsTab === 'blocked' ? blocked : [];

  const onlineActive = onlineFriends.filter((r) => (presence[r.id]?.activities || []).length > 0);

  return (
    <div className="flex min-h-0 min-w-0 flex-1 bg-dc-chat">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {/* header */}
        <div className="flex h-12 shrink-0 items-center gap-3 border-b border-black/20 px-2 shadow-[0_1px_0_rgba(0,0,0,0.2)] sm:px-4">
          <button onClick={() => setMobileNavOpen(true)} className="flex h-8 w-8 items-center justify-center rounded text-dc-textMuted hover:text-dc-header md:hidden" title="Menu">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M4 6h16M4 12h16M4 18h16" /></svg>
          </button>
          <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" className="hidden shrink-0 text-dc-textMuted sm:block"><path d="M14 8a4 4 0 1 0-4-4 4 4 0 0 0 4 4Zm-8 2a3 3 0 1 0-3-3 3 3 0 0 0 3 3Zm16 0a3 3 0 1 0-3-3 3 3 0 0 0 3 3ZM8 12a3 3 0 1 0 0 6 3 3 0 0 0 0-6Zm8 0a3 3 0 1 0 0 6 3 3 0 0 0 0-6Zm-8 3.5c-2.33 0-7 1.17-7 3.5V21h6v-2c0-.9.4-1.72 1.05-2.3-.02-.07-.05-.13-.05-.2Zm8 0c-.5 0-1.1.06-1.73.18.7.62 1.13 1.42 1.13 2.32v2h6v-2c0-2.33-4.67-3.5-7.4-3.5Z" /></svg>
          <div className="mx-1 hidden h-6 w-px bg-dc-divider sm:block" />
          <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto dc-no-scrollbar">
            {TABS.map((t) => (
              <button
                key={t.key}
                onClick={() => {
                  setFriendsTab(t.key);
                  setAddMsg(null);
                }}
                className={clsx('shrink-0 rounded px-2.5 py-1 text-[15px] font-medium transition-colors', friendsTab === t.key ? 'bg-dc-channelActive text-dc-header' : 'text-dc-textMuted hover:bg-dc-channelHover hover:text-dc-text', t.key === 'pending' && pending.length > 0 && friendsTab !== 'pending' && 'text-dc-header')}
              >
                {t.label}
                {tabsCount[t.key] ? <span className="ml-1 text-dc-textMuted">{tabsCount[t.key]}</span> : null}
              </button>
            ))}
          </div>
        </div>

        {/* body */}
        <div className="dc-scroll min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-8">
          {friendsTab === 'add' ? (
            <div className="max-w-2xl">
              <h2 className="mb-2 text-[16px] font-semibold uppercase tracking-wide text-dc-header">Add Friend</h2>
              <p className="mb-3 text-[14px] text-dc-textMuted">You can add friends with their Discord username. Type a username to search.</p>
              <div className={clsx('flex items-center rounded-lg border p-1', addMsg ? (addMsg.ok ? 'border-dc-success' : 'border-dc-danger') : 'border-[#1e1f22] bg-dc-inputBg')}>
                <input
                  autoFocus
                  value={addInput}
                  onChange={(e) => {
                    setAddInput(e.target.value);
                    setAddMsg(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && addInput.trim()) void sendRequest(addInput.trim().replace(/^@/, ''));
                  }}
                  placeholder="You can add friends with their Discord username."
                  className="flex-1 bg-transparent px-3 py-2 text-[15px] text-dc-text placeholder:text-[#6d6f78]"
                />
                <button disabled={!addInput.trim()} onClick={() => void sendRequest(addInput.trim().replace(/^@/, ''))} className={clsx('dc-btn dc-btn-primary !py-2', !addInput.trim() && 'opacity-50')}>
                  Send Friend Request
                </button>
              </div>
              {addMsg && <div className={clsx('mt-2 text-sm', addMsg.ok ? 'text-dc-success' : 'text-dc-danger')}>{addMsg.text}</div>}
              {searchResults.length > 0 && (
                <div className="mt-4 space-y-1">
                  <div className="text-xs font-bold uppercase tracking-wide text-dc-textMuted">Search results</div>
                  {searchResults.map((u) => (
                    <div key={u.id} className="flex items-center gap-3 rounded px-2 py-2 hover:bg-dc-channelHover">
                      <Avatar user={u} size={36} showStatus={false} />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[15px] font-semibold text-dc-header">{u.globalName || u.username}</div>
                        <div className="truncate text-xs text-dc-textMuted">@{u.username}</div>
                      </div>
                      <button className="dc-btn dc-btn-primary !px-3 !py-1.5 text-[13px]" onClick={() => void sendRequest(u.username)}>
                        Add Friend
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {suggestions.length > 0 && (
                <div className="mt-8">
                  <h3 className="mb-2 text-[14px] font-bold uppercase tracking-wide text-dc-textMuted">Suggested Friends</h3>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {suggestions.map((s) => (
                      <div key={s.user.id} className="flex items-center gap-3 rounded-lg border border-dc-divider bg-dc-channel p-3">
                        <Avatar user={s.user} size={40} showStatus={false} />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-[15px] font-semibold text-dc-header">{s.user.globalName || s.user.username}</div>
                          <div className="truncate text-xs text-dc-textMuted">@{s.user.username} · {s.mutualServers} mutual server{s.mutualServers === 1 ? '' : 's'}</div>
                        </div>
                        <button className="dc-btn dc-btn-secondary !px-3 !py-1.5 text-[13px]" onClick={() => void sendRequest(s.user.username)}>
                          Add
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : friendsTab === 'pending' ? (
            <div>
              <h2 className="mb-3 text-[16px] font-semibold uppercase tracking-wide text-dc-header">Pending — {pending.length}</h2>
              {pending.length === 0 ? <EmptyFriends text="No pending requests." /> : null}
              {pending.map((r) => (
                <div key={r.id} className="group flex items-center gap-3 border-t border-dc-divider px-2 py-2.5 first:border-t-0 hover:rounded hover:bg-dc-channelHover" onContextMenu={(e) => rowMenu(e, r)}>
                  <button onClick={() => openModal('profile', { userId: r.id })}>
                    <Avatar user={r.user} size={32} showStatus={false} />
                  </button>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[15px] font-semibold text-dc-header">{r.user.globalName || r.user.username}</div>
                    <div className="truncate text-[13px] text-dc-textMuted">{r.type === 3 ? 'Incoming Friend Request' : 'Outgoing Friend Request'}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    {r.type === 3 ? (
                      <>
                        <button title="Accept" onClick={() => void acceptRequest(r)} className="flex h-9 w-9 items-center justify-center rounded-full bg-dc-channel text-dc-textMuted hover:text-dc-success">
                          <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4L9 16.2Z" /></svg>
                        </button>
                        <button title="Ignore" onClick={() => void removeFriend(r)} className="flex h-9 w-9 items-center justify-center rounded-full bg-dc-channel text-dc-textMuted hover:text-dc-danger">
                          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
                        </button>
                      </>
                    ) : (
                      <button title="Cancel" onClick={() => void removeFriend(r)} className="flex h-9 w-9 items-center justify-center rounded-full bg-dc-channel text-dc-textMuted hover:text-dc-danger">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          ) : friendsTab === 'blocked' ? (
            <div>
              <h2 className="mb-3 text-[16px] font-semibold uppercase tracking-wide text-dc-header">Blocked — {blocked.length}</h2>
              {blocked.length === 0 ? <EmptyFriends text="No blocked users." /> : null}
              {blocked.map((r) => (
                <div key={r.id} className="group flex items-center gap-3 border-t border-dc-divider px-2 py-2.5 first:border-t-0 hover:rounded hover:bg-dc-channelHover" onContextMenu={(e) => rowMenu(e, r)}>
                  <Avatar user={r.user} size={32} showStatus={false} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[15px] font-semibold text-dc-header">{r.user.globalName || r.user.username}</div>
                    <div className="truncate text-[13px] text-dc-textMuted">Blocked</div>
                  </div>
                  <button className="dc-btn dc-btn-secondary !px-3 !py-1.5 text-[13px]" onClick={() => void removeFriend(r)}>
                    Unblock
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <div>
              <h2 className="mb-3 text-[16px] font-semibold uppercase tracking-wide text-dc-header">
                {friendsTab === 'online' ? 'Online' : 'All Friends'} — {list.length}
              </h2>
              {list.length === 0 ? (
                <EmptyFriends text={friendsTab === 'online' ? 'No one is online right now. Check the All tab to see all your friends.' : 'No friends yet. Add a friend with their username.'} action={<button className="dc-btn dc-btn-primary mt-3" onClick={() => setFriendsTab('add')}>Add Friend</button>} />
              ) : null}
              {list.map((r) => {
                const status = presence[r.id]?.status || r.presence?.status || 'offline';
                const custom = presence[r.id]?.customStatus;
                return (
                  <div key={r.id} className="group flex items-center gap-3 border-t border-dc-divider px-2 py-2.5 first:border-t-0 hover:rounded hover:bg-dc-channelHover" onContextMenu={(e) => rowMenu(e, r)}>
                    <button onClick={(e) => openModal('profile', { userId: r.id, x: e.clientX, y: e.clientY })}>
                      <Avatar user={r.user} size={32} status={status} ringColor="#313338" />
                    </button>
                    <button className="min-w-0 flex-1 text-left" onClick={() => openModal('profile', { userId: r.id })}>
                      <div className="truncate text-[15px] font-semibold text-dc-header">
                        {r.user.globalName || r.user.username}
                        {r.user.bot && <span className="ml-1.5 rounded bg-dc-blurple px-1 text-[10px] font-semibold uppercase leading-4 text-white">BOT</span>}
                      </div>
                      <div className="truncate text-[13px] text-dc-textMuted">
                        {custom?.text ? `${custom.emoji || ''} ${custom.text}` : status === 'online' ? 'Online' : status === 'idle' ? 'Idle' : status === 'dnd' ? 'Do Not Disturb' : 'Offline'}
                      </div>
                    </button>
                    <div className="flex items-center gap-2">
                      <button title="Message" onClick={() => void openDM(r.id)} className="flex h-9 w-9 items-center justify-center rounded-full bg-dc-channel text-dc-textMuted hover:text-dc-header">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M4 4h16a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H9l-4.6 3.45A1 1 0 0 1 3 19.65V5a1 1 0 0 1 1-1Z" /></svg>
                      </button>
                      <button title="More" onClick={(e) => rowMenu(e, r)} className="flex h-9 w-9 items-center justify-center rounded-full bg-dc-channel text-dc-text-muted text-dc-textMuted hover:text-dc-header">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" /></svg>
                      </button>
                    </div>
                  </div>
                );
              })}
              {friendsTab === 'online' && suggestions.length > 0 && (
                <div className="mt-8">
                  <h3 className="mb-2 text-[14px] font-bold uppercase tracking-wide text-dc-textMuted">Suggested Friends</h3>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {suggestions.slice(0, 4).map((s) => (
                      <div key={s.user.id} className="flex items-center gap-3 rounded-lg border border-dc-divider bg-dc-channel p-3">
                        <Avatar user={s.user} size={36} showStatus={false} />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-[14px] font-semibold text-dc-header">{s.user.globalName || s.user.username}</div>
                          <div className="truncate text-xs text-dc-textMuted">@{s.user.username}</div>
                        </div>
                        <button
                          className="dc-btn dc-btn-primary !px-3 !py-1.5 text-[13px]"
                          onClick={async () => {
                            try {
                              await post('/api/users/@me/relationships', { username: s.user.username });
                              toast(`Friend request sent to ${s.user.username}.`, 'success');
                            } catch (e) {
                              toast(errMessage(e), 'error');
                            }
                          }}
                        >
                          Add
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
        <span className="hidden">{searching ? '1' : '0'}{me.id}{CHANNEL_TYPES.DM}</span>
      </div>

      {/* Active Now */}
      <aside className="hidden w-[320px] shrink-0 flex-col px-4 py-4 xl:flex">
        <h3 className="mb-3 text-[16px] font-semibold text-dc-header">Active Now</h3>
        {onlineActive.length === 0 ? (
          <div className="rounded-lg bg-dc-channel p-4 text-center">
            <div className="mb-2 text-sm font-semibold text-dc-header">It's quiet for now…</div>
            <p className="text-[13px] text-dc-textMuted">When a friend starts an activity or hangs out in voice, you'll see it here.</p>
          </div>
        ) : (
          onlineActive.map((r) => {
            const act = presence[r.id]?.activities?.[0];
            return (
              <div key={r.id} className="mb-2 flex items-center gap-3 rounded-lg p-2 hover:bg-dc-channelHover">
                <Avatar user={r.user} size={40} status="online" ringColor="#313338" />
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold text-dc-header">{r.user.globalName || r.user.username}</div>
                  <div className="truncate text-xs text-dc-textMuted">{act?.name}{act?.details ? ` — ${act.details}` : ''}</div>
                </div>
              </div>
            );
          })
        )}
      </aside>
      {menu.element}
    </div>
  );
}

function EmptyFriends({ text, action }: { text: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center py-16 text-center text-dc-textMuted">
      <div className="mb-3 text-4xl opacity-60">👥</div>
      <div className="text-[15px]">{text}</div>
      {action}
    </div>
  );
}
