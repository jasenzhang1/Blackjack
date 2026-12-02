import { useEffect, useState } from 'react';
import { Seg } from '../../../components/ui';
import { CoachChat } from '../../../holdem/CoachChat';
import { handContext, statsContext } from '../../../holdem/coachApi';
import { heroOf, netBB } from '../../../holdem/history';
import { Replayer } from '../../../holdem/Replayer';
import { Link, navigate } from '../../../router';
import { CoachPage, fmtBB, GradeBadge, useCoachData } from './shared';

function idFromHash(): string {
  const q = window.location.hash.split('?')[1] ?? '';
  return new URLSearchParams(q).get('id') ?? '';
}

export default function CoachHand() {
  const d = useCoachData();
  const [id, setId] = useState(idFromHash);
  const [tab, setTab] = useState<'analysis' | 'coach'>('analysis');
  useEffect(() => {
    const on = () => setId(idFromHash());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);

  const i = d.hands.findIndex((h) => h.id === id);
  const hand = i >= 0 ? d.hands[i] : null;
  const g = hand ? d.grades.get(hand.id) : null;
  const go = (j: number) => navigate(`/holdem/coach/hand?id=${encodeURIComponent(d.hands[j].id)}`);

  return (
    <CoachPage tab="/holdem/coach/hands">
      {d.loading ? null : !hand ? (
        <div className="panel">
          <p className="muted">Hand not found.</p>
          <Link to="/holdem/coach/hands" className="btn small">
            ← Hands
          </Link>
        </div>
      ) : (
        <div className="panel hand-page">
          <div className="hand-page-head">
            <Link to="/holdem/coach/hands" className="btn small ghost">
              ← Hands
            </Link>
            <strong>
              {heroOf(hand)?.pos} · <span className={netBB(hand) > 0 ? 'good' : netBB(hand) < 0 ? 'bad' : 'muted'}>{fmtBB(netBB(hand))}</span>
            </strong>
            <GradeBadge g={g} />
            <span className="grow" />
            <button className="btn small" disabled={i <= 0} onClick={() => go(i - 1)} aria-label="Newer hand">
              ‹ Newer
            </button>
            <button className="btn small" disabled={i >= d.hands.length - 1} onClick={() => go(i + 1)} aria-label="Older hand">
              Older ›
            </button>
          </div>
          <Replayer
            key={hand.id}
            hand={hand}
            grade={g ?? null}
            side={(analysis) => (
              <aside className="replay-side">
                <Seg
                  label="Panel"
                  value={tab}
                  onChange={setTab}
                  options={[
                    { value: 'analysis', label: 'Analysis' },
                    { value: 'coach', label: 'Coach' },
                  ]}
                />
                {tab === 'analysis' ? (
                  <>
                    {g?.summary && <p className="text-2 hand-page-sum">{g.summary}</p>}
                    {analysis}
                  </>
                ) : (
                  <CoachChat topic={hand.id} context={`${statsContext(d.stats, d.verdicts)}\n\n${handContext(hand)}`} starters={['Review this hand with me', 'Where did I go wrong?']} />
                )}
              </aside>
            )}
          />
        </div>
      )}
    </CoachPage>
  );
}
