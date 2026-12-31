import React from 'react';
import clsx from 'clsx';
import { useStore } from '../store/useStore';

export function Toasts() {
  const toasts = useStore((s) => s.toasts);
  const dismiss = useStore((s) => s.dismissToast);
  if (!toasts.length) return null;
  return (
    <div className="pointer-events-none fixed bottom-5 left-1/2 z-[150] flex w-[min(92vw,420px)] -translate-x-1/2 flex-col items-center gap-2 sm:bottom-auto sm:left-auto sm:right-5 sm:top-5 sm:translate-x-0 sm:items-end">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={clsx(
            'pointer-events-auto flex w-full items-center gap-3 rounded-md px-4 py-3 text-sm font-medium text-white shadow-dc-elevation-high animate-dc-slide-up',
            t.kind === 'error' ? 'bg-[#da373c]' : t.kind === 'success' ? 'bg-[#248046]' : 'bg-[#111214]',
          )}
          role="status"
        >
          <span className="flex-1">{t.message}</span>
          <button onClick={() => dismiss(t.id)} className="opacity-70 hover:opacity-100" aria-label="Dismiss">
            ✕
          </button>
        </div>
      ))}
    </div>
  );
}

export function Lightbox() {
  const url = useStore((s) => s.lightboxUrl);
  const set = useStore((s) => s.setLightbox);
  if (!url) return null;
  return (
    <div className="fixed inset-0 z-[250] flex items-center justify-center bg-black/80 p-6 animate-dc-fade" onClick={() => set(null)}>
      <button className="absolute right-5 top-5 flex h-9 w-9 items-center justify-center rounded-full bg-black/50 text-white hover:bg-black/80" onClick={() => set(null)} aria-label="Close image">
        ✕
      </button>
      <img src={url} alt="attachment" className="max-h-full max-w-full rounded-md object-contain shadow-dc-elevation-high" onClick={(e) => e.stopPropagation()} />
      <a href={url} target="_blank" rel="noreferrer" className="absolute bottom-5 rounded bg-black/60 px-3 py-1.5 text-sm text-white hover:bg-black/80" onClick={(e) => e.stopPropagation()}>
        Open original
      </a>
    </div>
  );
}
