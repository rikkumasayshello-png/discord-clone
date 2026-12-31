import React, { useEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import { CHANNEL_TYPES, CHANNEL_TYPE_NAMES, Permissions, hasPermission, type Channel, type Guild } from '@discord-clone/shared';
import { useStore } from '../store/useStore';
import { Modal, Field, Spinner, ConfirmModal } from '../components/common';
import { api, del, errMessage, post, patch, uploadAttachments } from '../lib/api';
import { ChannelIcon } from '../components/ChannelSidebar';
import { DiscordLogo } from '../components/ServerRail';

// ============================================================
// Create / Join / Discover server
// ============================================================

type CreateTab = 'menu' | 'create' | 'join' | 'template' | 'discover';

export function CreateServerModal({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<CreateTab>('menu');
  return (
    <Modal title={tab === 'menu' ? 'Add a Server' : tab === 'create' ? 'Create a Server' : tab === 'join' ? 'Join a Server' : tab === 'template' ? 'Create a Server from a Template' : 'Explore Public Servers'} onClose={onClose} width={tab === 'discover' ? 600 : 460} noPadding={tab === 'menu'}>
      {tab === 'menu' && (
        <div className="p-4">
          <button onClick={() => setTab('create')} className="group mb-2 flex w-full items-center justify-between rounded-lg px-3 py-3 text-left transition-colors hover:bg-dc-channelHover">
            <div>
              <div className="text-[16px] font-semibold text-dc-header">Create My Own</div>
              <div className="text-[13px] text-dc-textMuted">Your server is where you and your friends hang out. Make yours and start talking.</div>
            </div>
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-dc-success text-white">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
            </span>
          </button>
          <button onClick={() => setTab('join')} className="group mb-2 flex w-full items-center justify-between rounded-lg px-3 py-3 text-left transition-colors hover:bg-dc-channelHover">
            <div>
              <div className="text-[16px] font-semibold text-dc-header">Join a Server</div>
              <div className="text-[13px] text-dc-textMuted">Enter an invite below to join an existing server.</div>
            </div>
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-dc-blurple text-white">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M10 13a5 5 0 0 0 7.07 0l3-3A5 5 0 0 0 13 3l-1.5 1.5M14 11a5 5 0 0 0-7.07 0l-3 3A5 5 0 0 0 11 21l1.5-1.5" /></svg>
            </span>
          </button>
          <button onClick={() => setTab('template')} className="group mb-2 flex w-full items-center justify-between rounded-lg px-3 py-3 text-left transition-colors hover:bg-dc-channelHover">
            <div>
              <div className="text-[16px] font-semibold text-dc-header">Create from a Template</div>
              <div className="text-[13px] text-dc-textMuted">Start with a ready-made community layout using a template code.</div>
            </div>
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#3ba55c] text-white">📋</span>
          </button>
          <button onClick={() => setTab('discover')} className="group flex w-full items-center justify-between rounded-lg px-3 py-3 text-left transition-colors hover:bg-dc-channelHover">
            <div>
              <div className="text-[16px] font-semibold text-dc-header">Explore Public Servers</div>
              <div className="text-[13px] text-dc-textMuted">Find a community that matches your interests.</div>
            </div>
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-dc-idle text-[#232428]">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><circle cx="12" cy="12" r="9" /><polygon points="15.5 8.5 13.5 13.5 8.5 15.5 10.5 10.5 15.5 8.5" fill="currentColor" /></svg>
            </span>
          </button>
        </div>
      )}
      {tab === 'create' && <CreateServerForm onClose={onClose} onBack={() => setTab('menu')} />}
      {tab === 'join' && <JoinServerForm onClose={onClose} onBack={() => setTab('menu')} />}
      {tab === 'template' && <TemplateServerForm onClose={onClose} onBack={() => setTab('menu')} />}
      {tab === 'discover' && <DiscoverServers onClose={onClose} onBack={() => setTab('menu')} />}
    </Modal>
  );
}

function CreateServerForm({ onClose, onBack }: { onClose: () => void; onBack: () => void }) {
  const toast = useStore((s) => s.toast);
  const [name, setName] = useState('');
  const [icon, setIcon] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const submit = async () => {
    if (name.trim().length < 2) {
      toast('Server name must be between 2 and 100 characters.', 'error');
      return;
    }
    setBusy(true);
    try {
      const res = await post<{ guild: Guild }>('/api/guilds', { name: name.trim(), icon });
      if (res?.guild) useStore.getState().addGuild(res.guild, true);
      onClose();
    } catch (e) {
      toast(errMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="p-2">
      <p className="mb-4 text-center text-[14px] text-dc-textMuted">Give your new server a personality with a name and an icon. You can always change it later.</p>
      <div className="flex flex-col items-center">
        <button type="button" onClick={() => fileRef.current?.click()} className="relative mb-4 flex h-20 w-20 items-center justify-center overflow-hidden rounded-full border-2 border-dashed border-dc-textMuted bg-dc-channel text-dc-textMuted hover:border-dc-header hover:text-dc-header" title="Upload icon">
          {icon ? <img src={icon} alt="" className="h-full w-full object-cover" /> : <span className="text-xs font-semibold uppercase">Upload</span>}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            try {
              const up = await uploadAttachments([f]);
              if (up[0]) setIcon(up[0].url);
            } catch (err) {
              toast(errMessage(err), 'error');
            }
          }}
        />
      </div>
      <Field label="Server Name" required>
        <input autoFocus className="dc-input" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} placeholder="My Cool Server" onKeyDown={(e) => e.key === 'Enter' && void submit()} />
      </Field>
      <div className="mt-2 flex items-center justify-between">
        <button className="dc-btn dc-btn-ghost" onClick={onBack}>Back</button>
        <button className="dc-btn dc-btn-primary" disabled={busy} onClick={() => void submit()}>{busy ? <Spinner size={16} /> : null}Create</button>
      </div>
    </div>
  );
}

function extractInviteCode(raw: string) {
  const s = raw.trim();
  const m = s.match(/(?:discord\.gg\/|discord\.com\/invite\/|discord-clone\.gg\/|invite\/)([a-zA-Z0-9-]+)/);
  if (m) return m[1];
  return s.split('/').filter(Boolean).pop() || s;
}

function JoinServerForm({ onClose, onBack }: { onClose: () => void; onBack: () => void }) {
  const toast = useStore((s) => s.toast);
  const [value, setValue] = useState('');
  const [preview, setPreview] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);

  const lookup = async () => {
    const code = extractInviteCode(value);
    if (!code) return;
    setChecking(true);
    setError(null);
    setPreview(null);
    try {
      const inv = await api(`/api/invites/${encodeURIComponent(code)}`);
      setPreview(inv);
    } catch (e) {
      setError(errMessage(e));
    } finally {
      setChecking(false);
    }
  };

  const accept = async () => {
    if (!preview) return;
    setBusy(true);
    try {
      const res = await post(`/api/invites/${preview.code}`);
      if (res?.guild) useStore.getState().addGuild(res.guild, false);
      if (res?.guild) {
        const ch = res.channel;
        if (ch) useStore.setState({ activeGuildId: res.guild.id, activeChannelId: ch.id, view: 'guild', threadOpen: undefined } as any);
        else useStore.getState().selectGuild(res.guild.id);
      }
      toast(`Joined ${preview.guild?.name}.`, 'success');
      onClose();
    } catch (e) {
      toast(errMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="p-2">
      <p className="mb-3 text-[14px] text-dc-textMuted">Enter an invite link or code below to join an existing server.</p>
      <Field label="Invite Link or Code" required hint="Invites look like discord.gg/discord-clone or just discord-clone.">
        <div className="flex gap-2">
          <input autoFocus className="dc-input flex-1" value={value} onChange={(e) => { setValue(e.target.value); setPreview(null); setError(null); }} placeholder="discord-clone" onKeyDown={(e) => e.key === 'Enter' && void lookup()} />
          <button className="dc-btn dc-btn-primary" disabled={!value.trim() || checking} onClick={() => void lookup()}>{checking ? <Spinner size={16} /> : 'Check'}</button>
        </div>
      </Field>
      {error && <div className="mb-3 rounded bg-dc-danger/15 px-3 py-2 text-sm text-dc-danger">{error}</div>}
      {preview && (
        <div className="mb-3 rounded-lg bg-dc-channel p-4 text-center">
          <div className="mx-auto mb-2 flex h-16 w-16 items-center justify-center overflow-hidden rounded-2xl bg-dc-rail text-xl font-bold text-dc-header">
            {preview.guild?.icon ? <img src={preview.guild.icon} alt="" className="h-full w-full object-cover" /> : preview.guild?.name?.slice(0, 2).toUpperCase()}
          </div>
          <div className="text-lg font-semibold text-dc-header">{preview.guild?.name}</div>
          {preview.guild?.description && <div className="mx-auto mt-1 max-w-sm text-sm text-dc-textMuted">{preview.guild.description}</div>}
          <div className="mt-2 text-xs text-dc-textMuted">{preview.approximateMemberCount ?? preview.guild?.memberCount ?? 0} members · {preview.approximatePresenceCount ?? 0} online</div>
        </div>
      )}
      <div className="mt-2 flex items-center justify-between">
        <button className="dc-btn dc-btn-ghost" onClick={onBack}>Back</button>
        <button className="dc-btn dc-btn-primary" disabled={!preview || busy} onClick={() => void accept()}>{busy ? <Spinner size={16} /> : null}Join Server</button>
      </div>
    </div>
  );
}

function TemplateServerForm({ onClose, onBack }: { onClose: () => void; onBack: () => void }) {
  const toast = useStore((s) => s.toast);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (name.trim().length < 2 || !code.trim()) return;
    setBusy(true);
    try {
      const res = await post<{ guild: Guild }>('/api/guilds', { name: name.trim(), template: code.trim() });
      if (res?.guild) useStore.getState().addGuild(res.guild, true);
      toast('Server created from template.', 'success');
      onClose();
    } catch (e) {
      toast(errMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="p-2">
      <p className="mb-3 text-[14px] text-dc-textMuted">Server owners can export a template code from Server Settings → Template. Enter that code here with a name for your new server.</p>
      <Field label="Template Code" required>
        <input autoFocus className="dc-input" value={code} onChange={(e) => setCode(e.target.value)} placeholder="e.g. aBcDeFgHiJ" />
      </Field>
      <Field label="Server Name" required>
        <input className="dc-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="My Community" />
      </Field>
      <div className="mt-2 flex items-center justify-between">
        <button className="dc-btn dc-btn-ghost" onClick={onBack}>Back</button>
        <button className="dc-btn dc-btn-primary" disabled={busy || !code.trim() || name.trim().length < 2} onClick={() => void submit()}>{busy ? <Spinner size={16} /> : null}Create Server</button>
      </div>
    </div>
  );
}

function DiscoverServers({ onClose, onBack }: { onClose: () => void; onBack: () => void }) {
  const toast = useStore((s) => s.toast);
  const joined = useStore((s) => s.guildOrder);
  const [q, setQ] = useState('');
  const [list, setList] = useState<any[] | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = async (query = '') => {
    try {
      const res = await api(`/api/guilds/discoverable${query ? `?q=${encodeURIComponent(query)}` : ''}`);
      setList(res.guilds || []);
    } catch (e) {
      toast(errMessage(e), 'error');
      setList([]);
    }
  };
  useEffect(() => {
    void load();
  }, []);

  const join = async (g: any) => {
    setBusyId(g.id);
    try {
      const res = await post<{ guild: Guild }>(`/api/guilds/${g.id}/join`);
      if (res?.guild) useStore.getState().addGuild(res.guild, true);
      toast(`Joined ${g.name}.`, 'success');
      onClose();
    } catch (e) {
      toast(errMessage(e), 'error');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="p-2">
      <div className="mb-3 flex gap-2">
        <input className="dc-input flex-1" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search public servers" onKeyDown={(e) => e.key === 'Enter' && void load(q)} />
        <button className="dc-btn dc-btn-primary" onClick={() => void load(q)}>Search</button>
      </div>
      {!list ? (
        <div className="flex justify-center py-8"><Spinner /></div>
      ) : list.length === 0 ? (
        <div className="py-8 text-center text-sm text-dc-textMuted">No public servers found. Ask an owner to enable “Discoverable” in Server Settings, or use an invite.</div>
      ) : (
        <div className="space-y-2">
          {list.map((g) => (
            <div key={g.id} className="flex items-center gap-3 rounded-lg bg-dc-channel p-3">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-dc-rail text-sm font-bold text-dc-header">
                {g.icon ? <img src={g.icon} alt="" className="h-full w-full object-cover" /> : g.name.slice(0, 2).toUpperCase()}
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-[15px] font-semibold text-dc-header">{g.name}</div>
                <div className="truncate text-xs text-dc-textMuted">{g.memberCount} members{g.description ? ` · ${g.description}` : ''}</div>
              </div>
              {joined.includes(g.id) ? (
                <span className="text-xs font-medium text-dc-success">Joined</span>
              ) : (
                <button className="dc-btn dc-btn-primary !px-3 !py-1.5 text-[13px]" disabled={busyId === g.id} onClick={() => void join(g)}>
                  {busyId === g.id ? <Spinner size={14} /> : 'Join'}
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      <div className="mt-3 flex justify-start">
        <button className="dc-btn dc-btn-ghost" onClick={onBack}>Back</button>
      </div>
    </div>
  );
}

// ============================================================
// Create / Edit channel
// ============================================================

export function ChannelModal({ data, onClose }: { data: { mode: 'create' | 'edit'; guildId: string; type?: number; parentId?: string | null; channelId?: string }; onClose: () => void }) {
  const guild = useStore((s) => s.guilds[data.guildId]);
  const toast = useStore((s) => s.toast);
  const mode = data.mode;
  const existing: Channel | null = useMemo(() => {
    if (mode !== 'edit' || !data.channelId || !guild) return null;
    return guild.channels.find((c) => c.id === data.channelId) || guild.channels.flatMap((c) => c.threads || []).find((t) => t.id === data.channelId) || null;
  }, [mode, data.channelId, guild]);

  const [name, setName] = useState(existing?.name || '');
  const [type, setType] = useState<number>(existing?.type ?? data.type ?? CHANNEL_TYPES.TEXT);
  const [topic, setTopic] = useState(existing?.topic || '');
  const [parentId, setParentId] = useState<string>(existing?.parentId || data.parentId || '');
  const [nsfw, setNsfw] = useState(Boolean(existing?.nsfw));
  const [slowmode, setSlowmode] = useState(existing?.rateLimitPerUser || 0);
  const [userLimit, setUserLimit] = useState(existing?.userLimit || 0);
  const [bitrate, setBitrate] = useState(existing?.bitrate || 64000);
  const [locked, setLocked] = useState(Boolean(existing?.locked));
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<'general' | 'permissions'>('general');

  const categories = guild ? guild.channels.filter((c) => c.type === CHANNEL_TYPES.CATEGORY) : [];
  const isCategory = type === CHANNEL_TYPES.CATEGORY;
  const isVoice = type === CHANNEL_TYPES.VOICE || type === CHANNEL_TYPES.STAGE;

  const save = async () => {
    if (!name.trim()) {
      toast('Channel name is required.', 'error');
      return;
    }
    setBusy(true);
    try {
      if (mode === 'create') {
        const res = await post<{ channel: Channel }>(`/api/guilds/${data.guildId}/channels`, {
          name: name.trim(),
          type,
          parentId: parentId || null,
          topic: topic || null,
          nsfw,
          rateLimitPerUser: slowmode,
          userLimit: isVoice ? Number(userLimit) : undefined,
          bitrate: isVoice ? Number(bitrate) : undefined,
        });
        if (res?.channel && !isCategory && !isVoice) {
          useStore.getState().selectChannel(res.channel.id, { guildId: data.guildId });
        }
        toast(isCategory ? 'Category created.' : `Channel created.`, 'success');
      } else if (existing) {
        await patch(`/api/channels/${existing.id}`, {
          name: name.trim(),
          topic: topic || null,
          parentId: parentId || null,
          nsfw,
          rateLimitPerUser: Number(slowmode) || 0,
          ...(isVoice ? { userLimit: Number(userLimit) || 0, bitrate: Number(bitrate) || 64000 } : {}),
          locked,
        });
        toast('Channel updated.', 'success');
      }
      onClose();
    } catch (e) {
      toast(errMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={mode === 'create' ? (isCategory ? 'Create Category' : 'Create Channel') : `Edit ${isCategory ? 'Category' : 'Channel'}`}
      onClose={onClose}
      width={mode === 'edit' && !isCategory ? 560 : 460}
      footer={
        <>
          <button className="dc-btn dc-btn-ghost" onClick={onClose}>Cancel</button>
          <button className="dc-btn dc-btn-primary" disabled={busy} onClick={() => void save()}>{busy ? <Spinner size={16} /> : null}{mode === 'create' ? 'Create' : 'Save Changes'}</button>
        </>
      }
    >
      {mode === 'edit' && !isCategory && (
        <div className="mb-3 flex gap-4 border-b border-dc-divider text-sm font-medium">
          <button className={clsx('pb-2', tab === 'general' ? 'border-b-2 border-dc-header text-dc-header' : 'text-dc-textMuted hover:text-dc-text')} onClick={() => setTab('general')}>General</button>
          <button className={clsx('pb-2', tab === 'permissions' ? 'border-b-2 border-dc-header text-dc-header' : 'text-dc-textMuted hover:text-dc-text')} onClick={() => setTab('permissions')}>Permissions</button>
        </div>
      )}
      {tab === 'permissions' && existing ? (
        <ChannelPermissions channel={existing} guild={guild!} />
      ) : (
        <>
          {mode === 'create' && (
            <Field label="Channel Type">
              <div className="grid grid-cols-2 gap-2">
                {[
                  [CHANNEL_TYPES.TEXT, 'Text'],
                  [CHANNEL_TYPES.VOICE, 'Voice'],
                  [CHANNEL_TYPES.ANNOUNCEMENT, 'Announcement'],
                  [CHANNEL_TYPES.STAGE, 'Stage'],
                  [CHANNEL_TYPES.FORUM, 'Forum'],
                  [CHANNEL_TYPES.RULES, 'Rules'],
                  [CHANNEL_TYPES.CATEGORY, 'Category'],
                ].map(([t, label]) => (
                  <label key={t} className={clsx('flex cursor-pointer items-center gap-2 rounded border px-3 py-2 text-sm', type === t ? 'border-dc-blurple bg-dc-blurple/10 text-dc-header' : 'border-dc-divider text-dc-textMuted hover:border-dc-textMuted')}>
                    <input type="radio" className="accent-dc-blurple" checked={type === t} onChange={() => setType(t as number)} />
                    {label}
                  </label>
                ))}
              </div>
            </Field>
          )}
          <Field label={isCategory ? 'Category Name' : 'Channel Name'} required>
            <div className="flex items-center gap-2">
              {!isCategory && <span className="text-dc-textMuted"><ChannelIcon type={type} /></span>}
              <input autoFocus className="dc-input flex-1" value={name} onChange={(e) => setName(e.target.value)} placeholder={isCategory ? 'New Category' : type === CHANNEL_TYPES.VOICE ? 'new-channel' : 'new-channel'} maxLength={100} />
            </div>
          </Field>
          {!isCategory && (
            <>
              <Field label="Channel Topic" hint={isVoice ? 'Shown at the top of the voice channel.' : 'Let people know what this channel is for. (1024 characters max)'}>
                <input className="dc-input" value={topic} onChange={(e) => setTopic(e.target.value)} maxLength={1024} />
              </Field>
              {mode === 'create' && (
                <Field label="Category">
                  <select className="dc-input" value={parentId} onChange={(e) => setParentId(e.target.value)}>
                    <option value="">No Category</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </Field>
              )}
              <div className="mb-3 flex items-center justify-between rounded bg-dc-channel px-3 py-2.5">
                <div>
                  <div className="text-sm font-medium text-dc-header">Age-Restricted Channel</div>
                  <div className="text-xs text-dc-textMuted">Members must confirm they are 18+ to view this channel.</div>
                </div>
                <input type="checkbox" className="h-4 w-4 accent-dc-blurple" checked={nsfw} onChange={(e) => setNsfw(e.target.checked)} />
              </div>
              {!isVoice && (
                <Field label="Slowmode" hint="Members without Manage Messages must wait this many seconds between messages. 0 disables slowmode.">
                  <input type="number" min={0} max={21600} className="dc-input" value={slowmode} onChange={(e) => setSlowmode(Number(e.target.value) || 0)} />
                </Field>
              )}
              {isVoice && (
                <div className="grid grid-cols-2 gap-3">
                  <Field label="User Limit" hint="0 = unlimited">
                    <input type="number" min={0} max={99} className="dc-input" value={userLimit} onChange={(e) => setUserLimit(Number(e.target.value) || 0)} />
                  </Field>
                  <Field label="Bitrate (bps)">
                    <input type="number" min={8000} max={384000} step={1000} className="dc-input" value={bitrate} onChange={(e) => setBitrate(Number(e.target.value) || 64000)} />
                  </Field>
                </div>
              )}
              {mode === 'edit' && !isVoice && (
                <div className="mb-2 flex items-center justify-between rounded bg-dc-channel px-3 py-2.5">
                  <div>
                    <div className="text-sm font-medium text-dc-header">Lock Channel</div>
                    <div className="text-xs text-dc-textMuted">Only members with Manage Messages can send messages.</div>
                  </div>
                  <input type="checkbox" className="h-4 w-4 accent-dc-blurple" checked={locked} onChange={(e) => setLocked(e.target.checked)} />
                </div>
              )}
            </>
          )}
          {mode === 'edit' && isCategory && (
            <Field label="Category">
              <div className="text-sm text-dc-textMuted">Rename the category above or delete it from the channel list context menu. Channels inside a deleted category are kept and moved out of it.</div>
            </Field>
          )}
        </>
      )}
    </Modal>
  );
}

const OVERWRITE_PERMS = ['VIEW_CHANNEL', 'SEND_MESSAGES', 'READ_MESSAGE_HISTORY', 'ADD_REACTIONS', 'ATTACH_FILES', 'EMBED_LINKS', 'MANAGE_MESSAGES', 'MANAGE_CHANNELS', 'MANAGE_ROLES', 'CREATE_INSTANT_INVITE', 'MENTION_EVERYONE', 'CONNECT', 'SPEAK', 'MUTE_MEMBERS', 'DEAFEN_MEMBERS', 'MOVE_MEMBERS'] as const;

function ChannelPermissions({ channel, guild }: { channel: Channel; guild: Guild }) {
  const toast = useStore((s) => s.toast);
  const [targetType, setTargetType] = useState<'ROLE' | 'MEMBER'>('ROLE');
  const [targetId, setTargetId] = useState<string>(guild.roles.find((r) => r.position === 0)?.id || guild.id);
  const [draft, setDraft] = useState<Record<string, 'allow' | 'deny' | 'neutral'>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const ow = channel.overwrites.find((o) => o.targetType === targetType && o.targetId === targetId);
    const next: Record<string, 'allow' | 'deny' | 'neutral'> = {};
    for (const p of OVERWRITE_PERMS) {
      const bit = Permissions[p];
      const allow = ow ? (BigInt(ow.allow) & bit) !== 0n : false;
      const deny = ow ? (BigInt(ow.deny) & bit) !== 0n : false;
      next[p] = allow ? 'allow' : deny ? 'deny' : 'neutral';
    }
    setDraft(next);
  }, [targetType, targetId, channel.id, JSON.stringify(channel.overwrites)]);

  const save = async () => {
    setBusy(true);
    try {
      let allow = 0n;
      let deny = 0n;
      for (const p of OVERWRITE_PERMS) {
        if (draft[p] === 'allow') allow |= Permissions[p];
        if (draft[p] === 'deny') deny |= Permissions[p];
      }
      if (allow === 0n && deny === 0n) {
        await api(`/api/channels/${channel.id}/permissions/${targetId}?type=${targetType === 'ROLE' ? 'role' : 'member'}`, { method: 'DELETE' });
      } else {
        await api(`/api/channels/${channel.id}/permissions/${targetId}`, { method: 'PUT', body: { type: targetType === 'ROLE' ? 'role' : 'member', allow: allow.toString(), deny: deny.toString() } });
      }
      toast('Permissions updated.', 'success');
    } catch (e) {
      toast(errMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <p className="mb-3 text-sm text-dc-textMuted">Channel permissions override the server roles. Choose a role or member, then allow or deny specific permissions.</p>
      <div className="mb-3 flex gap-2">
        <select className="dc-input w-28" value={targetType} onChange={(e) => { const t = e.target.value as 'ROLE' | 'MEMBER'; setTargetType(t); if (t === 'ROLE') setTargetId(guild.roles.find((r) => r.position === 0)?.id || guild.id); else setTargetId(guild.members?.[0]?.user.id || ''); }}>
          <option value="ROLE">Role</option>
          <option value="MEMBER">Member</option>
        </select>
        <select className="dc-input flex-1" value={targetId} onChange={(e) => setTargetId(e.target.value)}>
          {targetType === 'ROLE'
            ? guild.roles.slice().sort((a, b) => b.position - a.position).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)
            : (guild.members || []).map((m) => <option key={m.user.id} value={m.user.id}>{m.nick || m.user.globalName || m.user.username}</option>)}
        </select>
      </div>
      <div className="mb-3 max-h-[300px] space-y-1 overflow-y-auto pr-1 dc-scroll-thin">
        {OVERWRITE_PERMS.map((p) => {
          const val = draft[p] || 'neutral';
          return (
            <div key={p} className="flex items-center justify-between gap-2 rounded bg-dc-channel px-2 py-1.5 text-[13px]">
              <span className="text-dc-text">{p.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase())}</span>
              <div className="flex overflow-hidden rounded">
                {(['deny', 'neutral', 'allow'] as const).map((v) => (
                  <button key={v} onClick={() => setDraft((d) => ({ ...d, [p]: v }))} className={clsx('px-2 py-0.5 text-xs font-semibold transition-colors', val === v ? (v === 'allow' ? 'bg-dc-success text-white' : v === 'deny' ? 'bg-dc-danger text-white' : 'bg-dc-textMuted text-white') : 'bg-dc-inputBg text-dc-textMuted hover:text-dc-header')}>
                    {v === 'allow' ? '✓' : v === 'deny' ? '✕' : '/'}
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      <div className="flex justify-end">
        <button className="dc-btn dc-btn-primary" disabled={busy} onClick={() => void save()}>{busy ? <Spinner size={14} /> : null}Save Permissions</button>
      </div>
    </div>
  );
}

// ============================================================
// Invite modal
// ============================================================

export function InviteModal({ data, onClose }: { data: { guildId: string; channelId?: string }; onClose: () => void }) {
  const guild = useStore((s) => s.guilds[data.guildId]);
  const toast = useStore((s) => s.toast);
  const [channelId, setChannelId] = useState(data.channelId || guild?.channels.find((c) => c.type === CHANNEL_TYPES.TEXT)?.id || '');
  const [maxAge, setMaxAge] = useState(86400);
  const [maxUses, setMaxUses] = useState(0);
  const [temporary, setTemporary] = useState(false);
  const [invite, setInvite] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const invitable = guild ? guild.channels.filter((c) => c.type !== CHANNEL_TYPES.CATEGORY) : [];
  const link = invite ? `${window.location.origin}/invite/${invite.code}` : '';

  // Create an invite immediately when the modal opens (like Discord does)
  useEffect(() => {
    if (!channelId) return;
    let cancel = false;
    setInvite(null);
    api(`/api/guilds/${data.guildId}/channels/${channelId}/invites`, { method: 'POST', body: { maxAge, maxUses, temporary } })
      .then((res) => {
        if (!cancel) setInvite(res);
      })
      .catch((e) => {
        if (!cancel) {
          // Maybe no permission for that channel: try another text channel
          const fallback = invitable.find((c) => c.id !== channelId);
          if (fallback) setChannelId(fallback.id);
          else toast(errMessage(e), 'error');
        }
      });
    return () => {
      cancel = true;
    };
  }, [channelId, maxAge, maxUses, temporary]);

  const copy = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
    } catch {
      /* ignore */
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <Modal title={`Invite friends to ${guild?.name || 'your server'}`} onClose={onClose} width={480}>
      <Field label="Invite Link">
        <div className="flex gap-2">
          <input readOnly className="dc-input flex-1 !bg-dc-channel" value={invite ? link : 'Generating invite…'} onFocus={(e) => e.target.select()} />
          <button className={clsx('dc-btn shrink-0', copied ? 'dc-btn-success bg-dc-success text-white' : 'dc-btn-primary')} disabled={!invite} onClick={() => void copy()}>
            {copied ? 'Copied!' : 'Copy'}
          </button>
        </div>
      </Field>
      {invite && (
        <div className="mb-3 rounded bg-dc-channel px-3 py-2 text-xs text-dc-textMuted">
          Code: <span className="font-mono font-semibold text-dc-text">{invite.code}</span> · {invite.uses || 0} use{(invite.uses || 0) === 1 ? '' : 's'}
          {invite.maxUses ? ` / ${invite.maxUses} max` : ''}
          {invite.maxAge ? ` · expires in ${Math.round(invite.maxAge / 3600)}h` : ' · never expires'}
        </div>
      )}
      <Field label="Expire After">
        <select className="dc-input" value={maxAge} onChange={(e) => setMaxAge(Number(e.target.value))}>
          <option value={1800}>30 minutes</option>
          <option value={3600}>1 hour</option>
          <option value={21600}>6 hours</option>
          <option value={43200}>12 hours</option>
          <option value={86400}>1 day</option>
          <option value={604800}>7 days</option>
          <option value={0}>Never</option>
        </select>
      </Field>
      <Field label="Number of Uses">
        <input type="number" min={0} max={100} className="dc-input" value={maxUses} onChange={(e) => setMaxUses(Math.max(0, Math.min(100, Number(e.target.value) || 0)))} />
        <div className="mt-1 text-xs text-dc-textMuted">0 = no limit</div>
      </Field>
      <Field label="Grant Temporary Membership">
        <label className="flex items-center gap-2 text-sm text-dc-text">
          <input type="checkbox" className="h-4 w-4 accent-dc-blurple" checked={temporary} onChange={(e) => setTemporary(e.target.checked)} />
          Members get kicked if they disconnect and do not have a role
        </label>
      </Field>
      <Field label="Channel: the invite will grant access to">
        <select className="dc-input" value={channelId} onChange={(e) => setChannelId(e.target.value)}>
          {invitable.map((c) => (
            <option key={c.id} value={c.id}>#{c.name}</option>
          ))}
        </select>
      </Field>
      <span className="hidden">{busy ? '1' : '0'}</span>
    </Modal>
  );
}

// ============================================================
// Delete server
// ============================================================

export function DeleteServerModal({ data, onClose }: { data: { guildId: string }; onClose: () => void }) {
  const guild = useStore((s) => s.guilds[data.guildId]);
  const toast = useStore((s) => s.toast);
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  if (!guild) return null;
  const can = confirm === guild.name;
  return (
    <Modal
      title={`Delete '${guild.name}'`}
      onClose={onClose}
      width={460}
      footer={
        <>
          <button className="dc-btn dc-btn-ghost" onClick={onClose}>Cancel</button>
          <button
            className="dc-btn dc-btn-danger"
            disabled={!can || busy}
            onClick={async () => {
              setBusy(true);
              try {
                await del(`/api/guilds/${guild.id}?confirm=${encodeURIComponent(guild.name)}`);
                useStore.getState().removeGuild(guild.id);
                toast('Server deleted.', 'success');
                onClose();
              } catch (e) {
                toast(errMessage(e), 'error');
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? <Spinner size={16} /> : null}Delete Server
          </button>
        </>
      }
    >
      <p className="mb-3 text-[15px] text-dc-text">
        Are you sure you want to delete <strong>{guild.name}</strong>? This action cannot be undone and will permanently delete all channels, messages, roles and members.
      </p>
      <Field label={`Enter the server name to confirm`}>
        <input autoFocus className="dc-input" value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder={guild.name} />
      </Field>
    </Modal>
  );
}

export { DiscordLogo, ConfirmModal, hasPermission };
