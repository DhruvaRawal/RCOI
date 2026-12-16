/**
 * Computer players. They decide ONLY from their own PlayerView (plus what they remember of their own
 * plays), exactly the information a human in that seat has, so bots can never cheat.
 *
 *  easy   - random legal moves
 *  medium - plays honestly when it can, gets rid of Vidushaka early (it can never be the last card), keeps a
 *           card that can finish, challenges players close to winning, uses abilities, gives away its
 *           least useful card. The turn needs a play or a draw; it draws as well as
 *           plays only when that can bring a card that finishes the game
 *  hard   - medium + counts the cards it can account for to estimate how likely a played card is a bluff
 *           and which challenger card most likely wins
 */
import { BLUFF_CARDS, BLUFF_TYPES, type BluffType } from '../data/cards';
import { beats } from '../data/winMatrix';
import { canBeLastCard } from '../engine/rulings';
import type { CardId, PlayOption, PlayerAction, PlayerId, VisibleEvent } from '../engine/types';
import type { PlayerView } from '../engine/view';
import { chooseBotAction } from '../testing/bot';

export const BOT_DIFFICULTIES = ['easy', 'medium', 'hard'] as const;
export type BotDifficulty = (typeof BOT_DIFFICULTIES)[number];

/** What a bot remembers between turns: the type of each card it played face down. */
export interface BotMemory {
  ownDown: Record<number, BluffType>;
}

export function newBotMemory(): BotMemory {
  return { ownDown: {} };
}

/** Feed the bot the (already filtered) events it received. */
export function observeEvents(memory: BotMemory, events: VisibleEvent[], me: PlayerId): void {
  for (const e of events) {
    if (e.type === 'CARD_PLAYED' && e.player === me && !e.faceUp) {
      const t = e.mine?.cards?.[0]?.type;
      if (t) memory.ownDown[e.placementId] = t as BluffType;
    }
  }
}

export function decideBotAction(
  view: PlayerView,
  difficulty: BotDifficulty,
  memory: BotMemory,
  rand: () => number,
): PlayerAction | null {
  if (difficulty === 'easy') return chooseBotAction(view.legal, rand);
  return smartAction(view, difficulty === 'hard', memory, rand) ?? chooseBotAction(view.legal, rand);
}

// ---------------------------------------------------------------------------

const TOTAL_PER_TYPE = 7;

/**
 * Bot knobs (exported so tests can measure each one). A wrong challenge only costs one drawn card and
 * the turn goes on, so it is worth challenging whenever the chance of winning is decent.
 */
export const BOT_TUNING = {
  /** Challenge when the estimated chance of winning (plus the bonuses below) reaches this. */
  challengeThreshold: { medium: 0.55, hard: 0.35 },
  /** Medium doesn't count cards: it guesses every card is a bluff this often. */
  mediumBluffGuess: 0.5,
  /** Extra eagerness against a player with 1 / 2 cards left. */
  urgency: [0.2, 0.1],
  /** Extra eagerness when stuck on an unplayable last card: winning a challenge gives it away and wins. */
  stuckBonus: 0.25,
  /**
   * From this hand size down, draw before bluffing when no card in hand can finish the game.
   * Higher values make games between bots stall: draw + play swaps cards but never shrinks the hand.
   */
  drawFirstAt: 2,
  /** From this hand size down, hold on to the only card that can finish the game. */
  keepFinisherAt: 3,
};

/** How many copies of each type are still unaccounted for, from this player's point of view. */
function unknownCopies(view: PlayerView, memory: BotMemory): Record<BluffType, number> {
  const known = Object.fromEntries(BLUFF_TYPES.map((t) => [t, 0])) as Record<BluffType, number>;
  for (const c of view.hand) known[c.type]++;
  const present = new Set<number>();
  for (const pile of view.piles) {
    known[pile.type]++; // open card
    for (const c of pile.cards) {
      present.add(c.pid);
      if (c.faceUp && c.type) known[c.type]++;
      else if (c.owner === view.you && memory.ownDown[c.pid]) known[memory.ownDown[c.pid]]++;
    }
  }
  // Forget own cards that left the piles (taken back or reshuffled).
  for (const pid of Object.keys(memory.ownDown)) if (!present.has(Number(pid))) delete memory.ownDown[Number(pid)];
  return Object.fromEntries(BLUFF_TYPES.map((t) => [t, Math.max(0, TOTAL_PER_TYPE - known[t])])) as Record<BluffType, number>;
}

/** How much we want to keep a card (higher = keep). */
function keepValue(view: PlayerView, t: BluffType): number {
  const pileTypes = new Set(view.piles.map((p) => p.type));
  if (!canBeLastCard(t)) return -1; // Vidushaka: never an honest play and never the last card
  return (pileTypes.has(t) ? 2 : 0) + BLUFF_TYPES.filter((x) => beats(t, x)).length * 0.1;
}

function cardType(view: PlayerView, id: CardId): BluffType {
  return view.hand.find((c) => c.id === id)!.type;
}

function smartAction(view: PlayerView, hard: boolean, memory: BotMemory, rand: () => number): PlayerAction | null {
  const legal = view.legal;
  const me = view.you;

  if (legal.awaiting === 'reaction' && legal.reaction) {
    return { type: 'REACT', abilityId: legal.reaction.abilityIds[0] ?? null };
  }
  if (legal.awaiting === 'give' && legal.give) {
    // Hand over the card that is least useful to keep (and least useful to the receiver: no honest pile).
    const ids = [...legal.give.cardIds].sort((a, b) => keepValue(view, cardType(view, a)) - keepValue(view, cardType(view, b)));
    return { type: 'GIVE', cardId: ids[0] };
  }
  if (legal.awaiting !== 'turn') return null;

  const myCount = view.hand.length;
  const others = view.players.filter((p) => p.id !== me);
  const leader = [...others].sort((a, b) => a.bluffCount - b.bluffCount)[0];
  const unknown = hard ? unknownCopies(view, memory) : null;

  // 1. A legal face-up last card wins the game.
  const lastCard = legal.play.find((o) => o.faceUp && o.pileIds.length > 0);
  if (lastCard) return { type: 'PLAY', cardId: lastCard.cardId, pileId: lastCard.pileIds[0] };

  // 2. Raj Bhandari with the last card also wins.
  const rb = legal.abilities.find((a) => a.type === 'RAJ_BHANDARI' && a.usable);
  if (rb?.cardIds?.length && myCount === 1) return { type: 'USE_ABILITY', abilityId: rb.abilityId, cardId: rb.cardIds[0] };

  // 3. Challenge when it looks worth it.
  const ch = bestChallenge(view, unknown, rand);
  if (ch) return ch;

  // 4. Abilities: they don't use up the turn.
  if (rb?.cardIds?.length) {
    // Sheds a card for free. Open the type we hold most of, so the others can be played honestly.
    const count = (id: CardId) => view.hand.filter((c) => c.type === cardType(view, id)).length;
    const pick = [...rb.cardIds].sort((a, b) => count(b) - count(a))[0];
    return { type: 'USE_ABILITY', abilityId: rb.abilityId, cardId: pick };
  }
  const maha = legal.abilities.find((a) => a.type === 'MAHAMANTRI' && a.usable);
  if (maha && leader && myCount - leader.bluffCount >= (hard ? 2 : 3) && leader.bluffCount <= 3) {
    return { type: 'USE_ABILITY', abilityId: maha.abilityId, targetPlayer: leader.id };
  }
  const danda = legal.abilities.find((a) => a.type === 'DANDANAYAKA' && a.usable);
  if (danda && leader && (leader.bluffCount <= (hard ? 4 : 3) || rand() < 0.15)) {
    return { type: 'USE_ABILITY', abilityId: danda.abilityId, targetPlayer: leader.id };
  }

  // 5. Play: honest if possible, otherwise bluff with the least useful card.
  const playable = keepFinisher(view, legal.play.filter((o) => o.pileIds.length > 0));
  if (playable.length) {
    const pileOf = new Map(view.piles.map((p) => [p.type, p.id]));
    const least = (a: PlayOption, b: PlayOption) => keepValue(view, cardType(view, a.cardId)) - keepValue(view, cardType(view, b.cardId));
    const honest = playable.filter((o) => pileOf.has(cardType(view, o.cardId))).sort(least)[0];
    if (honest) return { type: 'PLAY', cardId: honest.cardId, pileId: pileOf.get(cardType(view, honest.cardId))! };
    // A draw and a play both fit in one turn: with few cards and none that can finish, look for one first.
    const hasFinisher = view.hand.some((c) => isFinisher(view, c.type));
    if (legal.draw.allowed && !hasFinisher && myCount <= BOT_TUNING.drawFirstAt) return { type: 'DRAW' };
    if (!unknown) {
      const card = [...playable].sort(least)[0];
      return { type: 'PLAY', cardId: card.cardId, pileId: card.pileIds[Math.floor(rand() * card.pileIds.length)] };
    }
    // Hard bluffs with the card least likely to be beaten, on the pile with most copies unaccounted for.
    const risk = (o: PlayOption) => pBeaten(cardType(view, o.cardId), unknown);
    const card = [...playable].sort((a, b) => risk(a) - risk(b) || least(a, b))[0];
    const copies = (id: string) => unknown[view.piles.find((p) => p.id === id)!.type];
    return { type: 'PLAY', cardId: card.cardId, pileId: [...card.pileIds].sort((a, b) => copies(b) - copies(a))[0] };
  }

  // 6. Nothing worth doing is left: end the turn (never draw after playing). Stuck on a last card: draw,
  // which makes it playable.
  if (legal.endTurn.allowed) return { type: 'END_TURN' };
  if (legal.draw.allowed) return { type: 'DRAW' };
  return null;
}

/** A card that can be played as the last card right now: it matches an open pile. */
function isFinisher(view: PlayerView, t: BluffType): boolean {
  return view.piles.some((p) => p.type === t);
}

/** With few cards left, never spend the only one that can finish the game while another can go first. */
function keepFinisher(view: PlayerView, playable: PlayOption[]): PlayOption[] {
  if (playable.length < 2 || view.hand.length > BOT_TUNING.keepFinisherAt) return playable;
  const finishers = playable.filter((o) => isFinisher(view, cardType(view, o.cardId)));
  return finishers.length === 1 ? playable.filter((o) => o !== finishers[0]) : playable;
}

/** Chance that a challenger beats a bluffed card of type t, given the cards still unaccounted for. */
function pBeaten(t: BluffType, unknown: Record<BluffType, number>): number {
  const total = BLUFF_TYPES.reduce((n, x) => n + unknown[x], 0) || 1;
  return BLUFF_TYPES.reduce((n, c) => n + (beats(c, t) ? unknown[c] : 0), 0) / total;
}

function bestChallenge(view: PlayerView, unknown: Record<BluffType, number> | null, rand: () => number): PlayerAction | null {
  const legal = view.legal;
  if (!legal.challenge.pileIds.length || !view.hand.length) return null;
  let best: { score: number; action: PlayerAction } | null = null;
  const last = view.hand.length === 1 ? view.hand[0].type : null;
  const stuck = last !== null && canBeLastCard(last) && !isFinisher(view, last);

  for (const pileId of legal.challenge.pileIds) {
    const pile = view.piles.find((p) => p.id === pileId)!;
    const top = pile.cards[pile.cards.length - 1];
    const ownerCount = view.players.find((p) => p.id === top.owner)?.bluffCount ?? 7;

    // Chance the card is a bluff.
    let pBluff: number;
    if (unknown) {
      const u = unknown[pile.type];
      const total = BLUFF_TYPES.reduce((n, t) => n + unknown[t], 0) || 1;
      const pHadOne = 1 - Math.pow(1 - u / total, ownerCount + 1);
      pBluff = Math.min(0.95, Math.max(0.05, 1 - pHadOne * 0.9));
    } else {
      pBluff = BOT_TUNING.mediumBluffGuess;
    }

    // Which of our cards most likely wins (beats or ties) against whatever non-matching card it is?
    const weights = BLUFF_TYPES.filter((t) => t !== pile.type).map((t) => ({
      t,
      w: (unknown ? unknown[t] + 0.25 : 1) * (t === 'VIDUSHAKA' ? 1.4 : 1),
    }));
    const wSum = weights.reduce((n, x) => n + x.w, 0) || 1;
    let bestCard: { id: CardId; p: number } | null = null;
    for (const c of view.hand) {
      const p = weights.reduce((n, x) => n + (beats(c.type, x.t) || c.type === x.t ? x.w : 0), 0) / wSum;
      if (!bestCard || p > bestCard.p) bestCard = { id: c.id, p };
    }
    if (!bestCard) continue;

    const bonus = (BOT_TUNING.urgency[ownerCount - 1] ?? 0) + (stuck ? BOT_TUNING.stuckBonus : 0);
    const score = pBluff * bestCard.p + bonus + (unknown ? 0 : (rand() - 0.5) * 0.2);
    if (!best || score > best.score) best = { score, action: { type: 'CHALLENGE', pileId, cardId: bestCard.id } };
  }

  const threshold = BOT_TUNING.challengeThreshold[unknown ? 'hard' : 'medium'];
  return best && best.score >= threshold ? best.action : null;
}

/** Display names for bots: "BOT {name}". */
export const BOT_NAMES = [
  'Bhima',
  'Arjuna',
  'Karna',
  'Draupadi',
  'Kunti',
  'Vidura',
  'Shakuni',
  'Chanakya',
  'Birbal',
  'Tenali',
  'Ashoka',
  'Padmini',
  'Mirabai',
  'Prithvi',
  'Satyavati',
];

