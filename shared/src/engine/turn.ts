import type { Ctx } from './context';
import { canEndTurn, hasAnyTurnAction, hasOptionalAction } from './legal';
import type { TurnUsed } from './types';

export const freshTurn = (): TurnUsed => ({ play: false, draw: false, challenge: false });

/**
 * Called after everything the current player does. The turn goes on while they still have something
 * to do: an unused play, draw or challenge, or ability cards. Otherwise it ends by itself.
 */
export function continueTurn(ctx: Ctx): void {
  const s = ctx.s;
  if (s.winner) return;
  s.pending = null;
  if (canEndTurn(s, s.currentPlayer) && !hasOptionalAction(s, s.currentPlayer)) endTurn(ctx);
}

/**
 * Pass the turn clockwise. A player with no legal action is skipped automatically (ruling 8).
 * With the standard card counts at least one player can always act; the guard catches config mistakes.
 */
export function endTurn(ctx: Ctx): void {
  const s = ctx.s;
  if (s.winner) return;
  s.pending = null;
  let idx = s.players.findIndex((p) => p.id === s.currentPlayer);
  for (let i = 0; i < s.players.length; i++) {
    idx = (idx + 1) % s.players.length;
    s.currentPlayer = s.players[idx].id;
    s.turn++;
    s.turnUsed = freshTurn();
    ctx.emit({ type: 'TURN_STARTED', player: s.currentPlayer });
    if (hasAnyTurnAction(s, s.currentPlayer)) return;
    ctx.emit({ type: 'TURN_PASSED', player: s.currentPlayer, reason: 'noLegalAction' });
  }
  throw new Error('Invariant: no player has any legal action');
}
