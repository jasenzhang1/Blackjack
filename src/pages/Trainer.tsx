import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Modal, Progress, Seg, useKeys } from '../components/ui';
import { INFINITE_PROBS, rankText, type Rank } from '../engine/cards';
import { ACTION_NAMES, type Action } from '../engine/ev';
import { HARD_ROWS, PAIR_ROWS, SOFT_ROWS, handValue, rowKey } from '../engine/hand';
import { strategyKey } from '../engine/rules';
import { mulberry32, randomSeed, weightedIndex } from '../engine/rng';
import { cellKey, hasBackup, type StrategyTable, type Variant } from '../engine/strategy';
import { markDealt, pickSpot, recentlyDealt, spotStat, threeCardHands, type PracticeSpot } from '../state/practice';
import { cellStats, getTrainerStats, recordCellTime, saveTrainerStats, type CaseStat } from '../state/progress';
import { useSettings } from '../state/settings';
import { load, save } from '../state/storage';
import { ActionButtons, FeedbackBanner, InsurancePrompt, EarlyPrompt, TableView, WhyModal } from '../table/components';
import { useTableGame, type GameSetup } from '../table/useTableGame';
import { useStrategy } from '../worker/client';

type Filter = 'all' | 'hard' | 'soft' | 'pair' | 'stiff' | 'double' | 'surrender' | 'close' | 'weak';

const FILTERS: { value: Filter; label: string }[] = [
  { value: 'all', label: 'All hands' },
  { value: 'hard', label: 'Hard' },
  { value: 'soft', label: 'Soft' },
  { value: 'pair', label: 'Pairs' },
  { value: 'stiff', label: 'Stiffs 12–16' },
  { value: 'double', label: 'Doubles' },
  { value: 'surrender', label: 'Surrender spots' },
  { value: 'close', label: 'Close calls' },
  { value: 'weak', label: 'My weak spots' },
];

/** One-click hand-type toggle shown above the table. Clicking the active one goes back to all hands. */
const QUICK: { value: Filter; label: string }[] = [
  { value: 'hard', label: 'Hard' },
  { value: 'soft', label: 'Soft' },
  { value: 'pair', label: 'Pairs' },
];
const FILTER_KEY = 'trainer.filter';
const AUTO_KEY = 'trainer.autoDeal';
const FOCUS_KEY = 'trainer.focus';

type AutoDeal = 'never' | 'right' | 'always';
const AUTO_DEAL: { value: AutoDeal; label: string }[] = [
  { value: 'never', label: 'Never' },
  { value: 'right', label: 'When right' },
  { value: 'always', label: 'Always' },
];
const isFilter = (v: unknown): v is Filter => FILTERS.some((f) => f.value === v);

interface Candidate extends PracticeSpot {
  cell: string;
  up: Rank;
  /** Cells with a backup play are two spots: first choice allowed (two cards) or not (three: you hit
   *  the first two yourself, and the next card lands you on the spot). */
  variant: Variant | null;
  hands: { cards: Rank[]; weight: number }[];
}

/** Obvious rows, worth little practice. */
const isEasy = (kind: string, n: number) => (kind === 'H' && (n <= 7 || n >= 18)) || (kind === 'S' && n === 20);

function candidates(table: StrategyTable, filter: Filter, backups: boolean): Candidate[] {
  const rules = table.rules;
  const rows = [...HARD_ROWS.map((n) => rowKey('hard', n)), ...SOFT_ROWS.map((n) => rowKey('soft', n)), ...PAIR_ROWS.map((n) => rowKey('pair', n))];
  const out: Candidate[] = [];
  for (const row of rows) {
    for (const up of [2, 3, 4, 5, 6, 7, 8, 9, 10, 1] as Rank[]) {
      const c = table.cells[cellKey(row, up)];
      if (!c) continue;
      const kind = row[0];
      const n = Number(row.slice(1));
      let ok = false;
      switch (filter) {
        case 'hard':
          ok = kind === 'H' && n >= 8 && n <= 17;
          break;
        case 'soft':
          ok = kind === 'S';
          break;
        case 'pair':
          ok = kind === 'P';
          break;
        case 'stiff':
          ok = kind === 'H' && n >= 12 && n <= 16;
          break;
        case 'double':
          ok = (kind === 'H' && n >= 8 && n <= 11) || (kind === 'S' && n <= 19);
          break;
        case 'surrender':
          ok = rules.surrender !== 'none' && ((kind === 'H' && n >= 14 && n <= 17 && (up >= 9 || up === 1)) || (kind === 'P' && n === 8 && (up === 10 || up === 1)));
          break;
        case 'close':
          ok = c.margin < 0.02 && !(kind === 'H' && n <= 7);
          break;
        case 'weak':
          ok = !isEasy(kind, n);
          break;
        default:
          ok = !(kind === 'H' && n === 20); // two-card hard 20 is always T,T, a pair
      }
      if (!ok) continue;
      const cell = cellKey(row, up);
      const easy = isEasy(kind, n);
      out.push({ key: cell, cell, up, easy, variant: hasBackup(c) ? 'first' : null, hands: c.comps });
      if (backups && hasBackup(c)) {
        const hands = threeCardHands(table, row, up);
        if (hands.length) out.push({ key: `${cell}|backup`, cell, up, easy, variant: 'backup', hands });
      }
    }
  }
  return out;
}

/** Error rate with a prior: unseen cells get moderate weight, mistakes get heavy weight. */
const weakWeight = (s: CaseStat | undefined) => (s ? (1 + 6 * (s.attempts - s.correct)) / (1 + s.attempts) : 0.6);

/** `backups` includes spots reached by hitting. `dealt` remembers when each spot was last dealt this session; `focus` favours missed and overdue spots. */
function makeRig(table: StrategyTable, filter: Filter, focus: boolean, backups: boolean, dealt: Map<string, number>, seed: number): (() => Rank[]) | null {
  if (filter === 'all' && !focus) return null;
  const list = candidates(table, filter, backups && (focus || filter === 'weak'));
  if (!list.length) return null;
  const rng = mulberry32(seed);
  const rules = table.rules;
  const skey = strategyKey(rules);
  const choose = (): number => {
    if (filter !== 'weak' && !focus) return Math.floor(rng() * list.length);
    const all = cellStats(skey);
    const stats = Object.fromEntries(list.map((x) => [x.key, spotStat(all, x.cell, x.variant)]));
    if (filter !== 'weak') return pickSpot(list, stats, dealt, Date.now(), rng);
    const recent = recentlyDealt(list, dealt);
    return weightedIndex(rng, list.map((x) => (recent.has(x.key) ? 0 : weakWeight(stats[x.key]))));
  };
  return () => {
    const c = list[choose()];
    markDealt(dealt, c.key, Date.now());
    const [x, y, ...hits] = c.hands[weightedIndex(rng, c.hands.map((h) => h.weight))].cards;
    const [a, b] = rng() < 0.5 ? [y, x] : [x, y];
    const out: Rank[] = [a, c.up, b];
    if (rules.dealerPeeks) {
      // Hole card: natural frequencies, excluding a dealer blackjack (the drill is about your play).
      const bjRank = c.up === 1 ? 10 : c.up === 10 ? 1 : 0;
      const ranks = ([1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as Rank[]).filter((r) => r !== bjRank);
      out.push(ranks[weightedIndex(rng, ranks.map((r) => INFINITE_PROBS[r]))]);
    }
    return [...out, ...hits];
  };
}

export default function Trainer() {
  const { rules, prefs, setPrefs } = useSettings();
  const { table, progress } = useStrategy(rules);
  const [filter, setFilterState] = useState<Filter>(() => {
    const v = load<unknown>(FILTER_KEY, 'all');
    return isFilter(v) ? v : 'all';
  });
  const setFilter = (f: Filter) => {
    setFilterState(f);
    save(FILTER_KEY, f);
  };
  const [focus, setFocusState] = useState(() => load<unknown>(FOCUS_KEY, true) !== false);
  const setFocus = (v: boolean) => {
    setFocusState(v);
    save(FOCUS_KEY, v);
  };
  const [decisionOnly, setDecisionOnly] = useState(false);
  const [autoDeal, setAutoDealState] = useState<AutoDeal>(() => {
    const v = load<unknown>(AUTO_KEY, 'never');
    return v === 'right' || v === 'always' ? v : 'never';
  });
  const setAutoDeal = (v: AutoDeal) => {
    setAutoDealState(v);
    save(AUTO_KEY, v);
  };
  const [why, setWhy] = useState(false);
  const [optsOpen, setOptsOpen] = useState(false);
  const seed = useRef(randomSeed());
  const dealt = useRef(new Map<string, number>());
  const rig = useMemo(() => (table ? makeRig(table, filter, focus, !decisionOnly, dealt.current, seed.current++) : null), [table, filter, focus, decisionOnly]);

  const setup: GameSetup = {
    mode: 'trainer',
    seats: 1,
    humanSeat: 0,
    bots: 0,
    bankroll: 100_000,
    minBet: 1,
    maxBet: 100_000,
    fixedBet: prefs.unit,
    rig,
    deviations: false,
    countChecks: { frequency: 'off', askTC: false },
    autoNext: autoDeal !== 'never',
    holdOnMistake: autoDeal !== 'always',
    decisionOnly,
    countingSystem: prefs.countingSystem,
  };
  const game = useTableGame(setup, rules, table, prefs.speed);
  const p = game.pending;

  // Session + lifetime stats.
  const plays = game.decisions;
  const correct = plays.filter((d) => d.ok).length;
  let streak = 0;
  for (let i = plays.length - 1; i >= 0 && plays[i].ok; i--) streak++;
  const lifetime = useRef(getTrainerStats());
  const lastCount = useRef(0);
  useEffect(() => {
    if (plays.length > lastCount.current) {
      const fresh = plays.slice(lastCount.current);
      lastCount.current = plays.length;
      const s = lifetime.current;
      s.total += fresh.length;
      s.correct += fresh.filter((d) => d.ok).length;
      s.bestStreak = Math.max(s.bestStreak, streak);
      saveTrainerStats(s);
    }
  });

  // Decision timing: the clock starts when the game starts waiting for a decision (the buttons
  // appear, after the deal animation) and stops when the decision is recorded.
  const promptKey =
    p.kind === 'action'
      ? `${game.t.roundId}:a:${p.seat}:${p.hand}:${game.t.seats[p.seat].hands[p.hand].cards.length}`
      : p.kind === 'insurance' || p.kind === 'early'
        ? `${game.t.roundId}:${p.kind}`
        : null;
  const promptAt = useRef<number | null>(null);
  const timedCount = useRef(0);
  const [times, setTimes] = useState<Record<string, number>>({});
  // Declared before the prompt effect so it reads the start time of the decision just made.
  useEffect(() => {
    if (plays.length <= timedCount.current) return;
    const fresh = plays.slice(timedCount.current);
    timedCount.current = plays.length;
    const start = promptAt.current;
    promptAt.current = null;
    if (start == null) return;
    const ms = performance.now() - start;
    setTimes((t) => ({ ...t, [fresh[0].id]: ms }));
    const d = fresh[0];
    if (d.kind === 'play' && d.ok && d.cell && !d.deviationChecked && ms <= MAX_MS) recordCellTime(strategyKey(rules), d.cell, d.situation ?? 'two', ms);
  }, [plays.length, plays]);
  useEffect(() => {
    promptAt.current = promptKey ? performance.now() : null;
  }, [promptKey]);
  const timed = plays.filter((d) => times[d.id] != null && times[d.id] <= MAX_MS);
  const avgMs = timed.length ? timed.reduce((s, d) => s + times[d.id], 0) / timed.length : null;
  const [detailsOpen, setDetailsOpen] = useState(false);

  const waiting = p.kind === 'betting' || p.kind === 'done';
  const next = () => {
    if (game.holdNext) game.continueAfterMistake();
    if (p.kind === 'done' || p.kind === 'betting') game.deal();
  };
  useKeys(
    (k, e) => {
      if ((k === ' ' || k === 'enter') && waiting) {
        e.preventDefault();
        next();
      }
    },
    [waiting, game],
  );

  if (!table) {
    return (
      <main className="page">
        <h1>Table Trainer</h1>
        <div className="panel">
          <Progress value={progress} label="Preparing the exact strategy for these rules…" />
        </div>
      </main>
    );
  }

  const filterLabel = FILTERS.find((f) => f.value === filter)?.label;

  return (
    <main className="page trainer-page">
      <div className="trainer-head">
        <h1>Table Trainer</h1>
        <div className="trainer-quick">
          <div className="seg" role="group" aria-label="Deal only these hands">
            <button aria-pressed={filter === 'all'} className={filter === 'all' ? 'on' : ''} onClick={() => setFilter('all')} title="Deal every kind of hand">
              All
            </button>
            {QUICK.map((q) => (
              <button
                key={q.value}
                aria-pressed={filter === q.value}
                className={filter === q.value ? 'on' : ''}
                onClick={() => setFilter(filter === q.value ? 'all' : q.value)}
                title={filter === q.value ? 'Click again to deal all hands' : `Deal only ${q.label.toLowerCase()} hands`}
              >
                {q.label}
              </button>
            ))}
          </div>
          <button className={`btn small ${prefs.showTotals ? 'ghost' : 'primary'}`} aria-pressed={!prefs.showTotals} onClick={() => setPrefs({ showTotals: !prefs.showTotals })} title={prefs.showTotals ? 'Hide hand totals' : 'Show hand totals'}>
            {prefs.showTotals ? 'Totals on' : 'Totals off'}
          </button>
          <button className="btn small ghost" onClick={() => setOptsOpen(true)} title="Practice settings">
            ⚙ {QUICK.some((q) => q.value === filter) || filter === 'all' ? 'More' : filterLabel}
          </button>
        </div>
      </div>

      <div className="trainer-grid">
        <section className={`trainer-side trainer-fb ${game.feedback ? '' : 'none'}`} aria-label="Last play">
          <h3>Last play</h3>
          {game.feedback ? (
            <FeedbackBanner fb={game.feedback} rules={rules} unit={prefs.unit} onWhy={() => setWhy(true)} bars={false} money={false} />
          ) : (
            <div className="muted small">Nothing yet.</div>
          )}
        </section>

        <div className="trainer-center">
          <TableView game={game} humanSeat={0} label={null} noMoney />
          <div className="dock">
            {p.kind === 'action' && <ActionButtons avail={p.avail} onAction={(a) => game.act(a)} showKeys={prefs.showKeys} />}
            {p.kind === 'insurance' && <InsurancePrompt game={game} seatIndex={0} />}
            {p.kind === 'early' && <EarlyPrompt game={game} />}
            {waiting && (
              <button className="btn primary big" onClick={next}>
                {game.holdNext ? 'Next hand' : p.kind === 'done' ? 'Next hand' : 'Deal'} <span className="kbd">Space</span>
              </button>
            )}
            {p.kind === 'auto' && <span className="status">Dealing…</span>}
          </div>
        </div>

        {/* Phones: small bubbles in place of the stats panel; tap for the rest. */}
        <button className="trainer-bubbles" onClick={() => setDetailsOpen(true)} disabled={!plays.length} aria-label="Session details">
          <span className="num">
            <b>{plays.length ? `${Math.round((correct / plays.length) * 100)}%` : '—'}</b> {correct}/{plays.length}
          </span>
          <span className="num">
            Streak <b>{streak}</b>
          </span>
          <span className="num">
            Avg <b>{avgMs == null ? '—' : fmtSec(avgMs)}</b>
          </span>
          <span className="more">Details ›</span>
        </button>

        <section className="trainer-side trainer-log" aria-label="Your plays">
          <div className="trainer-stats">
            <div title={`${correct} of ${plays.length} correct`}>
              <div className="k">Correct</div>
              <div className="v num">{plays.length ? `${Math.round((correct / plays.length) * 100)}%` : '—'}</div>
              <div className="sub num">
                {correct}/{plays.length}
              </div>
            </div>
            <div>
              <div className="k">Streak</div>
              <div className="v num">{streak}</div>
              <div className="sub num">best {Math.max(lifetime.current.bestStreak, streak)}</div>
            </div>
            <div>
              <div className="k">Avg time</div>
              <div className="v num">{avgMs == null ? '—' : fmtSec(avgMs)}</div>
              <div className="sub">per decision</div>
            </div>
          </div>
          <div className="row between">
            <h3>Your plays</h3>
            <button className="btn ghost small" onClick={() => setDetailsOpen(true)} disabled={!plays.length}>
              Details
            </button>
          </div>
          {plays.length === 0 ? (
            <div className="muted small">Nothing yet.</div>
          ) : (
            <PlayLog plays={plays} times={times} />
          )}
        </section>
      </div>

      {optsOpen && (
        <Modal title="Practice settings" onClose={() => setOptsOpen(false)} narrow>
          <div className="stack">
            <div className="field">
              Deal me
              <Seg value={filter} onChange={setFilter} options={FILTERS} label="Hand filter" />
            </div>
            <Check checked={focus} onChange={setFocus}>
              Focus on hands I miss or haven't seen in a while
            </Check>
            <div className="field">
              Auto-deal next hand
              <Seg value={autoDeal} onChange={setAutoDeal} options={AUTO_DEAL} label="Auto-deal" />
            </div>
            <Check checked={decisionOnly} onChange={setDecisionOnly}>
              First decision only (fast)
            </Check>
          </div>
        </Modal>
      )}
      {detailsOpen && <StatsModal plays={plays} times={times} bestStreak={Math.max(lifetime.current.bestStreak, streak)} onClose={() => setDetailsOpen(false)} />}
      {why && game.feedback && <WhyModal fb={game.feedback} rules={rules} onClose={() => setWhy(false)} />}
    </main>
  );
}

/** Decisions slower than this (you looked away) are left out of the time averages. */
const MAX_MS = 60_000;
const fmtSec = (ms: number) => `${(ms / 1000).toFixed(1)}s`;

type Play = ReturnType<typeof useTableGame>['decisions'][number];

/** "Hard 16", "Soft 18", "Pair of 8s" or "Insurance": the board, without the dealer's card. */
function handType(d: Play): { group: string; label: string } {
  if (d.kind === 'insurance' || !d.cards.length) return { group: 'Insurance', label: 'Insurance' };
  const v = handValue(d.cards);
  return { group: d.cards.length === 2 && d.cards[0] === d.cards[1] ? 'Pairs' : v.soft ? 'Soft' : 'Hard', label: boardLabel(d) };
}

interface Agg {
  key: string;
  n: number;
  ok: number;
  ms: number;
  timed: number;
}

function aggregate(plays: Play[], times: Record<string, number>, keyOf: (d: Play) => string): Agg[] {
  const m = new Map<string, Agg>();
  for (const d of plays) {
    const key = keyOf(d);
    const a = m.get(key) ?? { key, n: 0, ok: 0, ms: 0, timed: 0 };
    a.n++;
    if (d.ok) a.ok++;
    const t = times[d.id];
    if (t != null && t <= MAX_MS) {
      a.ms += t;
      a.timed++;
    }
    m.set(key, a);
  }
  return [...m.values()];
}

function AggTable({ title, rows, first }: { title: string; rows: Agg[]; first: string }) {
  return (
    <div>
      <h4 style={{ margin: '0 0 6px' }}>{title}</h4>
      <table className="data">
        <thead>
          <tr>
            <th>{first}</th>
            <th className="num">Hands</th>
            <th className="num">Correct</th>
            <th className="num">Avg time</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key}>
              <td>{r.key}</td>
              <td className="num">{r.n}</td>
              <td className="num">{Math.round((r.ok / r.n) * 100)}%</td>
              <td className="num">{r.timed ? fmtSec(r.ms / r.timed) : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const UP_ORDER = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'A'];

function PlayLog({ plays, times }: { plays: Play[]; times: Record<string, number> }) {
  return (
    <ol className="play-log">
      {plays
        .slice(-60)
        .reverse()
        .map((d) => (
          <li key={d.id} className={d.ok ? 'ok' : 'bad'}>
            <span className="mark">{d.ok ? '✓' : '✗'}</span>
            <span className="ph">
              {d.cards.length ? boardLabel(d) : 'Insurance'}
              <span className="muted">{` vs ${rankText(d.up)}`}</span>
            </span>
            <span className="act">
              {playName(d.taken, d.kind)}
              {!d.ok && <span className="fix"> → {playName(d.correct, d.kind)}</span>}
              {backupNote(d) && <span className="muted"> · {backupNote(d)}</span>}
            </span>
            <span className="t num muted">{times[d.id] != null ? fmtSec(times[d.id]) : ''}</span>
          </li>
        ))}
    </ol>
  );
}

function StatsModal({ plays, times, bestStreak, onClose }: { plays: Play[]; times: Record<string, number>; bestStreak: number; onClose: () => void }) {
  const byType = aggregate(plays, times, (d) => handType(d).group).sort((a, b) => ['Hard', 'Soft', 'Pairs', 'Insurance'].indexOf(a.key) - ['Hard', 'Soft', 'Pairs', 'Insurance'].indexOf(b.key));
  const byUp = aggregate(plays, times, (d) => rankText(d.up)).sort((a, b) => UP_ORDER.indexOf(a.key) - UP_ORDER.indexOf(b.key));
  const spots = aggregate(plays, times, (d) => `${handType(d).label} vs ${rankText(d.up)}${backupNote(d) ? ` (${backupNote(d)})` : ''}`)
    .filter((a) => a.timed)
    .sort((a, b) => b.ms / b.timed - a.ms / a.timed)
    .slice(0, 10);
  return (
    <Modal title="Session details" onClose={onClose}>
      <div className="stack" style={{ gap: 18 }}>
        <div className="trainer-phone-only">
          <div className="row between">
            <h4 style={{ margin: 0 }}>Your plays</h4>
            <span className="muted small num">Best streak {bestStreak}</span>
          </div>
          <PlayLog plays={plays} times={times} />
        </div>
        <div className="details-grid">
          <AggTable title="By hand type" rows={byType} first="Hand" />
          <AggTable title="By dealer upcard" rows={byUp} first="Dealer" />
        </div>
        <AggTable title="Slowest spots" rows={spots} first="Spot" />
      </div>
    </Modal>
  );
}

const pairRank = (r: Rank) => (r === 1 ? 'A' : r === 10 ? 'T' : String(r));

/** Player hand as the chart names it: Hard 16, Soft 18, 8,8. */
function boardLabel(d: Play): string {
  if (d.cards.length === 2 && d.cards[0] === d.cards[1]) return `${pairRank(d.cards[0])},${pairRank(d.cards[0])}`;
  const v = handValue(d.cards);
  return `${v.soft ? 'Soft' : 'Hard'} ${v.total}`;
}

/** "no double" or "no surrender" when the hand had to use its backup play. */
const backupNote = (d: Play) => (d.variant === 'backup' && d.firstChoice ? `no ${ACTION_NAMES[d.firstChoice].toLowerCase()}` : null);

function playName(d: string, kind: string): string {
  if (d === 'I') return 'Insure';
  if (d === 'N') return kind === 'insurance' ? 'No insurance' : 'Play on';
  return ACTION_NAMES[d as Action] ?? d;
}
