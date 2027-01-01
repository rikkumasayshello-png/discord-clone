import React, { useEffect, useRef, useState } from 'react';
import { post, errMessage } from './lib/api';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom';
import { api } from './lib/api';
import { connectSocket, disconnectSocket } from './lib/socket';
import { voice } from './lib/voice';
import { bindSocket } from './store/bindings';
import { useStore } from './store/useStore';
import { AppLayout } from './AppLayout';
import { LoginPage } from './pages/LoginPage';
import { InvitePage } from './pages/InvitePage';
import { Spinner } from './components/common';

function Root() {
  const location = useLocation();
  const user = useStore((s) => s.user);
  const ready = useStore((s) => s.ready);
  const bootError = useStore((s) => s.bootError);
  const [checking, setChecking] = useState(true);
  const [retry, setRetry] = useState(0);
  const startedRef = useRef(false);

  // Initial session check: if a valid access/refresh cookie exists, bootstrap the app.
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        await api('/api/users/@me', { noRefresh: true });
        if (!alive) return;
        const ok = await useStore.getState().bootstrap();
        if (alive && ok) {
          connectSocket();
          bindSocket();
          voice.bind();
        }
      } catch {
        /* not signed in — show login */
      } finally {
        if (alive) setChecking(false);
      }
    })();
    return () => { alive = false; };
  }, [retry]);

  // Connect realtime when a user is present and guild data is ready.
  useEffect(() => {
    if (!user || !ready || startedRef.current) return;
    startedRef.current = true;
    connectSocket();
    bindSocket();
    voice.bind();
  }, [user, ready]);

  // Unauthorized from any API call or socket auth failure → back to login.
  useEffect(() => {
    const onUnauth = () => {
      const s = useStore.getState();
      if (!s.user) return;
      voice.leave(true);
      disconnectSocket();
      void s.logout();
      startedRef.current = false;
    };
    window.addEventListener('dc:unauthorized', onUnauth);
    return () => window.removeEventListener('dc:unauthorized', onUnauth);
  }, []);

  // Leaving the page should drop the voice connection cleanly.
  useEffect(() => {
    const onUnload = () => voice.leave(true);
    window.addEventListener('beforeunload', onUnload);
    return () => window.removeEventListener('beforeunload', onUnload);
  }, []);

  // Invite links are routed separately; everything else is the single-page app.
  if (location.pathname.startsWith('/invite/')) {
    return <InvitePage />;
  }

  if (checking) {
    return (
      <div className="flex h-dvh w-full items-center justify-center bg-dc-chat text-dc-text">
        <div className="flex flex-col items-center gap-3">
          <Spinner size={32} />
          <span className="text-sm text-dc-textMuted">Connecting to Nova…</span>
        </div>
      </div>
    );
  }

  if (!user) {
    return <LoginPage />;
  }

  if (!ready) {
    return (
      <div className="flex h-dvh w-full items-center justify-center bg-dc-chat text-dc-text">
        <div className="flex flex-col items-center gap-3">
          <Spinner size={32} />
          <span className="text-sm text-dc-textMuted">{bootError ? `Could not load your servers: ${bootError}` : 'Loading your servers…'}</span>
          {bootError && (
            <button className="dc-btn dc-btn-primary" onClick={() => setRetry((n) => n + 1)}>
              Try Again
            </button>
          )}
        </div>
      </div>
    );
  }

  if (user.mustChangePassword) {
    return <ForcePasswordChange />;
  }

  return <AppLayout />;
}

/** Blocking screen shown after the seeded owner's first login. */
function ForcePasswordChange() {
  const user = useStore((s) => s.user)!;
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password.length < 8) return setError('Password must be 8 to 72 characters long.');
    if (password !== confirm) return setError('Passwords do not match.');
    setBusy(true);
    try {
      const res = await post('/api/users/@me/force-password', { newPassword: password });
      if (res?.user) useStore.getState().patchUser(res.user);
      else {
        const me = await api('/api/users/@me');
        if (me?.user) useStore.getState().patchUser(me.user);
      }
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex min-h-dvh w-full items-center justify-center bg-gradient-to-br from-[#404eed] via-[#5865f2] to-[#3c45a5] px-4">
      <form onSubmit={submit} className="w-full max-w-[440px] rounded-xl bg-[#313338] p-6 shadow-dc-elevation-high sm:p-8">
        <h1 className="text-center text-2xl font-bold text-dc-header">Change your password</h1>
        <p className="mt-1 text-center text-sm text-dc-textMuted">
          {user.username === 'owner' ? 'The Nova Owner account must set a new password before continuing.' : 'Your password must be changed before you continue.'}
        </p>
        {error && <div className="mt-4 rounded bg-[#f23f43]/15 px-3 py-2 text-sm text-[#ffb3b5]">{error}</div>}
        <label className="mt-4 block">
          <span className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-dc-textMuted">New Password <span className="text-dc-danger">*</span></span>
          <input className="dc-input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" autoFocus required />
        </label>
        <label className="mt-3 block">
          <span className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-dc-textMuted">Confirm New Password <span className="text-dc-danger">*</span></span>
          <input className="dc-input" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" required />
        </label>
        <button type="submit" className="dc-btn dc-btn-primary mt-5 w-full !py-2.5 text-[15px]" disabled={busy}>
          {busy ? <Spinner size={18} /> : null}Update Password
        </button>
      </form>
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/invite/:code" element={<InvitePage />} />
        <Route path="*" element={<Root />} />
      </Routes>
    </BrowserRouter>
  );
}
