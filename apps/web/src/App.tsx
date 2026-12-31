import React, { useEffect, useRef, useState } from 'react';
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
          <span className="text-sm text-dc-textMuted">Connecting to Discord…</span>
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

  return <AppLayout />;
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
