import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../src/engine/rng';
import { markDealt, missScore, overdueScore, pickSpot } from '../src/state/practice';
import type { CellStat } from '../src/state/progress';

const NOW = 1_800_000_000_000;
const DAY = 86_400_000;
const spots = Array.from({ length: 300 }, (_, i) => ({ key: `c${i}` }));

/** Deals `n` hands without answering them, returning how often each spot came up. */
function run(list: { key: string; easy?: boolean }[], stats: Record<string, CellStat>, n: number) {
  const rng = mulberry32(7);
  const dealt = new Map<string, number>();
  const order: string[] = [];
  for (let i = 0; i < n; i++) {
    const { key } = list[pickSpot(list, stats, dealt, NOW + i * 5000, rng)];
    markDealt(dealt, key, NOW + i * 5000);
    order.push(key);
  }
  return { order, count: (k: string) => order.filter((x) => x === k).length };
}

const seen = (last: number, attempts = 5, correct = 5): CellStat => ({ attempts, correct, last });
const all = (s: CellStat) => Object.fromEntries(spots.map((x) => [x.key, s]));

describe('trainer hand picker', () => {
  it('deals a missed spot far more often than chance, even among 300', () => {
    const r = run(spots, { ...all(seen(NOW - DAY)), c7: seen(NOW - DAY, 5, 1) }, 3000);
    expect(r.count('c7')).toBeGreaterThan(150); // chance would be 10
  });

  it('eases off as a missed spot is answered correctly', () => {
    expect(missScore(seen(NOW, 1, 0))).toBeGreaterThan(missScore(seen(NOW, 6, 5)));
    expect(missScore(seen(NOW, 4, 4))).toBe(0);
  });

  it('prefers spots not seen for longer, and unseen ones most', () => {
    expect(overdueScore(undefined, NOW)).toBe(1);
    expect(overdueScore(NOW - 7 * DAY, NOW)).toBeGreaterThan(overdueScore(NOW - DAY, NOW));
    expect(overdueScore(NOW, NOW)).toBe(0);
    const stats = all(seen(NOW - 60_000));
    for (let i = 0; i < 30; i++) stats[`c${i}`] = seen(NOW - 20 * DAY);
    const old = run(spots, stats, 25).order.filter((k) => Number(k.slice(1)) < 30).length;
    expect(old).toBeGreaterThan(15); // chance would be 2.5
  });

  it('keeps a gap between repeats, even when everything else is mastered', () => {
    const { order } = run(spots, { ...all(seen(NOW)), c7: seen(NOW, 9, 0) }, 1000);
    order.forEach((k, i) => expect(order.slice(Math.max(0, i - 6), i)).not.toContain(k));
  });

  it('works with a handful of spots', () => {
    const { order } = run(spots.slice(0, 2), {}, 50);
    expect(new Set(order).size).toBe(2);
  });

  it('rarely deals obvious hands', () => {
    const list = spots.map((x, i) => ({ ...x, easy: i < 150 }));
    const easy = run(list, all(seen(NOW - DAY)), 100).order.filter((k) => Number(k.slice(1)) < 150).length;
    expect(easy).toBeLessThan(30);
  });
});
