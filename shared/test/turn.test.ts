import { describe, expect, it } from 'vitest';
import type { AbilityType, BluffType } from '../src/data/cards';
import { getLegalActions } from '../src/engine/legal';
import { abilityCard, buildScenario, handCard } from '../src/testing/scenario';
import { act, eventTypes, player, reject, timeout, top, turn } from './helpers';

/** B has an honest Raja and a bluffed Yodha on the table; A is on turn. */
function table(abilities: AbilityType[] = [], hand: BluffType[] = ['RAJA', 'SENAPATI', 'YUVARAJA']) {
  return buildScenario({
    players: [
      { id: 'A', hand, abilities },
      { id: 'B', hand: ['RANI', 'RANI', 'YODHA'] },
    ],
    piles: [
      { type: 'RAJA', stack: [{ type: 'RAJA', owner: 'B' }] },
      { type: 'RANI', stack: [{ type: 'YODHA', owner: 'B' }] },
      { type: 'SENAPATI' },
      { type: 'YODHA' },
    ],
    current: 'A',
  });
}
const draw = { type: 'DRAW' } as const;
const end = { type: 'END_TURN' } as const;
const lost = (s: ReturnType<typeof table>) => ({ type: 'CHALLENGE', pileId: 'p1', cardId: handCard(s, 'A', 'SENAPATI') }) as const;

describe('a turn: a play, a draw or both, plus an optional challenge and abilities in any order', () => {
  it('challenge first, then play', () => {
    const s = table();
    let r = act(s, 'A', lost(s));
    expect(r.state.currentPlayer).toBe('A');
    r = act(r.state, 'A', { type: 'PLAY', cardId: handCard(r.state, 'A', 'RAJA'), pileId: 'p3' });
    expect(r.state.currentPlayer).toBe('A'); // could still draw
    expect(act(r.state, 'A', end).state.currentPlayer).toBe('B');
  });

  it('play and draw in the same turn, in either order; then nothing is left and the turn ends by itself', () => {
    const s = table();
    const start = act(s, 'A', lost(s)).state; // uses up the challenge
    const play = { type: 'PLAY', cardId: handCard(start, 'A', 'RAJA'), pileId: 'p3' } as const;
    for (const order of [[draw, play], [play, draw]]) {
      let r = act(start, 'A', order[0]);
      expect(getLegalActions(r.state, 'A')).toMatchObject({ awaiting: 'turn', endTurn: { allowed: true } });
      r = act(r.state, 'A', order[1]);
      expect(r.state.currentPlayer).toBe('B');
      expect(player(r.state, 'A').hand).toHaveLength(player(start, 'A').hand.length);
    }
  });

  it('the card just drawn can be played', () => {
    const s = table();
    const r = act(s, 'A', draw);
    const drawn = s.bluffDeck[s.bluffDeck.length - 1];
    expect(top(act(r.state, 'A', { type: 'PLAY', cardId: drawn, pileId: 'p4' }).state, 'p4').card).toBe(drawn);
  });

  it('play first, then challenge', () => {
    const s = table();
    let r = act(s, 'A', { type: 'PLAY', cardId: handCard(s, 'A', 'RAJA'), pileId: 'p3' });
    expect(getLegalActions(r.state, 'A')).toMatchObject({ awaiting: 'turn', used: { play: true, draw: false }, endTurn: { allowed: true } });
    expect(getLegalActions(r.state, 'A').challenge.pileIds).toEqual(['p1', 'p2']);
    r = turn(r.state, 'A', lost(r.state));
    expect(r.state.currentPlayer).toBe('B');
  });

  it('can win by challenging after playing down to one card', () => {
    const s = table([], ['RAJA', 'SENAPATI']);
    let r = act(s, 'A', { type: 'PLAY', cardId: handCard(s, 'A', 'RAJA'), pileId: 'p3' });
    r = act(r.state, 'A', { type: 'CHALLENGE', pileId: 'p2', cardId: handCard(r.state, 'A', 'SENAPATI') });
    expect(r.state.winner).toEqual({ player: 'A', reason: 'GAVE_LAST_CARD' });
  });

  it('only one challenge per turn, and it is available again next turn', () => {
    const s = table();
    let r = act(s, 'A', lost(s));
    expect(getLegalActions(r.state, 'A').challenge).toEqual({ pileIds: [], reason: 'You have already challenged this turn.' });
    expect(reject(r.state, 'A', { type: 'CHALLENGE', pileId: 'p2', cardId: handCard(r.state, 'A', 'RAJA') })).toBe('CHALLENGE_USED');
    r = turn(r.state, 'A', draw);
    r = turn(r.state, 'B', draw);
    expect(getLegalActions(r.state, 'A').challenge.pileIds).toEqual(['p2']);
  });

  it('only one draw and one play per turn', () => {
    const s = table();
    const drew = act(s, 'A', draw).state;
    expect(reject(drew, 'A', draw)).toBe('DRAW_DONE');
    expect(getLegalActions(drew, 'A').draw.allowed).toBe(false);
    const played = act(s, 'A', { type: 'PLAY', cardId: handCard(s, 'A', 'RAJA'), pileId: 'p3' }).state;
    expect(reject(played, 'A', { type: 'PLAY', cardId: handCard(played, 'A', 'SENAPATI'), pileId: 'p3' })).toBe('PLAY_DONE');
    const legal = getLegalActions(played, 'A');
    expect(legal.play.every((o) => o.pileIds.length === 0)).toBe(true);
    expect(legal.draw.allowed).toBe(true);
  });

  it('several abilities in one turn, before and after the play', () => {
    const s = table(['DANDANAYAKA', 'DANDANAYAKA', 'MAHAMANTRI']);
    const danda = (st: typeof s) => ({ type: 'USE_ABILITY', abilityId: abilityCard(st, 'A', 'DANDANAYAKA'), targetPlayer: 'B' }) as const;
    let r = act(s, 'A', danda(s));
    r = act(r.state, 'A', danda(r.state));
    expect(player(r.state, 'B').hand).toHaveLength(7);
    r = act(r.state, 'A', { type: 'PLAY', cardId: handCard(r.state, 'A', 'RAJA'), pileId: 'p3' });
    r = act(r.state, 'A', { type: 'USE_ABILITY', abilityId: abilityCard(r.state, 'A', 'MAHAMANTRI'), targetPlayer: 'B' });
    expect(player(r.state, 'A').hand).toHaveLength(7);
    expect(r.state.currentPlayer).toBe('A'); // the challenge is still unused
    r = act(r.state, 'A', end);
    expect(r.state.currentPlayer).toBe('B');
  });
});

describe('ending a turn', () => {
  it('needs a play or a draw first, and only the current player may do it', () => {
    const s = table();
    expect(reject(s, 'A', end)).toBe('MUST_PLAY_OR_DRAW');
    expect(reject(s, 'B', end)).toBe('NOT_YOUR_TURN');
  });

  it('waits while any ability card is held, even one that cannot be used (hides who holds Chikitsaka)', () => {
    const after = (abilities: AbilityType[]) => {
      const s = table(abilities);
      let r = act(s, 'A', lost(s));
      r = act(r.state, 'A', draw);
      return act(r.state, 'A', { type: 'PLAY', cardId: handCard(r.state, 'A', 'RAJA'), pileId: 'p3' }).state.currentPlayer;
    };
    expect(after(['CHIKITSAKA'])).toBe('A');
    expect(after(['DANDANAYAKA'])).toBe('A');
    expect(after([])).toBe('B');
  });

  it('is allowed without a card when neither playing nor drawing is possible', () => {
    const s = buildScenario({
      players: [{ id: 'A', hand: ['VIDUSHAKA'] }, { id: 'B', hand: ['RANI', 'RANI'] }],
      piles: [{ type: 'RAJA', stack: [{ type: 'YODHA', owner: 'B' }] }, { type: 'RANI' }, { type: 'SENAPATI' }, { type: 'YODHA' }],
      leftoverBluff: { hand: 'B' },
      current: 'A',
    });
    expect(getLegalActions(s, 'A')).toMatchObject({ awaiting: 'turn', used: { play: false, draw: false }, endTurn: { allowed: true } });
    expect(act(s, 'A', end).state.currentPlayer).toBe('B');
  });

  it('a time-out after the play or draw just ends the turn, without another draw', () => {
    const r = act(table(), 'A', draw);
    const t = timeout(r.state);
    expect(eventTypes(t.events)).toEqual(['TIMED_OUT', 'TURN_STARTED']);
    expect(player(t.state, 'A').hand).toHaveLength(4);
  });
});
