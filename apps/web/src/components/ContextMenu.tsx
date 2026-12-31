import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import clsx from 'clsx';

export interface MenuItem {
  label: string;
  icon?: React.ReactNode;
  onClick?: () => void;
  danger?: boolean;
  disabled?: boolean;
  checked?: boolean;
  separator?: boolean;
  submenu?: MenuItem[];
}

export function ContextMenu({ x, y, items, onClose, minWidth = 188 }: { x: number; y: number; items: MenuItem[]; onClose: () => void; minWidth?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });
  const [openSub, setOpenSub] = useState<number | null>(null);
  const [subPos, setSubPos] = useState<{ left: number; top: number }>({ left: 0, top: 0 });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    let left = x;
    let top = y;
    if (left + r.width > window.innerWidth - 8) left = Math.max(8, window.innerWidth - r.width - 8);
    if (top + r.height > window.innerHeight - 8) top = Math.max(8, window.innerHeight - r.height - 8);
    setPos({ left, top });
  }, [x, y]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const t = window.setTimeout(() => document.addEventListener('mousedown', onDown), 0);
    document.addEventListener('keydown', onKey);
    window.addEventListener('blur', onClose);
    return () => {
      window.clearTimeout(t);
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('blur', onClose);
    };
  }, [onClose]);

  return (
    <div
      ref={ref}
      className="fixed z-[200] rounded-[3px] bg-[#111214] py-1.5 shadow-dc-menu animate-dc-pop"
      style={{ left: pos.left, top: pos.top, minWidth }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {items.map((it, i) => {
        if (it.separator) return <div key={i} className="my-1 h-px bg-[#2e3035]" />;
        return (
          <div key={i} className="relative">
            <button
              type="button"
              disabled={it.disabled}
              onMouseEnter={(e) => {
                if (it.submenu) {
                  setOpenSub(i);
                  const r = e.currentTarget.getBoundingClientRect();
                  setSubPos({ left: r.right - 4, top: r.top });
                } else setOpenSub(null);
              }}
              onClick={() => {
                if (it.submenu) return;
                if (!it.disabled) {
                  onClose();
                  it.onClick?.();
                }
              }}
              className={clsx(
                'flex w-full items-center gap-2 px-2 py-0.5 text-left text-sm font-medium',
                it.danger ? 'text-[#f23f43]' : 'text-[#b5bac1]',
                it.disabled ? 'cursor-not-allowed opacity-40' : it.danger ? 'hover:bg-[#da373c] hover:text-white' : 'hover:bg-[#5865f2] hover:text-white',
              )}
            >
              <span className="flex h-4 w-4 shrink-0 items-center justify-center">{it.checked ? '✓' : null}</span>
              <span className="flex-1 truncate">{it.label}</span>
              {it.submenu && <span className="text-[10px] opacity-70">▶</span>}
            </button>
            {it.submenu && openSub === i && (
              <div className="fixed z-[210] max-h-[300px] overflow-y-auto rounded-[3px] bg-[#111214] py-1.5 shadow-dc-menu dc-scroll-thin" style={{ left: subPos.left, top: subPos.top, minWidth }}>
                {it.submenu.map((s, j) =>
                  s.separator ? (
                    <div key={j} className="my-1 h-px bg-[#2e3035]" />
                  ) : (
                    <button
                      key={j}
                      type="button"
                      disabled={s.disabled}
                      onClick={() => {
                        onClose();
                        s.onClick?.();
                      }}
                      className={clsx('flex w-full items-center gap-2 px-2 py-0.5 text-left text-sm font-medium', s.checked && 'text-dc-header', 'text-[#b5bac1] hover:bg-[#5865f2] hover:text-white', s.disabled && 'cursor-not-allowed opacity-40')}
                    >
                      <span className="flex h-4 w-4 shrink-0 items-center justify-center">{s.checked ? '✓' : null}</span>
                      <span className="flex-1 truncate">{s.label}</span>
                    </button>
                  ),
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function useMenu() {
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
  const open = (e: { clientX: number; clientY: number; preventDefault?: () => void } | React.MouseEvent, items: MenuItem[]) => {
    e.preventDefault?.();
    setMenu({ x: e.clientX, y: e.clientY, items });
  };
  const element = menu ? <ContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={() => setMenu(null)} /> : null;
  return { open, element, close: () => setMenu(null) };
}
