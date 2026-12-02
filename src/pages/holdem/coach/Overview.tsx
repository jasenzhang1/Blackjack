import { Link } from '../../../router';
import { CoachPage, EmptyState, fmtBB, NO_TRENDS, useCoachData } from './shared';

export default function CoachOverview() {
  const d = useCoachData();
  const scored = [...d.grades.values()].filter((g) => g !== null);
  const count = (v: string) => scored.filter((g) => g!.verdict === v).length;
  const leaks = d.verdicts.filter((v) => v.status === 'high' || v.status === 'low');
  const good = d.verdicts.filter((v) => v.status === 'good');

  return (
    <CoachPage tab="/holdem/coach">
      {d.loading ? null : !d.hands.length ? (
        <EmptyState />
      ) : (
        <>
          <div className="kpis coach-kpis">
            <Kpi k="Uploads" v={d.uploads.length} />
            <Kpi k="Hands" v={d.stats.hands.toLocaleString()} />
            <Kpi k="Won" v={fmtBB(d.stats.netBB)} tone={d.stats.netBB >= 0 ? 'good' : 'bad'} />
            <Kpi k="bb / 100" v={fmtBB(d.stats.bb100)} tone={d.stats.bb100 >= 0 ? 'good' : 'bad'} />
          </div>

          <div className="kpis coach-kpis" style={{ marginTop: 10 }}>
            <Kpi k="Correct" v={count('correct')} />
            <Kpi k="Fine" v={count('fine')} />
            <Kpi k="Questionable" v={count('questionable')} tone={count('questionable') ? 'warn' : undefined} />
            <Kpi k="Mistakes" v={count('mistake')} tone={count('mistake') ? 'bad' : undefined} />
          </div>

          <div className="panel" style={{ marginTop: 16 }}>
            <div className="panel-title">
              <h3>Trends</h3>
              {d.hasTrends && (
                <Link to="/holdem/coach/trends" className="btn small">
                  Details
                </Link>
              )}
            </div>
            {!d.hasTrends ? (
              <p className="muted">{NO_TRENDS}</p>
            ) : (
              <div className="trend-chips">
                {leaks.map((v) => (
                  <span key={v.id} className="vbadge mistake">
                    {v.label} {v.status === 'high' ? '↑' : '↓'}
                  </span>
                ))}
                {good.map((v) => (
                  <span key={v.id} className="vbadge correct">
                    {v.label} ✓
                  </span>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </CoachPage>
  );
}

function Kpi({ k, v, tone }: { k: string; v: string | number; tone?: 'good' | 'bad' | 'warn' }) {
  return (
    <div className="kpi">
      <div className="k">{k}</div>
      <div className={`v ${tone ?? ''}`}>{v}</div>
    </div>
  );
}
