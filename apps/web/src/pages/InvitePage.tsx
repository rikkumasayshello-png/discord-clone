import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api, errMessage } from '../lib/api';
import { useStore } from '../store/useStore';
import { Spinner } from '../components/common';
import { DiscordLogo } from '../components/ServerRail';
import { LoginPage } from './LoginPage';

export function InvitePage() {
  const { code = '' } = useParams();
  const navigate = useNavigate();
  const user = useStore((s) => s.user);
  const addGuild = useStore((s) => s.addGuild);
  const selectChannel = useStore((s) => s.selectChannel);
  const [invite, setInvite] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [joining, setJoining] = useState(false);

  useEffect(() => {
    let alive = true;
    api(`/api/invites/${encodeURIComponent(code)}`, { noRefresh: true })
      .then((res) => { if (alive) setInvite(res); })
      .catch((e) => { if (alive) setError(errMessage(e)); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [code, user?.id]);

  if (!user) {
    return <LoginPage notice={invite ? `Log in to join ${invite.guild?.name || 'the server'}.` : null} />;
  }

  const accept = async () => {
    setJoining(true);
    setError(null);
    try {
      const res = await api(`/api/invites/${encodeURIComponent(code)}`, { method: 'POST', body: {} });
      if (res?.guild) addGuild(res.guild, true);
      const chId = res?.channel?.id || res?.guild?.channels?.find((c: any) => c.type === 0)?.id;
      if (chId) selectChannel(chId, { guildId: res.guild.id });
      navigate('/', { replace: true });
    } catch (e) {
      setError(errMessage(e));
      setJoining(false);
    }
  };

  const guild = invite?.guild;
  return (
    <div className="relative flex min-h-dvh w-full items-center justify-center overflow-y-auto bg-gradient-to-br from-[#404eed] via-[#5865f2] to-[#3c45a5] px-4 py-8">
      <div className="relative w-full max-w-[460px]">
        <div className="mb-6 flex items-center justify-center gap-2 text-white">
          <DiscordLogo size={30} />
          <span className="text-lg font-bold">Discord</span>
        </div>
        <div className="rounded-xl bg-[#313338] p-6 text-center shadow-dc-elevation-high sm:p-8">
          {loading ? (
            <div className="flex justify-center py-10"><Spinner /></div>
          ) : error && !invite ? (
            <>
              <div className="mb-2 text-4xl">⚠️</div>
              <h1 className="mb-1 text-xl font-bold text-dc-header">Invite Invalid</h1>
              <p className="mb-5 text-sm text-dc-textMuted">{error}</p>
              <button className="dc-btn dc-btn-primary w-full" onClick={() => navigate('/', { replace: true })}>Go Home</button>
            </>
          ) : invite ? (
            <>
              <div className="mx-auto mb-4 flex h-20 w-20 items-center justify-center overflow-hidden rounded-2xl bg-[#1e1f22] text-2xl font-bold text-dc-header">
                {guild?.icon ? <img src={guild.icon} alt="" className="h-full w-full object-cover" /> : (guild?.name || 'S').slice(0, 2).toUpperCase()}
              </div>
              <p className="text-sm text-dc-textMuted">You've been invited to join</p>
              <h1 className="mb-3 break-words text-2xl font-bold text-dc-header">{guild?.name || 'a server'}</h1>
              {guild?.description && <p className="mb-3 text-sm text-dc-text">{guild.description}</p>}
              <div className="mb-5 flex items-center justify-center gap-4 text-xs text-dc-textMuted">
                <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-dc-success" />{invite.approximatePresenceCount ?? 0} Online</span>
                <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-dc-textMuted" />{invite.approximateMemberCount ?? 0} Members</span>
              </div>
              {invite.channel?.name && (
                <div className="mb-4 rounded-md bg-[#2b2d31] px-3 py-2 text-left text-xs text-dc-textMuted">
                  You'll land in <span className="font-semibold text-dc-header">#{invite.channel.name}</span>
                  {invite.inviter?.username && <> · invited by <span className="text-dc-text">{invite.inviter.globalName || invite.inviter.username}</span></>}
                </div>
              )}
              {error && <div className="mb-3 rounded bg-[#f23f43]/15 px-3 py-2 text-sm text-[#ffb3b5]">{error}</div>}
              <button className="dc-btn dc-btn-primary w-full !py-2.5 text-[15px]" disabled={joining} onClick={() => void accept()}>
                {joining ? <Spinner size={18} /> : null}Accept Invite
              </button>
              <button className="mt-3 text-xs text-dc-textMuted hover:underline" onClick={() => navigate('/', { replace: true })}>
                Not now — take me home
              </button>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
