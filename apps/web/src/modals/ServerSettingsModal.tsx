import React, { useEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import { CHANNEL_TYPES, LOCALES, PERMISSION_LIST, Permissions, hasPermission, type GuildRole } from '@nova/shared';
import { useStore } from '../store/useStore';
import { Field, Spinner, ConfirmModal } from '../components/common';
import { api, del, errMessage, patch, post, put, uploadAttachments } from '../lib/api';

type Tab = 'overview' | 'roles' | 'emojis' | 'invites' | 'members' | 'bans' | 'audit' | 'automod' | 'vanity' | 'template';

const TABS: { key: Tab; label: string }[] = [
  { key: 'overview', label: 'Overview' },
  { key: 'roles', label: 'Roles' },
  { key: 'emojis', label: 'Emoji & Stickers' },
  { key: 'invites', label: 'Invites' },
  { key: 'members', label: 'Members' },
  { key: 'bans', label: 'Bans' },
  { key: 'audit', label: 'Audit Log' },
  { key: 'automod', label: 'AutoMod' },
  { key: 'vanity', label: 'Vanity URL' },
  { key: 'template', label: 'Template' },
];

export function ServerSettingsModal({ data, onClose }: { data: { guildId: string; tab?: Tab }; onClose: () => void }) {
  const guild = useStore((s) => s.guilds[data.guildId]);
  const [tab, setTab] = useState<Tab>(data.tab || 'overview');
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  if (!guild) return null;
  const perms = BigInt(guild.permissions || '0');
  const isOwner = guild.ownerId === useStore.getState().user?.id;
  const allowed = (t: Tab) => {
    if (isOwner || hasPermission(perms, Permissions.ADMINISTRATOR)) return true;
    if (t === 'roles' || t === 'emojis') return hasPermission(perms, Permissions.MANAGE_ROLES) || hasPermission(perms, Permissions.MANAGE_GUILD_EXPRESSIONS);
    if (t === 'members') return true;
    if (t === 'bans') return hasPermission(perms, Permissions.BAN_MEMBERS);
    if (t === 'audit') return hasPermission(perms, Permissions.VIEW_AUDIT_LOG);
    return hasPermission(perms, Permissions.MANAGE_GUILD);
  };

  return (
    <div className="fixed inset-0 z-[110] flex flex-col bg-[#313338] animate-dc-fade md:flex-row">
      <div className="dc-scroll dc-no-scrollbar flex w-full shrink-0 flex-row items-center gap-1 overflow-x-auto bg-[#2b2d31] px-2 py-2 pr-12 md:w-60 md:flex-col md:items-end md:gap-0 md:overflow-y-auto md:py-14 md:pr-1">
        <div className="flex items-center gap-1 md:block md:w-full md:max-w-[200px] md:px-2">
          <div className="hidden truncate px-2.5 pb-1 text-[11px] font-bold uppercase tracking-wide text-dc-textMuted md:mb-1 md:block">{guild.name}</div>
          {TABS.map((t) => (
            <button key={t.key} disabled={!allowed(t.key)} onClick={() => setTab(t.key)} className={clsx('shrink-0 whitespace-nowrap rounded px-2.5 py-1.5 text-left text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-35 md:mb-0.5 md:block md:w-full md:text-[15px]', tab === t.key ? 'bg-dc-channelActive text-dc-header' : 'text-dc-textMuted hover:bg-dc-channelHover hover:text-dc-text')}>
              {t.label}
            </button>
          ))}
        </div>
      </div>
      <div className="dc-scroll relative min-h-0 min-w-0 flex-1 overflow-y-auto px-4 py-4 sm:px-10 sm:py-14 lg:px-16">
        <button onClick={onClose} className="fixed right-2 top-1.5 z-10 flex h-9 w-9 items-center justify-center rounded-full border-2 border-dc-textMuted text-dc-textMuted hover:border-dc-header hover:text-dc-header md:right-6 md:top-6" aria-label="Close server settings">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
        <div className="max-w-[740px]">
          {tab === 'overview' && <OverviewTab guildId={guild.id} />}
          {tab === 'roles' && <RolesTab guildId={guild.id} />}
          {tab === 'emojis' && <ExpressionsTab guildId={guild.id} />}
          {tab === 'invites' && <InvitesTab guildId={guild.id} />}
          {tab === 'members' && <MembersTab guildId={guild.id} />}
          {tab === 'bans' && <BansTab guildId={guild.id} />}
          {tab === 'audit' && <AuditTab guildId={guild.id} />}
          {tab === 'automod' && <AutomodTab guildId={guild.id} />}
          {tab === 'vanity' && <VanityTab guildId={guild.id} />}
          {tab === 'template' && <TemplateTab guildId={guild.id} />}
        </div>
      </div>
    </div>
  );
}

function H2({ children }: { children: React.ReactNode }) {
  return <h2 className="mb-4 text-xl font-bold text-dc-header">{children}</h2>;
}
function Card({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={clsx('mb-4 rounded-lg bg-[#2b2d31] p-4', className)}>{children}</div>;
}

// ============================================================
// Overview
// ============================================================

function OverviewTab({ guildId }: { guildId: string }) {
  const guild = useStore((s) => s.guilds[guildId])!;
  const toast = useStore((s) => s.toast);
  const [name, setName] = useState(guild.name);
  const [description, setDescription] = useState(guild.description || '');
  const [verificationLevel, setVerificationLevel] = useState(guild.verificationLevel);
  const [notifications, setNotifications] = useState(guild.defaultMessageNotifications);
  const [contentFilter, setContentFilter] = useState(guild.explicitContentFilter);
  const [systemChannelId, setSystemChannelId] = useState(guild.systemChannelId || '');
  const [rulesChannelId, setRulesChannelId] = useState(guild.rulesChannelId || '');
  const [afkChannelId, setAfkChannelId] = useState(guild.afkChannelId || '');
  const [afkTimeout, setAfkTimeout] = useState(guild.afkTimeout);
  const [locale, setLocale] = useState(guild.preferredLocale || 'en-US');
  const [discoverable, setDiscoverable] = useState(guild.features.includes('DISCOVERABLE'));
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const textChannels = guild.channels.filter((c) => [CHANNEL_TYPES.TEXT, CHANNEL_TYPES.ANNOUNCEMENT, CHANNEL_TYPES.RULES].includes(c.type as any));
  const voiceChannels = guild.channels.filter((c) => [CHANNEL_TYPES.VOICE, CHANNEL_TYPES.STAGE].includes(c.type as any));

  const uploadIcon = async (file: File) => {
    try {
      const up = await uploadAttachments([file]);
      if (!up[0]) return;
      const features = new Set(guild.features);
      await patch(`/api/guilds/${guildId}`, { icon: up[0].url, features: [...features] });
      await useStore.getState().refetchGuild(guildId);
      toast('Server icon updated.', 'success');
    } catch (e) {
      toast(errMessage(e), 'error');
    }
  };

  const save = async () => {
    if (name.trim().length < 2) return toast('Server name must be between 2 and 100 characters.', 'error');
    setBusy(true);
    try {
      const features = new Set(guild.features);
      if (discoverable) features.add('DISCOVERABLE');
      else features.delete('DISCOVERABLE');
      await patch(`/api/guilds/${guildId}`, {
        name: name.trim(),
        description: description || null,
        verificationLevel,
        defaultMessageNotifications: notifications,
        explicitContentFilter: contentFilter,
        systemChannelId: systemChannelId || null,
        rulesChannelId: rulesChannelId || null,
        afkChannelId: afkChannelId || null,
        afkTimeout,
        preferredLocale: locale,
        features: [...features],
      });
      await useStore.getState().refetchGuild(guildId);
      toast('Server settings saved.', 'success');
    } catch (e) {
      toast(errMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <H2>Server Overview</H2>
      <Card>
        <div className="flex flex-wrap items-center gap-4">
          <button onClick={() => fileRef.current?.click()} className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#1e1f22] text-xs font-semibold uppercase text-dc-textMuted hover:text-dc-header" title="Change server icon">
            {guild.icon ? <img src={guild.icon} alt="" className="h-full w-full object-cover" /> : 'Upload'}
          </button>
          <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadIcon(f); e.target.value = ''; }} />
          <div className="min-w-[200px] flex-1">
            <Field label="Server Name" required>
              <input className="dc-input" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} />
            </Field>
          </div>
        </div>
        <Field label="Server Description" hint="Shown on the discovery page and invite previews.">
          <textarea className="dc-input min-h-[70px]" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={300} />
        </Field>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Verification Level">
            <select className="dc-input" value={verificationLevel} onChange={(e) => setVerificationLevel(Number(e.target.value))}>
              <option value={0}>None — unrestricted</option>
              <option value={1}>Low — must have verified email on account</option>
              <option value={2}>Medium — registered on Nova for longer than 5 minutes</option>
              <option value={3}>High — member of the server for longer than 10 minutes</option>
              <option value={4}>Highest — verified phone number</option>
            </select>
          </Field>
          <Field label="Default Notification Settings">
            <select className="dc-input" value={notifications} onChange={(e) => setNotifications(Number(e.target.value))}>
              <option value={0}>All Messages</option>
              <option value={1}>Only @mentions</option>
            </select>
          </Field>
          <Field label="Explicit Image Filter">
            <select className="dc-input" value={contentFilter} onChange={(e) => setContentFilter(Number(e.target.value))}>
              <option value={0}>Don't scan any media content</option>
              <option value={1}>Scan media content from members without a role</option>
              <option value={2}>Scan media content from all members</option>
            </select>
          </Field>
          <Field label="Preferred Language">
            <select className="dc-input" value={locale} onChange={(e) => setLocale(e.target.value)}>
              {LOCALES.map((l: any) => {
                const code = typeof l === 'string' ? l : l.code;
                const label = typeof l === 'string' ? l : l.name || l.label || l.code;
                return <option key={code} value={code}>{label}</option>;
              })}
            </select>
          </Field>
          <Field label="System Messages Channel">
            <select className="dc-input" value={systemChannelId} onChange={(e) => setSystemChannelId(e.target.value)}>
              <option value="">None</option>
              {textChannels.map((c) => <option key={c.id} value={c.id}>#{c.name}</option>)}
            </select>
          </Field>
          <Field label="Rules Channel">
            <select className="dc-input" value={rulesChannelId} onChange={(e) => setRulesChannelId(e.target.value)}>
              <option value="">None</option>
              {textChannels.map((c) => <option key={c.id} value={c.id}>#{c.name}</option>)}
            </select>
          </Field>
          <Field label="AFK Channel">
            <select className="dc-input" value={afkChannelId} onChange={(e) => setAfkChannelId(e.target.value)}>
              <option value="">None</option>
              {voiceChannels.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
          <Field label="AFK Timeout">
            <select className="dc-input" value={afkTimeout} onChange={(e) => setAfkTimeout(Number(e.target.value))}>
              <option value={60}>1 minute</option>
              <option value={300}>5 minutes</option>
              <option value={900}>15 minutes</option>
              <option value={1800}>30 minutes</option>
              <option value={3600}>1 hour</option>
            </select>
          </Field>
        </div>
        <label className="mb-3 flex items-center justify-between rounded bg-[#313338] px-3 py-2.5">
          <span>
            <span className="block text-sm font-medium text-dc-header">Discoverable</span>
            <span className="block text-xs text-dc-textMuted">Show this server in the public server directory so anyone can join.</span>
          </span>
          <input type="checkbox" className="h-4 w-4 accent-dc-blurple" checked={discoverable} onChange={(e) => setDiscoverable(e.target.checked)} />
        </label>
        <div className="flex justify-end">
          <button className="dc-btn dc-btn-primary" disabled={busy} onClick={() => void save()}>{busy ? <Spinner size={16} /> : null}Save Changes</button>
        </div>
      </Card>
    </>
  );
}

// ============================================================
// Roles
// ============================================================

const ROLE_GROUPS = ['General Server', 'Membership', 'Text', 'Voice', 'Stage', 'Advanced'] as const;

function RolesTab({ guildId }: { guildId: string }) {
  const guild = useStore((s) => s.guilds[guildId])!;
  const toast = useStore((s) => s.toast);
  const roles = useMemo(() => guild.roles.slice().sort((a, b) => b.position - a.position), [guild.roles]);
  const [selectedId, setSelectedId] = useState<string>(roles[0]?.id || guild.id);
  const selected = roles.find((r) => r.id === selectedId) || roles[0];
  const [name, setName] = useState(selected?.name || '');
  const [color, setColor] = useState(selected?.color || '#99aab5');
  const [noColor, setNoColor] = useState(!selected?.color);
  const [hoist, setHoist] = useState(Boolean(selected?.hoist));
  const [mentionable, setMentionable] = useState(Boolean(selected?.mentionable));
  const [perms, setPerms] = useState<bigint>(BigInt(selected?.permissions || '0'));
  const [busy, setBusy] = useState(false);
  const isEveryone = selected?.id === guild.id || selected?.position === 0;

  useEffect(() => {
    if (!selected) return;
    setName(selected.name);
    setColor(selected.color || '#99aab5');
    setNoColor(!selected.color);
    setHoist(Boolean(selected.hoist));
    setMentionable(Boolean(selected.mentionable));
    setPerms(BigInt(selected.permissions || '0'));
  }, [selected?.id, selected?.permissions, selected?.name, selected?.color, selected?.hoist, selected?.mentionable]);

  if (!selected) return null;

  const togglePerm = (bit: bigint) => setPerms((p) => (p & bit) !== 0n ? p & ~bit : p | bit);

  const save = async () => {
    setBusy(true);
    try {
      await patch(`/api/guilds/${guildId}/roles/${selected.id}`, { name: name.trim() || selected.name, color: noColor ? null : color, hoist, mentionable, permissions: perms.toString() });
      await useStore.getState().refetchGuild(guildId);
      toast('Role updated.', 'success');
    } catch (e) {
      toast(errMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  const createRole = async () => {
    try {
      const res = await post(`/api/guilds/${guildId}/roles`, { name: 'new role', permissions: '0' });
      await useStore.getState().refetchGuild(guildId);
      if (res?.role?.id) setSelectedId(res.role.id);
      toast('Role created.', 'success');
    } catch (e) {
      toast(errMessage(e), 'error');
    }
  };

  const deleteRole = async () => {
    try {
      await del(`/api/guilds/${guildId}/roles/${selected.id}`);
      await useStore.getState().refetchGuild(guildId);
      setSelectedId(guild.id);
      toast('Role deleted.', 'success');
    } catch (e) {
      toast(errMessage(e), 'error');
    }
  };

  const move = async (dir: -1 | 1) => {
    // Swap positions with the adjacent non-everyone role
    const list = roles.filter((r) => r.id !== guild.id && r.position > 0).sort((a, b) => a.position - b.position);
    const idx = list.findIndex((r) => r.id === selected.id);
    const swapIdx = idx + dir;
    if (idx < 0 || swapIdx < 0 || swapIdx >= list.length) return;
    const a = list[idx];
    const b = list[swapIdx];
    try {
      await patch(`/api/guilds/${guildId}/roles`, { positions: [{ id: a.id, position: b.position }, { id: b.id, position: a.position }] });
      await useStore.getState().refetchGuild(guildId);
    } catch (e) {
      toast(errMessage(e), 'error');
    }
  };

  const isAdmin = (perms & Permissions.ADMINISTRATOR) !== 0n;

  return (
    <>
      <H2>Roles</H2>
      <div className="flex flex-col gap-4 lg:flex-row">
        <div className="w-full shrink-0 lg:w-56">
          <div className="dc-scroll-thin mb-2 max-h-[320px] space-y-0.5 overflow-y-auto">
            {roles.map((r) => (
              <button key={r.id} onClick={() => setSelectedId(r.id)} className={clsx('flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm', selected.id === r.id ? 'bg-dc-channelHover text-dc-header' : 'text-dc-textMuted hover:bg-dc-channelHover hover:text-dc-text')}>
                <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: r.color || '#99aab5' }} />
                <span className="min-w-0 flex-1 truncate">{r.name}</span>
                {r.id === guild.id || r.position === 0 ? <span className="text-[10px] uppercase text-dc-textMuted">default</span> : null}
              </button>
            ))}
          </div>
          <button className="dc-btn dc-btn-secondary w-full !py-1.5 text-[13px]" onClick={() => void createRole()}>+ Create Role</button>
        </div>
        <div className="min-w-0 flex-1">
          <Card>
            <Field label={isEveryone ? 'Role Name (@everyone)' : 'Role Name'} required>
              <input className="dc-input" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} />
            </Field>
            <Field label="Role Color">
              <div className="flex items-center gap-3">
                <input type="color" value={noColor ? '#99aab5' : color} disabled={noColor} onChange={(e) => setColor(e.target.value)} className="h-10 w-14 cursor-pointer rounded border-0 bg-transparent disabled:opacity-40" />
                <input className="dc-input max-w-[130px] font-mono" value={noColor ? '' : color} onChange={(e) => { setColor(e.target.value); setNoColor(false); }} placeholder="#99aab5" maxLength={7} />
                <label className="flex items-center gap-2 text-sm text-dc-text">
                  <input type="checkbox" className="h-4 w-4 accent-dc-blurple" checked={noColor} onChange={(e) => setNoColor(e.target.checked)} /> No color
                </label>
              </div>
            </Field>
            <div className="mb-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="flex items-center justify-between rounded bg-[#313338] px-3 py-2 text-sm">
                <span className="text-dc-text">Display role separately</span>
                <input type="checkbox" className="h-4 w-4 accent-dc-blurple" checked={hoist} onChange={(e) => setHoist(e.target.checked)} />
              </label>
              <label className="flex items-center justify-between rounded bg-[#313338] px-3 py-2 text-sm">
                <span className="text-dc-text">Allow anyone to @mention</span>
                <input type="checkbox" className="h-4 w-4 accent-dc-blurple" checked={mentionable} onChange={(e) => setMentionable(e.target.checked)} />
              </label>
            </div>
            <div className="mb-2 text-xs font-bold uppercase tracking-wide text-dc-textMuted">Permissions</div>
            {isAdmin && <div className="mb-3 rounded bg-dc-blurple/20 px-3 py-2 text-xs text-[#c9cdfb]">Administrator is enabled — this role bypasses all channel permission checks.</div>}
            <div className="dc-scroll-thin mb-3 max-h-[360px] space-y-3 overflow-y-auto pr-1">
              {ROLE_GROUPS.map((grp) => {
                const list = PERMISSION_LIST.filter((p) => p.group === grp);
                if (!list.length) return null;
                return (
                  <div key={grp}>
                    <div className="mb-1 text-[11px] font-bold uppercase tracking-wide text-dc-textMuted">{grp}</div>
                    {list.map((p) => {
                      const bit = Permissions[p.name];
                      const on = (perms & bit) !== 0n;
                      return (
                        <label key={p.name} className="flex cursor-pointer items-start justify-between gap-3 rounded px-1 py-1.5 hover:bg-dc-channelHover" title={p.description}>
                          <span className="min-w-0">
                            <span className="block text-sm text-dc-text">{p.label}</span>
                            <span className="block text-xs text-dc-textMuted">{p.description}</span>
                          </span>
                          <input type="checkbox" className="mt-1 h-4 w-4 shrink-0 accent-dc-blurple" checked={on || (isAdmin && !p.admin)} disabled={isAdmin && p.name !== 'ADMINISTRATOR'} onChange={() => togglePerm(bit)} />
                        </label>
                      );
                    })}
                  </div>
                );
              })}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex gap-1">
                <button className="dc-btn dc-btn-secondary !px-2 !py-1.5 text-xs" title="Move role up" onClick={() => void move(1)}>↑ Move Up</button>
                <button className="dc-btn dc-btn-secondary !px-2 !py-1.5 text-xs" title="Move role down" onClick={() => void move(-1)}>↓ Move Down</button>
              </div>
              <div className="flex gap-2">
                {!isEveryone && (
                  <button className="dc-btn dc-btn-danger" onClick={() => { if (confirm(`Delete role "${selected.name}"?`)) void deleteRole(); }}>Delete Role</button>
                )}
                <button className="dc-btn dc-btn-primary" disabled={busy} onClick={() => void save()}>{busy ? <Spinner size={16} /> : null}Save Changes</button>
              </div>
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}

// ============================================================
// Emoji & stickers
// ============================================================

function ExpressionsTab({ guildId }: { guildId: string }) {
  const guild = useStore((s) => s.guilds[guildId])!;
  const toast = useStore((s) => s.toast);
  const [emojiName, setEmojiName] = useState('');
  const [stickerName, setStickerName] = useState('');
  const [stickerDesc, setStickerDesc] = useState('');
  const emojiFile = useRef<HTMLInputElement>(null);
  const stickerFile = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  const addEmoji = async () => {
    const f = emojiFile.current?.files?.[0];
    if (!emojiName.trim() || !f) return toast('Enter an emoji name and choose an image.', 'error');
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('name', emojiName.trim());
      fd.append('file', f, f.name);
      await api(`/api/guilds/${guildId}/emojis`, { method: 'POST', formData: fd });
      setEmojiName('');
      if (emojiFile.current) emojiFile.current.value = '';
      await useStore.getState().refetchGuild(guildId);
      toast('Emoji added.', 'success');
    } catch (e) {
      toast(errMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  const addSticker = async () => {
    const f = stickerFile.current?.files?.[0];
    if (!stickerName.trim() || !f) return toast('Enter a sticker name and choose an image.', 'error');
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('name', stickerName.trim());
      fd.append('description', stickerDesc.trim());
      fd.append('file', f, f.name);
      await api(`/api/guilds/${guildId}/stickers`, { method: 'POST', formData: fd });
      setStickerName('');
      setStickerDesc('');
      if (stickerFile.current) stickerFile.current.value = '';
      await useStore.getState().refetchGuild(guildId);
      toast('Sticker added.', 'success');
    } catch (e) {
      toast(errMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <H2>Emoji &amp; Stickers</H2>
      <Card>
        <h3 className="mb-3 text-base font-semibold text-dc-header">Server Emoji</h3>
        <div className="mb-3 flex flex-wrap gap-2">
          {guild.emojis.length === 0 && <div className="text-sm text-dc-textMuted">No custom emoji yet.</div>}
          {guild.emojis.map((e) => (
            <div key={e.id} className="group relative flex items-center gap-2 rounded-lg bg-[#313338] px-2.5 py-2">
              {e.url ? <img src={e.url} alt={e.name} className="h-8 w-8 object-contain" /> : <span className="flex h-8 w-8 items-center justify-center rounded bg-[#1e1f22] text-[10px] text-dc-textMuted">:name:</span>}
              <span className="text-sm text-dc-text">:{e.name}:</span>
              <button
                title="Delete emoji"
                className="ml-1 text-dc-textMuted hover:text-dc-danger"
                onClick={async () => {
                  try {
                    await del(`/api/guilds/${guildId}/emojis/${e.id}`);
                    await useStore.getState().refetchGuild(guildId);
                  } catch (err) {
                    toast(errMessage(err), 'error');
                  }
                }}
              >
                ✕
              </button>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Emoji Name">
            <input className="dc-input w-44" value={emojiName} onChange={(e) => setEmojiName(e.target.value.replace(/[^a-zA-Z0-9_]/g, ''))} placeholder="blobcat" maxLength={32} />
          </Field>
          <Field label="Image (max 512 KB)">
            <input ref={emojiFile} type="file" accept="image/png,image/jpeg,image/gif,image/webp" className="text-sm text-dc-textMuted file:mr-2 file:rounded file:border-0 file:bg-dc-channel file:px-3 file:py-1.5 file:text-sm file:text-dc-text" />
          </Field>
          <button className="dc-btn dc-btn-primary mb-4" disabled={busy} onClick={() => void addEmoji()}>Upload Emoji</button>
        </div>
      </Card>
      <Card>
        <h3 className="mb-3 text-base font-semibold text-dc-header">Stickers</h3>
        <div className="mb-3 flex flex-wrap gap-2">
          {guild.stickers.length === 0 && <div className="text-sm text-dc-textMuted">No stickers yet.</div>}
          {guild.stickers.map((s) => (
            <div key={s.id} className="flex items-center gap-2 rounded-lg bg-[#313338] px-2.5 py-2">
              {s.url && <img src={s.url} alt={s.name} className="h-12 w-12 rounded object-contain" />}
              <div>
                <div className="text-sm font-medium text-dc-header">{s.name}</div>
                <div className="text-xs text-dc-textMuted">{s.description || s.format}</div>
              </div>
              <button
                title="Delete sticker"
                className="ml-2 text-dc-textMuted hover:text-dc-danger"
                onClick={async () => {
                  try {
                    await del(`/api/guilds/${guildId}/stickers/${s.id}`);
                    await useStore.getState().refetchGuild(guildId);
                  } catch (err) {
                    toast(errMessage(err), 'error');
                  }
                }}
              >
                ✕
              </button>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Sticker Name">
            <input className="dc-input w-44" value={stickerName} onChange={(e) => setStickerName(e.target.value)} placeholder="Ship It" maxLength={30} />
          </Field>
          <Field label="Description">
            <input className="dc-input w-48" value={stickerDesc} onChange={(e) => setStickerDesc(e.target.value)} maxLength={100} />
          </Field>
          <Field label="File (max 500 KB)">
            <input ref={stickerFile} type="file" accept="image/png,image/gif,image/webp" className="text-sm text-dc-textMuted file:mr-2 file:rounded file:border-0 file:bg-dc-channel file:px-3 file:py-1.5 file:text-sm file:text-dc-text" />
          </Field>
          <button className="dc-btn dc-btn-primary mb-4" disabled={busy} onClick={() => void addSticker()}>Upload Sticker</button>
        </div>
      </Card>
    </>
  );
}

// ============================================================
// Invites
// ============================================================

function InvitesTab({ guildId }: { guildId: string }) {
  const toast = useStore((s) => s.toast);
  const [invites, setInvites] = useState<any[] | null>(null);
  const load = () => {
    api(`/api/guilds/${guildId}/invites`)
      .then((res) => setInvites(res.invites || []))
      .catch((e) => { toast(errMessage(e), 'error'); setInvites([]); });
  };
  useEffect(load, [guildId]);
  return (
    <>
      <H2>Invites</H2>
      <Card>
        {!invites ? (
          <div className="flex justify-center py-6"><Spinner /></div>
        ) : invites.length === 0 ? (
          <div className="py-4 text-sm text-dc-textMuted">No invites yet. Create one from the channel context menu or the Invite People button.</div>
        ) : (
          <div className="space-y-2">
            {invites.map((inv) => (
              <div key={inv.code} className="flex flex-wrap items-center gap-3 rounded bg-[#313338] px-3 py-2">
                <div className="min-w-0 flex-1">
                  <div className="font-mono text-sm font-semibold text-dc-header">{inv.code}</div>
                  <div className="text-xs text-dc-textMuted">
                    #{inv.channel?.name || 'channel'} · by {inv.inviter?.username || 'unknown'} · {inv.uses || 0} use{(inv.uses || 0) === 1 ? '' : 's'}
                    {inv.maxAge ? ` · expires ${new Date(inv.createdAt).getTime() + inv.maxAge * 1000 > Date.now() ? 'in ' + Math.round((new Date(inv.createdAt).getTime() + inv.maxAge * 1000 - Date.now()) / 3600000) + 'h' : 'expired'}` : ' · never expires'}
                  </div>
                </div>
                <button className="dc-btn dc-btn-ghost !px-2 !py-1 text-xs" onClick={() => { void navigator.clipboard?.writeText(`${window.location.origin}/invite/${inv.code}`); toast('Invite link copied.', 'success'); }}>Copy Link</button>
                <button
                  className="dc-btn dc-btn-danger !px-2 !py-1 text-xs"
                  onClick={async () => {
                    try {
                      await del(`/api/invites/${inv.code}`);
                      load();
                    } catch (e) {
                      toast(errMessage(e), 'error');
                    }
                  }}
                >
                  Revoke
                </button>
              </div>
            ))}
          </div>
        )}
      </Card>
    </>
  );
}

// ============================================================
// Members / Bans
// ============================================================

function MembersTab({ guildId }: { guildId: string }) {
  const guild = useStore((s) => s.guilds[guildId])!;
  const openModal = useStore((s) => s.openModal);
  const [q, setQ] = useState('');
  const members = (guild.members || []).filter((m) => !q || (m.nick || m.user.globalName || m.user.username).toLowerCase().includes(q.toLowerCase()) || m.user.username.toLowerCase().includes(q.toLowerCase()));
  const roleName = (id: string) => guild.roles.find((r) => r.id === id)?.name || '';
  return (
    <>
      <H2>Members — {guild.memberCount}</H2>
      <Card>
        <input className="dc-input mb-3" placeholder="Search members" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="dc-scroll-thin max-h-[520px] space-y-1 overflow-y-auto">
          {members.map((m) => (
            <button key={m.user.id} onClick={() => openModal('profile', { userId: m.user.id, guildId })} className="flex w-full items-center gap-3 rounded px-2 py-2 text-left hover:bg-dc-channelHover">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-semibold text-white" style={{ background: m.user.accentColor || '#5865f2' }}>
                {(m.nick || m.user.globalName || m.user.username).slice(0, 1).toUpperCase()}
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium text-dc-header">
                  {m.nick || m.user.globalName || m.user.username} <span className="font-normal text-dc-textMuted">@{m.user.username}</span>
                  {guild.ownerId === m.user.id && <span className="ml-1.5 rounded bg-dc-blurple px-1 text-[10px] font-bold uppercase text-white">Owner</span>}
                </div>
                <div className="truncate text-xs text-dc-textMuted">
                  {m.roles.filter((r) => r !== guild.id).map(roleName).filter(Boolean).join(', ') || 'No roles'} · joined {new Date(m.joinedAt).toLocaleDateString()}
                </div>
              </div>
            </button>
          ))}
        </div>
      </Card>
    </>
  );
}

function BansTab({ guildId }: { guildId: string }) {
  const toast = useStore((s) => s.toast);
  const [bans, setBans] = useState<any[] | null>(null);
  const [userId, setUserId] = useState('');
  const [reason, setReason] = useState('');
  const load = () => {
    api(`/api/guilds/${guildId}/bans`)
      .then((res) => setBans(res.bans || []))
      .catch((e) => { toast(errMessage(e), 'error'); setBans([]); });
  };
  useEffect(load, [guildId]);
  return (
    <>
      <H2>Bans</H2>
      <Card>
        <div className="mb-3 flex flex-wrap items-end gap-2">
          <Field label="User ID or Username to Ban">
            <input className="dc-input w-64" value={userId} onChange={(e) => setUserId(e.target.value)} placeholder="Paste a user ID" />
          </Field>
          <Field label="Reason">
            <input className="dc-input w-56" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={512} />
          </Field>
          <button
            className="dc-btn dc-btn-danger mb-4"
            disabled={!userId.trim()}
            onClick={async () => {
              try {
                await put(`/api/guilds/${guildId}/bans/${userId.trim()}`, { reason: reason.trim() || null });
                setUserId('');
                setReason('');
                load();
                toast('User banned.', 'success');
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
          <div className="py-3 text-sm text-dc-textMuted">No banned users.</div>
        ) : (
          <div className="space-y-2">
            {bans.map((b) => (
              <div key={b.user.id} className="flex items-center gap-3 rounded bg-[#313338] px-3 py-2">
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium text-dc-header">{b.user.globalName || b.user.username} <span className="font-normal text-dc-textMuted">@{b.user.username}</span></div>
                  <div className="text-xs text-dc-textMuted">{b.reason || 'No reason provided'} · {new Date(b.createdAt).toLocaleString()}</div>
                </div>
                <button
                  className="dc-btn dc-btn-secondary !px-3 !py-1 text-xs"
                  onClick={async () => {
                    try {
                      await del(`/api/guilds/${guildId}/bans/${b.user.id}`);
                      load();
                    } catch (e) {
                      toast(errMessage(e), 'error');
                    }
                  }}
                >
                  Revoke Ban
                </button>
              </div>
            ))}
          </div>
        )}
      </Card>
    </>
  );
}

// ============================================================
// Audit log
// ============================================================

const AUDIT_LABELS: Record<number, string> = {
  1: 'Server updated', 10: 'Channel created', 11: 'Channel updated', 12: 'Channel deleted', 13: 'Overwrite created', 14: 'Overwrite updated', 15: 'Overwrite deleted', 20: 'Member kicked', 21: 'Members pruned', 22: 'Member banned', 23: 'Member unbanned', 24: 'Member updated', 25: 'Member roles updated', 26: 'Member moved', 27: 'Member disconnected', 28: 'Member verified', 30: 'Role created', 31: 'Role updated', 32: 'Role deleted', 40: 'Invite created', 41: 'Invite updated', 42: 'Invite deleted', 60: 'Emoji created', 61: 'Emoji updated', 62: 'Emoji deleted', 72: 'Message deleted', 73: 'Messages deleted', 74: 'Message pinned', 75: 'Message unpinned', 90: 'Sticker created', 91: 'Sticker updated', 92: 'Sticker deleted', 110: 'Thread created', 111: 'Thread updated', 112: 'Thread deleted', 130: 'Sound created', 131: 'Sound updated', 132: 'Sound deleted', 140: 'AutoMod rule created', 141: 'AutoMod rule updated', 142: 'AutoMod rule deleted',
};

function AuditTab({ guildId }: { guildId: string }) {
  const toast = useStore((s) => s.toast);
  const [filter, setFilter] = useState('');
  const [logs, setLogs] = useState<any[] | null>(null);
  const load = (actionType = '') => {
    setLogs(null);
    api(`/api/guilds/${guildId}/audit-logs?limit=100${actionType ? `&action_type=${actionType}` : ''}`)
      .then((res) => setLogs(res.audit_log_entries || []))
      .catch((e) => { toast(errMessage(e), 'error'); setLogs([]); });
  };
  useEffect(() => load(), [guildId]);
  const options = useMemo(() => Object.entries(AUDIT_LABELS), []);
  return (
    <>
      <H2>Audit Log</H2>
      <Card>
        <div className="mb-3 flex flex-wrap gap-2">
          <select className="dc-input max-w-[260px]" value={filter} onChange={(e) => { setFilter(e.target.value); load(e.target.value); }}>
            <option value="">All actions</option>
            {options.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <button className="dc-btn dc-btn-secondary !py-1.5" onClick={() => load(filter)}>Refresh</button>
        </div>
        {!logs ? (
          <div className="flex justify-center py-6"><Spinner /></div>
        ) : logs.length === 0 ? (
          <div className="py-3 text-sm text-dc-textMuted">No audit log entries.</div>
        ) : (
          <div className="dc-scroll-thin max-h-[520px] space-y-1 overflow-y-auto">
            {logs.map((l) => (
              <div key={l.id} className="rounded bg-[#313338] px-3 py-2">
                <div className="flex flex-wrap items-baseline gap-x-2 text-sm">
                  <span className="font-semibold text-dc-header">{l.actor?.globalName || l.actor?.username || 'System'}</span>
                  <span className="text-dc-text">{AUDIT_LABELS[l.actionType] || `Action ${l.actionType}`}</span>
                  {l.targetId && <span className="font-mono text-xs text-dc-textMuted">target {l.targetId}</span>}
                </div>
                {l.reason && <div className="text-xs text-dc-textMuted">Reason: {l.reason}</div>}
                {Array.isArray(l.changes) && l.changes.length > 0 && (
                  <div className="mt-1 flex flex-wrap gap-1">
                    {l.changes.slice(0, 6).map((c: any, i: number) => (
                      <span key={i} className="rounded bg-black/20 px-1.5 py-0.5 font-mono text-[11px] text-dc-textMuted">
                        {c.key}: {c.newValue !== undefined ? JSON.stringify(c.newValue).slice(0, 60) : c.oldValue !== undefined ? `was ${JSON.stringify(c.oldValue).slice(0, 40)}` : '—'}
                      </span>
                    ))}
                  </div>
                )}
                <div className="mt-1 text-[11px] text-dc-textMuted">{new Date(l.createdAt).toLocaleString()}</div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </>
  );
}

// ============================================================
// AutoMod
// ============================================================

function AutomodTab({ guildId }: { guildId: string }) {
  const toast = useStore((s) => s.toast);
  const [rules, setRules] = useState<any[] | null>(null);
  const [name, setName] = useState('');
  const [triggerType, setTriggerType] = useState(1);
  const [keywords, setKeywords] = useState('');
  const [mentionLimit, setMentionLimit] = useState(5);
  const [presets, setPresets] = useState<number[]>([1]);
  const [block, setBlock] = useState(true);
  const [alert, setAlert] = useState(true);
  const [timeout, setTimeoutFlag] = useState(false);
  const [timeoutSec, setTimeoutSec] = useState(60);
  const [busy, setBusy] = useState(false);

  const load = () => {
    api(`/api/guilds/${guildId}/automod/rules`)
      .then((res) => setRules(res.rules || []))
      .catch((e) => { toast(errMessage(e), 'error'); setRules([]); });
  };
  useEffect(load, [guildId]);

  const create = async () => {
    if (name.trim().length < 2) return toast('Rule name must be at least 2 characters.', 'error');
    const triggerMetadata: any = {};
    if (triggerType === 1) triggerMetadata.keywordFilter = keywords.split(',').map((k) => k.trim()).filter(Boolean);
    if (triggerType === 4) triggerMetadata.presets = presets;
    if (triggerType === 5) triggerMetadata.mentionTotalLimit = mentionLimit;
    if (triggerType === 1 && !triggerMetadata.keywordFilter.length) return toast('Add at least one keyword.', 'error');
    const actions: any[] = [];
    if (block) actions.push({ type: 1 });
    if (alert) actions.push({ type: 2 });
    if (timeout) actions.push({ type: 3, metadata: { durationSeconds: timeoutSec } });
    if (!actions.length) return toast('Pick at least one action.', 'error');
    setBusy(true);
    try {
      await post(`/api/guilds/${guildId}/automod/rules`, { name: name.trim(), triggerType, triggerMetadata, actions, enabled: true, eventType: 1 });
      setName('');
      setKeywords('');
      await useStore.getState().refetchGuild(guildId);
      load();
      toast('AutoMod rule created.', 'success');
    } catch (e) {
      toast(errMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  const triggerLabel = (t: number) => ({ 1: 'Keyword', 2: 'Regex pattern', 3: 'Spam', 4: 'Keyword preset', 5: 'Mention spam' } as any)[t] || `Type ${t}`;

  return (
    <>
      <H2>AutoMod</H2>
      <Card>
        <h3 className="mb-2 text-base font-semibold text-dc-header">Rules</h3>
        {!rules ? (
          <div className="flex justify-center py-4"><Spinner /></div>
        ) : rules.length === 0 ? (
          <div className="text-sm text-dc-textMuted">No AutoMod rules yet.</div>
        ) : (
          <div className="mb-4 space-y-2">
            {rules.map((r) => (
              <div key={r.id} className="flex flex-wrap items-center gap-2 rounded bg-[#313338] px-3 py-2">
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium text-dc-header">{r.name} <span className="ml-1 rounded bg-black/25 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-dc-textMuted">{triggerLabel(r.triggerType)}</span></div>
                  <div className="text-xs text-dc-textMuted">
                    Actions: {((r.actions || []) as any[]).map((a) => ({ 1: 'Block message', 2: 'Send alert', 3: 'Timeout' } as any)[a.type] || a.type).join(', ')}
                  </div>
                </div>
                <label className="flex items-center gap-1.5 text-xs text-dc-textMuted">
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-dc-blurple"
                    checked={Boolean(r.enabled)}
                    onChange={async (e) => {
                      try {
                        await patch(`/api/guilds/${guildId}/automod/rules/${r.id}`, { enabled: e.target.checked });
                        load();
                      } catch (err) {
                        toast(errMessage(err), 'error');
                      }
                    }}
                  />
                  Enabled
                </label>
                <button
                  className="text-xs font-medium text-dc-danger hover:underline"
                  onClick={async () => {
                    try {
                      await del(`/api/guilds/${guildId}/automod/rules/${r.id}`);
                      load();
                    } catch (err) {
                      toast(errMessage(err), 'error');
                    }
                  }}
                >
                  Delete
                </button>
              </div>
            ))}
          </div>
        )}
      </Card>
      <Card>
        <h3 className="mb-3 text-base font-semibold text-dc-header">Create Rule</h3>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Rule Name" required>
            <input className="dc-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Block bad words" maxLength={100} />
          </Field>
          <Field label="Trigger">
            <select className="dc-input" value={triggerType} onChange={(e) => setTriggerType(Number(e.target.value))}>
              <option value={1}>Keyword</option>
              <option value={4}>Keyword preset</option>
              <option value={5}>Mention spam</option>
              <option value={3}>Spam</option>
              <option value={2}>Regex pattern</option>
            </select>
          </Field>
        </div>
        {triggerType === 1 && (
          <Field label="Keywords (comma separated)">
            <input className="dc-input" value={keywords} onChange={(e) => setKeywords(e.target.value)} placeholder="badword, anotherword" />
          </Field>
        )}
        {triggerType === 4 && (
          <Field label="Presets">
            <div className="flex flex-wrap gap-3 text-sm text-dc-text">
              {[
                [1, 'Common profanity'],
                [2, 'Slurs'],
                [3, 'Self-harm phrases'],
              ].map(([id, label]) => (
                <label key={id} className="flex items-center gap-2">
                  <input type="checkbox" className="h-4 w-4 accent-dc-blurple" checked={presets.includes(id as number)} onChange={(e) => setPresets((cur) => (e.target.checked ? [...cur, id as number] : cur.filter((x) => x !== id)))} />
                  {label}
                </label>
              ))}
            </div>
          </Field>
        )}
        {triggerType === 5 && (
          <Field label="Mention Limit">
            <input type="number" min={1} max={50} className="dc-input max-w-[140px]" value={mentionLimit} onChange={(e) => setMentionLimit(Number(e.target.value) || 5)} />
          </Field>
        )}
        {triggerType === 2 && <div className="mb-3 rounded bg-[#313338] px-3 py-2 text-xs text-dc-textMuted">Regex trigger requires a pattern in triggerMetadata; use the Keyword trigger for simple filtering in this UI.</div>}
        <div className="mb-3 flex flex-wrap items-center gap-4 text-sm text-dc-text">
          <label className="flex items-center gap-2"><input type="checkbox" className="h-4 w-4 accent-dc-blurple" checked={block} onChange={(e) => setBlock(e.target.checked)} /> Block message</label>
          <label className="flex items-center gap-2"><input type="checkbox" className="h-4 w-4 accent-dc-blurple" checked={alert} onChange={(e) => setAlert(e.target.checked)} /> Send alert to me</label>
          <label className="flex items-center gap-2"><input type="checkbox" className="h-4 w-4 accent-dc-blurple" checked={timeout} onChange={(e) => setTimeoutFlag(e.target.checked)} /> Timeout member</label>
          {timeout && (
            <label className="flex items-center gap-2 text-xs text-dc-textMuted">
              for <input type="number" min={10} max={2419200} className="dc-input w-24 !py-1" value={timeoutSec} onChange={(e) => setTimeoutSec(Number(e.target.value) || 60)} /> seconds
            </label>
          )}
        </div>
        <div className="flex justify-end">
          <button className="dc-btn dc-btn-primary" disabled={busy} onClick={() => void create()}>{busy ? <Spinner size={16} /> : null}Create Rule</button>
        </div>
      </Card>
    </>
  );
}

// ============================================================
// Vanity URL / Template
// ============================================================

function VanityTab({ guildId }: { guildId: string }) {
  const guild = useStore((s) => s.guilds[guildId])!;
  const toast = useStore((s) => s.toast);
  const [code, setCode] = useState(guild.vanityUrlCode || '');
  const [busy, setBusy] = useState(false);
  return (
    <>
      <H2>Vanity URL</H2>
      <Card>
        <p className="mb-3 text-sm text-dc-textMuted">Set a memorable invite link for your server. Letters, numbers and dashes only (2–32 characters).</p>
        <Field label="Vanity URL Code">
          <div className="flex items-center gap-2">
            <span className="text-sm text-dc-textMuted">nova.gg/</span>
            <input className="dc-input flex-1 font-mono" value={code} onChange={(e) => setCode(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))} maxLength={32} placeholder="my-awesome-server" />
          </div>
        </Field>
        <div className="flex justify-end gap-2">
          {guild.vanityUrlCode && (
            <button
              className="dc-btn dc-btn-secondary"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await post(`/api/guilds/${guildId}/vanity-url`, { code: null });
                  setCode('');
                  await useStore.getState().refetchGuild(guildId);
                  toast('Vanity URL removed.', 'success');
                } catch (e) {
                  toast(errMessage(e), 'error');
                } finally {
                  setBusy(false);
                }
              }}
            >
              Remove
            </button>
          )}
          <button
            className="dc-btn dc-btn-primary"
            disabled={busy || code.length < 2}
            onClick={async () => {
              setBusy(true);
              try {
                await post(`/api/guilds/${guildId}/vanity-url`, { code });
                await useStore.getState().refetchGuild(guildId);
                toast('Vanity URL saved.', 'success');
              } catch (e) {
                toast(errMessage(e), 'error');
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? <Spinner size={16} /> : null}Save
          </button>
        </div>
      </Card>
    </>
  );
}

function TemplateTab({ guildId }: { guildId: string }) {
  const toast = useStore((s) => s.toast);
  const [template, setTemplate] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <H2>Server Template</H2>
      <Card>
        <p className="mb-3 text-sm text-dc-textMuted">Templates let you share your server's channels, roles and settings so others can create a server with the same layout. Generate a code and share it — anyone can use it from “Add a Server → Create from a Template”.</p>
        {template && (
          <div className="mb-3 rounded bg-[#313338] p-3">
            <div className="mb-1 text-xs font-bold uppercase tracking-wide text-dc-textMuted">Template Code</div>
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <code className="flex-1 rounded bg-[#1e1f22] px-3 py-2 font-mono text-sm text-dc-header">{template.code}</code>
              <button className="dc-btn dc-btn-primary !py-1.5" onClick={() => { void navigator.clipboard?.writeText(template.code); toast('Template code copied.', 'success'); }}>Copy Code</button>
              <button className="dc-btn dc-btn-secondary !py-1.5" onClick={() => { void navigator.clipboard?.writeText(`${window.location.origin}/template/${template.code}`); toast('Template link copied.', 'success'); }}>Copy Link</button>
            </div>
            <div className="text-xs text-dc-textMuted">Snapshot includes {template.serializedSourceGuild?.roles?.length ?? 0} roles and {template.serializedSourceGuild?.channels?.length ?? 0} channels. Valid for 30 days.</div>
          </div>
        )}
        <button
          className="dc-btn dc-btn-primary"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              const res = await post(`/api/guilds/${guildId}/template`);
              setTemplate(res);
              toast('Template generated.', 'success');
            } catch (e) {
              toast(errMessage(e), 'error');
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? <Spinner size={16} /> : null}{template ? 'Generate New Template' : 'Generate Template'}
        </button>
      </Card>
    </>
  );
}

export { ConfirmModal, CHANNEL_TYPES, GuildRole };
