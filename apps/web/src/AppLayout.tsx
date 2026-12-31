import React, { useEffect } from 'react';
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

  // Global keyboard shortcuts (Discord-style)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        openModal('quick-switcher');
      } else if (!typing && (e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'm') {
        e.preventDefault();
        voice.toggleMute();
      } else if (!typing && (e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        voice.toggleDeafen();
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
      {/* Desktop sidebars */}
      <div className="hidden h-full shrink-0 md:flex">{sidebars}</div>

      {/* Mobile drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-[70] flex md:hidden" onMouseDown={(e) => { if (e.target === e.currentTarget) setMobileNavOpen(false); }}>
          <div className="absolute inset-0 bg-black/60" />
          <div className="relative flex h-full max-w-[85vw] shadow-dc-elevation-high animate-dc-slide-in">{sidebars}</div>
        </div>
      )}

      {/* Main area */}
      <main className="flex min-h-0 min-w-0 flex-1 flex-col">
        {view === 'friends' || (showHome && !inDM) ? <FriendsPage /> : <ChannelView />}
      </main>

      <Toasts />
      <Lightbox />
      <ModalHost />
    </div>
  );
}
