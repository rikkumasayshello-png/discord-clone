import { io, type Socket } from 'socket.io-client';

export const socket: Socket = io({
  autoConnect: false,
  withCredentials: true,
  transports: ['websocket', 'polling'],
  reconnection: true,
  reconnectionDelay: 800,
  reconnectionDelayMax: 5000,
});

let refreshTried = 0;

socket.on('connect_error', async (err) => {
  if (/unauthorized/i.test(err?.message || '')) {
    if (refreshTried > 2) return;
    refreshTried++;
    try {
      const r = await fetch('/api/auth/refresh', { method: 'POST', credentials: 'include' });
      if (r.ok) setTimeout(() => socket.connect(), 50);
      else window.dispatchEvent(new CustomEvent('dc:unauthorized'));
    } catch {
      /* offline */
    }
  }
});

socket.on('connect', () => {
  refreshTried = 0;
});

export function connectSocket() {
  if (!socket.connected) socket.connect();
}
export function disconnectSocket() {
  if (socket.connected) socket.disconnect();
}
