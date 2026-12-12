import { C2S } from '@rcoi/shared';
import { type RoomManager, type SocketHub, handleConnection } from '@rcoi/shared/room';
import type { Server, Socket } from 'socket.io';

/** Socket.IO adapter: request handling itself lives in @rcoi/shared/room (handleConnection). */
export function socketHub(io: Server): SocketHub {
  return {
    emit: (socketId, event, payload) => io.to(socketId).emit(event, payload),
    disconnect: (socketId) => io.in(socketId).disconnectSockets(true),
  };
}

export function registerHandlers(io: Server, hub: SocketHub, rooms: RoomManager): void {
  io.on('connection', (socket: Socket) => {
    const conn = handleConnection(rooms, hub, socket.id);
    for (const event of Object.values(C2S)) {
      socket.on(event, (payload: unknown, ack: unknown) => {
        conn.handle(event, payload, typeof ack === 'function' ? (ack as () => void) : () => {});
      });
    }
    socket.on('disconnect', () => conn.close());
  });
}
