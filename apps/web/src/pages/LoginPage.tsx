import React, { useState } from 'react';
import clsx from 'clsx';
import { api, errMessage, post } from '../lib/api';
import { useStore } from '../store/useStore';
import { Spinner } from '../components/common';
import { DiscordLogo } from '../components/ServerRail';

type Mode = 'login' | 'register' | 'mfa';

export function LoginPage({ onSuccess, notice }: { onSuccess?: () => void; notice?: string | null }) {
  const [mode, setMode] = useState<Mode>('login');
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [ticket, setTicket] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(notice || null);
  const [busy, setBusy] = useState(false);

  const finish = async () => {
    // Fetch bootstrap for the signed-in session, then let App render the app.
    if (onSuccess) {
      await useStore.getState().bootstrap();
      onSuccess();
      return;
    }
    const ok = await useStore.getState().bootstrap();
    if (!ok) setError(useStore.getState().bootError || 'Could not load your account.');
  };

  const submitLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await post('/api/auth/login', { login: login.trim(), password });
      if (res?.mfaRequired) {
        setTicket(res.ticket);
        setMode('mfa');
        setInfo(null);
        return;
      }
      await finish();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const submitMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await post('/api/auth/login/mfa', { ticket, code: code.trim() });
      await finish();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const submitRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (regPassword.length < 8) return setError('Password must be 8 to 72 characters long.');
    setBusy(true);
    try {
      await post('/api/auth/register', {
        email: email.trim(),
        username: username.trim().toLowerCase(),
        displayName: displayName.trim() || undefined,
        password: regPassword,
      });
      await finish();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const bg = (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      <div className="absolute -left-24 top-10 h-72 w-72 rounded-full bg-white/5 blur-2xl" />
      <div className="absolute -right-16 top-40 h-96 w-96 rounded-full bg-[#7c8cff]/30 blur-3xl" />
      <div className="absolute bottom-[-80px] left-1/3 h-80 w-80 rounded-full bg-[#3c45a5]/50 blur-3xl" />
    </div>
  );

  return (
    <div className="relative flex min-h-dvh w-full items-center justify-center overflow-y-auto bg-gradient-to-br from-[#404eed] via-[#5865f2] to-[#3c45a5] px-4 py-8">
      {bg}
      <div className="relative w-full max-w-[520px]">
        <div className="mb-6 flex items-center justify-center gap-2 text-white">
          <DiscordLogo size={34} />
          <span className="text-xl font-bold tracking-tight">Discord</span>
        </div>
        <div className="rounded-xl bg-[#313338] p-6 shadow-dc-elevation-high sm:p-8">
          {mode === 'login' && (
            <form onSubmit={submitLogin} className="space-y-4">
              <div className="text-center">
                <h1 className="text-2xl font-bold text-dc-header">Welcome back!</h1>
                <p className="mt-1 text-sm text-dc-textMuted">We're so excited to see you again!</p>
              </div>
              {info && <div className="rounded bg-dc-blurple/20 px-3 py-2 text-sm text-[#c9cdfb]">{info}</div>}
              {error && <div className="rounded bg-[#f23f43]/15 px-3 py-2 text-sm text-[#ffb3b5]">{error}</div>}
              <label className="block">
                <span className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-dc-textMuted">
                  Email or Username <span className="text-dc-danger">*</span>
                </span>
                <input className="dc-input" value={login} onChange={(e) => setLogin(e.target.value)} autoComplete="username" autoFocus required />
              </label>
              <label className="block">
                <span className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-dc-textMuted">
                  Password <span className="text-dc-danger">*</span>
                </span>
                <input className="dc-input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
              </label>
              <button
                type="button"
                className="text-sm font-medium text-dc-textLink hover:underline"
                onClick={() => setInfo('Password recovery is not available in this local build. Ask a server admin to reset your password.')}
              >
                Forgot your password?
              </button>
              <button type="submit" className="dc-btn dc-btn-primary w-full !py-2.5 text-[15px]" disabled={busy}>
                {busy ? <Spinner size={18} /> : null}Log In
              </button>
              <div className="text-sm text-dc-textMuted">
                Need an account?{' '}
                <button type="button" className="font-medium text-dc-textLink hover:underline" onClick={() => { setMode('register'); setError(null); }}>
                  Register
                </button>
              </div>
              <div className="rounded-md bg-[#2b2d31] px-3 py-2 text-xs text-dc-textMuted">
                Demo accounts (seeded): <span className="font-mono text-dc-text">alice@example.com</span> · <span className="font-mono text-dc-text">bob@example.com</span> · <span className="font-mono text-dc-text">carol@example.com</span> — password <span className="font-mono text-dc-text">password123</span>
              </div>
            </form>
          )}

          {mode === 'mfa' && (
            <form onSubmit={submitMfa} className="space-y-4">
              <div className="text-center">
                <h1 className="text-2xl font-bold text-dc-header">Two-Factor Authentication</h1>
                <p className="mt-1 text-sm text-dc-textMuted">Enter the 6-digit code from your authenticator app, or one of your backup codes.</p>
              </div>
              {error && <div className="rounded bg-[#f23f43]/15 px-3 py-2 text-sm text-[#ffb3b5]">{error}</div>}
              <label className="block">
                <span className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-dc-textMuted">Code <span className="text-dc-danger">*</span></span>
                <input className="dc-input text-center font-mono text-lg tracking-[0.3em]" value={code} onChange={(e) => setCode(e.target.value)} autoComplete="one-time-code" autoFocus required />
              </label>
              <button type="submit" className="dc-btn dc-btn-primary w-full !py-2.5 text-[15px]" disabled={busy}>
                {busy ? <Spinner size={18} /> : null}Verify &amp; Log In
              </button>
              <button type="button" className="text-sm font-medium text-dc-textLink hover:underline" onClick={() => { setMode('login'); setCode(''); setError(null); }}>
                Back to login
              </button>
            </form>
          )}

          {mode === 'register' && (
            <form onSubmit={submitRegister} className="space-y-4">
              <div className="text-center">
                <h1 className="text-2xl font-bold text-dc-header">Create an account</h1>
                <p className="mt-1 text-sm text-dc-textMuted">Join the community in a few seconds.</p>
              </div>
              {error && <div className="rounded bg-[#f23f43]/15 px-3 py-2 text-sm text-[#ffb3b5]">{error}</div>}
              <label className="block">
                <span className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-dc-textMuted">Email <span className="text-dc-danger">*</span></span>
                <input className="dc-input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" autoFocus required />
              </label>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-dc-textMuted">Display Name</span>
                  <input className="dc-input" value={displayName} onChange={(e) => setDisplayName(e.target.value)} maxLength={32} placeholder="optional" />
                </label>
                <label className="block">
                  <span className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-dc-textMuted">Username <span className="text-dc-danger">*</span></span>
                  <input className="dc-input" value={username} onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_.]/g, ''))} autoComplete="username" minLength={2} maxLength={32} required />
                </label>
              </div>
              <label className="block">
                <span className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-dc-textMuted">Password <span className="text-dc-danger">*</span></span>
                <input className="dc-input" type="password" value={regPassword} onChange={(e) => setRegPassword(e.target.value)} autoComplete="new-password" minLength={8} required />
              </label>
              <button type="submit" className="dc-btn dc-btn-primary w-full !py-2.5 text-[15px]" disabled={busy}>
                {busy ? <Spinner size={18} /> : null}Create Account
              </button>
              <div className="text-sm text-dc-textMuted">
                Already have an account?{' '}
                <button type="button" className="font-medium text-dc-textLink hover:underline" onClick={() => { setMode('login'); setError(null); }}>
                  Log In
                </button>
              </div>
            </form>
          )}
        </div>
        <p className={clsx('mt-4 text-center text-xs text-white/70')}>A full-featured local Discord clone · chat, voice, screen share, roles, threads, reactions and more.</p>
      </div>
    </div>
  );
}

export { api };
