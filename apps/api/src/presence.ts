import type { Activity, Presence } from '@discord-clone/shared';

export interface PresenceRecord {
  status: 'online' | 'idle' | 'dnd' | 'invisible';
  customStatus: { text: string | null; emoji: string | null; expiresAt: string | null } | null;
  activities: Activity[];
  sockets: Set<string>;
  lastSeen: number;
}

type Listener = (userId: string, presence: Presence) => void;

const records = new Map<string, PresenceRecord>();
const listeners = new Set<Listener>();

function publicPresence(rec: PresenceRecord | undefined): Presence {
  if (!rec || rec.sockets.size === 0) {
    return { status: 'offline', customStatus: null, activities: [] };
  }
  const status = rec.status === 'invisible' ? 'offline' : rec.status;
  return {
    status,
    customStatus: rec.customStatus && (!rec.customStatus.expiresAt || new Date(rec.customStatus.expiresAt).getTime() > Date.now()) ? rec.customStatus : null,
    activities: rec.activities,
  };
}

export const presence = {
  onChange(fn: Listener) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  emit(userId: string) {
    const p = publicPresence(records.get(userId));
    for (const l of listeners) l(userId, p);
  },
  connect(userId: string, socketId: string, initial?: Partial<Pick<PresenceRecord, 'status' | 'customStatus' | 'activities'>>) {
    let rec = records.get(userId);
    const first = !rec || rec.sockets.size === 0;
    if (!rec) {
      rec = { status: initial?.status || 'online', customStatus: initial?.customStatus || null, activities: initial?.activities || [], sockets: new Set(), lastSeen: Date.now() };
      records.set(userId, rec);
    }
    rec.sockets.add(socketId);
    rec.lastSeen = Date.now();
    if (first) presence.emit(userId);
    return publicPresence(rec);
  },
  disconnect(userId: string, socketId: string) {
    const rec = records.get(userId);
    if (!rec) return;
    rec.sockets.delete(socketId);
    rec.lastSeen = Date.now();
    if (rec.sockets.size === 0) {
      rec.activities = [];
      presence.emit(userId);
    }
  },
  set(userId: string, data: Partial<Pick<PresenceRecord, 'status' | 'customStatus' | 'activities'>>) {
    let rec = records.get(userId);
    if (!rec) {
      rec = { status: 'online', customStatus: null, activities: [], sockets: new Set(), lastSeen: Date.now() };
      records.set(userId, rec);
    }
    if (data.status) rec.status = data.status;
    if (data.customStatus !== undefined) rec.customStatus = data.customStatus;
    if (data.activities !== undefined) rec.activities = data.activities;
    presence.emit(userId);
    return publicPresence(rec);
  },
  get(userId: string): Presence {
    return publicPresence(records.get(userId));
  },
  /** Raw status including invisible, for the user themselves. */
  getSelf(userId: string): PresenceRecord | null {
    return records.get(userId) || null;
  },
  isOnline(userId: string) {
    const rec = records.get(userId);
    return Boolean(rec && rec.sockets.size > 0 && rec.status !== 'invisible');
  },
  onlineUserIds(): string[] {
    return [...records.entries()].filter(([, r]) => r.sockets.size > 0 && r.status !== 'invisible').map(([id]) => id);
  },
  clearAll() {
    records.clear();
  },
};
