/**
 * Local-network ("Nearby") play, provided by a native shell (the Android app) and absent on the web.
 *
 * The shell installs `window.rcoiLan` before the game loads. When it is there, Home offers Nearby
 * play instead of Online: one phone runs a small WebSocket server and hosts the room in its own
 * JavaScript (net/lanHost.ts, the same room code as the online server); every player, the host
 * included, connects to it with net/lanLink.ts. Rules, rooms, bots and timers are the same as online.
 */

/** The port a hosting phone tries first; the shell may fall back to another one. */
export const LAN_DEFAULT_PORT = 8787;

export type LanServerEvent =
  | { type: 'open'; id: string }
  | { type: 'message'; id: string; data: string }
  | { type: 'close'; id: string };

/** A game being hosted on the local network, as found by discovery. */
export interface LanGame {
  /** Stable while the game is visible. */
  id: string;
  /** The host player's name. */
  name: string;
  /** The room code to join. */
  code: string;
  host: string;
  port: number;
}

export interface LanBridge {
  /** Starts this device's WebSocket server (stopping any earlier one). */
  startServer(): Promise<{ port: number; addresses: string[] }>;
  stopServer(): Promise<void>;
  /** Sends one text frame; quietly ignored if that client has gone. */
  send(clientId: string, text: string): void;
  /** Closes one client's connection. */
  close(clientId: string): void;
  onServerEvent(listener: (ev: LanServerEvent) => void): () => void;
  /** Announces the hosted game so other phones on the network can find it. */
  advertise(info: { name: string; code: string; port: number }): Promise<void>;
  stopAdvertising(): Promise<void>;
  /** Watches for hosted games; the listener gets the full current list each time it changes. */
  discover(listener: (games: LanGame[]) => void): () => void;
}

/**
 * Frames on the LAN socket (JSON text). Same events and payloads as Socket.IO online:
 *   client -> host  { e: event, p: payload, a?: ackId }
 *   host -> client  { e: event, p: payload }  or  { a: ackId, r: reply }
 */
export type LanFrame = { e: string; p?: unknown; a?: number } | { a: number; r: unknown };

export function parseLanFrame(text: string): LanFrame | null {
  try {
    const f = JSON.parse(text) as Record<string, unknown>;
    if (!f || typeof f !== 'object') return null;
    if (f.a !== undefined && (typeof f.a !== 'number' || !Number.isSafeInteger(f.a))) return null;
    if (typeof f.e === 'string') return f as LanFrame;
    if (typeof f.a === 'number' && 'r' in f) return f as LanFrame;
    return null;
  } catch {
    return null;
  }
}

declare global {
  interface Window {
    rcoiLan?: LanBridge;
  }
}

export function getLanBridge(): LanBridge | null {
  return typeof window !== 'undefined' ? (window.rcoiLan ?? null) : null;
}

/** `ws://` URL for a host address; IPv6 literals get brackets. */
export function lanUrl(host: string, port: number): string {
  const h = host.includes(':') && !host.startsWith('[') ? `[${host}]` : host;
  return `ws://${h}:${port}/`;
}

/** Splits "192.168.1.5" or "192.168.1.5:9000" into host and port. */
export function parseLanAddress(input: string): { host: string; port: number } | null {
  const s = input.trim();
  const m = /^(\[[^\]]+\]|[^:\s]+)(?::(\d{1,5}))?$/.exec(s);
  if (!m) return null;
  const port = m[2] ? Number(m[2]) : LAN_DEFAULT_PORT;
  if (port < 1 || port > 65535) return null;
  return { host: m[1].replace(/^\[|\]$/g, ''), port };
}
