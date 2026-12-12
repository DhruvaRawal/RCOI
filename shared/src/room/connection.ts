import { type Ack, C2S, type PlayerId, S2C, type SessionInfo } from '../index';
import {
  BotDifficultySchema,
  BotTargetSchema,
  CreateRoomSchema,
  JoinRoomSchema,
  PlayerActionSchema,
  ResumeSchema,
} from '../schemas';
import type { Room, Seat } from './Room';
import type { RoomManager } from './RoomManager';

/** How rooms reach sockets. The online server wraps Socket.IO; a phone hosting a Nearby game wraps its LAN server. */
export interface SocketHub {
  /** Deliver one message to one socket (dropped quietly if it has gone). */
  emit(socketId: string, event: string, payload: unknown): void;
  /** Close a socket from the server side. */
  disconnect(socketId: string): void;
}

export type AckFn<T = object> = (res: Ack<T>) => void;

export interface ConnectionHandler {
  /** One client request (a C2S event). `ack` receives the reply. */
  handle(event: string, payload: unknown, ack: AckFn<any>): void;
  /** The socket closed. */
  close(): void;
}

/**
 * One client socket: validates its requests and binds it to a seat. Every host uses it (the Node
 * server and a phone hosting a Nearby game), so both behave identically.
 */
export function handleConnection(rooms: RoomManager, hub: SocketHub, socketId: string): ConnectionHandler {
  let bound: { room: Room; playerId: PlayerId } | null = null;

  const bind = (room: Room, seat: Seat) => {
    unbind();
    bound = { room, playerId: seat.playerId };
    const replaced = room.connect(seat, socketId);
    if (replaced) {
      // The same seat was opened somewhere else: the old tab is disconnected.
      hub.emit(replaced, S2C.kicked, { reason: 'This seat was opened in another tab or device.' });
      hub.disconnect(replaced);
    }
  };

  const unbind = () => {
    if (!bound) return;
    bound.room.disconnect(bound.playerId, socketId);
    bound = null;
  };

  const hostCommand = (fn: (room: Room, playerId: PlayerId) => string | null) => (_p: unknown, reply: AckFn) => {
    if (!bound) return reply({ ok: false, error: 'You are not in a room.' });
    const err = fn(bound.room, bound.playerId);
    reply(err ? { ok: false, error: err } : { ok: true });
  };

  const handlers: Record<string, (payload: unknown, reply: AckFn<any>) => void> = {
    [C2S.create](payload, reply: AckFn<{ session: SessionInfo }>) {
      const p = CreateRoomSchema.safeParse(payload);
      if (!p.success) return reply({ ok: false, error: p.error.issues[0]?.message ?? 'Invalid name.' });
      const room = rooms.create();
      const seat = room.addSeat(p.data.name);
      if (typeof seat === 'string') return reply({ ok: false, error: seat });
      reply({ ok: true, session: room.sessionInfo(seat) });
      bind(room, seat);
    },

    [C2S.join](payload, reply: AckFn<{ session: SessionInfo }>) {
      const p = JoinRoomSchema.safeParse(payload);
      if (!p.success) return reply({ ok: false, error: p.error.issues[0]?.message ?? 'Invalid request.' });
      const room = rooms.get(p.data.code);
      if (!room) return reply({ ok: false, error: 'No room with that code.' });
      // Same name as a disconnected player = rejoin that seat; same name as a connected player = rejected.
      const joined = room.joinByName(p.data.name);
      if (typeof joined === 'string') return reply({ ok: false, error: joined });
      reply({ ok: true, session: room.sessionInfo(joined.seat) });
      bind(room, joined.seat);
    },

    // Reload / reconnect from the same browser tab (its session token).
    [C2S.resume](payload, reply: AckFn<{ session: SessionInfo }>) {
      const p = ResumeSchema.safeParse(payload);
      if (!p.success) return reply({ ok: false, error: 'Invalid request.' });
      const found = rooms.findByToken(p.data.token);
      if (!found) return reply({ ok: false, error: 'That seat could not be found.' });
      reply({ ok: true, session: found.room.sessionInfo(found.seat) });
      bind(found.room, found.seat);
    },

    [C2S.leave](_payload, reply) {
      if (bound) {
        const { room, playerId } = bound;
        bound = null;
        room.leave(playerId);
      }
      reply({ ok: true });
    },

    [C2S.start]: hostCommand((room, id) => room.start(id)),
    [C2S.rematch]: hostCommand((room, id) => room.rematch(id)),
    [C2S.endGame]: hostCommand((room, id) => room.endGame(id)),

    // Bots (host only; the room enforces it).
    [C2S.addBot]: hostCommand((room, id) => room.addBot(id)),
    [C2S.removeBot](payload, reply) {
      const p = BotTargetSchema.safeParse(payload);
      if (!bound) return reply({ ok: false, error: 'You are not in a room.' });
      if (!p.success) return reply({ ok: false, error: 'Invalid request.' });
      const err = bound.room.removeBot(bound.playerId, p.data.playerId);
      reply(err ? { ok: false, error: err } : { ok: true });
    },
    [C2S.setBotDifficulty](payload, reply) {
      const p = BotDifficultySchema.safeParse(payload);
      if (!bound) return reply({ ok: false, error: 'You are not in a room.' });
      if (!p.success) return reply({ ok: false, error: 'Invalid request.' });
      const err = bound.room.setBotDifficulty(bound.playerId, p.data.playerId, p.data.difficulty);
      reply(err ? { ok: false, error: err } : { ok: true });
    },

    [C2S.action](payload, reply) {
      if (!bound?.room.session || bound.room.status !== 'playing') {
        return reply({ ok: false, error: 'No game is running.' });
      }
      const p = PlayerActionSchema.safeParse(payload);
      if (!p.success) return reply({ ok: false, error: 'Invalid action.' });
      reply(bound.room.session.act(bound.playerId, p.data));
    },
  };

  return {
    handle(event, payload, ack) {
      const fn = Object.hasOwn(handlers, event) ? handlers[event] : undefined;
      if (fn) fn(payload, ack);
    },
    close: unbind,
  };
}
