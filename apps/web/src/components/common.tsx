import React, { useEffect, useRef } from 'react';
import clsx from 'clsx';
import type { Presence } from '@discord-clone/shared';
import { DEFAULT_AVATAR_COLORS } from '@discord-clone/shared';

export function colorForId(id: string) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return DEFAULT_AVATAR_COLORS[h % DEFAULT_AVATAR_COLORS.length];
}

export const STATUS_COLORS: Record<string, string> = {
  online: '#23a55a',
  idle: '#f0b232',
  dnd: '#f23f43',
  offline: '#80848e',
  invisible: '#80848e',
  streaming: '#593695',
};

export function StatusDot({ status, size = 10, ring = '#2b2d31', className }: { status?: string; size?: number; ring?: string; className?: string }) {
  const st = status && STATUS_COLORS[status] ? status : 'offline';
  return (
    <span
      className={clsx('absolute bottom-0 right-0 block rounded-full', className)}
      style={{ width: size, height: size, background: STATUS_COLORS[st], boxShadow: `0 0 0 2.5px ${ring}`, transform: 'translate(25%, 25%)' }}
      title={st}
    >
      {st === 'offline' && <span className="absolute inset-[3px] rounded-full" style={{ background: ring }} />}
      {st === 'idle' && <span className="absolute inset-[2.5px] rounded-full" style={{ background: ring }} />}
      {st === 'dnd' && <span className="absolute left-[15%] right-[15%] top-1/2 h-[2px] -translate-y-1/2 rounded-full" style={{ background: ring }} />}
    </span>
  );
}

export function presenceOf(p?: Presence | null): string {
  if (!p) return 'offline';
  return p.status || 'offline';
}

interface AvatarProps {
  user?: { id: string; username?: string; globalName?: string | null; avatar?: string | null; accentColor?: string | null } | null;
  name?: string;
  size?: number;
  status?: string | null;
  showStatus?: boolean;
  ringColor?: string;
  className?: string;
  rounded?: 'full' | 'md';
  onClick?: (e: React.MouseEvent) => void;
}

export function Avatar({ user, name, size = 32, status, showStatus = true, ringColor = '#2b2d31', className, rounded = 'full', onClick }: AvatarProps) {
  const display = name || user?.globalName || user?.username || '?';
  const avatar = user?.avatar;
  const bg = user?.accentColor || colorForId(user?.id || display);
  if (avatar) {
    return (
      <div className={clsx('relative shrink-0', className)} style={{ width: size, height: size }} onClick={onClick}>
        <img
          src={avatar}
          alt={display}
          draggable={false}
          className={clsx('h-full w-full object-cover', rounded === 'full' ? 'rounded-full' : 'rounded-md')}
        />
        {showStatus && <StatusDot status={status || 'offline'} size={Math.max(8, Math.round(size * 0.32))} ring={ringColor} />}
      </div>
    );
  }
  return (
    <div className={clsx('relative shrink-0', className)} style={{ width: size, height: size }} onClick={onClick}>
      <div
        className={clsx('flex h-full w-full items-center justify-center font-semibold text-white select-none', rounded === 'full' ? 'rounded-full' : 'rounded-md')}
        style={{ background: bg, fontSize: Math.max(10, Math.round(size * 0.42)) }}
      >
        {display.trim().charAt(0).toUpperCase() || '?'}
      </div>
      {showStatus && <StatusDot status={status || 'offline'} size={Math.max(8, Math.round(size * 0.32))} ring={ringColor} />}
    </div>
  );
}

export function Spinner({ size = 20, className }: { size?: number; className?: string }) {
  return (
    <svg className={clsx('animate-dc-spin', className)} width={size} height={size} viewBox="0 0 24 24" fill="none">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.2" strokeWidth="3" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

export function Toggle({ checked, onChange, disabled, label }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; label?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={clsx('relative h-6 w-[40px] shrink-0 rounded-full transition-colors duration-150', checked ? 'bg-[#23a55a]' : 'bg-[#80848e]', disabled && 'opacity-50')}
    >
      <span className={clsx('absolute top-[3px] block h-[18px] w-[18px] rounded-full bg-white shadow transition-transform duration-150', checked ? 'translate-x-[19px]' : 'translate-x-[3px]')} />
    </button>
  );
}

interface ModalProps {
  title?: React.ReactNode;
  children: React.ReactNode;
  onClose: () => void;
  footer?: React.ReactNode;
  width?: number | string;
  className?: string;
  headerRight?: React.ReactNode;
  noPadding?: boolean;
}

export function Modal({ title, children, onClose, footer, width = 460, className, headerRight, noPadding }: ModalProps) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);
  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-4 animate-dc-fade"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        className={clsx('relative flex max-h-[90vh] w-full flex-col overflow-hidden rounded-[5px] bg-dc-modal shadow-dc-modal animate-dc-pop', className)}
        style={{ maxWidth: width }}
      >
        {title !== undefined && (
          <div className="flex shrink-0 items-start justify-between px-4 pb-2 pt-4">
            <h2 className="min-w-0 flex-1 text-left text-xl font-semibold text-dc-header">{title}</h2>
            {headerRight}
            <button onClick={onClose} className="dc-focus -mr-1 -mt-1 rounded p-1 text-dc-textMuted hover:text-dc-header" aria-label="Close">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </div>
        )}
        <div className={clsx('min-h-0 flex-1 overflow-y-auto dc-scroll', noPadding ? '' : 'px-4 py-2')}>{children}</div>
        {footer && <div className="flex shrink-0 items-center justify-end gap-2 bg-dc-modalFooter px-4 py-3">{footer}</div>}
      </div>
    </div>
  );
}

export function ConfirmModal({
  title,
  children,
  confirmLabel = 'Confirm',
  danger,
  onConfirm,
  onClose,
  loading,
}: {
  title: string;
  children?: React.ReactNode;
  confirmLabel?: string;
  danger?: boolean;
  onConfirm: () => void | Promise<void>;
  onClose: () => void;
  loading?: boolean;
}) {
  return (
    <Modal
      title={title}
      onClose={onClose}
      width={440}
      footer={
        <>
          <button className="dc-btn dc-btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button className={clsx('dc-btn', danger ? 'dc-btn-danger' : 'dc-btn-primary')} onClick={() => void onConfirm()} disabled={loading}>
            {loading ? <Spinner size={16} /> : null}
            {confirmLabel}
          </button>
        </>
      }
    >
      <div className="pb-2 text-[15px] leading-6 text-dc-text">{children}</div>
    </Modal>
  );
}

export function Field({ label, hint, error, children, required }: { label: string; hint?: string; error?: string; children: React.ReactNode; required?: boolean }) {
  return (
    <label className="mb-4 block">
      <div className="mb-2 text-xs font-bold uppercase tracking-wide text-dc-textMuted">
        {label} {required && <span className="text-dc-danger">*</span>}
      </div>
      {children}
      {hint && !error && <div className="mt-1 text-xs text-dc-textMuted">{hint}</div>}
      {error && <div className="mt-1 text-xs font-medium text-dc-danger">{error}</div>}
    </label>
  );
}

/** Format a timestamp like Discord: Today at 14:03, Yesterday at …, or a date. */
export function formatMessageTime(iso: string, opts: { full?: boolean } = {}) {
  const d = new Date(iso);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  const yest = new Date(now.getTime() - 86400000);
  const isYesterday = d.toDateString() === yest.toDateString();
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (opts.full) return `${d.toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' })} ${time}`;
  if (sameDay) return `Today at ${time}`;
  if (isYesterday) return `Yesterday at ${time}`;
  const sameYear = d.getFullYear() === now.getFullYear();
  return sameYear ? `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })} at ${time}` : d.toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' });
}

export function formatLongDate(iso: string) {
  const d = new Date(iso);
  return d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
}

export function dayLabel(iso: string) {
  const d = new Date(iso);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return 'Today';
  const yest = new Date(now.getTime() - 86400000);
  if (d.toDateString() === yest.toDateString()) return 'Yesterday';
  return d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
}
