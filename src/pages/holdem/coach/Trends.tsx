import { useMemo } from 'react';
import { firstInSpots } from '../../../holdem/history';
import { navigate } from '../../../router';
import { CoachPage, EmptyState, fmtBB, fmtRange, fmtRate, NO_TRENDS, useCoachData } from './shared';

const POS_ORDER = ['UTG', 'UTG+1', 'UTG+2', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB'];
const ACT: Record<string, string> = { raise: 'Raise', call: 'Limp', fold: 'Fold' };
/** Hands needed before results by seat mean anything. */
const MIN_POS_HANDS = 200;

export default function CoachTrends() {
  const d = useCoachData();
  const judged = d.verdicts.filter((v) => v.status !== 'few');
  const misses = useMemo(() => {
    const m = new Map<string, { pos: string; label: string; did: string; chart: string; ids: string[] }>();
    for (const s of firstInSpots(d.hands)) {
      if (s.ok) continue;
      const k = `${s.pos}|${s.label}|${s.did}`;
      const g = m.get(k) ?? { pos: s.pos, label: s.label, did: s.did, chart: s.chart, ids: [] };
      g.ids.push(s.handId);
      m.set(k, g);
    }
    return [...m.values()].sort((a, b) => b.ids.length - a.ids.length);
  }, [d.hands]);
  const positions = Object.entries(d.stats.byPos).sort((a, b) => POS_ORDER.indexOf(a[0]) - POS_ORDER.indexOf(b[0]));

  return (
    <CoachPage tab="/holdem/coach/trends">
      {d.loading ? null : !d.hands.length ? (
        <EmptyState />
      ) : (
        <div className="stack">
          <div className="panel">
            <h3>Stats</h3>
            {!judged.length ? (
              <p className="muted">{NO_TRENDS}</p>
            ) : (
              <table className="data">
                <thead>
                  <tr>
                    <th>Stat</th>
                    <th className="num">You</th>
                    <th className="num">Target</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {judged.map((v) => (
                    <tr key={v.id} title={v.status === 'high' ? v.high : v.status === 'low' ? v.low : v.good}>
                      <td>{v.label}</td>
                      <td className={`num ${v.status === 'good' ? 'good' : 'bad'}`}>{fmtRate(v)}</td>
                      <td className="num muted">{fmtRange(v)}</td>
                      <td>
                        <span className={`vbadge ${v.status === 'good' ? 'correct' : 'mistake'}`}>{v.status === 'good' ? 'OK' : v.status === 'high' ? 'High' : 'Low'}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          {misses.length > 0 && (
            <div className="panel">
              <h3>Opening chart misses</h3>
              <table className="data">
                <thead>
                  <tr>
                    <th>Seat</th>
                    <th>Hand</th>
                    <th>You</th>
                    <th>Chart</th>
                    <th className="num">Times</th>
                  </tr>
                </thead>
                <tbody>
                  {misses.slice(0, 15).map((g) => (
                    <tr key={`${g.pos}|${g.label}|${g.did}`} className="clickable" onClick={() => navigate(`/holdem/coach/hand?id=${encodeURIComponent(g.ids[0])}`)}>
                      <td>{g.pos}</td>
                      <td>{g.label}</td>
                      <td>{ACT[g.did]}</td>
                      <td>{ACT[g.chart]}</td>
                      <td className="num">{g.ids.length}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {d.stats.hands >= MIN_POS_HANDS && (
            <div className="panel">
              <h3>By seat</h3>
              <table className="data">
                <thead>
                  <tr>
                    <th>Seat</th>
                    <th className="num">Hands</th>
                    <th className="num">VPIP</th>
                    <th className="num">bb / 100</th>
                  </tr>
                </thead>
                <tbody>
                  {positions.map(([pos, p]) => (
                    <tr key={pos}>
                      <td>{pos}</td>
                      <td className="num">{p.hands}</td>
                      <td className="num">{Math.round((p.vpip / p.hands) * 100)}%</td>
                      <td className={`num ${p.netBB >= 0 ? 'good' : 'bad'}`}>{fmtBB((p.netBB / p.hands) * 100)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </CoachPage>
  );
}
