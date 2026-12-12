import { type LanFrame, parseLanFrame } from '../platform/lan';
import type { LinkFactory } from './socket';

/**
 * A connection to a phone hosting a Nearby game: a plain WebSocket carrying the same events and
 * payloads as Socket.IO online (frames in platform/lan.ts). Reconnects with backoff after a drop;
 * on 'connect' the store resumes the seat with its session token, as it does online.
 */
export function lanLink(url: string): LinkFactory {
  return (deliver) => {
    let ws: WebSocket | null = null;
    let open = false;
    let closed = false;
    let retry = 0;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let nextAck = 1;
    const pending = new Map<number, { ack: (err: Error | null, res?: unknown) => void; timer: ReturnType<typeof setTimeout> }>();

    const failPending = () => {
      for (const { ack, timer } of pending.values()) {
        clearTimeout(timer);
        ack(new Error('Disconnected'));
      }
      pending.clear();
    };

    const connect = () => {
      if (closed) return;
      const s = new WebSocket(url);
      ws = s;
      s.onopen = () => {
        retry = 0;
        open = true;
        deliver('connect');
      };
      s.onmessage = (m) => {
        const f = parseLanFrame(String(m.data));
        if (!f) return;
        if ('r' in f) {
          const p = pending.get(f.a);
          if (!p) return;
          pending.delete(f.a);
          clearTimeout(p.timer);
          p.ack(null, f.r);
        } else deliver(f.e, f.p);
      };
      s.onclose = () => {
        if (ws !== s) return;
        ws = null;
        const was = open;
        open = false;
        failPending();
        if (was) deliver('disconnect');
        if (!closed) retryTimer = setTimeout(connect, Math.min(5000, 500 * 2 ** retry++));
      };
    };
    connect();

    return {
      get connected() {
        return open;
      },
      emit(event, payload, timeoutMs, ack) {
        if (!open || !ws) return ack(new Error('Not connected'));
        const id = nextAck++;
        const timer = setTimeout(() => {
          pending.delete(id);
          ack(new Error('No reply'));
        }, timeoutMs);
        pending.set(id, { ack, timer });
        const frame: LanFrame = { e: event, p: payload, a: id };
        ws.send(JSON.stringify(frame));
      },
      close() {
        closed = true;
        clearTimeout(retryTimer);
        const s = ws;
        ws = null;
        open = false;
        s?.close();
        failPending();
      },
    };
  };
}
