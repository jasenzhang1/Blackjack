import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { Modal, Seg } from '../../components/ui';
import { parseCard, type HCard } from '../../holdem/cards';
import { firstInSpots, heroOf, heroStats, netBB, parseHistory, STREETS, verdicts, type Hand, type HandAction, type Verdict } from '../../holdem/history';
import { deleteUpload, listUploads, saveUpload, type Upload } from '../../holdem/historyStore';
import { HCards } from '../../holdem/ui';
import { CoachChat } from '../../holdem/CoachChat';
import { handContext, statsContext } from '../../holdem/coachApi';

const fmtBB = (x: number, d = 1) => `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x).toFixed(d)} bb`;
const fmtRate = (v: Verdict) => (v.value === null ? '—' : !Number.isFinite(v.value) ? '∞' : v.pct ? `${Math.round(v.value * 100)}%` : v.value.toFixed(1));
const fmtRange = (v: Verdict) => (v.pct ? `${Math.round(v.lo * 100)}–${Math.round(v.hi * 100)}%` : `${v.lo}–${v.hi}`);
const fmtDate = (t: number | null) => (t === null ? '' : new Date(t).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }));

function cardsOf(codes: readonly string[] | null | undefined): HCard[] {
  if (!codes) return [];
  try {
    return codes.map(parseCard);
  } catch {
    return [];
  }
}

type Sort = 'new' | 'won' | 'lost';

export default function Coach() {
  const [uploads, setUploads] = useState<Upload[] | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [deleting, setDeleting] = useState<Upload | null>(null);
  const [open, setOpen] = useState<Hand | null>(null);

  const refresh = () =>
    listUploads()
      .then(setUploads)
      .catch(() => setUploads([]));
  useEffect(() => {
    void refresh();
  }, []);

  const hands = useMemo(() => (uploads ?? []).flatMap((u) => u.hands).sort((a, b) => (b.date ?? 0) - (a.date ?? 0)), [uploads]);
  const statsText = useMemo(() => {
    const s = heroStats(hands);
    return statsContext(s, verdicts(s));
  }, [hands]);

  const importText = async (name: string, text: string) => {
    const r = parseHistory(text);
    const seen = new Set(hands.map((h) => h.id));
    const fresh = r.hands.filter((h) => !seen.has(h.id) && (seen.add(h.id), true));
    const dupes = r.hands.length - fresh.length;
    if (!fresh.length) {
      setMsg({
        ok: false,
        text: r.unknownFormat ? `${name}: no hands found. Supported: PokerStars, GGPoker, ACR, Poker Now.` : dupes ? `${name}: all ${dupes} hands already uploaded.` : `${name}: no Hold'em hands.`,
      });
      return;
    }
    await saveUpload({ id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, name, added: Date.now(), hands: fresh, skipped: r.skipped });
    const extra = [dupes && `${dupes} already uploaded`, r.skipped && `${r.skipped} skipped`].filter(Boolean).join(' · ');
    setMsg({ ok: true, text: `${name}: ${fresh.length} hands added${extra ? ` · ${extra}` : ''}.` });
    await refresh();
  };

  const importFiles = async (files: FileList | File[]) => {
    for (const f of Array.from(files)) await importText(f.name, await f.text());
  };

  return (
    <main className="page holdem-page">
      <div className="page-head">
        <div>
          <h1>Poker Coach</h1>
        </div>
      </div>

      <UploadZone onFiles={importFiles} onPaste={() => setPasteOpen(true)} />
      {msg && (
        <div className={`callout ${msg.ok ? 'good' : 'bad'}`} style={{ marginTop: 12 }}>
          {msg.text}
        </div>
      )}

      {uploads && uploads.length > 0 && (
        <div className="panel" style={{ marginTop: 16 }}>
          <h3>Uploads</h3>
          <table className="data">
            <tbody>
              {uploads.map((u) => (
                <tr key={u.id}>
                  <td>{u.name}</td>
                  <td className="num">{u.hands.length} hands</td>
                  <td className="num muted">{new Date(u.added).toLocaleDateString()}</td>
                  <td className="num">
                    <button className="btn danger small" onClick={() => setDeleting(u)}>
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {hands.length > 0 && <Review hands={hands} onOpen={setOpen} />}
      {open && <HandModal hand={open} stats={statsText} onClose={() => setOpen(null)} />}

      {pasteOpen && (
        <PasteModal
          onClose={() => setPasteOpen(false)}
          onImport={async (t) => {
            setPasteOpen(false);
            await importText('Pasted hands', t);
          }}
        />
      )}
      {deleting && (
        <Modal
          narrow
          title={`Delete ${deleting.name}?`}
          onClose={() => setDeleting(null)}
          footer={
            <>
              <button className="btn" onClick={() => setDeleting(null)} autoFocus>
                Cancel
              </button>
              <button
                className="btn danger solid"
                onClick={async () => {
                  await deleteUpload(deleting.id);
                  setDeleting(null);
                  setMsg(null);
                  await refresh();
                }}
              >
                Delete
              </button>
            </>
          }
        >
          <p>{deleting.hands.length} hands will be removed.</p>
        </Modal>
      )}
    </main>
  );
}

function UploadZone({ onFiles, onPaste }: { onFiles: (f: FileList | File[]) => void; onPaste: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    if (e.dataTransfer.files.length) onFiles(e.dataTransfer.files);
  };
  return (
    <div
      className={`panel dropzone ${over ? 'over' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={drop}
    >
      <div className="dz-title">Drop hand histories here</div>
      <div className="muted small">PokerStars · GGPoker · ACR · Poker Now</div>
      <div className="row" style={{ justifyContent: 'center', marginTop: 12 }}>
        <button className="btn primary" onClick={() => input.current?.click()}>
          Choose files
        </button>
        <button className="btn" onClick={onPaste}>
          Paste
        </button>
      </div>
      <input
        ref={input}
        type="file"
        accept=".txt,.json,text/plain,application/json"
        multiple
        hidden
        onChange={(e) => {
          if (e.target.files?.length) onFiles(e.target.files);
          e.target.value = '';
        }}
      />
    </div>
  );
}

function PasteModal({ onClose, onImport }: { onClose: () => void; onImport: (text: string) => void }) {
  const [text, setText] = useState('');
  return (
    <Modal
      title="Paste hands"
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={!text.trim()} onClick={() => onImport(text)}>
            Import
          </button>
        </>
      }
    >
      <textarea className="paste-area" value={text} onChange={(e) => setText(e.target.value)} autoFocus spellCheck={false} />
    </Modal>
  );
}

function Review({ hands, onOpen }: { hands: Hand[]; onOpen: (h: Hand) => void }) {
  const stats = useMemo(() => heroStats(hands), [hands]);
  const vs = useMemo(() => verdicts(stats), [stats]);
  const spots = useMemo(() => firstInSpots(hands), [hands]);
  const [sort, setSort] = useState<Sort>('new');
  const [shown, setShown] = useState(50);
  const byId = useMemo(() => new Map(hands.map((h) => [h.id, h])), [hands]);

  const good = vs.filter((v) => v.status === 'good');
  const leaks = vs.filter((v) => v.status === 'high' || v.status === 'low');
  const few = vs.filter((v) => v.status === 'few');
  const spotMisses = spots.filter((s) => !s.ok);
  const missGroups = useMemo(() => {
    const m = new Map<string, { pos: string; label: string; did: string; chart: string; ids: string[] }>();
    for (const s of spotMisses) {
      const k = `${s.pos}|${s.label}|${s.did}`;
      const g = m.get(k) ?? { pos: s.pos, label: s.label, did: s.did, chart: s.chart, ids: [] };
      g.ids.push(s.handId);
      m.set(k, g);
    }
    return [...m.values()].sort((a, b) => b.ids.length - a.ids.length);
  }, [spotMisses]);

  const sorted = useMemo(() => {
    const list = hands.filter((h) => h.hero);
    if (sort === 'won') return [...list].sort((a, b) => netBB(b) - netBB(a));
    if (sort === 'lost') return [...list].sort((a, b) => netBB(a) - netBB(b));
    return list;
  }, [hands, sort]);
  const positions = Object.entries(stats.byPos).sort((a, b) => POS_ORDER.indexOf(a[0]) - POS_ORDER.indexOf(b[0]));

  return (
    <>
      <div className="panel" style={{ marginTop: 16 }}>
        <div className="kpis">
          <div className="kpi">
            <div className="k">Hands</div>
            <div className="v">{stats.hands.toLocaleString()}</div>
          </div>
          <div className="kpi">
            <div className="k">Won</div>
            <div className={`v ${stats.netBB >= 0 ? 'good' : 'bad'}`}>{fmtBB(stats.netBB)}</div>
          </div>
          <div className="kpi">
            <div className="k">bb / 100</div>
            <div className={`v ${stats.bb100 >= 0 ? 'good' : 'bad'}`}>{fmtBB(stats.bb100)}</div>
          </div>
          <div className="kpi">
            <div className="k">Opening chart</div>
            <div className="v">{spots.length ? `${spots.length - spotMisses.length}/${spots.length}` : '—'}</div>
          </div>
        </div>
      </div>

      <div className="grid-2" style={{ marginTop: 16 }}>
        <div className="panel">
          <h3>Strengths</h3>
          {good.length ? <VerdictList list={good} /> : <p className="muted">None yet.</p>}
        </div>
        <div className="panel">
          <h3>Leaks</h3>
          {leaks.length ? <VerdictList list={leaks} /> : <p className="muted">None found.</p>}
        </div>
      </div>
      {few.length > 0 && <p className="muted small">More hands needed: {few.map((v) => `${v.label} (${v.sample}/${v.min})`).join(' · ')}</p>}

      <div className="panel" style={{ marginTop: 16 }}>
        <h3>Coach</h3>
        <CoachChat
          topic="overview"
          context={statsContext(stats, vs)}
          starters={['What should I work on first?', 'Explain my leaks', 'How do I fix my biggest leak?']}
        />
      </div>

      <div className="grid-2" style={{ marginTop: 16 }}>
        <div className="panel">
          <h3>Opening chart misses</h3>
          {!spots.length ? (
            <p className="muted">No first-in spots yet.</p>
          ) : !missGroups.length ? (
            <p className="good">Every first-in hand matched the chart.</p>
          ) : (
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
                {missGroups.slice(0, 15).map((g) => (
                  <tr key={`${g.pos}|${g.label}|${g.did}`} className="clickable" onClick={() => onOpen(byId.get(g.ids[0])!)}>
                    <td>{g.pos}</td>
                    <td>{g.label}</td>
                    <td>{ACT_WORD[g.did]}</td>
                    <td>{ACT_WORD[g.chart]}</td>
                    <td className="num">{g.ids.length}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        <div className="panel">
          <h3>By position</h3>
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
      </div>

      <div className="panel" style={{ marginTop: 16 }}>
        <div className="panel-title">
          <h3>Hands</h3>
          <Seg
            label="Sort"
            value={sort}
            onChange={(v) => {
              setSort(v);
              setShown(50);
            }}
            options={[
              { value: 'new', label: 'Newest' },
              { value: 'won', label: 'Biggest wins' },
              { value: 'lost', label: 'Biggest losses' },
            ]}
          />
        </div>
        <table className="data">
          <thead>
            <tr>
              <th>Date</th>
              <th>Seat</th>
              <th>Cards</th>
              <th>Board</th>
              <th className="num">Result</th>
            </tr>
          </thead>
          <tbody>
            {sorted.slice(0, shown).map((h) => {
              const nb = netBB(h);
              return (
                <tr key={h.id} className="clickable" onClick={() => onOpen(h)}>
                  <td className="muted">{fmtDate(h.date)}</td>
                  <td>{heroOf(h)?.pos}</td>
                  <td>
                    <HCards cards={cardsOf(h.heroCards)} size="xs" />
                  </td>
                  <td>
                    <HCards cards={cardsOf(h.board)} size="xs" />
                  </td>
                  <td className={`num ${nb > 0 ? 'good' : nb < 0 ? 'bad' : 'muted'}`}>{fmtBB(nb)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {sorted.length > shown && (
          <button className="btn small" style={{ marginTop: 10 }} onClick={() => setShown((n) => n + 100)}>
            Show more ({sorted.length - shown})
          </button>
        )}
      </div>
    </>
  );
}

const POS_ORDER = ['UTG', 'UTG+1', 'UTG+2', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB'];
const ACT_WORD: Record<string, string> = { raise: 'Raise', call: 'Limp', fold: 'Fold' };

function VerdictList({ list }: { list: Verdict[] }) {
  return (
    <div className="stack" style={{ gap: 10 }}>
      {list.map((v) => (
        <div key={v.id} className="verdict-row">
          <div className="row between">
            <strong>{v.label}</strong>
            <span className="num">
              <span className={v.status === 'good' ? 'good' : 'bad'}>{fmtRate(v)}</span>
              <span className="muted small"> · target {fmtRange(v)}</span>
            </span>
          </div>
          <div className="text-2 small">{v.status === 'high' ? v.high : v.status === 'low' ? v.low : v.good}</div>
        </div>
      ))}
    </div>
  );
}

const VERB: Record<HandAction['type'], string> = { blind: 'posts', ante: 'antes', fold: 'folds', check: 'checks', call: 'calls', bet: 'bets', raise: 'raises to' };

function HandModal({ hand, stats, onClose }: { hand: Hand; stats: string; onClose: () => void }) {
  const bb = (x: number) => `${+(x / hand.bb).toFixed(1)} bb`;
  const pos = new Map(hand.players.map((p) => [p.name, p.pos]));
  const boardAt: Record<string, string[]> = { flop: hand.board.slice(0, 3), turn: hand.board.slice(3, 4), river: hand.board.slice(4, 5) };
  const me = heroOf(hand);
  const nb = netBB(hand);
  return (
    <Modal title={`${me?.pos ?? ''} · ${fmtBB(nb)}`} onClose={onClose} wide>
      <div className="hand-review">
      <div className="stack">
        <table className="data">
          <tbody>
            {hand.players.map((p) => (
              <tr key={p.name} className={p.name === hand.hero ? 'hl' : ''}>
                <td>{p.pos}</td>
                <td>{p.name === hand.hero ? 'You' : p.name}</td>
                <td className="num">{bb(p.stack)}</td>
                <td>{p.cards && <HCards cards={cardsOf(p.cards)} size="xs" />}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {STREETS.map((st) => {
          const acts = hand.actions.filter((a) => a.street === st && a.type !== 'ante');
          if (!acts.length) return null;
          return (
            <section key={st}>
              <div className="row" style={{ gap: 10, alignItems: 'center' }}>
                <h4 style={{ margin: 0, textTransform: 'capitalize' }}>{st}</h4>
                {st !== 'preflop' && <HCards cards={cardsOf(boardAt[st])} size="xs" />}
                <span className="muted small">pot {bb(acts[0].pot)}</span>
              </div>
              <ul className="hand-log">
                {acts.map((a, i) => (
                  <li key={i} className={a.player === hand.hero ? 'me' : ''}>
                    <span className="muted">{pos.get(a.player)}</span> {a.player === hand.hero ? 'You' : a.player} {VERB[a.type]}
                    {a.type === 'raise' ? ` ${bb(a.to!)}` : a.amount ? ` ${bb(a.amount)}` : ''}
                    {a.allIn ? ' (all-in)' : ''}
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
      <div className="hand-chat">
        <h4>Coach</h4>
        <CoachChat topic={hand.id} context={`${stats}\n\n${handContext(hand)}`} starters={['Review this hand with me', 'Where did I go wrong?', 'Was my biggest decision right?']} />
      </div>
      </div>
    </Modal>
  );
}
