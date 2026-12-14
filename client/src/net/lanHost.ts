import { DEFAULT_CONFIG, type GameConfig } from '@rcoi/shared';
import { type ConnectionHandler, RoomManager, type SocketHub, handleConnection } from '@rcoi/shared/room';
import { type LanBridge, type LanFrame, lanUrl, parseLanFrame } from '../platform/lan';

// Loaded only when this phone hosts a Nearby game (dynamic import), so zod and the room code stay
// out of the website's bundle.

export interface LanHosting {
  /** URL this device's own player connects to (loopback). */
  url: string;
  port: number;
  /** This device's addresses on the local network, for joining by hand. */
  addresses: string[];
}

let active: { bridge: LanBridge; rooms: RoomManager; off: () => void } | null = null;

/**
 * Hosts a Nearby game on this device: the shell's WebSocket server carries the frames, and a
 * RoomManager running here (the same room code as the online server) is the server. The host
 * player connects to it like everyone else, over loopback, so there is no special host path.
 *
 * `botsOnly` (an outdated app): only one connection at a time, the host's own, so no other phone
 * can take a seat even with the address.
 */
export async function startLanHost(
  bridge: LanBridge,
  config: GameConfig = DEFAULT_CONFIG,
  { botsOnly = false }: { botsOnly?: boolean } = {},
): Promise<LanHosting> {
  await stopLanHost();
  const { port, addresses } = await bridge.startServer();
  const sendFrame = (id: string, frame: LanFrame) => bridge.send(id, JSON.stringify(frame));
  const hub: SocketHub = {
    emit: (id, e, p) => sendFrame(id, { e, p }),
    disconnect: (id) => bridge.close(id),
  };
  const rooms = new RoomManager(config, hub.emit);

  const peers = new Map<string, ConnectionHandler>();
  const off = bridge.onServerEvent((ev) => {
    if (ev.type === 'open') {
      if (botsOnly && peers.size > 0) return bridge.close(ev.id);
      peers.set(ev.id, handleConnection(rooms, hub, ev.id));
    } else if (ev.type === 'message') {
      const conn = peers.get(ev.id);
      const f = parseLanFrame(ev.data);
      if (!conn || !f || !('e' in f)) return;
      const ackId = f.a;
      conn.handle(f.e, f.p, (r) => {
        if (ackId !== undefined) sendFrame(ev.id, { a: ackId, r });
      });
    } else {
      peers.get(ev.id)?.close();
      peers.delete(ev.id);
    }
  });

  active = { bridge, rooms, off };
  return { url: lanUrl('127.0.0.1', port), port, addresses };
}

/** Ends hosting: everyone connected is told the game is over and dropped, and it stops being announced. */
export async function stopLanHost(): Promise<void> {
  const a = active;
  if (!a) return;
  active = null;
  a.rooms.closeAll('The host closed the game.');
  // Let the goodbye messages go out before the server closes.
  await new Promise((r) => setTimeout(r, 250));
  a.off();
  await Promise.allSettled([a.bridge.stopAdvertising(), a.bridge.stopServer()]);
}
