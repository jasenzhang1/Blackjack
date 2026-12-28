import { useMemo, useState } from 'react';
import { ACCURACY_RAMP, BLUE_RAMP, inkOn, rampColor } from '../components/charts';
import { BackupPlays } from '../components/BackupPlays';
import { ProofDrawer } from '../components/ProofDrawer';
import { PracticeCard } from '../components/PracticeCard';
import { ActionLegend, StrategyGrid, type CellView } from '../components/StrategyGrid';
import { Modal, Progress, Seg, codeFill, codeFillClass, fmtEV } from '../components/ui';
import { type Rank } from '../engine/cards';
import { ALL_HARD_ROWS, ALL_SOFT_ROWS, HARD_ROWS, PAIR_ROWS, SOFT_ROWS, rowKey, type RowKey } from '../engine/hand';
import { strategyKey } from '../engine/rules';
import { cellKey, hasBackup, type StrategyTable } from '../engine/strategy';
import { casesOf, cellStats, resetCellStats, type CaseStat, type CellStat } from '../state/progress';
import { useSettings, type Prefs } from '../state/settings';
import { useStrategy } from '../worker/client';

// Margin buckets (fraction of a bet) for the sequential "what is at stake" view.
const MARGIN_STOPS = [0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.35, 0.5, 0.8];
function marginT(m: number): number {
  let i = 0;
  while (i < MARGIN_STOPS.length && m > MARGIN_STOPS[i]) i++;
  return i / MARGIN_STOPS.length;
}

/** Boundary between the two halves of a dual cell, so they read as two even in the same color. */
const CASE_LINE = 'linear-gradient(135deg, transparent calc(50% - 1.5px), #0c1411 calc(50% - 1.5px) calc(50% + 1.5px), transparent calc(50% + 1.5px))';

/** Average time of a cell's correct answers, over every situation. */
export function speedOf(s: CellStat | undefined): { n: number; ms: number } | null {
  let n = 0;
  let ms = 0;
  for (const x of Object.values(s?.speed ?? {})) {
    n += x.n;
    ms += x.ms;
  }
  return n ? { n, ms: ms / n } : null;
}
// 1.5 s or faster is fully "fast"; 5 s or slower fully "slow".
const speedT = (ms: number) => Math.max(0, Math.min(1, (ms - 1500) / 3500));
export const fmtSecs = (ms: number) => `${(ms / 1000).toFixed(1)}s`;

export function useCellRenderer(table: StrategyTable | null, view: Prefs['chartView'], statsVersion = 0) {
  const stats = useMemo(() => (table ? cellStats(strategyKey(table.rules)) : {}), [table, statsVersion]);
  return (row: RowKey, up: Rank): CellView => {
    const c = table?.cells[cellKey(row, up)];
    if (!c) return { className: 'blank', content: '·' };
    if (view === 'margin') {
      const t = marginT(c.margin);
      const pctv = c.margin * 100;
      return {
        className: '',
        style: { background: rampColor(BLUE_RAMP, t), color: inkOn(BLUE_RAMP, t) },
        content: (
          <>
            {c.code}
            <span className="ev">{pctv >= 10 ? pctv.toFixed(0) : pctv.toFixed(1)}</span>
          </>
        ),
        title: `${c.code}: beats the next-best play by ${pctv.toFixed(2)}% of a bet`,
      };
    }
    if (view === 'speed') {
      const sp = speedOf(stats[cellKey(row, up)]);
      if (!sp) return { className: 'blank', content: <span className="muted">·</span>, title: 'No timed correct answers yet' };
      const t = speedT(sp.ms);
      return {
        className: '',
        style: { background: rampColor(ACCURACY_RAMP, t), color: t < 0.25 || t > 0.75 ? '#ffffff' : '#0b0b0b' },
        content: (
          <>
            {c.code}
            <span className="ev">{fmtSecs(sp.ms)}</span>
          </>
        ),
        title: `${c.code}: ${fmtSecs(sp.ms)} on average over ${sp.n} correct answers`,
      };
    }
    if (view === 'weak') {
      const s = stats[cellKey(row, up)];
      if (!s || s.attempts === 0) return { className: 'blank', content: <span className="muted">·</span>, title: 'No attempts yet' };
      const errT = (x: CaseStat) => Math.min(1, (1 - x.correct / x.attempts) * 2);
      const cases = hasBackup(c) ? casesOf(s) : null;
      if (cases && cases.first.attempts + cases.backup.attempts > 0) {
        // Two decisions in one cell: first choice top left, backup bottom right.
        const fill = (x: CaseStat) => (x.attempts ? rampColor(ACCURACY_RAMP, errT(x)) : '#3a4741');
        const frac = (x: CaseStat) => (x.attempts ? `${x.correct}/${x.attempts}` : '–');
        const long = Math.max(cases.first.attempts, cases.backup.attempts) >= 100;
        const say = (x: CaseStat) => (x.attempts ? `${x.correct} of ${x.attempts} correct` : 'not practiced');
        return {
          className: 'two-case',
          style: { background: `${CASE_LINE}, linear-gradient(135deg, ${fill(cases.first)} 50%, ${fill(cases.backup)} 50%)`, color: '#ffffff' },
          content: (
            <>
              <span className={`case first ${long ? 'long' : ''}`}>
                <b>{c.code[0]}</b> {frac(cases.first)}
              </span>
              <span className={`case backup ${long ? 'long' : ''}`}>
                <b>{c.code[1].toUpperCase()}</b> {frac(cases.backup)}
              </span>
            </>
          ),
          title: `${c.code}: first choice ${say(cases.first)}, backup play ${say(cases.backup)}`,
        };
      }
      const t = errT(s);
      return {
        className: '',
        style: { background: rampColor(ACCURACY_RAMP, t), color: t < 0.25 || t > 0.75 ? '#ffffff' : '#0b0b0b' },
        content: (
          <>
            {c.code}
            <span className="ev">
              {s.correct}/{s.attempts}
            </span>
          </>
        ),
        title: `${c.code}: ${s.correct} of ${s.attempts} correct`,
      };
    }
    return {
      className: `a-${c.best} ${codeFillClass(c.code)}`,
      style: codeFill(c.code),
      content:
        view === 'ev' ? (
          <>
            {c.code}
            <span className="ev">{fmtEV(c.ev[c.best], 0)}</span>
          </>
        ) : (
          c.code
        ),
      title: `${c.code}: EV ${fmtEV(c.ev[c.best])}`,
    };
  };
}

export type ChartSection = { id: 'hard' | 'soft' | 'pair'; caption: string; rows: RowKey[] };

/**
 * The chart's sections. Hard 4 (only 2,2) and soft 12 (only A,A) repeat a pair row played without
 * splitting, so they are hidden unless `hideRedundant` is false.
 */
/** Chart rows run from the highest hand at the top to the lowest at the bottom (A,A first for pairs). */
export function chartSections(hideRedundant: boolean): ChartSection[] {
  return [
    { id: 'hard', caption: 'Hard Totals', rows: (hideRedundant ? HARD_ROWS : ALL_HARD_ROWS).map((n) => rowKey('hard', n)).reverse() },
    { id: 'soft', caption: 'Soft Totals', rows: (hideRedundant ? SOFT_ROWS : ALL_SOFT_ROWS).map((n) => rowKey('soft', n)).reverse() },
    { id: 'pair', caption: 'Pairs', rows: PAIR_ROWS.map((n) => rowKey('pair', n)).reverse() },
  ];
}

export default function StrategyChart() {
  return <ChartPage mistakes={false} />;
}

export function ChartPage({ mistakes }: { mistakes: boolean }) {
  const { rules, prefs, setPrefs } = useSettings();
  const [sub, setSub] = useState<'weak' | 'speed'>('weak');
  const view: Prefs['chartView'] = mistakes ? sub : prefs.chartView === 'weak' || prefs.chartView === 'speed' ? 'actions' : prefs.chartView;
  const { table, progress, error } = useStrategy(rules);
  const [sel, setSel] = useState<string | null>(null);
  const [tab, setTab] = useState<'hard' | 'soft' | 'pair'>('hard');
  const [statsVersion, setStatsVersion] = useState(0);
  const render = useCellRenderer(table, view, statsVersion);
  const stats = useMemo(() => (table ? cellStats(strategyKey(table.rules)) : {}), [table, statsVersion]);
  const sections = chartSections(!prefs.showRepeatedRows);
  // Two-step confirmation: step 1 asks, step 2 asks again before anything is deleted.
  const [resetting, setResetting] = useState<{ sec: ChartSection; step: 1 | 2 } | null>(null);
  const doReset = () => {
    if (table && resetting) resetCellStats(strategyKey(table.rules), resetting.sec.rows);
    setStatsVersion((v) => v + 1);
    setResetting(null);
  };
  const legend =
    view === 'margin' ? (
      <div className="scale-bar">
        <span>Close call</span>
        <span className="ramp" style={{ background: `linear-gradient(90deg, ${BLUE_RAMP.join(',')})` }} />
        <span>Big edge</span>
      </div>
    ) : view === 'weak' ? (
      <div className="scale-bar">
        <span>Always right</span>
        <span className="ramp" style={{ background: `linear-gradient(90deg, ${ACCURACY_RAMP.join(',')})`, border: '1px solid var(--border)' }} />
        <span>Often wrong</span>
      </div>
    ) : view === 'speed' ? (
      <div className="scale-bar">
        <span>Fast</span>
        <span className="ramp" style={{ background: `linear-gradient(90deg, ${ACCURACY_RAMP.join(',')})`, border: '1px solid var(--border)' }} />
        <span>Slow</span>
      </div>
    ) : (
      <ActionLegend />
    );
  const cell = table && sel ? table.cells[sel] : null;

  return (
    <main className="page">
      <div className="page-head">
        <div>
          <h1>{mistakes ? 'Mistake Chart' : 'Basic Strategy Chart'}</h1>
        </div>
        <div className="row no-print">
          {mistakes && (
            <Seg
              label="Mistake chart view"
              value={sub}
              onChange={(v) => {
                setSub(v);
                setSel(null);
              }}
              options={[
                { value: 'weak', label: 'Mistakes' },
                { value: 'speed', label: 'Speed' },
              ]}
            />
          )}
          {!mistakes && (
            <Seg
              label="Chart view"
            value={view}
            onChange={(v) => setPrefs({ chartView: v })}
            options={[
              { value: 'actions', label: 'Plays' },
              { value: 'ev', label: 'Plays + EV' },
              { value: 'margin', label: 'What is at stake' },
            ]}
            />
          )}
          <button className="btn small" onClick={() => window.print()}>
            Print
          </button>
        </div>
      </div>
      {error && <div className="callout bad">Engine error: {error}</div>}
      {!table && !error && (
        <div className="panel">
          <Progress value={progress} label={`Computing the exact EV of every play in every cell… ${Math.round(progress * 100)}%`} />
        </div>
      )}

      {table && (
        <div className={`chart-layout ${cell ? '' : 'no-drawer'} ${mistakes ? 'mistakes' : ''}`}>
          <div className="panel">
            {/* Phones and tablets show one chart at a time, picked with these tabs. */}
            <div className="chart-tabs no-print">
              <Seg
                label="Chart"
                value={tab}
                onChange={setTab}
                options={[
                  { value: 'hard', label: 'Hard Totals' },
                  { value: 'soft', label: 'Soft Totals' },
                  { value: 'pair', label: 'Pairs' },
                ]}
              />
            </div>
            <div className="chart-toolbar">
              {legend}
              {mistakes && (
                <div className="row tight no-print">
                  {sections.map((s) => (
                    <button key={s.id} className={`btn danger small chart-reset ${s.id === tab ? 'on' : ''}`} onClick={() => setResetting({ sec: s, step: 1 })}>
                      Reset {s.caption} Progress
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="stack" style={{ gap: 18 }}>
              {sections.map((s) => (
                <div key={s.id} className={`chart-sec ${s.id === tab ? 'on' : ''} ${mistakes ? 'with-card' : ''}`}>
                  <StrategyGrid big={mistakes} caption={s.caption} rows={s.rows} cell={render} selected={sel} onCell={(row, up) => setSel(cellKey(row, up))} />
                  {mistakes && <PracticeCard section={s.id} rows={s.rows} stats={stats} view={sub} version={statsVersion} />}
                </div>
              ))}
              {mistakes && sub === 'weak' && <BackupPlays table={table} rows={sections.flatMap((s) => s.rows)} stats={stats} onPick={setSel} />}
            </div>
          </div>
          {cell && <ProofDrawer key={sel!} table={table} cell={cell} onClose={() => setSel(null)} stat={mistakes ? stats[sel!] : undefined} statView={sub} />}
        </div>
      )}
      {resetting && (
        <Modal
          narrow
          title={resetting.step === 1 ? `Reset ${resetting.sec.caption} Progress?` : 'Are you sure?'}
          onClose={() => setResetting(null)}
          footer={
            <>
              <button className="btn" onClick={() => setResetting(null)} autoFocus>
                Cancel
              </button>
              <button className="btn danger solid" onClick={() => (resetting.step === 1 ? setResetting({ ...resetting, step: 2 }) : doReset())}>
                {resetting.step === 1 ? 'Reset' : 'Yes, Reset'}
              </button>
            </>
          }
        >
          <p>{resetting.step === 1 ? `All your ${resetting.sec.caption.toLowerCase()} results will be erased.` : 'This cannot be undone.'}</p>
        </Modal>
      )}
    </main>
  );
}
