// Rooms, game sessions and per-socket request handling. Runtime-neutral (Web Crypto and global
// timers only), so the online server and a phone hosting a Nearby game run the same code.
// A separate entry point (`@rcoi/shared/room`) keeps zod out of the web client's main bundle.

export { Room, type Seat, type RoomDeps } from './Room';
export { RoomManager } from './RoomManager';
export { GameSession, type SessionHost } from './GameSession';
export { BotDriver } from './BotDriver';
export { handleConnection, type AckFn, type ConnectionHandler, type SocketHub } from './connection';
