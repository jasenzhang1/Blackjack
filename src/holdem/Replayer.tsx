/**
 * Step-by-step replay of an uploaded hand on a drawn table: every preflop and postflop action, the
 * board as it comes, chips in front of each player, the pot, and the score of each of the hero's
 * decisions.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { PlayingCard } from '../components/PlayingCard';
import { Seg } from '../components/ui';
import { SuitText } from './SuitText';
import { cardText, parseCard, toPlaying, type HCard } from './cards';
import { type Hand, type HandAction, type Street } from './history';
import { VERDICT_LABEL, type HandGrade } from './grade';
import { HCards } from './ui';

type Step = { kind: 'start' } | { kind: 'street'; street: Street } | { kind: 'act'; i: number } | { kind: 'end' };

interface SeatState {
  stack: number;
  bet: number;
  folded: boolean;
  last: string;
}

interface TableState {
  seats: Map<string, SeatState>;
  pot: number;
  boardCount: number;
  actor: string | null;
  caption: string;
  end: boolean;
}

const BOARD_AT: Record<Street, number> = { preflop: 0, flop: 3, turn: 4, river: 5 };

function cardsOf(codes: readonly string[] | null | undefined): HCard[] {
  try {
    return (codes ?? []).map(parseCard);
  } catch {
    return [];
  }
}

export function buildSteps(h: Hand): Step[] {
  const steps: Step[] = [{ kind: 'start' }];
  let street: Street = 'preflop';
  h.actions.forEach((a, i) => {
    if (a.type === 'blind' || a.type === 'ante') return;
    if (a.street !== street) {
      // Streets with no action before this one (everyone all-in) still get a step.
      for (const st of ['flop', 'turn', 'river'] as Street[]) if (BOARD_AT[st] > BOARD_AT[street] && BOARD_AT[st] <= BOARD_AT[a.street]) steps.push({ kind: 'street', street: st });
      street = a.street;
    }
    steps.push({ kind: 'act', i });
  });
  for (const st of ['flop', 'turn', 'river'] as Street[]) if (BOARD_AT[st] > BOARD_AT[street] && BOARD_AT[st] <= h.board.length) steps.push({ kind: 'street', street: st });
  steps.push({ kind: 'end' });
  return steps;
}

const VERB: Record<HandAction['type'], string> = { blind: 'posts', ante: 'antes', fold: 'folds', check: 'checks', call: 'calls', bet: 'bets', raise: 'raises to' };
const SHORT: Record<HandAction['type'], string> = { blind: 'Blind', ante: 'Ante', fold: 'Fold', check: 'Check', call: 'Call', bet: 'Bet', raise: 'Raise' };

function stateAt(h: Hand, steps: Step[], k: number): TableState {
  const bb = (x: number) => +(x / h.bb).toFixed(1);
  const seats = new Map<string, SeatState>(h.players.map((p) => [p.name, { stack: p.stack, bet: 0, folded: false, last: '' }]));
  let pot = 0;
  let boardCount = 0;
  let actor: string | null = null;
  let caption = '';
  const who = (p: string) => (p === h.hero ? 'You' : p);
  const pos = (p: string) => h.players.find((x) => x.name === p)?.pos ?? '';
  const collect = () => {
    for (const s of seats.values()) {
      pot += s.bet;
      s.bet = 0;
      if (!s.folded) s.last = '';
    }
  };
  for (let j = 0; j <= k; j++) {
    const st = steps[j];
    actor = null;
    if (st.kind === 'start') {
      for (const a of h.actions) {
        if (a.type !== 'blind' && a.type !== 'ante') continue;
        const s = seats.get(a.player);
        if (!s) continue;
        s.stack -= a.amount;
        if (a.type === 'ante') pot += a.amount;
        else {
          s.bet += a.amount;
          s.last = 'Blind';
        }
      }
      caption = 'Blinds are in. Cards are dealt.';
    } else if (st.kind === 'street') {
      collect();
      boardCount = BOARD_AT[st.street];
      caption = `${st.street[0].toUpperCase()}${st.street.slice(1)}: ${h.board.slice(BOARD_AT[st.street] === 3 ? 0 : BOARD_AT[st.street] - 1, BOARD_AT[st.street]).map((c) => cardText(parseCard(c))).join(' ')}`;
    } else if (st.kind === 'act') {
      const a = h.actions[st.i];
      if (BOARD_AT[a.street] > boardCount) {
        collect();
        boardCount = BOARD_AT[a.street];
      }
      const s = seats.get(a.player);
      if (s) {
        s.stack -= a.amount;
        s.bet += a.amount;
        if (a.type === 'fold') s.folded = true;
        s.last = `${SHORT[a.type]}${a.allIn ? ' all-in' : ''}`;
      }
      actor = a.player;
      const amt = a.type === 'raise' ? ` ${bb(a.to!)} bb` : a.amount ? ` ${bb(a.amount)} bb` : '';
      caption = `${pos(a.player)} ${who(a.player)} ${VERB[a.type]}${amt}${a.allIn ? ' (all-in)' : ''}`;
    } else {
      collect();
      boardCount = h.board.length;
      for (const x of Object.values(h.returned ?? {})) pot -= x; // uncalled bets go back
      // Show the final stacks: start stack + net result.
      for (const p of h.players) {
        const s = seats.get(p.name)!;
        s.stack = p.stack + (h.net[p.name] ?? 0);
        const n = bb(h.net[p.name] ?? 0);
        s.last = n > 0 ? `+${n} bb` : s.folded ? s.last : n < 0 ? `${n} bb` : '';
      }
      const winners = h.players.filter((p) => (h.net[p.name] ?? 0) > 0).map((p) => who(p.name));
      caption = winners.length ? `${winners.join(' and ')} ${winners.length > 1 || winners[0] === 'You' ? 'win' : 'wins'} ${bb(pot)} bb pot.` : 'Hand over.';
    }
  }
  return { seats, pot, boardCount, actor, caption, end: steps[k].kind === 'end' };
}

/** Seat coordinates (percent of the table box), with the hero at the bottom centre. */
function seatXY(n: number, i: number): { left: number; top: number; bx: number; by: number } {
  const ang = Math.PI / 2 + (i / n) * 2 * Math.PI; // clockwise from the bottom
  const cos = Math.cos(ang);
  const sin = Math.sin(ang);
  return { left: 50 + 42 * cos, top: 48 + 40 * sin, bx: 50 + 27 * cos, by: 47 + 24 * sin };
}

type PlayMode = 'manual' | 'slow' | 'fast';
const PLAY_KEY = 'bjlab.replay.play';
const PLAY_MS: Record<Exclude<PlayMode, 'manual'>, number> = { slow: 1800, fast: 650 };
const STREET_LETTER: Record<Street, string> = { preflop: 'P', flop: 'F', turn: 'T', river: 'R' };
const SHORT_ACT: Record<HandAction['type'], string> = { blind: 'Blind', ante: 'Ante', fold: 'Fold', check: 'Check', call: 'Call', bet: 'Bet', raise: 'Raise to' };

/** `side` lays out the analysis (decision notes and the step list) in a panel of its own; without it, the analysis goes under the table. */
export function Replayer({ hand, grade, side }: { hand: Hand; grade: HandGrade | null; side?: (analysis: ReactNode) => ReactNode }) {
  const steps = useMemo(() => buildSteps(hand), [hand]);
  const [k, setK] = useState(0);
  const s = useMemo(() => stateAt(hand, steps, k), [hand, steps, k]);
  const last = steps.length - 1;
  const [play, setPlayState] = useState<PlayMode>(() => {
    try {
      const v = localStorage.getItem(PLAY_KEY);
      return v === 'slow' || v === 'fast' ? v : 'manual';
    } catch {
      return 'manual';
    }
  });
  const [playing, setPlaying] = useState(false);
  const setPlay = (m: PlayMode) => {
    setPlayState(m);
    setPlaying(m !== 'manual');
    if (m !== 'manual' && k === last) setK(0);
    try {
      localStorage.setItem(PLAY_KEY, m);
    } catch {
      /* ignore */
    }
  };
  // Autoplay: one step per tick; stops at the end.
  useEffect(() => {
    if (!playing || play === 'manual') return;
    if (k >= last) {
      setPlaying(false);
      return;
    }
    const id = window.setTimeout(() => setK((x) => Math.min(last, x + 1)), PLAY_MS[play]);
    return () => window.clearTimeout(id);
  }, [playing, play, k, last]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT' || t.isContentEditable)) return;
      if (e.key === 'ArrowRight') setK((x) => Math.min(last, x + 1));
      else if (e.key === 'ArrowLeft') setK((x) => Math.max(0, x - 1));
      else if (e.key === 'Home') setK(0);
      else if (e.key === 'End') setK(last);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [last]);

  // Seats in table order, rotated so the hero sits at the bottom.
  const order = useMemo(() => {
    const bySeat = [...hand.players].sort((a, b) => a.seat - b.seat);
    const hi = Math.max(0, bySeat.findIndex((p) => p.name === hand.hero));
    return [...bySeat.slice(hi), ...bySeat.slice(0, hi)];
  }, [hand]);
  const showdown = new Set(hand.showdown);
  const step = steps[k];
  const decision = step.kind === 'act' ? grade?.decisions.find((d) => d.index === step.i) : undefined;
  const bbs = (x: number) => `${+(x / hand.bb).toFixed(1)}`;
  const totalPot = s.pot + [...s.seats.values()].reduce((a, x) => a + x.bet, 0);

  const main = (
    <div className="replay-main">
      <div className="ring replay-ring">
        <div className="ring-felt" />
        {order.map((p, i) => {
          const st = s.seats.get(p.name)!;
          const xy = seatXY(order.length, i);
          const isHero = p.name === hand.hero;
          const reveal = isHero || (s.end && showdown.has(p.name));
          const cards = reveal ? cardsOf(p.cards) : [];
          return (
            <div key={p.name}>
              <div className={`rseat ${st.folded ? 'folded' : 'in'} ${s.actor === p.name ? 'turn' : ''}`} style={{ left: `${xy.left}%`, top: `${xy.top}%` }}>
                {p.pos === 'BTN' && <span className="dealer-btn">D</span>}
                <div className="rcards">
                  {cards.length ? (
                    <HCards cards={cards} size="xs" />
                  ) : st.folded ? null : (
                    <div className="hand">
                      <PlayingCard faceDown card={toPlaying(0)} size="xs" />
                      <PlayingCard faceDown card={toPlaying(1)} size="xs" />
                    </div>
                  )}
                </div>
                <div className="nameplate">
                  <span className="nm">{isHero ? 'You' : p.name}</span>
                  <span className="pos">{p.pos}</span>
                </div>
                <div className="rsub small">
                  {bbs(Math.max(0, st.stack))} bb{st.last && <span className={`rlast ${st.last.startsWith('+') ? 'good' : ''}`}> · {st.last}</span>}
                </div>
              </div>
              {st.bet > 0 && (
                <div className="rbet rbet-abs" style={{ left: `${xy.bx}%`, top: `${xy.by}%` }}>
                  {bbs(st.bet)}
                </div>
              )}
            </div>
          );
        })}
        <div className="ring-center">
          <HCards cards={cardsOf(hand.board.slice(0, s.boardCount))} slots={5} size="sm" />
          <div className="ppot">
            Pot <strong>{bbs(totalPot)} bb</strong>
          </div>
        </div>
      </div>

      <div className="replay-caption">
        <span className="muted small">
          {k + 1}/{steps.length}
        </span>
        <span className="replay-text">
          <SuitText text={s.caption} />
        </span>
        {decision && <span className={`vbadge ${decision.verdict}`}>{VERDICT_LABEL[decision.verdict]}</span>}
      </div>
      <div className="replay-controls">
        <button className="btn small" onClick={() => setK(0)} disabled={k === 0} aria-label="First">
          ⏮
        </button>
        <button className="btn small" onClick={() => setK(Math.max(0, k - 1))} disabled={k === 0} aria-label="Previous">
          ◀
        </button>
        {play === 'manual' ? (
          <button className="btn small primary" onClick={() => setK(Math.min(last, k + 1))} disabled={k === last} aria-label="Next">
            ▶
          </button>
        ) : (
          <button
            className="btn small primary"
            onClick={() => {
              if (!playing && k === last) setK(0);
              setPlaying((p) => !p);
            }}
            aria-label={playing ? 'Pause' : 'Play'}
          >
            {playing ? '⏸' : '▶'}
          </button>
        )}
        <button className="btn small" onClick={() => setK(last)} disabled={k === last} aria-label="Last">
          ⏭
        </button>
        <span className="grow" />
        <Seg
          label="Autoplay"
          value={play}
          onChange={setPlay}
          options={[
            { value: 'manual', label: 'Manual' },
            { value: 'slow', label: 'Slow' },
            { value: 'fast', label: 'Fast' },
          ]}
        />
      </div>

      <div className="tiles" role="group" aria-label="Timeline">
        {steps.map((st, j) => {
          if (st.kind === 'start') return null;
          if (st.kind === 'street')
            return (
              <button key={j} className={`tile divider ${j === k ? 'on' : ''}`} onClick={() => setK(j)} title={st.street}>
                {STREET_LETTER[st.street]}
              </button>
            );
          const a = st.kind === 'act' ? hand.actions[st.i] : null;
          const d = st.kind === 'act' ? grade?.decisions.find((x) => x.index === st.i) : undefined;
          const label = st.kind === 'end' ? 'Result' : `${a!.player === hand.hero ? 'You' : a!.player} ${VERB[a!.type]}`;
          return (
            <button
              key={j}
              className={`tile ${j === k ? 'on' : j < k ? 'past' : ''} ${a?.player === hand.hero ? 'me' : ''} ${d && d.verdict !== 'fine' ? d.verdict : ''} ${st.kind === 'end' ? 'end' : ''}`}
              onClick={() => setK(j)}
              title={label}
              aria-label={label}
            />
          );
        })}
      </div>
    </div>
  );

  const mine = (grade?.decisions ?? []).map((dd) => ({ dd, j: steps.findIndex((x) => x.kind === 'act' && x.i === dd.index) }));
  const analysis = (
    <div className="replay-analysis">
      {decision ? (
        <section className={`replay-now ${decision.verdict}`}>
          <div className="row between">
            <strong>This decision</strong>
            <span className={`vbadge ${decision.verdict}`}>{VERDICT_LABEL[decision.verdict]}</span>
          </div>
          {decision.note && <p className="replay-why"><SuitText text={decision.note} /></p>}
          <ul className="replay-facts">
            {decision.facts.map((f, n) => (
              <li key={n}>
                <SuitText text={f} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {mine.length > 0 && (
        <section>
          <strong className="small muted">Your decisions</strong>
          <ol className="my-decisions">
            {mine.map(({ dd, j }) => {
              const a = hand.actions[dd.index];
              const amt = a.type === 'raise' ? ` ${bbs(a.to!)} bb` : a.amount ? ` ${bbs(a.amount)} bb` : '';
              return (
                <li key={dd.index} className={j === k ? 'on' : ''}>
                  <button onClick={() => setK(j)}>
                    <span className={`vdot ${dd.verdict}`} />
                    <span className="md-what">
                      {STREET_LETTER[dd.street]} · {SHORT_ACT[a.type]}{amt}
                    </span>
                    <span className="md-why">{dd.note ? <SuitText text={dd.note} /> : <span className="muted">{VERDICT_LABEL[dd.verdict]}</span>}</span>
                  </button>
                </li>
              );
            })}
          </ol>
        </section>
      )}
    </div>
  );

  return side ? (
    <div className="replay-split">
      {main}
      {side(analysis)}
    </div>
  ) : (
    <div className="replayer">
      {main}
      {analysis}
    </div>
  );
}
