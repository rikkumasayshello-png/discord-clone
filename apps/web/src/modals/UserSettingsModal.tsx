import React, { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { LOCALES } from '@nova/shared';
import { useStore } from '../store/useStore';
import { Avatar, Field, Spinner, Toggle, formatLongDate } from '../components/common';
import { api, errMessage, patch, post, del, uploadAttachments } from '../lib/api';
import { voice } from '../lib/voice';

type Section = 'account' | 'profiles' | 'appearance' | 'notifications' | 'voice' | 'language' | 'advanced';

const NAV: { key: Section; label: string }[] = [
  { key: 'account', label: 'My Account' },
  { key: 'profiles', label: 'Profiles' },
  { key: 'appearance', label: 'Appearance' },
  { key: 'notifications', label: 'Notifications' },
  { key: 'voice', label: 'Voice & Video' },
  { key: 'language', label: 'Language' },
  { key: 'advanced', label: 'Advanced' },
];

export function UserSettingsModal({ onClose }: { onClose: () => void }) {
  const me = useStore((s) => s.user)!;
  const [section, setSection] = useState<Section>('account');
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[110] flex flex-col bg-[#313338] animate-dc-fade md:flex-row">
      <div className="dc-scroll dc-no-scrollbar flex w-full shrink-0 flex-row items-center gap-1 overflow-x-auto bg-[#2b2d31] px-2 py-2 pr-12 md:w-60 md:flex-col md:items-end md:gap-0 md:overflow-y-auto md:py-14 md:pr-1">
        <div className="flex items-center gap-1 md:block md:w-full md:max-w-[200px] md:px-2">
          <div className="hidden truncate px-2.5 pb-1 text-[11px] font-bold uppercase tracking-wide text-dc-textMuted md:mb-1 md:block">@{me.username}</div>
          {NAV.map((n) => (
            <button key={n.key} onClick={() => setSection(n.key)} className={clsx('shrink-0 whitespace-nowrap rounded px-2.5 py-1.5 text-left text-sm font-medium transition-colors md:mb-0.5 md:block md:w-full md:text-[15px]', section === n.key ? 'bg-dc-channelActive text-dc-header' : 'text-dc-textMuted hover:bg-dc-channelHover hover:text-dc-text')}>
              {n.label}
            </button>
          ))}
          <div className="mx-1 hidden h-5 w-px shrink-0 bg-[#3f4147] md:my-2 md:block md:h-px md:w-auto" />
          <button
            onClick={async () => {
              onClose();
              await useStore.getState().logout();
            }}
            className="shrink-0 whitespace-nowrap rounded px-2.5 py-1.5 text-left text-sm font-medium text-[#f23f43] hover:bg-dc-channelHover md:block md:w-full md:text-[15px]"
          >
            Log Out
          </button>
        </div>
      </div>
      <div className="dc-scroll relative min-h-0 min-w-0 flex-1 overflow-y-auto px-4 py-4 sm:px-10 sm:py-14 lg:px-20">
        <button onClick={onClose} className="fixed right-2 top-1.5 z-10 flex h-9 w-9 items-center justify-center rounded-full border-2 border-dc-textMuted text-dc-textMuted hover:border-dc-header hover:text-dc-header md:right-6 md:top-6" aria-label="Close settings">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
        <div className="max-w-[680px]">
          {section === 'account' && <AccountSection />}
          {section === 'profiles' && <ProfilesSection />}
          {section === 'appearance' && <AppearanceSection />}
          {section === 'notifications' && <NotificationsSection />}
          {section === 'voice' && <VoiceSection />}
          {section === 'language' && <LanguageSection />}
          {section === 'advanced' && <AdvancedSection />}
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

function AccountSection() {
  const me = useStore((s) => s.user)!;
  const toast = useStore((s) => s.toast);
  const patchUser = useStore((s) => s.patchUser);
  const [username, setUsername] = useState(me.username);
  const [globalName, setGlobalName] = useState(me.globalName || '');
  const [email, setEmail] = useState(me.email);
  const [saving, setSaving] = useState(false);
  const avatarRef = useRef<HTMLInputElement>(null);
  const [pw, setPw] = useState({ current: '', next: '', confirm: '' });
  const [sessions, setSessions] = useState<any[] | null>(null);
  const [twofa, setTwofa] = useState<{ secret: string; qr: string; backupCodes: string[] } | null>(null);
  const [code, setCode] = useState('');
  const [disablePw, setDisablePw] = useState('');

  const loadSessions = () => {
    api('/api/users/@me/sessions')
      .then((res) => setSessions(res.sessions || []))
      .catch(() => setSessions([]));
  };
  useEffect(loadSessions, []);

  const saveProfile = async () => {
    setSaving(true);
    try {
      const res = await patch('/api/users/@me', { username, globalName: globalName || null, email });
      if (res?.user) patchUser(res.user);
      toast('Account updated.', 'success');
    } catch (e) {
      toast(errMessage(e), 'error');
    } finally {
      setSaving(false);
    }
  };

  const uploadAvatar = async (file: File) => {
    const fd = new FormData();
    fd.append('file', file, file.name);
    try {
      const res = await api('/api/users/@me/avatar', { method: 'POST', formData: fd });
      if (res?.user) patchUser(res.user);
      toast('Avatar updated.', 'success');
    } catch (e) {
      toast(errMessage(e), 'error');
    }
  };

  const changePassword = async () => {
    if (pw.next.length < 8) return toast('Password must be at least 8 characters.', 'error');
    if (pw.next !== pw.confirm) return toast('New passwords do not match.', 'error');
    setSaving(true);
    try {
      await post('/api/users/@me/password', { currentPassword: pw.current, newPassword: pw.next });
      setPw({ current: '', next: '', confirm: '' });
      toast('Password changed.', 'success');
    } catch (e) {
      toast(errMessage(e), 'error');
    } finally {
      setSaving(false);
    }
  };

  const start2fa = async () => {
    try {
      const res = await post('/api/users/@me/2fa/setup');
      setTwofa(res);
    } catch (e) {
      toast(errMessage(e), 'error');
    }
  };
  const enable2fa = async () => {
    try {
      const res = await post('/api/users/@me/2fa/enable', { code });
      if (res?.user) patchUser(res.user);
      setTwofa(null);
      setCode('');
      toast('Two-factor authentication enabled.', 'success');
    } catch (e) {
      toast(errMessage(e), 'error');
    }
  };
  const disable2fa = async () => {
    try {
      const res = await post('/api/users/@me/2fa/disable', { password: disablePw });
      if (res?.user) patchUser(res.user);
      setDisablePw('');
      toast('Two-factor authentication disabled.', 'success');
    } catch (e) {
      toast(errMessage(e), 'error');
    }
  };

  return (
    <>
      <H2>My Account</H2>
      <Card className="flex items-center gap-4">
        <button onClick={() => avatarRef.current?.click()} className="relative h-[76px] w-[76px] shrink-0 overflow-hidden rounded-full" title="Change avatar">
          <Avatar user={me} size={76} showStatus={false} />
          <span className="absolute inset-0 hidden items-center justify-center bg-black/50 text-[11px] font-semibold uppercase text-white hover:flex">Change</span>
        </button>
        <input ref={avatarRef} type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadAvatar(f); e.target.value = ''; }} />
        <div className="min-w-0">
          <div className="truncate text-xl font-bold text-dc-header">{me.globalName || me.username}</div>
          <div className="truncate text-sm text-dc-textMuted">@{me.username}</div>
          <button className="dc-btn dc-btn-primary mt-2 !px-3 !py-1.5 text-[13px]" onClick={() => avatarRef.current?.click()}>Change Avatar</button>
        </div>
      </Card>
      <Card>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Username" required>
            <input className="dc-input" value={username} onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_.]/g, ''))} maxLength={32} />
          </Field>
          <Field label="Display Name">
            <input className="dc-input" value={globalName} onChange={(e) => setGlobalName(e.target.value)} maxLength={32} />
          </Field>
          <Field label="Email" required>
            <input className="dc-input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Field label="Account Created">
            <div className="dc-input !bg-[#1e1f22] text-dc-textMuted">{formatLongDate(me.createdAt)}</div>
          </Field>
        </div>
        <div className="flex justify-end">
          <button className="dc-btn dc-btn-primary" disabled={saving} onClick={() => void saveProfile()}>{saving ? <Spinner size={16} /> : null}Save Changes</button>
        </div>
      </Card>

      <Card>
        <h3 className="mb-2 text-base font-semibold text-dc-header">Password and Authentication</h3>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Field label="Current Password">
            <input className="dc-input" type="password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} autoComplete="current-password" />
          </Field>
          <Field label="New Password">
            <input className="dc-input" type="password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} autoComplete="new-password" />
          </Field>
          <Field label="Confirm New Password">
            <input className="dc-input" type="password" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} autoComplete="new-password" />
          </Field>
        </div>
        <div className="mb-5 flex justify-end">
          <button className="dc-btn dc-btn-primary" disabled={saving || !pw.next} onClick={() => void changePassword()}>Change Password</button>
        </div>

        <div className="mb-2 h-px bg-[#3f4147]" />
        <h4 className="mb-1 mt-4 text-sm font-semibold text-dc-header">Two-Factor Authentication</h4>
        {me.mfaEnabled ? (
          <div>
            <p className="mb-2 text-sm text-dc-textMuted">Two-factor authentication is enabled. Enter a 6-digit code from your authenticator app or your password to disable it.</p>
            <div className="flex flex-wrap gap-2">
              <input className="dc-input max-w-[200px]" placeholder="Password" type="password" value={disablePw} onChange={(e) => setDisablePw(e.target.value)} />
              <button className="dc-btn dc-btn-danger" onClick={() => void disable2fa()}>Disable 2FA</button>
            </div>
          </div>
        ) : twofa ? (
          <div>
            <p className="mb-2 text-sm text-dc-textMuted">Scan this QR code with your authenticator app (Google Authenticator, Authy, 1Password), then enter the 6-digit code.</p>
            <div className="mb-3 flex flex-wrap items-start gap-4">
              <img src={twofa.qr} alt="2FA QR code" className="h-[180px] w-[180px] rounded bg-white p-2" />
              <div className="min-w-[200px] flex-1">
                <div className="mb-1 text-xs font-bold uppercase text-dc-textMuted">Manual key</div>
                <div className="mb-3 break-all rounded bg-[#1e1f22] px-2 py-1.5 font-mono text-xs text-dc-text">{twofa.secret}</div>
                <div className="mb-1 text-xs font-bold uppercase text-dc-textMuted">Backup codes — save these now</div>
                <div className="grid grid-cols-2 gap-1 font-mono text-[11px] text-dc-text">
                  {twofa.backupCodes.map((c) => (
                    <span key={c} className="rounded bg-[#1e1f22] px-1.5 py-0.5">{c}</span>
                  ))}
                </div>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <input className="dc-input max-w-[180px]" placeholder="6-digit code" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} />
              <button className="dc-btn dc-btn-primary" disabled={code.length !== 6} onClick={() => void enable2fa()}>Enable 2FA</button>
              <button className="dc-btn dc-btn-ghost" onClick={() => setTwofa(null)}>Cancel</button>
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm text-dc-textMuted">Protect your account with an authenticator app and backup codes.</p>
            <button className="dc-btn dc-btn-primary shrink-0" onClick={() => void start2fa()}>Enable Two-Factor Auth</button>
          </div>
        )}
      </Card>

      <Card>
        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-base font-semibold text-dc-header">Sessions</h3>
          <div className="flex gap-2">
            <button className="dc-btn dc-btn-ghost !px-2 !py-1 text-xs" onClick={loadSessions}>Refresh</button>
            <button
              className="dc-btn dc-btn-danger !px-2 !py-1 text-xs"
              onClick={async () => {
                try {
                  const res = await post('/api/users/@me/sessions/logout-others');
                  toast(`Logged out of ${res.count} other session${res.count === 1 ? '' : 's'}.`, 'success');
                  loadSessions();
                } catch (e) {
                  toast(errMessage(e), 'error');
                }
              }}
            >
              Log Out of All Other Sessions
            </button>
          </div>
        </div>
        {!sessions ? (
          <div className="flex justify-center py-4"><Spinner /></div>
        ) : (
          <div className="space-y-2">
            {sessions.map((s) => (
              <div key={s.id} className="flex items-center gap-3 rounded bg-[#313338] px-3 py-2">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-sm font-medium text-dc-header">
                    {s.device} · {s.os} · {s.browser}
                    {s.current && <span className="rounded bg-dc-success px-1.5 text-[10px] font-bold uppercase text-white">Current</span>}
                  </div>
                  <div className="text-xs text-dc-textMuted">{s.ip} · {s.location} · last seen {new Date(s.lastSeenAt).toLocaleString()}</div>
                </div>
                {!s.current && (
                  <button
                    className="text-xs font-medium text-dc-danger hover:underline"
                    onClick={async () => {
                      try {
                        await del(`/api/users/@me/sessions/${s.id}`);
                        loadSessions();
                      } catch (e) {
                        toast(errMessage(e), 'error');
                      }
                    }}
                  >
                    Log Out
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>
    </>
  );
}

function ProfilesSection() {
  const me = useStore((s) => s.user)!;
  const toast = useStore((s) => s.toast);
  const patchUser = useStore((s) => s.patchUser);
  const [bio, setBio] = useState(me.bio || '');
  const [pronouns, setPronouns] = useState(me.pronouns || '');
  const [accent, setAccent] = useState(me.accentColor || '#5865f2');
  const [banner, setBanner] = useState<string | null>(me.banner || null);
  const bannerRef = useRef<HTMLInputElement>(null);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    try {
      const res = await patch('/api/users/@me', { bio: bio || null, pronouns: pronouns || null, accentColor: accent, banner });
      if (res?.user) patchUser(res.user);
      toast('Profile saved.', 'success');
    } catch (e) {
      toast(errMessage(e), 'error');
    } finally {
      setSaving(false);
    }
  };
  const uploadBanner = async (file: File) => {
    const fd = new FormData();
    fd.append('file', file, file.name);
    try {
      const res = await api('/api/users/@me/banner', { method: 'POST', formData: fd });
      if (res?.user) patchUser(res.user);
      if (res?.url) setBanner(res.url);
      toast('Banner updated.', 'success');
    } catch (e) {
      toast(errMessage(e), 'error');
    }
  };

  const preview = (
    <div className="mb-4 overflow-hidden rounded-xl bg-[#232428] shadow-dc-elevation-mid">
      <div className="relative h-24" style={{ background: banner ? undefined : `linear-gradient(135deg, ${accent}, #232428)` }}>
        {banner && <img src={banner} alt="" className="h-full w-full object-cover" />}
        <div className="absolute -bottom-8 left-4 rounded-full border-[6px] border-[#232428]">
          <Avatar user={me} size={72} showStatus showStatus-ring="" ringColor="#232428" status="online" />
        </div>
      </div>
      <div className="px-4 pb-4 pt-11">
        <div className="text-lg font-bold text-dc-header">{me.globalName || me.username}</div>
        <div className="text-sm text-dc-textMuted">@{me.username}</div>
        {pronouns && <div className="mt-1 text-xs text-dc-textMuted">{pronouns}</div>}
        {bio && <p className="mt-2 whitespace-pre-wrap text-sm text-dc-text">{bio}</p>}
      </div>
    </div>
  );

  return (
    <>
      <H2>Profiles</H2>
      {preview}
      <Card>
        <Field label="Avatar" hint="PNG, JPG, GIF or WebP up to 10 MB. Animated GIFs are supported.">
          <div className="flex items-center gap-3">
            <Avatar user={me} size={48} showStatus={false} />
            <button className="dc-btn dc-btn-secondary" onClick={async () => {
              const input = document.createElement('input');
              input.type = 'file';
              input.accept = 'image/*';
              input.onchange = async () => {
                const f = input.files?.[0];
                if (!f) return;
                const fd = new FormData();
                fd.append('file', f, f.name);
                try {
                  const res = await api('/api/users/@me/avatar', { method: 'POST', formData: fd });
                  if (res?.user) patchUser(res.user);
                  toast('Avatar updated.', 'success');
                } catch (e) {
                  toast(errMessage(e), 'error');
                }
              };
              input.click();
            }}>Change Avatar</button>
          </div>
        </Field>
        <Field label="Banner">
          <div className="flex items-center gap-3">
            <button className="dc-btn dc-btn-secondary" onClick={() => bannerRef.current?.click()}>Change Banner</button>
            {banner && <button className="dc-btn dc-btn-ghost text-xs" onClick={() => setBanner(null)}>Remove</button>}
            <input ref={bannerRef} type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadBanner(f); e.target.value = ''; }} />
          </div>
        </Field>
        <Field label="Accent Color">
          <div className="flex items-center gap-2">
            <input type="color" value={accent} onChange={(e) => setAccent(e.target.value)} className="h-10 w-14 cursor-pointer rounded border-0 bg-transparent" />
            <input className="dc-input max-w-[140px] font-mono" value={accent} onChange={(e) => setAccent(e.target.value)} maxLength={7} />
          </div>
        </Field>
        <Field label="About Me" hint="190 characters max">
          <textarea className="dc-input min-h-[100px]" value={bio} onChange={(e) => setBio(e.target.value)} maxLength={190} />
        </Field>
        <Field label="Pronouns" hint="40 characters max">
          <input className="dc-input" value={pronouns} onChange={(e) => setPronouns(e.target.value)} maxLength={40} placeholder="e.g. they/them" />
        </Field>
        <div className="flex justify-end">
          <button className="dc-btn dc-btn-primary" disabled={saving} onClick={() => void save()}>{saving ? <Spinner size={16} /> : null}Save Changes</button>
        </div>
      </Card>
    </>
  );
}

function AppearanceSection() {
  const me = useStore((s) => s.user)!;
  const saveSettings = useStore((s) => s.saveSettings);
  const themes = [
    { key: 'dark', label: 'Dark', preview: '#313338' },
    { key: 'light', label: 'Light', preview: '#ffffff' },
    { key: 'sync', label: 'Sync with system', preview: 'linear-gradient(90deg,#313338 50%,#ffffff 50%)' },
  ];
  const displays = [
    { key: 'cozy', label: 'Cozy', desc: 'Avatars and comfortable spacing' },
    { key: 'compact', label: 'Compact', desc: 'Messages with tighter spacing' },
  ];
  return (
    <>
      <H2>Appearance</H2>
      <Card>
        <div className="mb-2 text-xs font-bold uppercase tracking-wide text-dc-textMuted">Theme</div>
        <div className="mb-4 grid grid-cols-3 gap-3">
          {themes.map((t) => (
            <button key={t.key} onClick={() => void saveSettings({ theme: t.key })} className={clsx('text-left', me.theme === t.key ? '' : 'opacity-80 hover:opacity-100')}>
              <div className={clsx('mb-1.5 flex h-14 items-end rounded-md border-2 p-1.5', me.theme === t.key ? 'border-dc-blurple' : 'border-transparent')} style={{ background: t.preview.includes('gradient') ? undefined : t.preview, backgroundImage: t.preview.includes('gradient') ? t.preview : undefined }}>
                <span className="h-4 w-10 rounded bg-dc-blurple" />
              </div>
              <div className="flex items-center gap-1.5 text-sm font-medium text-dc-header">
                {me.theme === t.key && <span className="text-dc-blurple">●</span>}
                {t.label}
              </div>
            </button>
          ))}
        </div>
        <div className="mb-2 text-xs font-bold uppercase tracking-wide text-dc-textMuted">Message Display</div>
        <div className="mb-4 grid grid-cols-2 gap-3">
          {displays.map((d) => (
            <button key={d.key} onClick={() => void saveSettings({ messageDisplay: d.key })} className={clsx('rounded-md border-2 p-3 text-left', me.messageDisplay === d.key ? 'border-dc-blurple bg-dc-blurple/10' : 'border-dc-divider hover:border-dc-textMuted')}>
              <div className="text-sm font-semibold text-dc-header">{d.label}</div>
              <div className="text-xs text-dc-textMuted">{d.desc}</div>
            </button>
          ))}
        </div>
        <div className="mb-2 text-xs font-bold uppercase tracking-wide text-dc-textMuted">Chat Font Scaling</div>
        <div className="mb-4 flex items-center gap-3">
          <span className="text-xs text-dc-textMuted">A</span>
          <input type="range" min={0.85} max={1.25} step={0.05} value={me.fontScale || 1} onChange={(e) => void saveSettings({ fontScale: Number(e.target.value) })} className="dc-range flex-1" />
          <span className="text-lg text-dc-textMuted">A</span>
          <span className="w-10 text-right text-xs text-dc-textMuted">{Math.round((me.fontScale || 1) * 100)}%</span>
        </div>
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-sm font-medium text-dc-header">Show Member List</div>
              <div className="text-xs text-dc-textMuted">Display the member list on the right side of channels (desktop).</div>
            </div>
            <Toggle checked={me.showMemberList !== false} onChange={(v) => void saveSettings({ showMemberList: v })} label="Show member list" />
          </div>
          <div className="flex items-center justify-between">
            <div>
              <div className="text-sm font-medium text-dc-header">Show Avatars in Messages</div>
              <div className="text-xs text-dc-textMuted">Keep avatars visible next to messages.</div>
            </div>
            <Toggle checked={me.showAvatars !== false} onChange={(v) => void saveSettings({ showAvatars: v })} label="Show avatars" />
          </div>
          <div className="flex items-center justify-between">
            <div>
              <div className="text-sm font-medium text-dc-header">Reduce Motion</div>
              <div className="text-xs text-dc-textMuted">Minimize animations across the app.</div>
            </div>
            <Toggle checked={Boolean(me.reducedMotion)} onChange={(v) => void saveSettings({ reducedMotion: v })} label="Reduce motion" />
          </div>
        </div>
      </Card>
    </>
  );
}

function NotificationsSection() {
  const me = useStore((s) => s.user)!;
  const saveSettings = useStore((s) => s.saveSettings);
  const toast = useStore((s) => s.toast);
  const ns = (me.notificationSettings || {}) as any;
  const soundsOn = ns.sounds !== false;
  const [perm, setPerm] = useState(typeof Notification !== 'undefined' ? Notification.permission : 'unsupported');
  return (
    <>
      <H2>Notifications</H2>
      <Card>
        <div className="mb-3 flex items-center justify-between">
          <div>
            <div className="text-sm font-medium text-dc-header">Enable Desktop Notifications</div>
            <div className="text-xs text-dc-textMuted">Show a browser notification when you are mentioned while the tab is in the background.</div>
          </div>
          <button
            className="dc-btn dc-btn-secondary !px-3 !py-1.5 text-[13px]"
            onClick={async () => {
              if (typeof Notification === 'undefined') return toast('Browser notifications are not supported here.', 'error');
              const p = await Notification.requestPermission();
              setPerm(p);
              if (p === 'granted') toast('Desktop notifications enabled.', 'success');
              else toast('Notification permission was not granted.', 'info');
            }}
          >
            {perm === 'granted' ? 'Enabled ✓' : perm === 'denied' ? 'Blocked in browser' : 'Enable'}
          </button>
        </div>
        <div className="flex items-center justify-between">
          <div>
            <div className="text-sm font-medium text-dc-header">Notification Sounds</div>
            <div className="text-xs text-dc-textMuted">Play synthesized sounds for messages, mentions, joins and calls.</div>
          </div>
          <Toggle checked={soundsOn} onChange={(v) => void saveSettings({ settings: { ...ns, sounds: v } })} label="Notification sounds" />
        </div>
      </Card>
      <p className="text-sm text-dc-textMuted">Per-server and per-channel notification settings are available from the channel context menu and Server Settings → Notifications.</p>
    </>
  );
}

function VoiceSection() {
  const me = useStore((s) => s.user)!;
  const saveSettings = useStore((s) => s.saveSettings);
  const toast = useStore((s) => s.toast);
  const ns = (me.notificationSettings || {}) as any;
  const [inputs, setInputs] = useState<MediaDeviceInfo[]>([]);
  const [outputs, setOutputs] = useState<MediaDeviceInfo[]>([]);
  const [testing, setTesting] = useState(false);
  const [level, setLevel] = useState(0);
  const cleanupRef = useRef<(() => void) | null>(null);

  const refresh = async () => {
    try {
      const devs = await navigator.mediaDevices.enumerateDevices();
      setInputs(devs.filter((d) => d.kind === 'audioinput'));
      setOutputs(devs.filter((d) => d.kind === 'audiooutput'));
    } catch {
      /* ignore */
    }
  };
  useEffect(() => {
    void refresh();
    return () => cleanupRef.current?.();
  }, []);

  const testMic = async () => {
    if (testing) {
      cleanupRef.current?.();
      cleanupRef.current = null;
      setTesting(false);
      setLevel(0);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      setTesting(true);
      const AC = window.AudioContext || (window as any).webkitAudioContext;
      const ctx = new AC();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      source.connect(analyser);
      const timer = window.setInterval(() => {
        const data = new Uint8Array(analyser.frequencyBinCount);
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (const v of data) sum += v;
        setLevel(Math.min(100, Math.round((sum / data.length) * 2)));
      }, 100);
      cleanupRef.current = () => {
        window.clearInterval(timer);
        stream.getTracks().forEach((t) => t.stop());
        ctx.close().catch(() => null);
      };
    } catch {
      toast('Microphone unavailable or permission denied.', 'error');
    }
  };

  return (
    <>
      <H2>Voice &amp; Video</H2>
      <Card>
        <Field label="Input Device">
          <select className="dc-input" value={ns.inputDeviceId || 'default'} onChange={(e) => void saveSettings({ settings: { ...ns, inputDeviceId: e.target.value } })}>
            <option value="default">Default</option>
            {inputs.map((d) => (
              <option key={d.deviceId} value={d.deviceId}>{d.label || 'Microphone'}</option>
            ))}
          </select>
        </Field>
        <Field label="Output Device">
          <select className="dc-input" value={ns.outputDeviceId || 'default'} onChange={(e) => void saveSettings({ settings: { ...ns, outputDeviceId: e.target.value } })}>
            <option value="default">Default</option>
            {outputs.map((d) => (
              <option key={d.deviceId} value={d.deviceId}>{d.label || 'Speaker'}</option>
            ))}
          </select>
        </Field>
        <Field label="Input Volume">
          <input type="range" min={0} max={100} value={ns.inputVolume ?? 100} onChange={(e) => void saveSettings({ settings: { ...ns, inputVolume: Number(e.target.value) } })} className="dc-range w-full" />
        </Field>
        <div className="mb-2 flex items-center gap-3">
          <button className={clsx('dc-btn', testing ? 'dc-btn-danger' : 'dc-btn-primary')} onClick={() => void testMic()}>{testing ? 'Stop Testing' : 'Test Microphone'}</button>
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-[#1e1f22]">
            <div className="h-full rounded-full bg-dc-success transition-[width] duration-100" style={{ width: `${level}%` }} />
          </div>
        </div>
        <p className="text-xs text-dc-textMuted">Voice uses a peer-to-peer WebRTC mesh for up to a handful of participants. A LiveKit SFU token endpoint is also available when LIVEKIT_URL is configured on the server. Camera and screen share are available while connected to a voice channel.</p>
        <button className="dc-btn dc-btn-ghost mt-2 !px-2 text-xs" onClick={() => void refresh()}>Refresh device list</button>
      </Card>
    </>
  );
}

function LanguageSection() {
  const me = useStore((s) => s.user)!;
  const saveSettings = useStore((s) => s.saveSettings);
  const save = async (locale: string) => {
    await saveSettings({ locale });
    const rtl = ['ar', 'he', 'fa', 'ur'].includes(locale.split('-')[0]);
    document.documentElement.dir = rtl ? 'rtl' : 'ltr';
    document.documentElement.lang = locale;
  };
  useEffect(() => {
    const rtl = ['ar', 'he', 'fa', 'ur'].includes((me.locale || 'en-US').split('-')[0]);
    document.documentElement.dir = rtl ? 'rtl' : 'ltr';
  }, [me.locale]);
  return (
    <>
      <H2>Language</H2>
      <Card>
        <Field label="Preferred Locale" hint="Timestamps and date formats follow this locale. Right-to-left languages switch the layout direction.">
          <select className="dc-input" value={me.locale || 'en-US'} onChange={(e) => void save(e.target.value)}>
            {LOCALES.map((l: any) => {
              const code = typeof l === 'string' ? l : l.code;
              const name = typeof l === 'string' ? l : l.name || l.label || l.code;
              return (
                <option key={code} value={code}>{name}</option>
              );
            })}
          </select>
        </Field>
      </Card>
    </>
  );
}

function AdvancedSection() {
  const me = useStore((s) => s.user)!;
  const saveSettings = useStore((s) => s.saveSettings);
  return (
    <>
      <H2>Advanced</H2>
      <Card>
        <div className="mb-4 flex items-center justify-between">
          <div>
            <div className="text-sm font-medium text-dc-header">Developer Mode</div>
            <div className="text-xs text-dc-textMuted">Right-click menus always show Copy ID options. This option is stored on your account.</div>
          </div>
          <Toggle checked={Boolean(me.developerMode)} onChange={(v) => void saveSettings({ developerMode: v })} label="Developer mode" />
        </div>
        <div className="flex items-center justify-between">
          <div>
            <div className="text-sm font-medium text-dc-header">Sync settings across devices</div>
            <div className="text-xs text-dc-textMuted">Appearance, locale and notification preferences are stored on your account.</div>
          </div>
          <Toggle checked={me.syncAcrossDevices !== false} onChange={(v) => void saveSettings({ syncAcrossDevices: v })} label="Sync settings" />
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <button
            className="dc-btn dc-btn-secondary !py-1.5 text-[13px]"
            onClick={async () => {
              const up = await uploadAttachments([new File([JSON.stringify({ theme: me.theme, locale: me.locale, messageDisplay: me.messageDisplay }, null, 2)], 'nova-settings.json', { type: 'application/json' })]);
              void up;
            }}
          >
            Settings are saved automatically
          </button>
        </div>
      </Card>
      <p className="text-xs text-dc-textMuted">Build v1.0 · Voice calls use WebRTC. Configure LiveKit for an SFU.</p>
    </>
  );
}

export { voice };
