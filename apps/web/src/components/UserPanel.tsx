import React, { useState } from 'react';
import clsx from 'clsx';
import { useStore } from '../store/useStore';
import { socket } from '../lib/socket';
import { voice } from '../lib/voice';
import { Avatar, STATUS_COLORS } from './common';
import { useMenu } from './ContextMenu';
import { channelDisplayName } from '../store/useStore';
import { CHANNEL_TYPES } from '@nova/shared';

export function UserPanel({ ringColor = '#232428' }: { ringColor?: string }) {
  const user = useStore((s) => s.user)!;
  const presence = useStore((s) => s.presence[s.user?.id || '']);
  const selfVoice = useStore((s) => s.selfVoice);
  const voiceStates = useStore((s) => s.voiceStates);
  const dms = useStore((s) => s.dms);
  const guilds = useStore((s) => s.guilds);
  const openModal = useStore((s) => s.openModal);
  const menu = useMenu();
  const [statusBusy, setStatusBusy] = useState(false);

  const status = presence?.status || 'online';
  const customStatus = presence?.customStatus;

  // Resolve the current voice channel name for the connected panel
  let voiceName = '';
  if (selfVoice.channelId) {
    const vc = dms[selfVoice.channelId];
    if (vc) voiceName = channelDisplayName(vc, user.id);
    else {
      for (const g of Object.values(guilds)) {
        const c = g.channels.find((c) => c.id === selfVoice.channelId);
        if (c) voiceName = c.name || 'Voice';
      }
    }
  }
  const inCall = Boolean(selfVoice.channelId);
  const participants = inCall ? voiceStates[selfVoice.channelId!] || [] : [];

  const setStatus = (s: string) => {
    if (socket.connected) socket.emit('presence:update', { status: s });
  };

  const openStatusMenu = (e: React.MouseEvent) => {
    menu.open(e, [
      { label: 'Online', checked: status === 'online', onClick: () => setStatus('online') },
      { label: 'Idle', checked: status === 'idle', onClick: () => setStatus('idle') },
      { label: 'Do Not Disturb', checked: status === 'dnd', onClick: () => setStatus('dnd') },
      { label: 'Invisible', checked: (status as string) === 'invisible', onClick: () => setStatus('invisible' as any) },
      { separator: true, label: '' },
      { label: 'Set Custom Status', onClick: () => openModal('set-status') },
    ]);
  };

  return (
    <>
      {inCall && (
        <div className="border-t border-black/20 bg-[#232428] px-2 py-2">
          <div className="flex items-center justify-between gap-1">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[13px] font-semibold text-[#23a55a]">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M12 3a9 9 0 0 0-9 9v5a3 3 0 0 0 3 3h1v-8H5v-0a7 7 0 1 1 14 0v0h-2v8h1a3 3 0 0 0 3-3v-5a9 9 0 0 0-9-9Z" />
                </svg>
                Voice Connected
              </div>
              <div className="truncate text-xs text-dc-textMuted" title={voiceName}>
                {voiceName} {participants.length > 0 ? ` / ${participants.length}` : ''}
              </div>
            </div>
            <div className="flex items-center gap-0.5">
              <button
                className={clsx('flex h-8 w-8 items-center justify-center rounded text-dc-textMuted hover:bg-dc-channelHover hover:text-dc-header', selfVoice.selfDeaf && '!text-dc-danger')}
                onClick={() => voice.toggleDeafen()}
                title={selfVoice.selfDeaf ? 'Undeafen' : 'Deafen'}
              >
                <HeadphonesIcon deaf={selfVoice.selfDeaf} />
              </button>
              <button
                className={clsx('flex h-8 w-8 items-center justify-center rounded text-dc-textMuted hover:bg-dc-channelHover hover:text-dc-header', selfVoice.selfMute && '!text-dc-danger')}
                onClick={() => voice.toggleMute()}
                title={selfVoice.selfMute ? 'Unmute' : 'Mute'}
              >
                <MicIcon muted={selfVoice.selfMute} />
              </button>
              <button
                className="flex h-8 w-8 items-center justify-center rounded text-dc-textMuted hover:bg-dc-channelHover hover:text-[#f23f43]"
                onClick={() => voice.leave()}
                title="Disconnect"
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                  <path d="M10.68 13.31a16 16 0 0 0 3.41 2.6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.42 19.42 0 0 1-3.33-2.67m-2.67-3.34a19.79 19.79 0 0 1-3.07-8.63A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91" />
                  <line x1="23" y1="1" x2="1" y2="23" />
                </svg>
              </button>
            </div>
          </div>
        </div>
      )}
      <div className="flex h-[52px] shrink-0 items-center gap-1 bg-[#232428] px-2">
        <button onClick={openStatusMenu} className="flex min-w-0 flex-1 items-center gap-2 rounded px-1 py-1 text-left hover:bg-dc-channelHover">
          <Avatar user={user} size={32} status={status} ringColor={ringColor} />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1 truncate text-[13px] font-semibold leading-[1.1] text-dc-header">
              {user.platformOwner && (
                <svg width="13" height="13" viewBox="0 0 24 24" fill="#f0b232" className="shrink-0" aria-label="Nova Owner">
                  <path d="M3 18h18v2H3v-2Zm0-9 4.5 3.5L12 6l4.5 6.5L21 9l-1.5 7h-15L3 9Z" />
                  <circle cx="3" cy="8" r="1.6" /><circle cx="12" cy="5" r="1.6" /><circle cx="21" cy="8" r="1.6" />
                </svg>
              )}
              <span className="truncate">{user.globalName || user.username}</span>
            </div>
            <div className="truncate text-[11px] leading-tight text-dc-textMuted">{customStatus?.emoji ? `${customStatus.emoji} ` : ''}{customStatus?.text || `#${user.discriminator || '0'}`}</div>
          </div>
        </button>
        <button
          className={clsx('flex h-8 w-8 shrink-0 items-center justify-center rounded text-dc-textMuted hover:bg-dc-channelHover hover:text-dc-header', selfVoice.selfMute && '!text-dc-danger')}
          onClick={() => voice.toggleMute()}
          title={selfVoice.selfMute ? 'Unmute' : 'Mute'}
        >
          <MicIcon muted={selfVoice.selfMute} />
        </button>
        <button
          className={clsx('flex h-8 w-8 shrink-0 items-center justify-center rounded text-dc-textMuted hover:bg-dc-channelHover hover:text-dc-header', selfVoice.selfDeaf && '!text-dc-danger')}
          onClick={() => voice.toggleDeafen()}
          title={selfVoice.selfDeaf ? 'Undeafen' : 'Deafen'}
        >
          <HeadphonesIcon deaf={selfVoice.selfDeaf} />
        </button>
        <button className="flex h-8 w-8 shrink-0 items-center justify-center rounded text-dc-textMuted hover:bg-dc-channelHover hover:text-dc-header" onClick={() => openModal('user-settings')} title="User Settings">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
            <path d="M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58a.49.49 0 0 0 .12-.61l-1.92-3.32a.49.49 0 0 0-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54a.484.484 0 0 0-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96a.49.49 0 0 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58a.49.49 0 0 0-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58ZM12 15.6A3.6 3.6 0 1 1 12 8.4a3.6 3.6 0 0 1 0 7.2Z" />
          </svg>
        </button>
      </div>
      {menu.element}
      <span className="hidden">{statusBusy ? '1' : '0'}</span>
    </>
  );
}

export function MicIcon({ muted, size = 20 }: { muted?: boolean; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor">
      <path d="M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3Z" />
      <path d="M18 11a1 1 0 1 0-2 0 4 4 0 0 1-8 0 1 1 0 1 0-2 0 6 6 0 0 0 5 5.92V19H8.5a1 1 0 1 0 0 2h7a1 1 0 1 0 0-2H13v-2.08A6 6 0 0 0 18 11Z" />
      {muted && <path d="M3.3 2.3a1 1 0 0 0-1.4 1.4l16.4 16.4a1 1 0 0 0 1.4-1.4L3.3 2.3Z" stroke="#232428" strokeWidth="1.4" paintOrder="stroke" />}
    </svg>
  );
}

export function HeadphonesIcon({ deaf, size = 20 }: { deaf?: boolean; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor">
      <path d="M12 3a8 8 0 0 0-8 8v5a3 3 0 0 0 3 3h2v-8H5v0a7 7 0 1 1 14 0v0h-2v8h2a3 3 0 0 0 3-3v-5a8 8 0 0 0-8-8Z" transform="translate(0 1)" />
      {deaf && <path d="M3.3 2.3a1 1 0 0 0-1.4 1.4l16.4 16.4a1 1 0 0 0 1.4-1.4L3.3 2.3Z" stroke="#232428" strokeWidth="1.4" paintOrder="stroke" />}
    </svg>
  );
}

export { STATUS_COLORS };
