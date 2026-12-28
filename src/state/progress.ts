/**
 * Learning progress persisted in localStorage: per-cell accuracy (feeds the "weak spots" heat-map
 * and the trainer's weak-spot mode), quiz attempts, trainer streaks, drill scores and session
 * report cards.
 */
import type { Variant } from '../engine/strategy';
import { load, save } from './storage';
import type { SessionReport } from '../table/report';

/** Where in a hand a decision came up (the right play for a cell can differ between them). */
export type Situation = 'two' | 'multi' | 'split' | 'chart';

export interface Miss {
  situation: Situation;
  /** What was played (an action, or a chart code in the quiz). */
  taken: string;
  /** What was right in that situation. */
  correct: string;
  n: number;
  /** The most recent hand it happened with. */
  cards?: number[];
  last: number;
}

export interface CaseStat {
  attempts: number;
  correct: number;
  last: number;
}

export interface CellStat {
  attempts: number;
  correct: number;
  last: number;
  /** Wrong plays, keyed by situation, play taken and right play. */
  misses?: Record<string, Miss>;
  /** Time spent on correct answers: count and total milliseconds, per situation. */
  speed?: Partial<Record<Situation, { n: number; ms: number }>>;
  /**
   * Cells with a backup play (Ds, Rh…): results when the first choice was allowed and when it was
   * not. Chart-quiz answers cover both at once, so they only count in the totals above.
   */
  cases?: Record<Variant, CaseStat>;
}

/**
 * Splits history from before `cases` was recorded, as far as it can be told: every mistake says
 * what was right, and timed correct answers say whether the hand had two cards or more. The rest
 * stays unsorted. `last` is only known for mistakes.
 */
function sortHistory(s: CellStat): Record<Variant, CaseStat> {
  const first = { attempts: 0, correct: 0, last: 0 };
  const backup = { attempts: 0, correct: 0, last: 0 };
  for (const m of Object.values(s.misses ?? {})) {
    if (m.situation === 'chart') continue;
    const c = m.correct === 'D' || m.correct === 'R' ? first : backup;
    c.attempts += m.n;
    c.last = Math.max(c.last, m.last);
  }
  for (const [c, n] of [
    [first, s.speed?.two?.n ?? 0],
    [backup, s.speed?.multi?.n ?? 0],
  ] as const) {
    c.attempts += n;
    c.correct += n;
  }
  return { first, backup };
}

/** Results of a cell with a backup play, one record per decision. */
export function casesOf(s: CellStat | undefined): Record<Variant, CaseStat> {
  return s?.cases ?? sortHistory(s ?? { attempts: 0, correct: 0, last: 0 });
}

type CellStore = Record<string, Record<string, CellStat>>;

/** `rkey` should be strategyKey(rules) (playing decisions do not depend on the payout). */
export function recordCell(rkey: string, cell: string, correct: boolean, miss?: Omit<Miss, 'n' | 'last'>, variant?: Variant | null): void {
  const all = load<CellStore>('cells', {});
  const m = (all[rkey] ??= {});
  const s = (m[cell] ??= { attempts: 0, correct: 0, last: 0 });
  if (variant) s.cases ??= sortHistory(s); // before this decision is added to the totals
  s.attempts++;
  if (correct) s.correct++;
  s.last = Date.now();
  if (variant) {
    const c = s.cases![variant];
    c.attempts++;
    if (correct) c.correct++;
    c.last = s.last;
  }
  logDay(cell, { n: 1, ok: correct ? 1 : 0 });
  if (!correct && miss) {
    const k = `${miss.situation}|${miss.taken}|${miss.correct}`;
    const x = ((s.misses ??= {})[k] ??= { ...miss, n: 0, last: 0 });
    x.n++;
    x.cards = miss.cards;
    x.last = s.last;
  }
  save('cells', all);
}

/** Adds the time a correct answer took (the attempt itself is counted by recordCell). */
export function recordCellTime(rkey: string, cell: string, situation: Situation, ms: number): void {
  const all = load<CellStore>('cells', {});
  const s = all[rkey]?.[cell];
  if (!s) return;
  const x = ((s.speed ??= {})[situation] ??= { n: 0, ms: 0 });
  x.n++;
  x.ms += Math.round(ms);
  save('cells', all);
  logDay(cell, { timed: 1, ms: Math.round(ms) });
}

export function cellStats(rkey: string): Record<string, CellStat> {
  return load<CellStore>('cells', {})[rkey] ?? {};
}

/** Clears the accuracy history for every cell whose row is in `rows`. */
export function resetCellStats(rkey: string, rows: string[]): void {
  const all = load<CellStore>('cells', {});
  const m = all[rkey];
  resetDaily(rows);
  if (!m) return;
  const set = new Set(rows);
  for (const k of Object.keys(m)) if (set.has(k.split('|')[0])) delete m[k];
  save('cells', all);
}

export interface QuizAttempt {
  date: number;
  scope: string;
  strict: boolean;
  correct: number;
  total: number;
  ms: number;
  rulesKey: string;
}

export function saveQuizAttempt(a: QuizAttempt): void {
  const list = load<QuizAttempt[]>('quiz', []);
  list.push(a);
  save('quiz', list.slice(-200));
}

export function listQuizAttempts(): QuizAttempt[] {
  return load<QuizAttempt[]>('quiz', []);
}

export interface TrainerStats {
  total: number;
  correct: number;
  bestStreak: number;
}

export function getTrainerStats(): TrainerStats {
  return load<TrainerStats>('trainer', { total: 0, correct: 0, bestStreak: 0 });
}

export function saveTrainerStats(s: TrainerStats): void {
  save('trainer', s);
}

export interface DrillResult {
  drill: string;
  date: number;
  score: number;
  total: number;
  ms: number;
  detail?: string;
  /** Per-card log, in order: rank, whether the answer was right (omitted when not graded per card), ms spent on it. */
  cards?: { r: number; ok?: boolean; ms: number }[];
}

export function saveDrill(r: DrillResult): void {
  const list = load<DrillResult[]>('drills', []);
  list.push(r);
  save('drills', list.slice(-300));
}

export function listDrills(drill?: string): DrillResult[] {
  const list = load<DrillResult[]>('drills', []);
  return drill ? list.filter((d) => d.drill === drill) : list;
}

export function saveSession(r: SessionReport): void {
  const list = load<SessionReport[]>('sessions', []);
  const i = list.findIndex((x) => x.id === r.id);
  if (i >= 0) list[i] = r;
  else list.push(r);
  save('sessions', list.slice(-60));
}

export function listSessions(): SessionReport[] {
  return load<SessionReport[]>('sessions', []).sort((a, b) => b.end - a.end);
}

export function deleteSession(id: string): void {
  save(
    'sessions',
    load<SessionReport[]>('sessions', []).filter((s) => s.id !== id),
  );
}

export interface WatchStats {
  checks: number;
  exact: number;
}

export function getWatchStats(): WatchStats {
  return load<WatchStats>('watch', { checks: 0, exact: 0 });
}

export function saveWatchStats(s: WatchStats): void {
  save('watch', s);
}

// ---- practice by day (chart sections) -----------------------------------------------------------

export type Section = 'hard' | 'soft' | 'pair';
export interface DayStat {
  /** Graded decisions. */
  n: number;
  ok: number;
  /** Correct answers that were timed, and their total time. */
  timed?: number;
  ms?: number;
}
export interface DailyLog {
  /** When this log started (Grid Quiz results from before it fill in earlier days). */
  start: number;
  days: Record<string, Partial<Record<Section, DayStat>>>;
  /** When each section's progress was last reset. */
  resetAt?: Partial<Record<Section, number>>;
}

/** Local calendar day, YYYY-MM-DD. */
export function dayKey(t: number): string {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export const sectionOf = (cell: string): Section => (cell[0] === 'S' ? 'soft' : cell[0] === 'P' ? 'pair' : 'hard');

function loadDaily(): DailyLog {
  return load<DailyLog>('daily', { start: Date.now(), days: {} });
}

function logDay(cell: string, add: Partial<DayStat>): void {
  const log = loadDaily();
  const day = (log.days[dayKey(Date.now())] ??= {});
  const s = (day[sectionOf(cell)] ??= { n: 0, ok: 0 });
  s.n += add.n ?? 0;
  s.ok += add.ok ?? 0;
  if (add.timed) {
    s.timed = (s.timed ?? 0) + add.timed;
    s.ms = (s.ms ?? 0) + (add.ms ?? 0);
  }
  save('daily', log);
}

/** Practice per day for one section, including Grid Quiz results from before the log began. */
export function dailyFor(section: Section): Map<string, DayStat> {
  const log = loadDaily();
  const out = new Map<string, DayStat>();
  const reset = log.resetAt?.[section] ?? 0;
  for (const q of listQuizAttempts()) {
    if (q.scope !== section || q.date >= log.start || q.date < reset) continue;
    const k = dayKey(q.date);
    const s = out.get(k) ?? { n: 0, ok: 0 };
    s.n += q.total;
    s.ok += q.correct;
    out.set(k, s);
  }
  for (const [k, day] of Object.entries(log.days)) {
    const s = day[section];
    if (!s) continue;
    const cur = out.get(k);
    out.set(k, cur ? { ...s, n: cur.n + s.n, ok: cur.ok + s.ok } : { ...s });
  }
  return out;
}

function resetDaily(rows: string[]): void {
  const log = loadDaily();
  const secs = new Set(rows.map(sectionOf));
  for (const day of Object.values(log.days)) for (const s of secs) delete day[s];
  log.resetAt ??= {};
  for (const s of secs) log.resetAt[s] = Date.now();
  save('daily', log);
}
