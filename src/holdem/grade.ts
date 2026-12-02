/**
 * A first-pass score and summary for every hand the player uploaded.
 *
 * Preflop decisions are checked against the app's charts (opening, facing a raise, facing a 3-bet).
 * Postflop decisions are checked only where a hand history settles the question: folding a very
 * strong hand, calling with nothing, folding a draw that had the price, checking back the nuts-ish
 * on the river. Everything else is "fine": not a clear mistake from what the history shows.
 */
import { handGroup, analyzeDraw } from './analysis';
import { describeScore, evaluate } from './evaluate';
import { cardText, parseCard, type HCard } from './cards';
import { heroOf, netBB, type Hand, type HandAction, type Street } from './history';
import { actOf, PERCENTILE, RFI, VS3BET, vsOpenChart, type ChartAct, type Pos } from './preflop';
import { classOf } from './ranges';

export type Verdict = 'correct' | 'fine' | 'questionable' | 'mistake';
export const VERDICT_RANK: Record<Verdict, number> = { correct: 0, fine: 1, questionable: 2, mistake: 3 };
export const VERDICT_LABEL: Record<Verdict, string> = { correct: 'Correct', fine: 'Fine', questionable: 'Questionable', mistake: 'Mistake' };

export interface DecisionGrade {
  /** Index into hand.actions. */
  index: number;
  street: Street;
  verdict: Verdict;
  note: string;
  /** The numbers behind the verdict: hand strength, price, draws, stack depth, chart. */
  facts: string[];
}

export interface HandGrade {
  verdict: Verdict;
  /** Nothing happened worth studying: a preflop fold, or a walk. */
  boring: boolean;
  /** "Boring · Correct", "Mistake", … */
  label: string;
  summary: string;
  decisions: DecisionGrade[];
}

/** Chart position for a seat name at any table size (charts are for 6-max). */
function chartPos(pos: string): Pos {
  if (pos === 'UTG+1' || pos === 'UTG+2' || pos === 'LJ') return 'UTG';
  return pos as Pos;
}

const bbOf = (h: Hand, x: number) => +(x / h.bb).toFixed(1);
const fmt = (h: Hand, x: number) => `${bbOf(h, x)} bb`;

function heroCards(h: Hand): [HCard, HCard] | null {
  try {
    if (!h.heroCards || h.heroCards.length !== 2) return null;
    const [a, b] = h.heroCards.map(parseCard);
    return a >= b ? [a, b] : [b, a]; // high card first
  } catch {
    return null;
  }
}

const did = (a: HandAction): ChartAct => (a.type === 'raise' || a.type === 'bet' ? 'raise' : a.type === 'call' ? 'call' : 'fold');
const WORD: Record<ChartAct, string> = { raise: 'raise', call: 'call', fold: 'fold' };

/** Compare a preflop action with a chart's answer. */
function versusChart(chart: ChartAct, mine: ChartAct, what: string, label: string): { verdict: Verdict; note: string } {
  if (chart === mine) return { verdict: 'correct', note: `${label}: ${WORD[chart]} is the chart play ${what}.` };
  if (chart === 'raise' && mine === 'call') return { verdict: 'fine', note: `${label}: the chart raises ${what}; calling is playable but wins less.` };
  if (chart === 'call' && mine === 'raise') return { verdict: 'questionable', note: `${label}: the chart calls ${what}; raising turns a playable hand into a bluff.` };
  if (mine === 'fold') return { verdict: chart === 'raise' ? 'mistake' : 'questionable', note: `${label}: the chart ${WORD[chart]}s ${what}; folding gives up a profitable hand.` };
  return { verdict: 'mistake', note: `${label}: the chart folds ${what}; this hand loses money played from here.` };
}

function gradePreflop(h: Hand, hero: string, cards: [HCard, HCard] | null, stackBB: number, out: DecisionGrade[]): void {
  const me = heroOf(h)!;
  const label = cards ? classOf(cards[0], cards[1]).label : '';
  const pct = PERCENTILE.get(label) ?? 1;
  const short = stackBB < 25;
  const full = h.players.length > 6;
  const pre = h.actions.map((a, i) => [a, i] as const).filter(([a]) => a.street === 'preflop' && a.type !== 'blind' && a.type !== 'ante');
  let raises = 0;
  let limps = 0;
  let opener: string | null = null;
  let heroOpened = false;
  let heroActs = 0;

  for (const [a, i] of pre) {
    if (a.player !== hero) {
      if (a.type === 'raise' || a.type === 'bet') {
        raises++;
        opener ??= a.player;
      } else if (a.type === 'call' && raises === 0) limps++;
      continue;
    }
    heroActs++;
    const mine = did(a);
    let g: { verdict: Verdict; note: string } = { verdict: 'fine', note: '' };
    if (!cards) g = { verdict: 'fine', note: 'Your cards are not in the history.' };
    else if (a.type === 'check') g = { verdict: 'correct', note: 'Free flop from the big blind.' };
    else if (heroActs === 1 && raises === 0 && limps === 0 && me.pos !== 'BB') {
      // Folded to you: opening chart.
      const pos = chartPos(me.pos);
      if (pos === 'BB') g = { verdict: 'fine', note: '' };
      else if (full && pos === 'UTG') {
        // Full table: the 6-max UTG chart is too loose for the earliest seats; judge by hand strength.
        if (mine === 'fold') g = pct > 0.1 ? { verdict: 'correct', note: `${label} is too weak to open this early at a full table.` } : { verdict: 'questionable', note: `${label} is strong enough to open even early at a full table.` };
        else g = pct <= 0.12 ? { verdict: 'correct', note: `${label} is a fine open from early position.` } : pct <= 0.2 ? { verdict: 'fine', note: `${label} is a loose open this early at a full table.` } : { verdict: 'mistake', note: `${label} is too weak to open this early at a full table.` };
        if (mine === 'call') g = { verdict: 'questionable', note: `Limping ${label}: raise or fold when everyone has folded to you.` };
      } else {
        const chart = actOf(RFI[pos as Exclude<Pos, 'BB'>], label);
        g = mine === 'call' ? { verdict: 'questionable', note: `Limping ${label}: raise or fold when everyone has folded to you.` } : versusChart(chart === 'raise' ? 'raise' : 'fold', mine, `from ${me.pos}`, label);
      }
    } else if (heroActs === 1 && raises === 0 && limps > 0 && me.pos !== 'BB') {
      // Limpers in front: judge by whether the hand is good enough to open from this seat.
      const pos = chartPos(me.pos);
      const playable = full && pos === 'UTG' ? pct <= 0.12 : pos !== 'BB' && actOf(RFI[pos as Exclude<Pos, 'BB'>], label) === 'raise';
      if (mine === 'fold') g = playable ? { verdict: 'fine', note: `${label} after a limp: raising to punish the limper is usually better than folding.` } : { verdict: 'correct', note: `${label} is too weak to play, even after a limp.` };
      else if (mine === 'raise') g = playable ? { verdict: 'correct', note: `Raising ${label} over the limp: good, you take the initiative.` } : { verdict: 'questionable', note: `${label} is weak to raise over a limp from ${me.pos}.` };
      else g = playable ? { verdict: 'fine', note: `Limping behind with ${label}: a raise usually wins more.` } : pos === 'SB' || pos === 'BTN' ? { verdict: 'fine', note: `Limping behind with ${label} is loose, but the price is cheap ${me.pos === 'SB' ? 'from the small blind' : 'on the button'}.` } : { verdict: 'questionable', note: `${label} is weak to limp behind with from ${me.pos}.` };
    } else if (heroActs === 1 && raises === 1 && opener) {
      const op = h.players.find((p) => p.name === opener)!;
      const chart = actOf(vsOpenChart(chartPos(op.pos), chartPos(me.pos)), label);
      g = versusChart(chart, mine, `against a ${op.pos} raise`, label);
    } else if (heroOpened && raises === 2) {
      const chart = actOf(VS3BET.standard, label);
      g = versusChart(chart, mine, 'against a 3-bet', label);
    } else {
      // Big multi-raise pots: flag only the extremes.
      if (mine === 'fold' && pct <= 0.01) g = { verdict: 'mistake', note: `Folding ${label} preflop is almost never right.` };
      else if (mine !== 'fold' && raises >= 2 && pct > 0.3) g = { verdict: 'questionable', note: `${label} is weak to put more chips in against this many raises.` };
      else if (mine === 'fold' && raises >= 1 && pct > 0.3) g = { verdict: 'correct', note: `${label} is too weak to continue against a raise.` };
      else g = { verdict: 'fine', note: '' };
    }
    if (short && g.verdict === 'mistake') g = { verdict: 'questionable', note: `${g.note} (With ${Math.round(stackBB)} bb, short-stack play differs from these deep-stack charts.)` };
    out.push({ index: i, street: 'preflop', ...g, facts: preflopFacts(h, a, label, pct, stackBB, raises, opener, limps) });
    if (a.type === 'raise' || a.type === 'bet') {
      raises++;
      if (heroActs === 1 && raises === 1) heroOpened = true;
    }
  }
}

function gradePostflop(h: Hand, hero: string, cards: [HCard, HCard] | null, out: DecisionGrade[]): void {
  if (!cards) return;
  const boardCards = h.board.map(parseCard);
  const boardAt: Record<Street, number> = { preflop: 0, flop: 3, turn: 4, river: 5 };
  h.actions.forEach((a, i) => {
    if (a.player !== hero || a.street === 'preflop') return;
    const board = boardCards.slice(0, boardAt[a.street]);
    if (board.length < 3) return;
    const group = handGroup(cards[0], cards[1], board);
    const need = a.toCall > 0 ? a.toCall / (a.pot + a.toCall) : 0;
    const betFrac = a.toCall > 0 ? a.toCall / Math.max(1e-9, a.pot - a.toCall) : 0;
    const draw = a.street !== 'river' ? analyzeDraw(cards, board) : null;
    const eq1 = draw ? draw.outs.length / (52 - 2 - board.length) : 0;
    let g: { verdict: Verdict; note: string } = { verdict: 'fine', note: '' };
    const groupWord = { monster: 'a very strong hand', top: 'top pair or better', weak: 'a weak pair', draw: draw?.label.toLowerCase() ?? 'a draw', air: 'nothing' }[group];
    if (a.type === 'fold') {
      if (group === 'monster') g = { verdict: 'mistake', note: `You folded ${groupWord} to a ${fmt(h, a.toCall)} bet.` };
      else if (group === 'top' && betFrac <= 0.75) g = { verdict: 'questionable', note: `You folded top pair to a ${Math.round(betFrac * 100)}% pot bet; that is usually a call.` };
      else if (group === 'draw' && eq1 >= need) g = { verdict: 'questionable', note: `You folded ${groupWord} (${draw!.outs.length} outs, ${Math.round(eq1 * 100)}% to hit next card) when you needed only ${Math.round(need * 100)}%.` };
      else if (group === 'air') g = { verdict: 'correct', note: 'Folding nothing to a bet.' };
    } else if (a.type === 'call') {
      if (a.street === 'river' && group === 'air') g = { verdict: 'mistake', note: `You called ${fmt(h, a.toCall)} on the river with no pair: you can only beat a bluff.` };
      else if (group === 'air') g = { verdict: 'questionable', note: `You called ${fmt(h, a.toCall)} with no pair and no real draw.` };
      else if (group === 'draw' && eq1 < need * 0.6 && betFrac > 0.5) g = { verdict: 'questionable', note: `Calling ${fmt(h, a.toCall)} with ${groupWord}: ${Math.round(eq1 * 100)}% to hit next card against ${Math.round(need * 100)}% needed. Only implied odds make this work.` };
      else if (group === 'monster' || group === 'top') g = { verdict: 'fine', note: '' };
    } else if (a.type === 'check' && a.street === 'river' && group === 'monster') {
      const last = !h.actions.slice(i + 1).some((b) => b.street === 'river' && b.player !== hero && (b.type === 'bet' || b.type === 'raise'));
      if (last) g = { verdict: 'questionable', note: 'You checked a very strong hand on the river and missed value: bet so worse hands can pay you.' };
    } else if ((a.type === 'bet' || a.type === 'raise') && group === 'monster') g = { verdict: 'correct', note: 'Betting a very strong hand for value.' };
    else if (a.type === 'raise' && group === 'air' && a.street !== 'flop')
      g = { verdict: 'questionable', note: `You raised${a.allIn ? ' all-in' : ''} on the ${a.street} with no pair and no draw: a pure bluff that only works if they fold a lot.` };
    out.push({ index: i, street: a.street, ...g, facts: postflopFacts(h, a, cards, board, draw, need) });
  });
}

const POS_WORD: Record<string, string> = { BTN: 'on the button', SB: 'in the small blind', BB: 'in the big blind', CO: 'in the cutoff', HJ: 'in the hijack', LJ: 'in the lojack', UTG: 'under the gun', 'UTG+1': 'in UTG+1', 'UTG+2': 'in UTG+2' };

function summarize(h: Hand, hero: string, cards: [HCard, HCard] | null, decisions: DecisionGrade[]): string {
  const me = heroOf(h)!;
  const hand = cards ? `${cardText(cards[0])}${cardText(cards[1])}` : 'your hand';
  const where = POS_WORD[me.pos] ?? `from ${me.pos}`;
  const mine = h.actions.filter((a) => a.player === hero && a.type !== 'blind' && a.type !== 'ante');
  const nb = netBB(h);
  const result = nb > 0 ? `Won ${nb.toFixed(1)} bb.` : nb < 0 ? `Lost ${(-nb).toFixed(1)} bb.` : 'Broke even.';
  if (!mine.length) return `Everyone folded to you ${where} with ${hand}. ${result}`;
  const parts: string[] = [];
  let st: Street | null = null;
  for (const a of mine) {
    const verb = a.type === 'raise' ? (a.street === 'preflop' ? 'raised to' : 'raised to') : a.type === 'bet' ? 'bet' : a.type === 'call' ? 'called' : a.type === 'check' ? 'checked' : 'folded';
    const amt = a.type === 'raise' ? ` ${fmt(h, a.to!)}` : a.type === 'bet' || a.type === 'call' ? ` ${fmt(h, a.amount)}` : '';
    const phrase = `${verb}${amt}${a.allIn ? ' all-in' : ''}`;
    if (a.street !== st) {
      parts.push(`${a.street === 'preflop' ? 'preflop you' : `on the ${a.street} you`} ${phrase}`);
      st = a.street;
    } else parts[parts.length - 1] += ` and ${phrase}`;
  }
  let s = `${hand} ${where}: ${parts.join('; ')}.`;
  s = s[0].toUpperCase() + s.slice(1);
  const showdown = h.showdown.includes(hero) && h.showdown.length >= 2;
  const folded = mine.some((a) => a.type === 'fold');
  const end = folded ? '' : showdown ? ' Went to showdown.' : ' Everyone else folded.';
  const worst = [...decisions].sort((a, b) => VERDICT_RANK[b.verdict] - VERDICT_RANK[a.verdict])[0];
  const key = worst && worst.verdict !== 'correct' && worst.verdict !== 'fine' && worst.note ? ` ${worst.note}` : '';
  return `${s}${end} ${result}${key}`;
}

export function gradeHand(h: Hand): HandGrade | null {
  const me = heroOf(h);
  if (!me || !h.hero) return null;
  const cards = heroCards(h);
  const decisions: DecisionGrade[] = [];
  gradePreflop(h, h.hero, cards, me.stack / h.bb, decisions);
  gradePostflop(h, h.hero, cards, decisions);
  const verdict: Verdict = decisions.reduce<Verdict>((w, d) => (VERDICT_RANK[d.verdict] > VERDICT_RANK[w] ? d.verdict : w), decisions.length ? 'correct' : 'fine');
  const mine = h.actions.filter((a) => a.player === h.hero && a.type !== 'blind' && a.type !== 'ante');
  const sawFlop = h.actions.some((a) => a.player === h.hero && a.street !== 'preflop');
  const onlyFold = mine.length === 1 && mine[0].type === 'fold';
  const walk = mine.length === 0 || (mine.length === 1 && mine[0].type === 'check' && !sawFlop && !h.actions.some((a) => a.street !== 'preflop'));
  const boring = !sawFlop && (onlyFold || walk) && verdict !== 'mistake' && verdict !== 'questionable';
  const label = boring ? `Boring · ${VERDICT_LABEL[verdict]}` : VERDICT_LABEL[verdict];
  return { verdict, boring, label, summary: summarize(h, h.hero, cards, decisions), decisions };
}

// ---- the numbers behind each decision -----------------------------------------------------------

const CHART_WORD: Record<ChartAct, string> = { raise: 'raise', call: 'call', fold: 'fold' };

function preflopFacts(h: Hand, a: HandAction, label: string, pct: number, stackBB: number, raisesBefore: number, opener: string | null, limps: number): string[] {
  const out: string[] = [];
  if (label) out.push(`${label}: top ${Math.max(1, Math.round(pct * 100))}% of starting hands.`);
  const me = heroOf(h)!;
  if (raisesBefore === 0 && limps > 0) out.push(`${limps} limper${limps > 1 ? 's' : ''} in front of you in ${me.pos}.`);
  else if (raisesBefore === 0) out.push(`Folded to you ${me.pos === 'BB' ? 'in the big blind' : `in ${me.pos}`}.`);
  else if (raisesBefore >= 1) {
    const op = h.players.find((p) => p.name === opener);
    out.push(`Facing ${raisesBefore === 1 ? `a raise from ${op?.pos ?? '?'}` : `${raisesBefore} raises`}: ${fmt(h, a.toCall)} to call into ${fmt(h, a.pot)}.`);
  }
  if (label && raisesBefore <= 1 && me.pos !== 'BB') {
    const pos = chartPos(me.pos);
    if (raisesBefore === 0 && pos !== 'BB') out.push(`Chart for opening this hand here: ${CHART_WORD[actOf(RFI[pos as Exclude<Pos, 'BB'>], label) === 'raise' ? 'raise' : 'fold']}.`);
    else if (raisesBefore === 1 && opener) {
      const op = h.players.find((p) => p.name === opener);
      if (op) out.push(`Chart vs that raise: ${CHART_WORD[actOf(vsOpenChart(chartPos(op.pos), pos), label)]}.`);
    }
  }
  out.push(`Your stack: ${Math.round(stackBB)} bb${stackBB < 25 ? ' (short)' : ''}.`);
  return out;
}

function postflopFacts(h: Hand, a: HandAction, cards: [HCard, HCard], board: HCard[], draw: ReturnType<typeof analyzeDraw> | null, need: number): string[] {
  const out: string[] = [];
  const made = describeScore(evaluate([...cards, ...board])).toLowerCase();
  const group = handGroup(cards[0], cards[1], board);
  const high = cardText(cards[0]);
  if (group === 'air' || group === 'draw') {
    // A pair (or more) that is all on the board belongs to everyone.
    const onBoard = board.length >= 5 ? describeScore(evaluate(board)).toLowerCase() : null;
    const boardPaired = new Set(board.map((c) => c >> 2)).size < board.length;
    out.push(boardPaired ? `You have nothing of your own: the ${onBoard && !onBoard.startsWith('high') ? onBoard : 'pair'} is on the board. Best card ${high}.` : `You have ${high}-high: no pair.`);
  } else {
    const tag = { monster: 'very strong', top: 'top pair or better', weak: 'a weak pair' }[group];
    out.push(`You have ${made} (${tag}).`);
  }
  if (draw && draw.outs.length) {
    const left = 52 - 2 - board.length;
    const next = draw.outs.length / left;
    const byRiver = board.length === 3 ? 1 - ((left - draw.outs.length) / left) * ((left - 1 - draw.outs.length) / (left - 1)) : next;
    out.push(`${draw.label}: ${draw.outs.length} outs, ${Math.round(next * 100)}% next card${board.length === 3 ? `, ${Math.round(byRiver * 100)}% by the river` : ''}.`);
  }
  if (a.type === 'bet') out.push(`You bet ${fmt(h, a.amount)} into ${fmt(h, a.pot)} (${Math.round((a.amount / a.pot) * 100)}% of the pot).`);
  else if (a.type === 'raise') {
    const theirs = a.to! - a.amount + a.toCall; // their bet on this street
    out.push(`Facing a ${fmt(h, theirs)} bet, you raised to ${fmt(h, a.to!)}${a.allIn ? ' (all-in)' : ''}: they had to call ${fmt(h, a.to! - theirs)} to win ${fmt(h, a.pot + a.amount)}.`);
  } else if (a.toCall > 0) out.push(`Price: ${fmt(h, a.toCall)} to win ${fmt(h, a.pot)}, so you need ${Math.round(need * 100)}% equity.`);
  else out.push(`Pot: ${fmt(h, a.pot)}.`);
  const me = h.players.find((p) => p.name === a.player);
  if (me) {
    const spent = h.actions.slice(0, h.actions.indexOf(a)).filter((x) => x.player === a.player).reduce((s, x) => s + x.amount, 0);
    const behind = Math.max(0, me.stack - spent);
    if (a.pot > 0) out.push(`Stack behind: ${fmt(h, behind)} (${(behind / a.pot).toFixed(1)}× the pot).`);
  }
  return out;
}
