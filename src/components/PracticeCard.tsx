/** Stats beside a chart section on the Mistake Chart: all-time and today, and practice per day. */
import { useMemo, useState } from 'react';
import { dailyFor, dayKey, type CellStat, type DayStat, type Section } from '../state/progress';

const DAYS = 14;
const pct = (ok: number, n: number) => (n ? `${Math.round((ok / n) * 100)}%` : '—');
const secs = (ms: number, n: number) => (n ? `${(ms / n / 1000).toFixed(1)}s` : '—');

export function PracticeCard({ section, rows, stats, view, version }: { section: Section; rows: string[]; stats: Record<string, CellStat>; view: 'weak' | 'speed'; version: number }) {
  const daily = useMemo(() => dailyFor(section), [section, version]); // eslint-disable-line react-hooks/exhaustive-deps
  const [hover, setHover] = useState<number | null>(null);

  // All time, from the chart's own cells.
  const all = useMemo(() => {
    const set = new Set(rows);
    let n = 0;
    let ok = 0;
    let timed = 0;
    let ms = 0;
    for (const [k, s] of Object.entries(stats)) {
      if (!set.has(k.split('|')[0])) continue;
      n += s.attempts;
      ok += s.correct;
      for (const x of Object.values(s.speed ?? {})) {
        timed += x.n;
        ms += x.ms;
      }
    }
    return { n, ok, timed, ms };
  }, [rows, stats]);

  const now = Date.now();
  const today: DayStat = daily.get(dayKey(now)) ?? { n: 0, ok: 0 };
  const days = Array.from({ length: DAYS }, (_, i) => {
    const t = now - (DAYS - 1 - i) * 86_400_000;
    return { t, s: daily.get(dayKey(t)) ?? null };
  });
  const max = Math.max(1, ...days.map((d) => d.s?.n ?? 0));
  const label = (t: number) => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const h = hover !== null ? days[hover] : null;

  const speed = view === 'speed';
  return (
    <aside className="practice-card">
      <div className="pc-stats">
        <div>
          <div className="k">{speed ? 'Avg time' : 'Accuracy'}</div>
          <div className="v">{speed ? secs(all.ms, all.timed) : pct(all.ok, all.n)}</div>
          <div className="s">{(speed ? all.timed : all.n).toLocaleString()}</div>
        </div>
        <div>
          <div className="k">Today</div>
          <div className="v">{speed ? secs(today.ms ?? 0, today.timed ?? 0) : pct(today.ok, today.n)}</div>
          <div className="s">{(speed ? (today.timed ?? 0) : today.n).toLocaleString()}</div>
        </div>
      </div>
      <div className="pc-chart" role="img" aria-label={`Decisions per day, last ${DAYS} days: ${days.map((d) => `${label(d.t)} ${d.s?.n ?? 0}`).join(', ')}`} onMouseLeave={() => setHover(null)}>
        {days.map((d, i) => (
          <div key={i} className={`pc-col ${hover === i ? 'on' : ''}`} onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} tabIndex={0}>
            <div className="pc-bar" style={{ height: d.s?.n ? `${Math.max(6, (d.s.n / max) * 100)}%` : '2px' }} data-empty={!d.s?.n} />
          </div>
        ))}
        {h && (
          <div className="pc-tip" style={{ left: `${((hover! + 0.5) / DAYS) * 100}%` }}>
            <strong>{hover === DAYS - 1 ? 'Today' : label(h.t)}</strong>
            <span>{h.s?.n ? `${h.s.n} · ${speed ? secs(h.s.ms ?? 0, h.s.timed ?? 0) : pct(h.s.ok, h.s.n)}` : 'No practice'}</span>
          </div>
        )}
      </div>
      <div className="pc-axis">
        <span>{label(days[0].t)}</span>
        <span>Today</span>
      </div>
    </aside>
  );
}
