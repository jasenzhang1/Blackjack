import { beforeEach, describe, expect, it } from 'vitest';
import { UPCARDS, type Rank } from '../src/engine/cards';
import { Table } from '../src/engine/game';
import { HARD_ROWS, SOFT_ROWS, handValue, rowKey } from '../src/engine/hand';
import { mulberry32 } from '../src/engine/rng';
import { DEFAULT_RULES } from '../src/engine/rules';
import { advise, cellKey, computeStrategy, hasBackup, variantOf } from '../src/engine/strategy';
import { spotStat, threeCardHands } from '../src/state/practice';
import { casesOf, cellStats, recordCell } from '../src/state/progress';

const table = computeStrategy(DEFAULT_RULES);
const S18v5 = cellKey('S18', 5);

const store = new Map<string, string>();
(globalThis as any).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) };
beforeEach(() => store.clear());

describe('spots with a backup play', () => {
  it('soft 18 vs 5 is a double, or a stand when doubling is not allowed', () => {
    const can = advise(table, [1, 7], 5, { double: true, split: false, surrender: true });
    const cannot = advise(table, [1, 7], 5, { double: false, split: false, surrender: false });
    expect([can.action, variantOf(can.cell, can.action)]).toEqual(['D', 'first']);
    expect([cannot.action, variantOf(cannot.cell, cannot.action)]).toEqual(['S', 'backup']);
    const plain = advise(table, [10, 7], 5, { double: true, split: false, surrender: true });
    expect(variantOf(plain.cell, plain.action)).toBeNull();
  });

  it('scores the two decisions separately', () => {
    for (let i = 0; i < 9; i++) recordCell('k', S18v5, true, undefined, 'backup');
    recordCell('k', S18v5, false, { situation: 'two', taken: 'S', correct: 'D' }, 'first');
    recordCell('k', S18v5, true, { situation: 'chart', taken: 'Ds', correct: 'Ds' });
    const s = cellStats('k');
    expect(s[S18v5]).toMatchObject({ attempts: 11, correct: 10 });
    expect(casesOf(s[S18v5])).toMatchObject({ first: { attempts: 1, correct: 0 }, backup: { attempts: 9, correct: 9 } });
    expect(spotStat(s, S18v5, 'first')).toMatchObject({ attempts: 1, correct: 0 });
    expect(spotStat(s, cellKey('S18', 4), 'first')).toBeUndefined();
  });

  it('sorts older history once, without counting it twice', () => {
    const old = { attempts: 20, correct: 16, last: 9, speed: { two: { n: 2, ms: 1 }, multi: { n: 5, ms: 1 } }, misses: { a: { situation: 'two', taken: 'S', correct: 'D', n: 3, last: 8 }, b: { situation: 'split', taken: 'H', correct: 'S', n: 1, last: 7 } } };
    store.set('bjlab.cells', JSON.stringify({ k: { [S18v5]: old } }));
    recordCell('k', S18v5, false, { situation: 'two', taken: 'S', correct: 'D' }, 'first');
    expect(casesOf(cellStats('k')[S18v5])).toMatchObject({ first: { attempts: 6, correct: 2 }, backup: { attempts: 6, correct: 5 } });
  });

  it('three-card hands land on the right row and are reached by correct hits', () => {
    let n = 0;
    for (const row of [...HARD_ROWS.map((x) => rowKey('hard', x)), ...SOFT_ROWS.map((x) => rowKey('soft', x))])
      for (const up of UPCARDS) {
        if (!hasBackup(table.cells[cellKey(row, up)])) continue;
        for (const { cards } of threeCardHands(table, row, up)) {
          n++;
          const v = handValue(cards);
          expect((v.soft ? 'S' : 'H') + v.total).toBe(row);
          expect(advise(table, cards.slice(0, 2), up, { double: true, split: cards[0] === cards[1], surrender: true }).action).toBe('H');
        }
      }
    expect(n).toBeGreaterThan(50);
    expect(threeCardHands(table, 'S18', 5).length).toBeGreaterThan(0);
  });

  it('auto-hit deals the third card before the first decision, with no double or surrender', () => {
    for (const [ranks, up] of [[[2, 5, 5, 9, 1], 5], [[6, 1, 5, 9, 5], 1]] as [Rank[], Rank][]) {
      const t = new Table({ rules: DEFAULT_RULES, seats: 1, rng: mulberry32(3), replacement: true });
      t.sit(0, { id: 'me', name: 'You', kind: 'human', bankroll: 1000 });
      t.placeBet(0, 10);
      t.rig(ranks, 1);
      t.startRound();
      t.runUntilBlocked();
      if (up === 1) {
        expect(t.pending().kind).toBe('insurance');
        t.decideInsurance(0, false);
        t.runUntilBlocked();
      }
      const p = t.pending();
      expect(p.kind === 'action' && p.avail).toMatchObject({ hit: true, double: false, surrender: false });
      expect(t.seats[0].hands[0].cards.map((c) => c.rank)).toEqual([ranks[0], ranks[2], ranks[4]]);
      t.act('S');
      t.runUntilBlocked();
      expect(t.pending().kind).toBe('done');
    }
  });
});
