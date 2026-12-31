import React, { useMemo, useState } from 'react';
import clsx from 'clsx';
import { CHANNEL_TYPES, Permissions, hasPermission, type Channel, type GuildMember } from '@discord-clone/shared';
import { useStore } from '../store/useStore';
import { voice } from '../lib/voice';
import { api, errMessage } from '../lib/api';
import { Avatar } from './common';
import { MessageList, TypingIndicator } from './MessageList';
import { Composer } from './Composer';
import { ChannelIcon } from './ChannelSidebar';
import { MicIcon, HeadphonesIcon } from './UserPanel';
import { useMenu } from './ContextMenu';

function Tile({ stream, name, avatarUser, muted, speaking, isSelf, large, sub }: { stream?: MediaStream | null; name: string; avatarUser: any; muted?: boolean; speaking?: boolean; isSelf?: boolean; large?: boolean; sub?: string }) {
  // Render a video element bound to the MediaStream for video tiles
  const videoRef = React.useRef<HTMLVideoElement>(null);
  const hasVideo = Boolean(stream && stream.getVideoTracks().some((t) => t.readyState === 'live'));
  React.useEffect(() => {
    if (videoRef.current && hasVideo && stream) {
      videoRef.current.srcObject = stream;
      void videoRef.current.play().catch(() => null);
    }
  }, [hasVideo, stream]);
  return (
    <div className={clsx('relative flex items-center justify-center overflow-hidden rounded-lg bg-[#111214]', large ? 'h-full min-h-[220px] w-full' : 'aspect-video w-full max-w-[520px]')}>
      {hasVideo ? (
        <video ref={videoRef} autoPlay playsInline muted={isSelf} className={clsx('h-full w-full object-cover', isSelf && '-scale-x-100')} />
      ) : (
        <div className="flex flex-col items-center gap-3">
          <div className={clsx('rounded-full', speaking && 'ring-[3px] ring-[#23a55a]')}>
            <Avatar user={avatarUser} size={large ? 96 : 72} showStatus={false} />
          </div>
          <div className="text-center">
            <div className="text-[15px] font-semibold text-dc-header">{name}{isSelf ? ' (you)' : ''}</div>
            {sub && <div className="text-xs text-dc-textMuted">{sub}</div>}
          </div>
        </div>
      )}
      <div className="absolute bottom-2 left-2 flex items-center gap-1.5 rounded bg-black/60 px-2 py-1 text-xs font-medium text-white">
        {muted && <MicIcon muted size={14} />}
        <span className="max-w-[160px] truncate">{name}{isSelf ? ' (you)' : ''}</span>
      </div>
      {speaking && <div className="pointer-events-none absolute inset-0 rounded-lg ring-[3px] ring-[#23a55a]" />}
    </div>
  );
}

const EMPTY_VOICE_STATES: import('@discord-clone/shared').VoiceState[] = [];

export function VoiceChannelView({ channel, guildId }: { channel: Channel; guildId?: string | null }) {
  const me = useStore((s) => s.user)!;
  const guild = useStore((s) => (guildId ? s.guilds[guildId] : null));
  const voiceStates = useStore((s) => s.voiceStates[channel.id] || EMPTY_VOICE_STATES);
  const selfVoice = useStore((s) => s.selfVoice);
  const streams = useStore((s) => s.streams);
  const setMobileNavOpen = useStore((s) => s.setMobileNavOpen);
  const toast = useStore((s) => s.toast);
  const menu = useMenu();
  const [busy, setBusy] = useState(false);
  const connectedHere = selfVoice.channelId === channel.id;
  const isStage = channel.type === CHANNEL_TYPES.STAGE;

  const perms = useMemo(() => (guildId ? BigInt(channel.permissions || guild?.permissions || '0') : BigInt('0xffffffffffffffff')), [channel.permissions, guild, guildId]);
  const canConnect = hasPermission(perms, Permissions.CONNECT) || hasPermission(perms, Permissions.ADMINISTRATOR);
  const canSpeak = hasPermission(perms, Permissions.SPEAK) || hasPermission(perms, Permissions.ADMINISTRATOR);
  const canModStage = hasPermission(perms, Permissions.MUTE_MEMBERS) || channel.ownerId === me.id;

  const memberOf = (userId: string): GuildMember | null => guild?.members?.find((m) => m.user.id === userId) || null;

  const join = async () => {
    setBusy(true);
    try {
      await voice.join(channel.id);
    } finally {
      setBusy(false);
    }
  };

  const joinTiles = voiceStates.map((st) => {
    const m = memberOf(st.userId);
    const u = m?.user || (st.userId === me.id ? me : null);
    const stream = streams[st.userId]?.stream || null;
    const selfStream = st.userId === me.id ? streams[me.id]?.stream || null : null;
    return { st, u, name: m?.nick || u?.globalName || u?.username || 'Member', stream: stream || selfStream };
  });

  const setSuppressed = async (userId: string, suppress: boolean) => {
    try {
      await api(`/api/voice/channels/${channel.id}/stage/speakers/${userId}`, { method: 'POST', body: { suppress } });
    } catch (e) {
      toast(errMessage(e), 'error');
    }
  };

  const anyoneHere = joinTiles.length > 0;

  return (
    <div className="flex min-h-0 min-w-0 flex-1 bg-dc-chat">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {/* header */}
        <div className="flex h-12 shrink-0 items-center gap-2 border-b border-black/20 px-2 shadow-[0_1px_0_rgba(0,0,0,0.2)] sm:px-4">
          <button onClick={() => setMobileNavOpen(true)} className="flex h-8 w-8 items-center justify-center rounded text-dc-textMuted hover:text-dc-header md:hidden" title="Channels">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M4 6h16M4 12h16M4 18h16" /></svg>
          </button>
          <ChannelIcon type={channel.type} className="h-6 w-6 !text-dc-textMuted" />
          <h1 className="min-w-0 truncate text-[15px] font-semibold text-dc-header">{channel.name}</h1>
          {channel.userLimit ? <span className="hidden text-[13px] text-dc-textMuted sm:inline">/ {channel.userLimit} limit</span> : null}
          <span className="ml-auto flex items-center gap-1">
            {connectedHere && (
              <>
                <button title={selfVoice.selfMute ? 'Unmute' : 'Mute'} onClick={() => voice.toggleMute()} className={clsx('flex h-9 w-9 items-center justify-center rounded hover:bg-dc-channelHover', selfVoice.selfMute ? 'text-dc-danger' : 'text-dc-textMuted hover:text-dc-header')}>
                  <MicIcon muted={selfVoice.selfMute} />
                </button>
                <button title={selfVoice.selfDeaf ? 'Undeafen' : 'Deafen'} onClick={() => voice.toggleDeafen()} className={clsx('flex h-9 w-9 items-center justify-center rounded hover:bg-dc-channelHover', selfVoice.selfDeaf ? 'text-dc-danger' : 'text-dc-textMuted hover:text-dc-header')}>
                  <HeadphonesIcon deaf={selfVoice.selfDeaf} />
                </button>
                <button title="Camera" onClick={() => void voice.toggleCamera()} className={clsx('flex h-9 w-9 items-center justify-center rounded hover:bg-dc-channelHover', streams[me.id]?.camera ? 'text-dc-header' : 'text-dc-textMuted hover:text-dc-header')}>
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M3 6a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v3.5l4.3-2.9A1 1 0 0 1 22 7.4v9.2a1 1 0 0 1-1.7.8L16 14.5V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6Z" /></svg>
                </button>
                <button title="Share Screen" onClick={() => void voice.toggleScreenShare()} className={clsx('flex h-9 w-9 items-center justify-center rounded hover:bg-dc-channelHover', streams[me.id]?.screen ? 'text-dc-success' : 'text-dc-textMuted hover:text-dc-header')}>
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="4" width="20" height="13" rx="2" /><path d="M8 21h8m-4-4v4" /></svg>
                </button>
                <button className="dc-btn dc-btn-danger !px-3 !py-1.5 text-[13px]" onClick={() => voice.leave()}>
                  Disconnect
                </button>
              </>
            )}
          </span>
        </div>

        {/* Stage banner / request to speak */}
        {isStage && connectedHere && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dc-divider bg-dc-channel px-4 py-2 text-sm">
            <span className="text-dc-textMuted">
              {selfVoice.suppress ? "You're in the audience. Raise your hand to request to speak." : 'You are a speaker on stage.'}
            </span>
            {selfVoice.suppress ? (
              <button
                className="dc-btn dc-btn-primary !px-3 !py-1.5 text-[13px]"
                onClick={() => {
                  useStore.setState({ selfVoice: { ...useStore.getState().selfVoice, requestToSpeak: !useStore.getState().selfVoice.requestToSpeak } });
                  import('../lib/socket').then(({ socket }) => socket.emit('voice:state', { requestToSpeak: !useStore.getState().selfVoice.requestToSpeak }));
                }}
              >
                {selfVoice.requestToSpeak ? 'Cancel Request' : '✋ Request to Speak'}
              </button>
            ) : (
              <button className="dc-btn dc-btn-secondary !px-3 !py-1.5 text-[13px]" onClick={() => setSuppressed(me.id, true)}>
                Move to Audience
              </button>
            )}
          </div>
        )}

        <div className="dc-scroll min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
          {!anyoneHere ? (
            <div className="flex h-full flex-col items-center justify-center text-center">
              <div className="mb-4 flex h-20 w-20 items-center justify-center rounded-full bg-dc-channel text-dc-textMuted">
                <ChannelIcon type={channel.type} className="h-10 w-10" />
              </div>
              <h2 className="mb-1 text-2xl font-bold text-dc-header">{channel.name}</h2>
              <p className="mb-5 max-w-sm text-sm text-dc-textMuted">
                {isStage ? 'No one is on stage yet. Join the audience and raise your hand to speak.' : channel.topic || 'It looks like no one is here yet. Join the channel and start talking!'}
              </p>
              {canConnect ? (
                <button className="dc-btn dc-btn-primary" disabled={busy} onClick={() => void join()}>
                  {busy ? 'Connecting…' : 'Join Voice'}
                </button>
              ) : (
                <span className="text-sm text-dc-danger">You do not have permission to connect to this channel.</span>
              )}
            </div>
          ) : (
            <>
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div className="text-[13px] font-semibold uppercase tracking-wide text-dc-textMuted">
                  {isStage ? 'On Stage' : 'In this channel'} — {joinTiles.length}
                </div>
                {!connectedHere && canConnect && (
                  <button className="dc-btn dc-btn-primary !px-3 !py-1.5 text-[13px]" disabled={busy} onClick={() => void join()}>
                    {busy ? 'Connecting…' : 'Join Voice'}
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-3">
                {joinTiles.map(({ st, u, name, stream }) => {
                  const speaking = Boolean((globalThis as any).__dcSpeaking?.[st.userId]);
                  const staged = isStage && st.suppress;
                  return (
                    <div key={st.userId} className="w-full max-w-[360px] sm:w-[300px]">
                      <div className="relative">
                        <Tile
                          stream={stream}
                          name={name}
                          avatarUser={u || { id: st.userId, username: name }}
                          muted={st.selfMute || st.serverMute}
                          speaking={speaking}
                          isSelf={st.userId === me.id}
                          sub={staged ? 'Audience' : isStage ? 'Speaker' : undefined}
                        />
                        {isStage && canModStage && st.userId !== me.id && (
                          <button
                            className="absolute right-2 top-2 z-10 rounded bg-black/70 px-2 py-1 text-xs font-medium text-white hover:bg-dc-blurple"
                            onClick={(e) => {
                              e.stopPropagation();
                              menu.open(e, [
                                { label: staged ? 'Invite to Speak' : 'Move to Audience', onClick: () => void setSuppressed(st.userId, !staged) },
                                { label: 'Server Mute', onClick: () => void api(`/api/voice/guilds/${guildId}/members/${st.userId}/mute`, { method: 'POST', body: { mute: true } }).catch(() => null) },
                                { label: 'Disconnect', danger: true, onClick: () => void api(`/api/voice/guilds/${guildId}/members/${st.userId}/disconnect`, { method: 'POST', body: {} }).catch(() => null) },
                              ]);
                            }}
                          >
                            {staged ? 'Invite to Speak' : 'Manage'}
                          </button>
                        )}
                        {st.requestToSpeak && isStage && (
                          <span className="absolute left-2 top-2 rounded bg-[#f0b232] px-2 py-0.5 text-[11px] font-bold text-[#232428]">✋ Wants to speak</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
              {connectedHere && !canSpeak && !isStage && <div className="mt-4 text-center text-sm text-dc-textMuted">You are listening only — the Speak permission is required to talk.</div>}
            </>
          )}
        </div>
        {menu.element}
      </div>

      {/* Text chat for the voice channel */}
      <div className="hidden min-h-0 w-[360px] shrink-0 flex-col border-l border-black/20 bg-dc-chat lg:flex">
        <div className="flex h-12 shrink-0 items-center border-b border-black/20 px-4 text-[15px] font-semibold text-dc-header shadow-[0_1px_0_rgba(0,0,0,0.2)]"># {channel.name} text chat</div>
        <MessageList channelId={channel.id} guildId={guildId} emptyTitle={`Welcome to #${channel.name}`} emptySubtitle="Share links, notes and chat while you talk." />
        <TypingIndicator channelId={channel.id} guildId={guildId} />
        <Composer channel={{ ...channel, type: CHANNEL_TYPES.TEXT }} guildId={guildId} compact placeholder={`Message #${channel.name}`} />
      </div>
    </div>
  );
}
