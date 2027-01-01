import React, { useEffect } from 'react';
import clsx from 'clsx';
import { useStore } from './store/useStore';
import { ServerRail } from './components/ServerRail';
import { ChannelSidebar } from './components/ChannelSidebar';
import { HomeSidebar } from './components/HomeSidebar';
import { ChannelView } from './components/ChatView';
import { FriendsPage } from './components/FriendsPage';
import { Toasts, Lightbox } from './components/Toasts';
import { ModalHost } from './modals/ModalHost';
import { voice } from './lib/voice';

export function AppLayout() {
  const view = useStore((s) => s.view);
  const activeGuildId = useStore((s) => s.activeGuildId);
  const activeChannelId = useStore((s) => s.activeChannelId);
  const dms = useStore((s) => s.dms);
  const mobileNavOpen = useStore((s) => s.mobileNavOpen);
  const setMobileNavOpen = useStore((s) => s.setMobileNavOpen);
  const openModal = useStore((s) => s.openModal);
  const modal = useStore((s) => s.modal);

  const showHome = view === 'friends' || view === 'dm';
  const inDM = Boolean(activeChannelId && dms[activeChannelId]);

  // Global keyboard shortcuts (Nova-style)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        openModal('quick-switcher');
      } else if (mod && e.key === '/') {
        e.preventDefault();
        openModal('shortcuts');
      } else if (!typing && mod && e.shiftKey && e.key.toLowerCase() === 'm') {
        e.preventDefault();
        voice.toggleMute();
      } else if (!typing && mod && e.shiftKey && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        voice.toggleDeafen();
      } else if (!typing && mod && e.shiftKey && e.key.toLowerCase() === 'i') {
        e.preventDefault();
        openModal('inbox');
      } else if (!typing && mod && e.shiftKey && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        openModal('pins');
      } else if (!typing && e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        const s = useStore.getState();
        const g = s.activeGuildId ? s.guilds[s.activeGuildId] : null;
        const list = (g?.channels || []).filter((c) => c.type === 0 || c.type === 2 || c.type === 13 || c.type === 15);
        if (!list.length) return;
        e.preventDefault();
        const idx = list.findIndex((c) => c.id === s.activeChannelId);
        const next = list[(idx + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length];
        if (next) s.selectChannel(next.id, { guildId: g!.id });
      } else if (!typing && e.key === 'Escape' && e.shiftKey) {
        e.preventDefault();
        const s = useStore.getState();
        if (s.activeChannelId && s.readStates[s.activeChannelId]) {
          // best-effort: mark the open channel read
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [openModal]);

  useEffect(() => {
    if (modal && mobileNavOpen) setMobileNavOpen(false);
  }, [modal, mobileNavOpen, setMobileNavOpen]);

  // Prevent body scroll while drawer open
  useEffect(() => {
    document.body.style.overflow = mobileNavOpen ? 'hidden' : '';
    return () => { document.body.style.overflow = ''; };
  }, [mobileNavOpen]);

  const sidebars = (
    <>
      <ServerRail />
      {showHome || !activeGuildId ? <HomeSidebar /> : <ChannelSidebar />}
    </>
  );

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-dc-chat font-sans text-dc-text antialiased">
      {/* Desktop + tablet sidebars (three columns never collapse at 768px and above) */}
      <div className="hidden h-full shrink-0 md:flex">{sidebars}</div>

      {/* Phone drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-[70] flex md:hidden" onMouseDown={(e) => { if (e.target === e.currentTarget) setMobileNavOpen(false); }}>
          <div className="absolute inset-0 bg-black/60" />
          <div className="relative flex h-full max-w-[85vw] shadow-dc-elevation-high animate-dc-slide-in">{sidebars}</div>
        </div>
      )}

      {/* Main area */}
      <main className="flex min-h-0 min-w-0 flex-1 flex-col pb-[calc(56px+env(safe-area-inset-bottom))] md:pb-0">
        {view === 'friends' || (showHome && !inDM) ? <FriendsPage /> : <ChannelView />}
      </main>

      <MobileTabBar />

      <Toasts />
      <Lightbox />
      <ModalHost />
    </div>
  );
}

/** Phone-only bottom tab bar: Servers / Messages / Friends / You. */
function MobileTabBar() {
  const view = useStore((s) => s.view);
  const openFriends = useStore((s) => s.openFriends);
  const openModal = useStore((s) => s.openModal);
  const setMobileNavOpen = useStore((s) => s.setMobileNavOpen);
  const selectChannel = useStore((s) => s.selectChannel);
  const dmOrder = useStore((s) => s.dmOrder);
  const mobileNavOpen = useStore((s) => s.mobileNavOpen);

  const tabBase = 'flex flex-1 flex-col items-center justify-center gap-0.5 text-[10px] font-semibold';
  const tab = (active: boolean) => clsx(tabBase, active ? 'text-dc-header' : 'text-dc-textMuted');

  return (
    <nav
      aria-label="Main navigation"
      className="dc-safe-bottom fixed inset-x-0 bottom-0 z-[60] flex h-[calc(56px+env(safe-area-inset-bottom))] items-stretch border-t border-black/40 bg-[#1e1f22] pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      <button
        className={tab(mobileNavOpen)}
        onClick={() => {
          if (useStore.getState().activeChannelId && !mobileNavOpen) {
            // Back to the server/channel lists
            useStore.setState({ mobileNavOpen: true });
          } else {
            setMobileNavOpen(true);
          }
        }}
      >
        <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M4 4h7v7H4V4Zm9 0h7v7h-7V4ZM4 13h7v7H4v-7Zm9 0h7v7h-7v-7Z" /></svg>
        Servers
      </button>
      <button
        className={tab(view === 'dm')}
        onClick={() => {
          const first = dmOrder[0];
          if (first) selectChannel(first);
          else setMobileNavOpen(true);
        }}
      >
        <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M4 4h16a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1h-4v3.3a.7.7 0 0 1-1.14.54L10.5 17H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Z" /></svg>
        Messages
      </button>
      <button className={tab(view === 'friends')} onClick={() => openFriends()}>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M14 8a4 4 0 1 0-4-4 4 4 0 0 0 4 4Zm-8 2a3 3 0 1 0-3-3 3 3 0 0 0 3 3Zm16 0a3 3 0 1 0-3-3 3 3 0 0 0 3 3ZM8 12a3 3 0 1 0 0 6 3 3 0 0 0 0-6Zm8 0a3 3 0 1 0 0 6 3 3 0 0 0 0-6Zm-8 3.5c-2.33 0-7 1.17-7 3.5V21h6v-2c0-.9.4-1.72 1.05-2.3-.02-.07-.05-.13-.05-.2Zm8 0c-.5 0-1.1.06-1.73.18.7.62 1.13 1.42 1.13 2.32v2h6v-2c0-2.33-4.67-3.5-7.4-3.5Z" /></svg>
        Friends
      </button>
      <button className={tab(false)} onClick={() => openModal('user-settings')}>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 12a5 5 0 1 0-5-5 5 5 0 0 0 5 5Zm0 2c-4 0-8 2-8 5v2h16v-2c0-3-4-5-8-5Z" /></svg>
        You
      </button>
    </nav>
  );
}
