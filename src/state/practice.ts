/**
 * Adaptive hand picker for the Table Trainer: brings back the spots you miss and the spots you
 * have not seen in a while. History is passed in fresh on every pick, so it adapts as you play.
 */
import { INFINITE_PROBS, type Rank } from '../engine/cards';
import { rowForHand, type RowKey } from '../engine/hand';
import { weightedIndex, type RNG } from '../engine/rng';
import { advise, type StrategyTable, type Variant } from '../engine/strategy';
import { casesOf, type CaseStat, type CellStat } from './progress';

export interface PracticeSpot {
  /** Unique per spot: the cell key, plus the variant for cells with a backup play. */
  key: string;
  /** Obvious plays (hard 5–7, hard 18+, soft 20): dealt rarely unless you miss them. */
  easy?: boolean;
}

/** Spots dealt in the last few hands are never repeated straight away. */
const GAP = 6;
/** At most this share of hands goes to missed spots; the rest go to overdue ones. */
const MAX_MISS_SHARE = 0.5;
const HOUR = 3_600_000;
const FULLY_OVERDUE_HOURS = 24 * 30;

/** 0 = never missed … towards 1 = missed often. Falls as you start getting it right. */
export function missScore(s: CaseStat | undefined): number {
  return s ? (s.attempts - s.correct) / (s.attempts + 1) : 0;
}

/** 0 = just seen … 1 = never seen, or not for a month. Rises quickly at first, then levels off. */
export function overdueScore(last: number | undefined, now: number): number {
  if (!last) return 1;
  const hours = Math.max(0, now - last) / HOUR;
  return Math.min(1, Math.log1p(hours) / Math.log1p(FULLY_OVERDUE_HOURS));
}

/**
 * Picks the index of the next spot to deal.
 * @param dealt when each spot was last dealt this session, oldest first (see `markDealt`).
 */
export function pickSpot(spots: readonly PracticeSpot[], stats: Record<string, CaseStat | undefined>, dealt: ReadonlyMap<string, number>, now: number, rng: RNG): number {
  const recent = recentlyDealt(spots, dealt);
  const miss = spots.map((x) => (recent.has(x.key) ? 0 : missScore(stats[x.key])));
  // The more you are missing, the more hands go to those spots.
  const share = Math.min(MAX_MISS_SHARE, 0.15 * miss.reduce((a, b) => a + b, 0));
  if (rng() < share) return weightedIndex(rng, miss);
  return weightedIndex(
    rng,
    spots.map((x) => {
      if (recent.has(x.key)) return 0;
      const last = Math.max(stats[x.key]?.last ?? 0, dealt.get(x.key) ?? 0);
      return (0.02 + overdueScore(last, now)) * (x.easy ? 0.15 : 1);
    }),
  );
}

/** The last few of these spots to be dealt (fewer when there are not many to choose from). */
export function recentlyDealt(spots: readonly PracticeSpot[], dealt: ReadonlyMap<string, number>): Set<string> {
  const n = Math.min(GAP, Math.floor(spots.length / 3));
  const keys = new Set(spots.map((x) => x.key));
  const mine = [...dealt.keys()].filter((k) => keys.has(k));
  return new Set(n ? mine.slice(-n) : []);
}

export function markDealt(dealt: Map<string, number>, key: string, now: number): void {
  dealt.delete(key); // re-insert, so the map stays in deal order
  dealt.set(key, now);
}

/** The history of a spot: for a cell with a backup play, only the decisions of that variant. */
export function spotStat(stats: Record<string, CellStat>, cell: string, variant: Variant | null): CaseStat | undefined {
  const s = variant ? casesOf(stats[cell])[variant] : stats[cell];
  return s?.attempts ? s : undefined;
}

const RANKS: readonly Rank[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

/**
 * Three-card hands of a hard or soft row, where doubling and surrendering are no longer allowed.
 * Only hands you would really reach: hitting the first two cards has to be the right play. (When
 * doubling after a split is not allowed, split hands reach the others, so any will do.)
 */
export function threeCardHands(table: StrategyTable, row: RowKey, up: Rank): { cards: [Rank, Rank, Rank]; weight: number }[] {
  if (row[0] === 'P') return [];
  const natural: { cards: [Rank, Rank, Rank]; weight: number }[] = [];
  const other: typeof natural = [];
  for (const a of RANKS)
    for (const b of RANKS) {
      if (rowForHand([a, b], false) === null) continue; // blackjack
      const hits = advise(table, [a, b], up, { double: true, split: a === b, surrender: true }).action === 'H';
      for (const c of RANKS) {
        if (rowForHand([a, b, c], false) !== row) continue;
        (hits ? natural : other).push({ cards: [a, b, c], weight: INFINITE_PROBS[a] * INFINITE_PROBS[b] * INFINITE_PROBS[c] });
      }
    }
  return natural.length || table.rules.doubleAfterSplit ? natural : other.filter((x) => x.cards[0] !== x.cards[1]);
}
