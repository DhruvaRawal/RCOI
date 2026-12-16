/**
 * Challenge flow:
 *   declare -> reveal -> (challenger lost)  challenger keeps their card and draws 1
 *                     -> (challenger won)   [reaction window] -> challenger gives 1 card,
 *                                            challenged takes target back + draws 1, challenger draws 1 ability
 * A challenge is an extra: the challenger's turn goes on afterwards (see turn.ts).
 * Each step that needs a choice sets state.pending and stops; the reducer resumes it.
 */
import { cardName } from '../data/cards';
import type { Ctx } from './context';
import { challengeTargets, needsReactionWindow } from './legal';
import {
  bluffTypeOf,
  checkWin,
  drawAbility,
  drawBluff,
  getPile,
  getPlayer,
  giveCard,
  requireInHand,
  returnTargetToOwner,
  topOf,
  visibleCard,
} from './ops';
import { canBeLastCard, isChallengerCardPublic, judgeChallenge } from './rulings';
import { continueTurn } from './turn';
import { type CardId, type ChallengeRecord, type PileId, type PlayerId, fail } from './types';

export function startChallenge(ctx: Ctx, challenger: PlayerId, pileId: PileId, cardId: CardId): void {
  const s = ctx.s;
  const pile = getPile(s, pileId);
  if (s.turnUsed.challenge) fail('CHALLENGE_USED', 'You have already challenged this turn.');
  if (!challengeTargets(s, challenger).includes(pileId)) {
    const top = topOf(pile);
    if (!top) fail('NOTHING_TO_CHALLENGE', `The ${cardName(pile.type)} pile has no played card.`);
    if (top.owner === challenger) fail('OWN_CARD', 'You cannot challenge your own card.');
    fail('NOT_CHALLENGEABLE', 'That card cannot be challenged (it has been challenged or covered before).');
  }
  requireInHand(getPlayer(s, challenger), cardId);

  const top = topOf(pile)!;
  const targetType = bluffTypeOf(s, top.card);
  const challengerCardType = bluffTypeOf(s, cardId);
  const verdict = judgeChallenge(s.config, pile.type, targetType, challengerCardType);

  // Reveal: the target is now face up and can never be challenged again in this placement.
  top.faceUp = true;
  top.challenged = true;
  s.turnUsed.challenge = true;

  const rec: ChallengeRecord = {
    id: s.nextChallengeId++,
    challenger,
    challenged: top.owner,
    pileId,
    pileType: pile.type,
    placementId: top.id,
    target: top.card,
    targetType,
    challengerCard: cardId,
    challengerCardType,
    ...verdict,
  };
  s.lastChallenge = rec;

  ctx.emit(
    {
      type: 'CHALLENGE',
      challengeId: rec.id,
      challenger,
      challenged: rec.challenged,
      pileId,
      pileType: pile.type,
      placementId: top.id,
      targetType,
      matched: rec.matched,
      challengerWon: rec.challengerWon,
      reason: rec.reason,
      ...(isChallengerCardPublic(rec) ? { challengerCardType } : {}),
    },
    { [challenger]: { cards: [visibleCard(s, cardId)] } },
  );

  if (!rec.challengerWon) {
    // Challenger loses: keeps their card and draws 1. The challenged player gives nothing.
    drawBluff(ctx, challenger, 1, 'challengeLost');
    return continueTurn(ctx);
  }

  // Challenger wins: the caught bluffer may get a reaction window (Chikitsaka).
  if (needsReactionWindow(s, rec.challenged, 'LOST_CHALLENGE_AS_BLUFFER')) {
    s.pending = { kind: 'reaction', player: rec.challenged, trigger: 'LOST_CHALLENGE_AS_BLUFFER', challenge: rec };
    return;
  }
  applyBlufferPenalty(ctx, rec);
}

/** The normal penalty for a caught bluffer: starts with the challenger giving them a card. */
export function applyBlufferPenalty(ctx: Ctx, rec: ChallengeRecord): void {
  const s = ctx.s;
  const { challenger: from, challenged: to } = rec;
  const hand = getPlayer(s, from).hand;
  if (hand.length === 0) throw new Error('Invariant: a player with no bluffing cards should already have won');
  if (hand.length === 1) {
    const cardType = bluffTypeOf(s, hand[0]);
    if (!canBeLastCard(cardType)) {
      ctx.emit({ type: 'GIVE_SKIPPED', player: from, cardType });
      return finishWonChallenge(ctx, rec);
    }
  }
  if (hand.length === 1 && s.config.rulings.autoResolveForcedGive) {
    return completeGive(ctx, rec, hand[0], true);
  }
  s.pending = { kind: 'give', from, to, challenge: rec };
}

/** Called by the reducer (player choice / timeout) and by applyBlufferPenalty (forced choice). */
export function completeGive(ctx: Ctx, rec: ChallengeRecord, cardId: CardId, auto: boolean): void {
  ctx.s.pending = null;
  giveCard(ctx, rec.challenger, rec.challenged, cardId, auto);
  // Ruling 7: giving away your last bluffing card wins immediately.
  if (checkWin(ctx, rec.challenger, 'GAVE_LAST_CARD')) return;
  finishWonChallenge(ctx, rec);
}

function finishWonChallenge(ctx: Ctx, rec: ChallengeRecord): void {
  returnTargetToOwner(ctx, rec);
  drawBluff(ctx, rec.challenged, 1, 'caughtBluffing');
  drawAbility(ctx, rec.challenger, 'wonChallenge');
  continueTurn(ctx);
}
