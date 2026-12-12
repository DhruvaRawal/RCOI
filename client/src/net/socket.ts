import type { Ack } from '@rcoi/shared';
import { io } from 'socket.io-client';
import { getLanBridge } from '../platform/lan';

/**
 * The app's one connection to a game server, behind a small interface so it can be swapped:
 *  - on the web, Socket.IO to this page's own server (Vite proxies /socket.io in dev);
 *  - in the Android app (Nearby play), a plain WebSocket to the phone hosting the game (lanLink.ts),
 *    created when the player hosts or joins.
 * Listeners registered with `onLink` survive swaps. 'connect' and 'disconnect' are delivered too.
 */
export interface Link {
  readonly connected: boolean;
  /** Sends a request; `ack` gets an error (offline, no reply in time) or the server's reply. */
  emit(event: string, payload: unknown, timeoutMs: number, ack: (err: Error | null, res?: unknown) => void): void;
  close(): void;
}

export type Deliver = (event: string, payload?: unknown) => void;
export type LinkFactory = (deliver: Deliver) => Link;

/** True in the Android app: multiplayer is Nearby (same network) instead of Online. */
export const lanMode = !!getLanBridge();

const listeners = new Map<string, Set<(payload: any) => void>>();
let current: Link | null = null;

export function onLink(event: string, fn: (payload: any) => void): void {
  let set = listeners.get(event);
  if (!set) listeners.set(event, (set = new Set()));
  set.add(fn);
}

function dispatch(event: string, payload?: unknown) {
  listeners.get(event)?.forEach((fn) => fn(payload));
}

/** Replaces the connection (null: none). Closing a connected link delivers 'disconnect'. */
export function setLink(factory: LinkFactory | null): void {
  const old = current;
  current = null;
  if (old) {
    const wasConnected = old.connected;
    old.close();
    if (wasConnected) dispatch('disconnect');
  }
  if (!factory) return;
  const link = factory((event, payload) => {
    if (current === link) dispatch(event, payload);
  });
  current = link;
}

const socketIoLink: LinkFactory = (deliver) => {
  const s = io({ autoConnect: true, transports: ['websocket', 'polling'] });
  s.on('connect', () => deliver('connect'));
  s.on('disconnect', () => deliver('disconnect'));
  s.onAny((event: string, payload: unknown) => deliver(event, payload));
  return {
    get connected() {
      return s.connected;
    },
    emit: (event, payload, timeoutMs, ack) => s.timeout(timeoutMs).emit(event, payload, ack),
    close: () => s.disconnect(),
  };
};

// The website connects at once; the app connects when the player hosts or joins a Nearby game.
if (!lanMode) setLink(socketIoLink);

export function request<T = object>(event: string, payload: unknown = {}, timeoutMs = 8000): Promise<Ack<T>> {
  return new Promise((resolve) => {
    const link = current;
    if (!link?.connected) {
      resolve({ ok: false, error: 'Not connected to the server.' });
      return;
    }
    link.emit(event, payload, timeoutMs, (err, res) => {
      if (err) resolve({ ok: false, error: 'The server did not respond.' });
      else resolve(res as Ack<T>);
    });
  });
}

/** Per-tab session storage, so several tabs on one machine are separate players. */
const KEY = 'rcoi.session';
export const sessionStore = {
  load(): { token: string; code: string } | null {
    try {
      const raw = sessionStorage.getItem(KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  },
  save(v: { token: string; code: string }) {
    try {
      sessionStorage.setItem(KEY, JSON.stringify(v));
    } catch {
      /* private mode: resume just won't survive a reload */
    }
  },
  clear() {
    try {
      sessionStorage.removeItem(KEY);
    } catch {
      /* ignore */
    }
  },
};

/** Remembered display name (per browser, convenience only). */
export const nameStore = {
  load(): string {
    try {
      return localStorage.getItem('rcoi.name') ?? '';
    } catch {
      return '';
    }
  },
  save(name: string) {
    try {
      localStorage.setItem('rcoi.name', name);
    } catch {
      /* ignore */
    }
  },
};
