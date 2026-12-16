/**
 * What a player may do right now. The reducer validates with these same functions,
 * and the server sends the result to the client so it can highlight legal targets.
 */
import { cardName } from '../data/cards';
import { getAbilityHandler } from './abilities/registry';
import { abilityTypeOf, bluffTypeOf, canDrawBluff, getPlayer, topOf } from './ops';
import { canBeLastCard, isChallengeable } from './rulings';
import type {
  AbilityOption,
  AwaitingKind,
  CardId,
  GameState,
  LegalActions,
  PileId,
  PlayOption,
  PlayerId,
  ReactionTrigger,
} from './types';

export function playOptions(s: GameState, playerId: PlayerId): { options: PlayOption[]; notice: string | null } {
  const p = getPlayer(s, playerId);
  const allPiles = s.piles.map((x) => x.id);
  if (p.hand.length >= 2) {
    // Any card on any pile. Never hint at the "honest" pile.
    return { options: p.hand.map((cardId) => ({ cardId, pileIds: allPiles, faceUp: false })), notice: null };
  }
  if (p.hand.length === 0) return { options: [], notice: null };

  // Last card: never face down. It can be, though, once a draw has made it one of two.
  const instead = `You can still challenge${s.turnUsed.draw ? ' or use an ability' : ', use an ability, or draw a card and then play'}.`;
  const cardId = p.hand[0];
  const t = bluffTypeOf(s, cardId);
  const name = cardName(t);
  if (!canBeLastCard(t)) {
    return {
      options: [{ cardId, pileIds: [], faceUp: true }],
      notice: `Last card: ${name} can never be your last card, so it can't be played. ${instead}`,
    };
  }
  const match = s.piles.find((x) => x.type === t);
  if (match) {
    return {
      options: [{ cardId, pileIds: [match.id], faceUp: true }],
      notice: `Last card: it can't be played face down. You may play your ${name} face up on the ${name} pile.`,
    };
  }
  return {
    options: [{ cardId, pileIds: [], faceUp: true }],
    notice: `Last card: no open pile matches your ${name}, so it can't be played. ${instead}`,
  };
}

/** Piles whose top card this player could challenge (the once-per-turn limit applies to the current player). */
export function challengeTargets(s: GameState, playerId: PlayerId): PileId[] {
  if (playerId === s.currentPlayer && s.turnUsed.challenge) return [];
  if (getPlayer(s, playerId).hand.length === 0) return [];
  return s.piles
    .filter((pile) => {
      const top = topOf(pile);
      return !!top && top.owner !== playerId && isChallengeable(s, top, true);
    })
    .map((pile) => pile.id);
}

function challengeReason(s: GameState, playerId: PlayerId, targets: PileId[]): string | null {
  if (targets.length) return null;
  if (s.turnUsed.challenge) return 'You have already challenged this turn.';
  if (getPlayer(s, playerId).hand.length === 0) return 'You need a bluffing card to challenge with.';
  return 'No card can be challenged. Only a top card with a meeple, placed by another player, can be challenged.';
}

export const PLAY_DONE = 'You have already played a card this turn.';
export const DRAW_DONE = 'You have already drawn a card this turn.';

function drawReason(s: GameState): string | null {
  if (s.turnUsed.draw) return DRAW_DONE;
  return canDrawBluff(s) ? null : 'The bluffing deck is empty and there are no covered cards to reshuffle.';
}

/** One entry per ability card held. `asTurnAction` is false when it isn't this player's turn. */
export function abilityOptions(s: GameState, playerId: PlayerId, asTurnAction: boolean): AbilityOption[] {
  const p = getPlayer(s, playerId);
  return p.abilities.map((abilityId) => {
    const type = abilityTypeOf(s, abilityId);
    const h = getAbilityHandler(type);
    if (h.timing === 'reaction') {
      return { abilityId, type, timing: 'reaction', needs: 'none', usable: false, reason: h.idleReason };
    }
    if (!asTurnAction) {
      return { abilityId, type, timing: 'turn', needs: h.needs, usable: false, reason: 'Abilities are used on your turn.' };
    }
    const a = h.availability(s, playerId);
    return {
      abilityId,
      type,
      timing: 'turn',
      needs: h.needs,
      usable: a.usable,
      reason: a.reason,
      targetPlayers: a.targetPlayers,
      cardIds: a.cardIds,
    };
  });
}

export function reactionCards(s: GameState, playerId: PlayerId, trigger: ReactionTrigger): CardId[] {
  return getPlayer(s, playerId).abilities.filter((id) => {
    const h = getAbilityHandler(abilityTypeOf(s, id));
    return h.timing === 'reaction' && h.trigger === trigger;
  });
}

/**
 * Whether to pause for a reaction. With 'anyAbility' (default) the pause happens whenever the player
 * holds any ability card, so the pause itself doesn't reveal that they hold a reaction card.
 */
export function needsReactionWindow(s: GameState, playerId: PlayerId, trigger: ReactionTrigger): boolean {
  if (s.config.rulings.reactionWindow === 'anyAbility') return getPlayer(s, playerId).abilities.length > 0;
  return reactionCards(s, playerId, trigger).length > 0;
}

/** One play and one draw are allowed per turn; either can be impossible (stuck last card, nothing to draw). */
function canPlayOrDraw(s: GameState, playerId: PlayerId): boolean {
  return (
    (!s.turnUsed.play && playOptions(s, playerId).options.some((o) => o.pileIds.length > 0)) ||
    (!s.turnUsed.draw && canDrawBluff(s))
  );
}

/** A turn may end once a card has been played or drawn, or when neither is possible. */
export function canEndTurn(s: GameState, playerId: PlayerId): boolean {
  return s.turnUsed.play || s.turnUsed.draw || !canPlayOrDraw(s, playerId);
}

/**
 * Whether the turn waits for the player once it may end. Holding any ability card counts,
 * usable or not, so the turn ending by itself never reveals that someone holds only Chikitsaka.
 */
export function hasOptionalAction(s: GameState, playerId: PlayerId): boolean {
  return (
    canPlayOrDraw(s, playerId) ||
    challengeTargets(s, playerId).length > 0 ||
    getPlayer(s, playerId).abilities.length > 0
  );
}

export function hasAnyTurnAction(s: GameState, playerId: PlayerId): boolean {
  return (
    canPlayOrDraw(s, playerId) ||
    challengeTargets(s, playerId).length > 0 ||
    abilityOptions(s, playerId, true).some((a) => a.usable)
  );
}

/** Who must act now, and what kind of decision it is. Null when the game is over. */
export function awaiting(s: GameState): { player: PlayerId; kind: AwaitingKind } | null {
  if (s.winner) return null;
  if (s.pending?.kind === 'reaction') return { player: s.pending.player, kind: 'reaction' };
  if (s.pending?.kind === 'give') return { player: s.pending.from, kind: 'give' };
  return { player: s.currentPlayer, kind: 'turn' };
}

export function getLegalActions(s: GameState, playerId: PlayerId): LegalActions {
  const none: LegalActions = {
    awaiting: null,
    play: [],
    playNotice: null,
    challenge: { pileIds: [], reason: null },
    draw: { allowed: false, reason: null },
    used: { ...s.turnUsed },
    endTurn: { allowed: false },
    abilities: s.winner ? [] : abilityOptions(s, playerId, false),
    give: null,
    reaction: null,
  };
  const aw = awaiting(s);
  if (!aw || aw.player !== playerId) return none;

  if (aw.kind === 'give' && s.pending?.kind === 'give') {
    return { ...none, awaiting: 'give', give: { to: s.pending.to, cardIds: [...getPlayer(s, playerId).hand] } };
  }
  if (aw.kind === 'reaction' && s.pending?.kind === 'reaction') {
    return { ...none, awaiting: 'reaction', reaction: { abilityIds: reactionCards(s, playerId, s.pending.trigger) } };
  }

  const play = playOptions(s, playerId);
  const targets = challengeTargets(s, playerId);
  const used = { ...s.turnUsed };
  return {
    awaiting: 'turn',
    play: used.play ? play.options.map((o) => ({ ...o, pileIds: [] })) : play.options,
    playNotice: used.play ? null : play.notice,
    challenge: { pileIds: targets, reason: challengeReason(s, playerId, targets) },
    draw: { allowed: !used.draw && canDrawBluff(s), reason: drawReason(s) },
    used,
    endTurn: { allowed: canEndTurn(s, playerId) },
    abilities: abilityOptions(s, playerId, true),
    give: null,
    reaction: null,
  };
}
