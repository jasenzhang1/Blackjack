/**
 * Adaptive hand picker for the Table Trainer: brings back the spots you miss and the spots you
 * have not seen in a while. History is passed in fresh on every pick, so it adapts as you play.
 */
import { weightedIndex, type RNG } from '../engine/rng';
import type { CellStat } from './progress';

export interface PracticeSpot {
  /** Cell key, as in `cellStats`. */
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
export function missScore(s: CellStat | undefined): number {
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
export function pickSpot(spots: readonly PracticeSpot[], stats: Record<string, CellStat>, dealt: ReadonlyMap<string, number>, now: number, rng: RNG): number {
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
