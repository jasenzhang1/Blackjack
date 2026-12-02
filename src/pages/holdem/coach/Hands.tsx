import { useMemo, useState } from 'react';
import { Seg } from '../../../components/ui';
import { VERDICT_RANK } from '../../../holdem/grade';
import { heroOf, netBB, type Hand } from '../../../holdem/history';
import { HCards } from '../../../holdem/ui';
import { navigate } from '../../../router';
import { load, save } from '../../../state/storage';
import { CoachPage, EmptyState, cardsOf, fmtBB, fmtDate, GradeBadge, useCoachData } from './shared';

type Sort = 'new' | 'won' | 'lost' | 'worst';
type Filter = 'all' | 'mistake' | 'questionable' | 'played';
const VIEW_KEY = 'coach.handsView';

export default function CoachHands() {
  const d = useCoachData();
  const [view, setViewState] = useState<{ sort: Sort; filter: Filter }>(() => load(VIEW_KEY, { sort: 'new', filter: 'all' }));
  const setView = (v: Partial<typeof view>) => {
    const next = { ...view, ...v };
    setViewState(next);
    save(VIEW_KEY, next);
    setShown(50);
  };
  const [shown, setShown] = useState(50);

  const list = useMemo(() => {
    const g = (h: Hand) => d.grades.get(h.id);
    let l = d.hands.filter((h) => h.hero);
    if (view.filter === 'mistake' || view.filter === 'questionable') l = l.filter((h) => g(h)?.verdict === view.filter);
    if (view.filter === 'played') l = l.filter((h) => g(h) && !g(h)!.boring);
    if (view.sort === 'won') return [...l].sort((a, b) => netBB(b) - netBB(a));
    if (view.sort === 'lost') return [...l].sort((a, b) => netBB(a) - netBB(b));
    if (view.sort === 'worst') return [...l].sort((a, b) => VERDICT_RANK[g(b)?.verdict ?? 'fine'] - VERDICT_RANK[g(a)?.verdict ?? 'fine'] || netBB(a) - netBB(b));
    return l;
  }, [d, view]);

  return (
    <CoachPage tab="/holdem/coach/hands">
      {d.loading ? null : !d.hands.length ? (
        <EmptyState />
      ) : (
        <div className="panel">
          <div className="row" style={{ marginBottom: 10 }}>
            <Seg
              label="Show"
              value={view.filter}
              onChange={(v) => setView({ filter: v })}
              options={[
                { value: 'all', label: 'All' },
                { value: 'played', label: 'Not boring' },
                { value: 'questionable', label: 'Questionable' },
                { value: 'mistake', label: 'Mistakes' },
              ]}
            />
            <Seg
              label="Sort"
              value={view.sort}
              onChange={(v) => setView({ sort: v })}
              options={[
                { value: 'new', label: 'Newest' },
                { value: 'worst', label: 'Worst played' },
                { value: 'won', label: 'Wins' },
                { value: 'lost', label: 'Losses' },
              ]}
            />
          </div>
          {!list.length ? (
            <p className="muted">None.</p>
          ) : (
            <table className="data hands-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Seat</th>
                  <th>Cards</th>
                  <th>Board</th>
                  <th>Score</th>
                  <th className="num">Result</th>
                </tr>
              </thead>
              <tbody>
                {list.slice(0, shown).map((h) => {
                  const nb = netBB(h);
                  return (
                    <tr key={h.id} className="clickable" onClick={() => navigate(`/holdem/coach/hand?id=${encodeURIComponent(h.id)}`)}>
                      <td className="muted">{fmtDate(h.date)}</td>
                      <td>{heroOf(h)?.pos}</td>
                      <td>
                        <HCards cards={cardsOf(h.heroCards)} size="xs" />
                      </td>
                      <td>
                        <HCards cards={cardsOf(h.board)} size="xs" />
                      </td>
                      <td>
                        <GradeBadge g={d.grades.get(h.id)} />
                      </td>
                      <td className={`num ${nb > 0 ? 'good' : nb < 0 ? 'bad' : 'muted'}`}>{fmtBB(nb)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          {list.length > shown && (
            <button className="btn small" style={{ marginTop: 10 }} onClick={() => setShown((n) => n + 100)}>
              Show more
            </button>
          )}
        </div>
      )}
    </CoachPage>
  );
}
