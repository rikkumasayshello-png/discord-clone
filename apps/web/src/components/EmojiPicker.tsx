import React, { useEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import { EMOJI_GROUPS, EMOJI_LIST, searchEmoji } from '@discord-clone/shared';
import { useStore } from '../store/useStore';

export interface PickedEmoji {
  /** Unicode character or custom token `name:id`. */
  value: string;
  id: string | null;
  name: string;
  animated?: boolean;
  url?: string | null;
}

export function EmojiPicker({
  onPick,
  onClose,
  guildId,
  className,
  style,
}: {
  onPick: (e: PickedEmoji) => void;
  onClose?: () => void;
  guildId?: string | null;
  className?: string;
  style?: React.CSSProperties;
}) {
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState<string>(EMOJI_GROUPS[0]);
  const ref = useRef<HTMLDivElement>(null);
  const guild = useStore((s) => (guildId ? s.guilds[guildId] : s.activeGuildId ? s.guilds[s.activeGuildId] : null));

  useEffect(() => {
    if (!onClose) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    // Defer so the click that opened the picker does not close it
    const t = window.setTimeout(() => document.addEventListener('mousedown', onDown), 0);
    document.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(t);
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const results = useMemo(() => {
    if (query.trim()) return searchEmoji(query.trim());
    return EMOJI_LIST.filter((e) => e.group === group);
  }, [query, group]);

  const guildEmojis = useMemo(() => {
    const list: any[] = [];
    for (const g of Object.values(useStore.getState().guilds)) {
      for (const e of g.emojis || []) list.push(e);
    }
    void guild;
    return list;
  }, [guild]);

  const filteredCustom = query.trim() ? guildEmojis.filter((e) => e.name.toLowerCase().includes(query.trim().toLowerCase())) : guildEmojis;

  return (
    <div ref={ref} className={clsx('flex h-[400px] w-[360px] flex-col overflow-hidden rounded-lg bg-[#2b2d31] shadow-dc-elevation-high animate-dc-pop', className)} style={style}>
      <div className="flex shrink-0 items-center justify-between px-3 pb-1 pt-3">
        <span className="text-xs font-bold uppercase tracking-wide text-dc-textMuted">Emoji</span>
        {onClose && (
          <button onClick={onClose} className="text-dc-textMuted hover:text-dc-header" aria-label="Close emoji picker">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        )}
      </div>
      <div className="px-3 pb-2">
        <input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search emoji"
          className="dc-input !bg-[#1e1f22] !py-1.5 text-sm"
        />
      </div>
      <div className="dc-scroll flex-1 overflow-y-auto px-2 pb-2">
        {filteredCustom.length > 0 && !query && (
          <>
            <div className="px-1 pb-1 pt-2 text-xs font-semibold text-dc-textMuted">{guild?.name || 'Server'} Emoji</div>
            <div className="grid grid-cols-8 gap-1">
              {filteredCustom.map((e) => (
                <button
                  key={e.id}
                  type="button"
                  title={`:${e.name}:`}
                  className="flex h-9 w-9 items-center justify-center rounded hover:bg-dc-channelHover"
                  onClick={() => onPick({ value: `${e.name}:${e.id}`, id: e.id, name: e.name, animated: e.animated, url: e.url })}
                >
                  {e.url ? <img src={e.url} alt={e.name} className="h-6 w-6" /> : <span className="text-xs text-dc-textMuted">{e.name.slice(0, 3)}</span>}
                </button>
              ))}
            </div>
          </>
        )}
        {query.trim() ? (
          <>
            <div className="px-1 pb-1 pt-2 text-xs font-semibold text-dc-textMuted">Search results</div>
            {filteredCustom.length === 0 && results.length === 0 ? (
              <div className="p-4 text-center text-sm text-dc-textMuted">No emoji found.</div>
            ) : (
              <div className="grid grid-cols-8 gap-1">
                {filteredCustom.map((e) => (
                  <button key={'c' + e.id} type="button" title={`:${e.name}:`} className="flex h-9 w-9 items-center justify-center rounded hover:bg-dc-channelHover" onClick={() => onPick({ value: `${e.name}:${e.id}`, id: e.id, name: e.name, animated: e.animated, url: e.url })}>
                    {e.url ? <img src={e.url} alt={e.name} className="h-6 w-6" /> : <span className="text-xs">{e.name.slice(0, 3)}</span>}
                  </button>
                ))}
                {results.map((e) => (
                  <button key={e.name} type="button" title={`:${e.name}:`} className="flex h-9 w-9 items-center justify-center rounded text-[22px] leading-none hover:bg-dc-channelHover" onClick={() => onPick({ value: e.emoji, id: null, name: e.name })}>
                    {e.emoji}
                  </button>
                ))}
              </div>
            )}
          </>
        ) : (
          results.map((e) => (
            <button key={e.name} type="button" title={`:${e.name}:`} className="flex h-9 w-9 items-center justify-center rounded text-[22px] leading-none hover:bg-dc-channelHover" onClick={() => onPick({ value: e.emoji, id: null, name: e.name })}>
              {e.emoji}
            </button>
          ))
        )}
      </div>
      {!query.trim() && (
        <div className="flex shrink-0 items-center gap-1 border-t border-dc-divider px-2 py-1.5">
          {EMOJI_GROUPS.map((g) => (
            <button
              key={g}
              type="button"
              title={g}
              onClick={() => setGroup(g)}
              className={clsx('flex-1 rounded px-1 py-1 text-[11px] font-semibold', group === g ? 'bg-dc-channelHover text-dc-header' : 'text-dc-textMuted hover:bg-dc-channelHover')}
            >
              {g.replace(' & ', ' ').split(' ')[0]}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
