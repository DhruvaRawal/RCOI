// Nearby (LAN) play: a phone hosting with lanHost.ts and players connecting with lanLink.ts, over an
// in-memory stand-in for the Android plugin's WebSocket server.
import { type GameUpdate, type RoomView, type SessionInfo, makeConfig } from '@rcoi/shared';
import { FAST } from '@rcoi/shared/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { lanLink } from '../src/net/lanLink';
import { startLanHost, stopLanHost } from '../src/net/lanHost';
import type { Link } from '../src/net/socket';
import { type LanBridge, type LanServerEvent, parseLanAddress } from '../src/platform/lan';

const tick = () => new Promise((r) => setTimeout(r, 0));

/** The native server: client sockets by id, events to the page. */
class FakeBridge implements LanBridge {
  sockets = new Map<string, FakeSocket>();
  closedByHost: string[] = [];
  advertised: unknown = null;
  stopped = false;
  private listeners = new Set<(ev: LanServerEvent) => void>();
  private next = 1;

  async startServer() {
    this.stopped = false;
    return { port: 8787, addresses: ['192.168.1.2'] };
  }
  async stopServer() {
    this.stopped = true;
    for (const id of [...this.sockets.keys()]) this.drop(id);
  }
  send(id: string, text: string) {
    const s = this.sockets.get(id);
    if (s) setTimeout(() => s.onmessage?.({ data: text }), 0);
  }
  close(id: string) {
    this.closedByHost.push(id);
    this.drop(id);
  }
  onServerEvent(fn: (ev: LanServerEvent) => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  async advertise(info: unknown) {
    this.advertised = info;
  }
  async stopAdvertising() {
    this.advertised = null;
  }
  discover() {
    return () => {};
  }

  accept(s: FakeSocket) {
    const id = `c${this.next++}`;
    this.sockets.set(id, s);
    this.emit({ type: 'open', id });
    return id;
  }
  emit(ev: LanServerEvent) {
    this.listeners.forEach((l) => l(ev));
  }
  drop(id: string) {
    const s = this.sockets.get(id);
    if (!s) return;
    this.sockets.delete(id);
    this.emit({ type: 'close', id });
    setTimeout(() => s.onclose?.(), 0);
  }
}

let bridge: FakeBridge;

/** Stands in for the WebView's WebSocket, connected to `bridge`. */
class FakeSocket {
  onopen?: () => void;
  onmessage?: (m: { data: string }) => void;
  onclose?: () => void;
  private id: string | null = null;
  constructor(_url: string) {
    setTimeout(() => {
      if (bridge.stopped) return this.onclose?.();
      this.id = bridge.accept(this);
      this.onopen?.();
    }, 0);
  }
  send(text: string) {
    const id = this.id;
    if (id) setTimeout(() => bridge.emit({ type: 'message', id, data: text }), 0);
  }
  close() {
    if (this.id) bridge.drop(this.id);
  }
}
(globalThis as { WebSocket?: unknown }).WebSocket = FakeSocket;

/** A player's connection plus everything it received. */
function player(url: string) {
  const got = { connected: false, room: null as RoomView | null, game: null as GameUpdate | null, closed: null as string | null };
  const link: Link = lanLink(url)((event, payload: any) => {
    if (event === 'connect') got.connected = true;
    if (event === 'disconnect') got.connected = false;
    if (event === 'room:state') got.room = payload;
    if (event === 'game:update') got.game = payload;
    if (event === 'room:closed') got.closed = payload.reason;
  });
  const request = <T = any>(event: string, payload: unknown = {}) =>
    new Promise<T>((resolve, reject) => link.emit(event, payload, 2000, (err, res) => (err ? reject(err) : resolve(res as T))));
  return { link, got, request };
}

async function until(pred: () => boolean, label: string) {
  for (let i = 0; i < 400; i++) {
    if (pred()) return;
    await new Promise((r) => setTimeout(r, 5));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

describe('Nearby play', () => {
  afterEach(async () => {
    await stopLanHost();
  });

  it('hosts a room on the phone: create, join by code, bots, a game, and closing it', async () => {
    bridge = new FakeBridge();
    const hosting = await startLanHost(bridge, makeConfig(FAST));
    expect(hosting).toMatchObject({ port: 8787, addresses: ['192.168.1.2'], url: 'ws://127.0.0.1:8787/' });

    const host = player(hosting.url);
    await until(() => host.got.connected, 'host connected');
    const created = await host.request<{ ok: true; session: SessionInfo }>('room:create', { name: 'Asha' });
    expect(created.ok).toBe(true);
    const code = created.session.code;

    const guest = player('ws://192.168.1.2:8787/');
    await until(() => guest.got.connected, 'guest connected');
    expect(await guest.request('room:join', { code, name: 'asha' })).toMatchObject({ ok: false });
    expect(await guest.request('room:join', { code, name: 'Ravi' })).toMatchObject({ ok: true });
    expect(await guest.request('room:start')).toMatchObject({ ok: false, error: 'Only the host can start the game.' });

    expect(await host.request('room:addBot')).toEqual({ ok: true });
    await until(() => guest.got.room?.seats.length === 3, 'three seats');
    expect(await host.request('room:start')).toEqual({ ok: true });
    await until(() => !!guest.got.game && !!host.got.game, 'game updates');
    // Each player only sees their own hand.
    expect(guest.got.game!.view.you).toBe(guest.got.room!.you);
    expect(guest.got.game!.view.you).not.toBe(host.got.game!.view.you);

    await stopLanHost();
    await until(() => !!guest.got.closed, 'room closed');
    expect(guest.got.closed).toBe('The host closed the game.');
    expect(bridge.stopped).toBe(true);
    host.link.close();
    guest.link.close();
  });

  it("bots-only hosting (an outdated app) takes only the host's own connection", async () => {
    bridge = new FakeBridge();
    const hosting = await startLanHost(bridge, makeConfig(FAST), { botsOnly: true });
    const host = player(hosting.url);
    await until(() => host.got.connected, 'host connected');
    const { session } = await host.request<{ session: SessionInfo }>('room:create', { name: 'Asha' });

    const guest = player('ws://192.168.1.2:8787/');
    // It may open for a moment before the host closes it, and its retries are turned away too.
    await until(() => bridge.closedByHost.length >= 2, 'guest turned away');
    await until(() => !guest.got.connected, 'guest closed');
    expect(bridge.sockets.size).toBe(1);
    guest.link.close();

    // Bots still fill the table, and the host's own link can come back after a drop.
    expect(await host.request('room:addBot')).toEqual({ ok: true });
    const [id] = bridge.sockets.keys();
    bridge.drop(id);
    await until(() => !host.got.connected, 'dropped');
    await until(() => host.got.connected, 'reconnected');
    expect(await host.request('room:resume', { token: session.token })).toMatchObject({ ok: true });
    expect(await host.request('room:start')).toEqual({ ok: true });
    host.link.close();
  });

  it('reconnects after a drop and resumes the seat with its token', async () => {
    bridge = new FakeBridge();
    const hosting = await startLanHost(bridge, makeConfig(FAST));
    const p = player(hosting.url);
    await until(() => p.got.connected, 'connected');
    const { session } = await p.request<{ session: SessionInfo }>('room:create', { name: 'Asha' });

    const [id] = bridge.sockets.keys();
    bridge.drop(id); // Wi-Fi blip
    await until(() => !p.got.connected, 'dropped');
    await until(() => p.got.connected, 'reconnected');
    expect(await p.request('room:resume', { token: session.token })).toMatchObject({ ok: true, session: { code: session.code } });
    p.link.close();
  });

  it('closes the old socket when a seat is opened elsewhere', async () => {
    bridge = new FakeBridge();
    const hosting = await startLanHost(bridge, makeConfig(FAST));
    const a = player(hosting.url);
    await until(() => a.got.connected, 'a connected');
    const { session } = await a.request<{ session: SessionInfo }>('room:create', { name: 'Asha' });
    const b = player(hosting.url);
    await until(() => b.got.connected, 'b connected');
    await b.request('room:resume', { token: session.token });
    await until(() => !!a.got.closed, 'kicked');
    expect(bridge.closedByHost).toHaveLength(1);
    a.link.close();
    b.link.close();
  });

  it('fails pending requests when the link closes and ignores bad frames', async () => {
    bridge = new FakeBridge();
    const hosting = await startLanHost(bridge, makeConfig(FAST));
    const p = player(hosting.url);
    await until(() => p.got.connected, 'connected');
    const [id] = bridge.sockets.keys();
    bridge.emit({ type: 'message', id, data: 'not json' });
    bridge.emit({ type: 'message', id, data: JSON.stringify({ e: 'room:unknown', a: 1 }) });
    await tick();
    const pending = p.request('room:create', { name: 'Asha' });
    p.link.close();
    await expect(pending).rejects.toThrow();
  });

  it('parses host addresses', () => {
    expect(parseLanAddress('192.168.1.5')).toEqual({ host: '192.168.1.5', port: 8787 });
    expect(parseLanAddress(' 10.0.0.2:9000 ')).toEqual({ host: '10.0.0.2', port: 9000 });
    expect(parseLanAddress('[fe80::1]:8787')).toEqual({ host: 'fe80::1', port: 8787 });
    expect(parseLanAddress('bad address')).toBeNull();
    expect(parseLanAddress('1.2.3.4:70000')).toBeNull();
  });
});
