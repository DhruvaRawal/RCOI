import type { DeepPartial, GameConfig } from '../config';

/** Short timers for networked tests (server and Nearby play), so whole games run in moments. */
export const FAST: DeepPartial<GameConfig> = {
  timers: { turnMs: 400, followUpMs: 300, revealHoldMs: 30, disconnectedGraceMs: 300, disconnectedTurnMs: 60, botMinMs: 5, botMaxMs: 20 },
};
