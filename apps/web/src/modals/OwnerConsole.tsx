import React, { useCallback, useEffect, useState } from 'react';
import clsx from 'clsx';
import { useStore } from '../store/useStore';
import { api, errMessage } from '../lib/api';
import { Spinner, Avatar, Field } from '../components/common';

type Section = 'overview' | 'users' | 'servers' | 'messages' | 'moderation' | 'audit' | 'system';

const SECTIONS: { key: Section; label: string }[] = [
  { key: 'overview', label: 'Overview' },
  { key: 'users', label: 'Users' },
  { key: 'servers', label: 'Servers' },
  { key: 'messages', label: 'Messages' },
  { key: 'moderation', label: 'Moderation' },
  { key: 'audit', label: 'Audit Log' },
  { key: 'system', label: 'System' },
];

function bytes(n: number) {
  if (!n) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
  return `${(n / Math.pow(1024, i)).toFixed(i ? 1 : 0)} ${units[i]}`;
}
function uptime(sec: number) {
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return `${d ? `${d}d ` : ''}${h}h ${m}m`;
}

type Reauth = { run: (token: string) => Promise<void> };

export function OwnerConsole({ data, onClose }: { data: { section?: Section; guildId?: string }; onClose: () => void }) {
  const me = useStore((s) => s.user)!;
  const toast = useStore((s) => s.toast);
  const [section, setSection] = useState<Section>(data?.section || 'overview');
  const [reauth, setReauth] = useState<Reauth | null>(null);
  const [reauthBusy, setReauthBusy] = useState(false);
  const [reauthError, setReauthError] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !reauth) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, reauth]);

  /** Destructive actions always ask for a fresh password + 2FA re-auth. */
  const withReauth = (run: (token: string) => Promise<void>) => {
    setPassword('');
    setCode('');
    setReauthError(null);
    setReauth({ run });
  };

  const submitReauth = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reauth) return;
    setReauthBusy(true);
    setReauthError(null);
    try {
      const res = await api('/api/owner/reauth', { method: 'POST', body: { password, code } });
      const req = reauth;
      setReauth(null);
      await req.run(res.token);
    } catch (err) {
      setReauthError(errMessage(err));
    } finally {
      setReauthBusy(false);
    }
  };

  if (!me.platformOwner) return null;

  return (
    <div className="fixed inset-0 z-[150] flex flex-col bg-[#1e1f22] text-dc-text animate-dc-fade">
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-black/40 bg-[#111214] px-4">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-[#5865f2] to-[#eb459e] text-white">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M3 18h18v2H3v-2Zm0-9 4.5 3.5L12 6l4.5 6.5L21 9l-1.5 7h-15L3 9Z" /></svg>
        </span>
        <div className="min-w-0">
          <div className="text-[15px] font-bold leading-tight text-dc-header">Nova Owner Console</div>
          <div className="text-[11px] leading-tight text-dc-textMuted">Signed in as {me.globalName || me.username} · PLATFORM_OWNER</div>
        </div>
        <button onClick={onClose} aria-label="Close owner console" className="ml-auto flex h-9 w-9 items-center justify-center rounded-full border-2 border-dc-textMuted text-dc-textMuted hover:border-dc-header hover:text-dc-header">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
      </header>
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <nav className="dc-scroll-thin flex shrink-0 gap-1 overflow-x-auto border-b border-black/30 bg-[#2b2d31] p-2 md:block md:w-52 md:overflow-y-auto md:border-b-0 md:border-r md:p-3" aria-label="Owner console sections">
          {SECTIONS.map((s) => (
            <button
              key={s.key}
              onClick={() => setSection(s.key)}
              className={clsx('shrink-0 whitespace-nowrap rounded px-3 py-2 text-left text-sm font-medium md:mb-0.5 md:block md:w-full', section === s.key ? 'bg-dc-channelActive text-dc-header' : 'text-dc-textMuted hover:bg-dc-channelHover hover:text-dc-text')}
            >
              {s.label}
            </button>
          ))}
        </nav>
        <main className="dc-scroll-thin min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden p-4 sm:p-8">
          <div className="mx-auto max-w-[980px]">
            {section === 'overview' && <Overview />}
            {section === 'users' && <Users withReauth={withReauth} />}
            {section === 'servers' && <Servers withReauth={withReauth} initialGuildId={data?.guildId} onClose={onClose} />}
            {section === 'messages' && <Messages withReauth={withReauth} />}
            {section === 'moderation' && <Moderation />}
            {section === 'audit' && <AuditLog />}
            {section === 'system' && <SystemPanel />}
          </div>
        </main>
      </div>

      {reauth && (
        <div className="fixed inset-0 z-[170] flex items-center justify-center bg-black/70 p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) setReauth(null); }}>
          <form onSubmit={submitReauth} className="w-full max-w-[420px] rounded-xl bg-[#313338] p-6 shadow-dc-elevation-high animate-dc-pop">
            <h2 className="text-xl font-bold text-dc-header">Confirm your identity</h2>
            <p className="mt-1 text-sm text-dc-textMuted">This action is destructive. Enter your password and a 2FA code (or backup code) to continue.</p>
            {reauthError && <div className="mt-3 rounded bg-[#f23f43]/15 px-3 py-2 text-sm text-[#ffb3b5]">{reauthError}</div>}
            <Field label="Password" required>
              <input type="password" autoFocus className="dc-input" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
            </Field>
            <Field label="Two-Factor Code">
              <input className="dc-input font-mono" value={code} onChange={(e) => setCode(e.target.value)} placeholder="6-digit code or backup code" autoComplete="one-time-code" />
            </Field>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" className="dc-btn dc-btn-ghost" onClick={() => setReauth(null)}>Cancel</button>
              <button type="submit" className="dc-btn dc-btn-primary" disabled={reauthBusy}>{reauthBusy ? <Spinner size={16} /> : null}Continue</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

function H2({ children }: { children: React.ReactNode }) {
  return <h2 className="mb-4 text-xl font-bold text-dc-header">{children}</h2>;
}
function Panel({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={clsx('mb-4 rounded-lg bg-[#2b2d31] p-4', className)}>{children}</div>;
}
function Th({ children }: { children: React.ReactNode }) {
  return <th className="whitespace-nowrap px-3 py-2 text-left text-[11px] font-bold uppercase tracking-wide text-dc-textMuted">{children}</th>;
}
function Td({ children, className }: { children: React.ReactNode; className?: string }) {
  return <td className={clsx('px-3 py-2 align-middle text-sm text-dc-text', className)}>{children}</td>;
}

// ---------------- Overview ----------------

function Overview() {
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    api('/api/owner/overview').then(setData).catch((e) => setError(errMessage(e)));
  }, []);
  useEffect(() => {
    load();
    const t = window.setInterval(load, 15000);
    return () => window.clearInterval(t);
  }, [load]);
  if (error) return <div className="rounded bg-dc-danger/20 px-3 py-2 text-sm text-[#ffb3b5]">{error}</div>;
  if (!data) return <div className="flex justify-center py-10"><Spinner /></div>;
  const s = data.stats;
  const cards: { label: string; value: string | number; sub?: string }[] = [
    { label: 'Users', value: s.users },
    { label: 'Servers', value: s.guilds },
    { label: 'Channels', value: s.channels },
    { label: 'Messages', value: s.messages },
    { label: 'Voice connected', value: s.voiceConnected },
    { label: 'Live sessions', value: s.liveSessions },
    { label: 'Storage used', value: bytes(s.storageBytes) },
    { label: 'Platform bans', value: s.platformBans },
    { label: 'Uptime', value: uptime(s.uptimeSeconds) },
    { label: 'Memory', value: `${s.memoryMb} MB` },
    { label: 'Node', value: s.node },
    { label: 'Version', value: '1.0.0' },
  ];
  const maxUsers = Math.max(1, ...data.recentUsers.map((_: any, i: number) => i + 1));
  return (
    <>
      <H2>Overview</H2>
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {cards.map((c) => (
          <Panel key={c.label} className="!mb-0">
            <div className="text-[11px] font-bold uppercase tracking-wide text-dc-textMuted">{c.label}</div>
            <div className="mt-1 truncate text-2xl font-bold text-dc-header">{c.value}</div>
          </Panel>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Panel>
          <div className="mb-3 text-sm font-semibold text-dc-header">Recent sign-ups</div>
          {data.recentUsers.length === 0 && <div className="text-sm text-dc-textMuted">No users yet.</div>}
          {data.recentUsers.map((u: any, i: number) => (
            <div key={u.id} className="mb-1.5 flex items-center gap-2">
              <Avatar user={u} size={26} showStatus={false} />
              <span className="w-28 truncate text-sm text-dc-text">{u.globalName || u.username}</span>
              <span className="h-2 flex-1 overflow-hidden rounded-full bg-black/25">
                <span className="block h-full rounded-full bg-dc-blurple" style={{ width: `${Math.round(((i + 1) / maxUsers) * 100)}%` }} />
              </span>
              <span className="w-20 text-right text-[11px] text-dc-textMuted">{new Date(u.createdAt).toLocaleDateString()}</span>
            </div>
          ))}
        </Panel>
        <Panel>
          <div className="mb-3 text-sm font-semibold text-dc-header">Recent servers</div>
          {data.recentGuilds.length === 0 && <div className="text-sm text-dc-textMuted">No servers yet.</div>}
          {data.recentGuilds.map((g: any, i: number) => (
            <div key={g.id} className="mb-1.5 flex items-center gap-2">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-dc-rail text-[10px] font-bold text-dc-header">{g.name.slice(0, 2).toUpperCase()}</span>
              <span className="w-40 truncate text-sm text-dc-text">{g.name}</span>
              <span className="h-2 flex-1 overflow-hidden rounded-full bg-black/25">
                <span className="block h-full rounded-full bg-dc-success" style={{ width: `${Math.round(((i + 1) / Math.max(1, data.recentGuilds.length)) * 100)}%` }} />
              </span>
              <span className="w-24 text-right text-[11px] text-dc-textMuted">{g.memberCount} members</span>
            </div>
          ))}
        </Panel>
      </div>
    </>
  );
}

// ---------------- Users ----------------

function Users({ withReauth }: { withReauth: (run: (token: string) => Promise<void>) => void }) {
  const toast = useStore((s) => s.toast);
  const [q, setQ] = useState('');
  const [users, setUsers] = useState<any[] | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState<any>({});
  const load = useCallback(() => {
    api(`/api/owner/users${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ''}`)
      .then((res) => setUsers(res.users || []))
      .catch((e) => toast(errMessage(e), 'error'));
  }, [q, toast]);
  useEffect(() => {
    const t = window.setTimeout(load, 200);
    return () => window.clearTimeout(t);
  }, [load]);

  const save = async (id: string) => {
    try {
      await api(`/api/owner/users/${id}`, { method: 'PATCH', body: form });
      toast('User updated.', 'success');
      setEditing(null);
      load();
    } catch (e) {
      toast(errMessage(e), 'error');
    }
  };
  const act = async (fn: () => Promise<any>, ok: string) => {
    try {
      await fn();
      toast(ok, 'success');
      load();
    } catch (e) {
      toast(errMessage(e), 'error');
    }
  };

  return (
    <>
      <H2>Users</H2>
      <Panel>
        <input className="dc-input mb-3" placeholder="Search by username, display name, email or ID" value={q} onChange={(e) => setQ(e.target.value)} />
        {!users ? (
          <div className="flex justify-center py-6"><Spinner /></div>
        ) : (
          <div className="dc-scroll-thin max-h-[62vh] overflow-auto">
            <table className="w-full min-w-[720px] border-collapse">
              <thead>
                <tr className="border-b border-dc-divider">
                  <Th>User</Th>
                  <Th>Email</Th>
                  <Th>Status</Th>
                  <Th>Counts</Th>
                  <Th>Actions</Th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <React.Fragment key={u.id}>
                    <tr className="border-b border-dc-divider/60">
                      <Td>
                        <div className="flex items-center gap-2">
                          <Avatar user={u} size={28} showStatus={false} />
                          <div className="min-w-0">
                            <div className="truncate font-medium text-dc-header">
                              {u.globalName || u.username}
                              {u.platformOwner && <span className="ml-1.5 rounded bg-gradient-to-r from-[#f0b232] to-[#ff73fa] px-1.5 py-0.5 text-[10px] font-bold uppercase text-black">Owner</span>}
                            </div>
                            <div className="truncate text-xs text-dc-textMuted">@{u.username} · {u.id}</div>
                          </div>
                        </div>
                      </Td>
                      <Td className="text-xs">{u.email}</Td>
                      <Td className="text-xs">
                        {u.disabled ? <span className="text-dc-danger">Disabled</span> : <span className="text-dc-success">Active</span>}
                        {u.platformBanned && <span className="ml-1 text-dc-danger">· Banned</span>}
                        {u.mfaEnabled && <span className="ml-1 text-dc-textMuted">· 2FA</span>}
                        {u.verified && <span className="ml-1 text-dc-textMuted">· Verified</span>}
                      </Td>
                      <Td className="text-xs text-dc-textMuted">{u.counts.guilds} servers · {u.counts.messages} msgs</Td>
                      <Td>
                        <div className="flex flex-wrap gap-1">
                          <button className="dc-btn dc-btn-secondary !px-2 !py-1 text-[11px]" onClick={() => { setEditing(editing === u.id ? null : u.id); setForm({ username: u.username, email: u.email, globalName: u.globalName || '', verified: Boolean(u.verified) }); }}>Edit</button>
                          {!u.verified && <button className="dc-btn dc-btn-secondary !px-2 !py-1 text-[11px]" onClick={() => void act(() => api(`/api/owner/users/${u.id}`, { method: 'PATCH', body: { verified: true } }), 'User verified.')}>Verify</button>}
                          {!u.platformOwner && (
                            <button className="dc-btn dc-btn-secondary !px-2 !py-1 text-[11px]" onClick={() => void act(() => api(`/api/owner/users/${u.id}`, { method: 'PATCH', body: { disabled: !u.disabled } }), u.disabled ? 'User enabled.' : 'User disabled.')}>{u.disabled ? 'Enable' : 'Disable'}</button>
                          )}
                          {!u.platformOwner && (
                            <button className="dc-btn dc-btn-secondary !px-2 !py-1 text-[11px]" onClick={() => void act(() => api(`/api/owner/users/${u.id}/force-logout`, { method: 'POST', body: {} }), 'All sessions revoked.')}>Force Logout</button>
                          )}
                          {!u.platformOwner && !u.platformBanned && (
                            <button className="dc-btn dc-btn-danger !px-2 !py-1 text-[11px]" onClick={() => { const reason = window.prompt(`Ban @${u.username} from Nova? Reason:`); if (reason === null) return; void act(() => api('/api/owner/bans', { method: 'POST', body: { userId: u.id, reason: reason || null } }), 'User banned from Nova.'); }}>Ban</button>
                          )}
                          {u.platformBanned && (
                            <button className="dc-btn dc-btn-secondary !px-2 !py-1 text-[11px]" onClick={() => void act(() => api(`/api/owner/bans/${u.id}`, { method: 'DELETE' }), 'User unbanned.')}>Unban</button>
                          )}
                          {!u.platformOwner && u.id !== useStore.getState().user?.id && (
                            <>
                              <button
                                className="dc-btn dc-btn-secondary !px-2 !py-1 text-[11px]"
                                onClick={() => withReauth(async (token) => { try { const res = await api(`/api/owner/users/${u.id}/force-password-reset`, { method: 'POST', body: {}, headers: { 'x-nova-reauth': token } }); toast(`Temporary password for @${u.username}: ${res.temporaryPassword}`, 'success'); } catch (e) { toast(errMessage(e), 'error'); } })}
                              >
                                Reset Password
                              </button>
                              <button
                                className="dc-btn dc-btn-danger !px-2 !py-1 text-[11px]"
                                onClick={() => withReauth(async (token) => { const reason = window.prompt(`Delete @${u.username} permanently? Reason (optional):`); if (reason === null) return; try { await api(`/api/owner/users/${u.id}`, { method: 'DELETE', body: { reason: reason || null }, headers: { 'x-nova-reauth': token } }); toast('User deleted.', 'success'); load(); } catch (e) { toast(errMessage(e), 'error'); } })}
                              >
                                Delete
                              </button>
                            </>
                          )}
                        </div>
                      </Td>
                    </tr>
                    {editing === u.id && (
                      <tr className="border-b border-dc-divider/60 bg-black/20">
                        <td colSpan={5} className="px-3 py-3">
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
                            <Field label="Username"><input className="dc-input" disabled={u.platformOwner} value={form.username || ''} onChange={(e) => setForm((f: any) => ({ ...f, username: e.target.value }))} /></Field>
                            <Field label="Email"><input className="dc-input" value={form.email || ''} onChange={(e) => setForm((f: any) => ({ ...f, email: e.target.value }))} /></Field>
                            <Field label="Display Name"><input className="dc-input" value={form.globalName || ''} onChange={(e) => setForm((f: any) => ({ ...f, globalName: e.target.value }))} /></Field>
                            <div className="flex items-end gap-2 pb-2">
                              <button className="dc-btn dc-btn-primary !py-1.5" onClick={() => void save(u.id)}>Save</button>
                              <button className="dc-btn dc-btn-ghost !py-1.5" onClick={() => setEditing(null)}>Cancel</button>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
            {users.length === 0 && <div className="py-4 text-center text-sm text-dc-textMuted">No users found.</div>}
          </div>
        )}
      </Panel>
    </>
  );
}

// ---------------- Servers ----------------

function Servers({ withReauth, initialGuildId, onClose }: { withReauth: (run: (token: string) => Promise<void>) => void; initialGuildId?: string; onClose: () => void }) {
  const toast = useStore((s) => s.toast);
  const [q, setQ] = useState('');
  const [guilds, setGuilds] = useState<any[] | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [viewing, setViewing] = useState<any | null>(null);
  const load = useCallback(() => {
    api(`/api/owner/guilds${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ''}`)
      .then((res) => setGuilds(res.guilds || []))
      .catch((e) => toast(errMessage(e), 'error'));
  }, [q, toast]);
  useEffect(() => {
    const t = window.setTimeout(load, 200);
    return () => window.clearTimeout(t);
  }, [load]);

  useEffect(() => {
    if (initialGuildId) void openGuild(initialGuildId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialGuildId]);

  const openGuild = async (id: string) => {
    try {
      const res = await api(`/api/owner/guilds/${id}`);
      setViewing(res.guild);
    } catch (e) {
      toast(errMessage(e), 'error');
    }
  };

  const openInApp = async (id: string) => {
    try {
      await useStore.getState().refetchGuild(id);
      if (!useStore.getState().guilds[id]) await useStore.getState().bootstrap();
      useStore.getState().selectGuild(id);
      onClose();
    } catch (e) {
      toast(errMessage(e), 'error');
    }
  };

  return (
    <>
      <H2>Servers — all servers</H2>
      <Panel>
        <input className="dc-input mb-3" placeholder="Search servers by name or ID" value={q} onChange={(e) => setQ(e.target.value)} />
        {!guilds ? (
          <div className="flex justify-center py-6"><Spinner /></div>
        ) : guilds.length === 0 ? (
          <div className="text-sm text-dc-textMuted">No servers found.</div>
        ) : (
          <div className="dc-scroll-thin max-h-[58vh] overflow-auto">
            <table className="w-full min-w-[680px] border-collapse">
              <thead>
                <tr className="border-b border-dc-divider">
                  <Th>Server</Th>
                  <Th>Owner</Th>
                  <Th>Members</Th>
                  <Th>Actions</Th>
                </tr>
              </thead>
              <tbody>
                {guilds.map((g) => (
                  <tr key={g.id} className="border-b border-dc-divider/60">
                    <Td>
                      <div className="flex items-center gap-2">
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-md bg-dc-rail text-[10px] font-bold text-dc-header">{g.icon ? <img src={g.icon} alt="" className="h-full w-full object-cover" /> : g.name.slice(0, 2).toUpperCase()}</span>
                        {renaming === g.id ? (
                          <span className="flex items-center gap-1">
                            <input autoFocus className="dc-input !w-44 !py-1" value={name} onChange={(e) => setName(e.target.value)} />
                            <button className="dc-btn dc-btn-primary !px-2 !py-1 text-[11px]" onClick={async () => { try { await api(`/api/owner/guilds/${g.id}`, { method: 'PATCH', body: { name } }); toast('Server renamed.', 'success'); setRenaming(null); load(); } catch (e) { toast(errMessage(e), 'error'); } }}>Save</button>
                          </span>
                        ) : (
                          <span className="min-w-0">
                            <span className="block truncate font-medium text-dc-header">{g.name}</span>
                            <span className="block truncate text-xs text-dc-textMuted">{g.id} · {g.channelCount} channels</span>
                          </span>
                        )}
                      </div>
                    </Td>
                    <Td className="text-xs">@{g.owner?.username}</Td>
                    <Td className="text-xs">{g.memberCount}</Td>
                    <Td>
                      <div className="flex flex-wrap gap-1">
                        <button className="dc-btn dc-btn-secondary !px-2 !py-1 text-[11px]" onClick={() => void openGuild(g.id)}>Spectate</button>
                        <button className="dc-btn dc-btn-secondary !px-2 !py-1 text-[11px]" onClick={() => void openInApp(g.id)}>Open</button>
                        <button className="dc-btn dc-btn-secondary !px-2 !py-1 text-[11px]" onClick={() => { setRenaming(g.id); setName(g.name); }}>Rename</button>
                        <button className="dc-btn dc-btn-secondary !px-2 !py-1 text-[11px]" onClick={() => { const userId = window.prompt('New owner user ID (must be a member of this server):'); if (!userId) return; withReauth(async (token) => { try { await api(`/api/owner/guilds/${g.id}/transfer`, { method: 'POST', body: { userId }, headers: { 'x-nova-reauth': token } }); toast('Ownership transferred.', 'success'); load(); } catch (e) { toast(errMessage(e), 'error'); } }); }}>Transfer</button>
                        <button className="dc-btn dc-btn-danger !px-2 !py-1 text-[11px]" onClick={() => withReauth(async (token) => { if (!window.confirm(`Delete server "${g.name}"? This can not be undone.`)) return; try { await api(`/api/owner/guilds/${g.id}`, { method: 'DELETE', headers: { 'x-nova-reauth': token } }); toast('Server deleted.', 'success'); load(); } catch (e) { toast(errMessage(e), 'error'); } })}>Delete</button>
                      </div>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      {viewing && (
        <Panel>
          <div className="mb-3 flex items-center justify-between gap-2">
            <div>
              <div className="text-base font-bold text-dc-header">Spectating: {viewing.name}</div>
              <div className="text-xs text-dc-textMuted">{viewing.memberCount} members · {viewing.channels.length} channels · owner @{viewing.members.find((m: any) => m.user.id === viewing.ownerId)?.user.username || viewing.ownerId}</div>
            </div>
            <button className="dc-btn dc-btn-ghost !px-2 !py-1 text-xs" onClick={() => setViewing(null)}>Close</button>
          </div>
          {viewing.description && <p className="mb-3 text-sm text-dc-text">{viewing.description}</p>}
          <div className="mb-1 text-[11px] font-bold uppercase tracking-wide text-dc-textMuted">Channels</div>
          <div className="mb-3 flex flex-wrap gap-1.5">
            {viewing.channels.filter((c: any) => c.type !== 4).map((c: any) => (
              <span key={c.id} className="rounded bg-black/25 px-2 py-0.5 text-xs text-dc-text">{c.type === 2 ? '🔊' : c.type === 13 ? '📣' : c.type === 15 ? '💬' : '#'} {c.name}</span>
            ))}
          </div>
          <div className="mb-1 text-[11px] font-bold uppercase tracking-wide text-dc-textMuted">Roles</div>
          <div className="flex flex-wrap gap-1.5">
            {viewing.roles.map((r: any) => (
              <span key={r.id} className="rounded bg-black/25 px-2 py-0.5 text-xs" style={{ color: r.color || '#b5bac1' }}>{r.name}</span>
            ))}
          </div>
        </Panel>
      )}
    </>
  );
}

// ---------------- Messages ----------------

function Messages({ withReauth }: { withReauth: (run: (token: string) => Promise<void>) => void }) {
  const toast = useStore((s) => s.toast);
  const [q, setQ] = useState('');
  const [authorId, setAuthorId] = useState('');
  const [guildId, setGuildId] = useState('');
  const [messages, setMessages] = useState<any[] | null>(null);
  const [purgeBefore, setPurgeBefore] = useState('');
  const [purgeGuild, setPurgeGuild] = useState('');
  const [purgeChannel, setPurgeChannel] = useState('');
  const [purgeAuthor, setPurgeAuthor] = useState('');

  const search = async () => {
    setMessages(null);
    try {
      const sp = new URLSearchParams();
      if (q.trim()) sp.set('q', q.trim());
      if (authorId.trim()) sp.set('authorId', authorId.trim());
      if (guildId.trim()) sp.set('guildId', guildId.trim());
      const res = await api(`/api/owner/messages?${sp.toString()}`);
      setMessages(res.messages || []);
    } catch (e) {
      toast(errMessage(e), 'error');
      setMessages([]);
    }
  };
  useEffect(() => {
    void search();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <>
      <H2>Messages</H2>
      <Panel>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <Field label="Content contains"><input className="dc-input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search text" onKeyDown={(e) => e.key === 'Enter' && void search()} /></Field>
          <Field label="Author user ID"><input className="dc-input" value={authorId} onChange={(e) => setAuthorId(e.target.value)} placeholder="User ID" /></Field>
          <Field label="Server ID"><input className="dc-input" value={guildId} onChange={(e) => setGuildId(e.target.value)} placeholder="Server ID" /></Field>
        </div>
        <button className="dc-btn dc-btn-primary !py-1.5" onClick={() => void search()}>Search</button>
      </Panel>
      <Panel>
        <div className="mb-2 text-sm font-semibold text-dc-header">Bulk purge</div>
        <p className="mb-3 text-xs text-dc-textMuted">Deletes every message that matches all filled filters. Needs re-authentication.</p>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
          <Field label="Server ID"><input className="dc-input" value={purgeGuild} onChange={(e) => setPurgeGuild(e.target.value)} /></Field>
          <Field label="Channel ID"><input className="dc-input" value={purgeChannel} onChange={(e) => setPurgeChannel(e.target.value)} /></Field>
          <Field label="Author user ID"><input className="dc-input" value={purgeAuthor} onChange={(e) => setPurgeAuthor(e.target.value)} /></Field>
          <Field label="Before date"><input type="date" className="dc-input" value={purgeBefore} onChange={(e) => setPurgeBefore(e.target.value)} /></Field>
        </div>
        <button
          className="dc-btn dc-btn-danger !py-1.5"
          onClick={() =>
            withReauth(async (token) => {
              if (!window.confirm('Purge matching messages? This can not be undone.')) return;
              try {
                const res = await api('/api/owner/messages/purge', {
                  method: 'POST',
                  body: {
                    guildId: purgeGuild.trim() || undefined,
                    channelId: purgeChannel.trim() || undefined,
                    authorId: purgeAuthor.trim() || undefined,
                    before: purgeBefore ? new Date(purgeBefore).toISOString() : undefined,
                  },
                  headers: { 'x-nova-reauth': token },
                });
                toast(`Purged ${res.count} message${res.count === 1 ? '' : 's'}.`, 'success');
                void search();
              } catch (e) {
                toast(errMessage(e), 'error');
              }
            })
          }
        >
          Purge Messages
        </button>
      </Panel>
      <Panel>
        {!messages ? (
          <div className="flex justify-center py-6"><Spinner /></div>
        ) : messages.length === 0 ? (
          <div className="text-sm text-dc-textMuted">No messages found.</div>
        ) : (
          <div className="dc-scroll-thin max-h-[48vh] space-y-1 overflow-y-auto">
            {messages.map((m) => (
              <div key={m.id} className="flex items-start gap-3 rounded bg-[#313338] px-3 py-2">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-2 text-xs text-dc-textMuted">
                    <span className="font-semibold text-dc-text">{m.author.globalName || m.author.username}</span>
                    <span>@{m.author.username}</span>
                    <span>· {m.channelName ? `#${m.channelName}` : m.channelId}</span>
                    <span>· {new Date(m.createdAt).toLocaleString()}</span>
                  </div>
                  <div className="mt-0.5 whitespace-pre-wrap break-words text-sm text-dc-text">{m.content || <span className="italic text-dc-textMuted">(empty / attachment)</span>}</div>
                </div>
                <button
                  className="dc-btn dc-btn-danger shrink-0 !px-2 !py-1 text-[11px]"
                  onClick={() => withReauth(async (token) => { try { await api(`/api/owner/messages/${m.id}`, { method: 'DELETE', headers: { 'x-nova-reauth': token } }); toast('Message deleted.', 'success'); setMessages((cur) => (cur || []).filter((x) => x.id !== m.id)); } catch (e) { toast(errMessage(e), 'error'); } })}
                >
                  Delete
                </button>
              </div>
            ))}
          </div>
        )}
      </Panel>
    </>
  );
}

// ---------------- Moderation ----------------

function Moderation() {
  const toast = useStore((s) => s.toast);
  const [bans, setBans] = useState<any[] | null>(null);
  const [userId, setUserId] = useState('');
  const [reason, setReason] = useState('');
  const load = () => api('/api/owner/bans').then((res) => setBans(res.bans || [])).catch((e) => toast(errMessage(e), 'error'));
  useEffect(() => { load(); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <>
      <H2>Moderation — global bans</H2>
      <Panel>
        <div className="mb-3 flex flex-wrap items-end gap-2">
          <Field label="User ID"><input className="dc-input w-56" value={userId} onChange={(e) => setUserId(e.target.value)} placeholder="User ID to ban" /></Field>
          <Field label="Reason"><input className="dc-input w-64" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={512} /></Field>
          <button
            className="dc-btn dc-btn-danger mb-4"
            disabled={!userId.trim()}
            onClick={async () => {
              try {
                await api('/api/owner/bans', { method: 'POST', body: { userId: userId.trim(), reason: reason.trim() || null } });
                setUserId('');
                setReason('');
                toast('User banned from Nova.', 'success');
                load();
              } catch (e) {
                toast(errMessage(e), 'error');
              }
            }}
          >
            Ban User
          </button>
        </div>
        {!bans ? (
          <div className="flex justify-center py-6"><Spinner /></div>
        ) : bans.length === 0 ? (
          <div className="text-sm text-dc-textMuted">No platform bans.</div>
        ) : (
          <div className="space-y-1">
            {bans.map((b) => (
              <div key={b.user.id} className="flex items-center gap-3 rounded bg-[#313338] px-3 py-2">
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium text-dc-header">{b.user.globalName || b.user.username} <span className="font-normal text-dc-textMuted">@{b.user.username}</span></div>
                  <div className="text-xs text-dc-textMuted">{b.reason || 'No reason provided'} · {new Date(b.createdAt).toLocaleString()} · by @{b.moderator?.username || 'system'}</div>
                </div>
                <button className="dc-btn dc-btn-secondary !px-2 !py-1 text-xs" onClick={async () => { try { await api(`/api/owner/bans/${b.user.id}`, { method: 'DELETE' }); toast('User unbanned.', 'success'); load(); } catch (e) { toast(errMessage(e), 'error'); } }}>Unban</button>
              </div>
            ))}
          </div>
        )}
      </Panel>
    </>
  );
}

// ---------------- Audit log ----------------

function AuditLog() {
  const toast = useStore((s) => s.toast);
  const [logs, setLogs] = useState<any[] | null>(null);
  const load = () => api('/api/owner/audit-logs?limit=200').then((res) => setLogs(res.logs || [])).catch((e) => toast(errMessage(e), 'error'));
  useEffect(() => { load(); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <>
      <H2>Platform Audit Log</H2>
      <Panel>
        <div className="mb-3 flex items-center justify-between">
          <span className="text-xs text-dc-textMuted">Append-only. Every owner action is recorded with actor, target, diff and IP.</span>
          <button className="dc-btn dc-btn-secondary !px-2 !py-1 text-xs" onClick={load}>Refresh</button>
        </div>
        {!logs ? (
          <div className="flex justify-center py-6"><Spinner /></div>
        ) : logs.length === 0 ? (
          <div className="text-sm text-dc-textMuted">No platform audit entries yet.</div>
        ) : (
          <div className="dc-scroll-thin max-h-[62vh] space-y-1 overflow-y-auto">
            {logs.map((l) => (
              <div key={l.id} className="rounded bg-[#313338] px-3 py-2">
                <div className="flex flex-wrap items-baseline gap-x-2 text-sm">
                  <span className="rounded bg-dc-blurple/30 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[#c9cdfb]">{l.action}</span>
                  <span className="font-semibold text-dc-header">{l.actor ? l.actor.globalName || l.actor.username : 'CLI / system'}</span>
                  {l.targetType && <span className="text-dc-textMuted">{l.targetType}</span>}
                  {l.targetId && <span className="font-mono text-xs text-dc-textMuted">{l.targetId}</span>}
                  <span className="ml-auto text-[11px] text-dc-textMuted">{new Date(l.createdAt).toLocaleString()}{l.ip ? ` · ${l.ip}` : ''}</span>
                </div>
                {(l.before || l.after) && (
                  <div className="mt-1 grid grid-cols-1 gap-1 sm:grid-cols-2">
                    {l.before && <pre className="overflow-x-auto rounded bg-black/25 p-1.5 text-[11px] text-[#ffb3b5]">- {JSON.stringify(l.before)}</pre>}
                    {l.after && <pre className="overflow-x-auto rounded bg-black/25 p-1.5 text-[11px] text-[#a8f0c0]">+ {JSON.stringify(l.after)}</pre>}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </Panel>
    </>
  );
}

// ---------------- System ----------------

function SystemPanel() {
  const toast = useStore((s) => s.toast);
  const [sys, setSys] = useState<{ maintenance: boolean; readOnly: boolean; version: string; node: string } | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const load = () => api('/api/owner/system').then(setSys).catch((e) => toast(errMessage(e), 'error'));
  useEffect(() => { load(); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <>
      <H2>System</H2>
      <Panel>
        <div className="mb-2 text-sm font-semibold text-dc-header">Broadcast banner</div>
        <p className="mb-3 text-xs text-dc-textMuted">Sends a toast to every connected client right now.</p>
        <div className="flex flex-wrap gap-2">
          <input className="dc-input flex-1" value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Message to send to all clients" maxLength={300} />
          <button
            className="dc-btn dc-btn-primary"
            disabled={!message.trim() || busy}
            onClick={async () => {
              setBusy(true);
              try {
                const res = await api('/api/owner/system/broadcast', { method: 'POST', body: { message } });
                toast(`Broadcast sent to ${res.delivered} connection${res.delivered === 1 ? '' : 's'}.`, 'success');
                setMessage('');
              } catch (e) {
                toast(errMessage(e), 'error');
              } finally {
                setBusy(false);
              }
            }}
          >
            Send Broadcast
          </button>
        </div>
      </Panel>
      <Panel>
        <div className="mb-2 text-sm font-semibold text-dc-header">Maintenance mode</div>
        <p className="mb-3 text-xs text-dc-textMuted">When on, only the Nova Owner can use the API. Everyone else gets a 503 maintenance response.</p>
        <div className="flex items-center gap-3">
          <button
            className={clsx('dc-btn', sys?.maintenance ? 'dc-btn-danger' : 'dc-btn-primary')}
            disabled={!sys}
            onClick={async () => {
              if (!sys) return;
              try {
                const res = await api('/api/owner/system/maintenance', { method: 'POST', body: { enabled: !sys.maintenance } });
                setSys({ ...sys, maintenance: res.maintenance });
                toast(res.maintenance ? 'Maintenance mode enabled.' : 'Maintenance mode disabled.', 'success');
              } catch (e) {
                toast(errMessage(e), 'error');
              }
            }}
          >
            {sys?.maintenance ? 'Disable Maintenance Mode' : 'Enable Maintenance Mode'}
          </button>
          <span className="text-sm text-dc-textMuted">Status: <span className={clsx('font-semibold', sys?.maintenance ? 'text-dc-danger' : 'text-dc-success')}>{sys ? (sys.maintenance ? 'Under maintenance' : 'Live') : '…'}</span></span>
        </div>
      </Panel>
      <Panel>
        <div className="mb-2 text-sm font-semibold text-dc-header">Runtime</div>
        <div className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-3">
          <div><span className="text-dc-textMuted">Version:</span> {sys?.version || '1.0.0'}</div>
          <div><span className="text-dc-textMuted">Node:</span> {sys?.node || '…'}</div>
          <div><span className="text-dc-textMuted">DB check:</span> <button className="text-dc-textLink hover:underline" onClick={async () => { try { const h = await api('/api/health'); toast(h.db ? 'Database is healthy.' : 'Database check failed.', h.db ? 'success' : 'error'); } catch (e) { toast(errMessage(e), 'error'); } }}>Run check</button></div>
        </div>
      </Panel>
    </>
  );
}
