/**
 * Poker Coach conversations: the text the coach sees (the player's stats and the hand under
 * review), streaming replies from the `poker-coach` Edge Function, and per-hand chat history kept
 * in this browser.
 */
import { accessToken, anonKey, functionUrl } from '../state/cloud';
import { load, save } from '../state/storage';
import { STREETS, heroOf, netBB, type Hand, type HandAction, type HeroStats, type Verdict } from './history';

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

const pctOrNum = (v: Verdict) => (v.value === null ? 'n/a' : !Number.isFinite(v.value) ? 'infinite' : v.pct ? `${Math.round(v.value * 100)}%` : v.value.toFixed(1));
const range = (v: Verdict) => (v.pct ? `${Math.round(v.lo * 100)}-${Math.round(v.hi * 100)}%` : `${v.lo}-${v.hi}`);

/** The player's overall numbers, as plain text for the coach. */
export function statsContext(s: HeroStats, vs: Verdict[]): string {
  const lines = [`OVERALL STATS (${s.hands} hands, ${s.netBB >= 0 ? '+' : ''}${s.netBB.toFixed(1)} bb, ${s.bb100.toFixed(1)} bb/100)`];
  for (const v of vs) {
    const status = v.status === 'few' ? `too few hands to judge (${v.sample})` : v.status === 'good' ? 'within range' : `${v.status === 'high' ? 'above' : 'below'} range`;
    lines.push(`- ${v.label}: ${pctOrNum(v)} (typical ${range(v)}; ${status})`);
  }
  return lines.join('\n');
}

const VERB: Record<HandAction['type'], string> = { blind: 'posts', ante: 'antes', fold: 'folds', check: 'checks', call: 'calls', bet: 'bets', raise: 'raises to' };

/** One hand, street by street, in big blinds, as plain text for the coach. */
export function handContext(h: Hand): string {
  const bb = (x: number) => `${+(x / h.bb).toFixed(1)} bb`;
  const me = heroOf(h);
  const name = (p: string) => (p === h.hero ? 'HERO' : p);
  const pos = new Map(h.players.map((p) => [p.name, p.pos]));
  const lines = [
    `HAND UNDER REVIEW (${h.site}, ${h.tournament ? 'tournament' : 'cash game'}, blinds ${h.sb}/${h.bb}, ${h.players.length} players)`,
    `Hero: ${me?.pos ?? '?'} with ${h.heroCards?.join(' ') ?? 'unknown cards'}`,
    'Players: ' + h.players.map((p) => `${p.pos} ${name(p.name)} ${bb(p.stack)}${p.cards && p.name !== h.hero ? ` [${p.cards.join(' ')}]` : ''}`).join('; '),
  ];
  const boardAt: Record<string, string[]> = { flop: h.board.slice(0, 3), turn: h.board.slice(0, 4), river: h.board.slice(0, 5) };
  for (const st of STREETS) {
    const acts = h.actions.filter((a) => a.street === st && a.type !== 'ante');
    if (!acts.length) continue;
    const head = st === 'preflop' ? 'Preflop' : `${st[0].toUpperCase()}${st.slice(1)} [${boardAt[st].join(' ')}]`;
    const body = acts
      .map((a) => `${pos.get(a.player)} ${name(a.player)} ${VERB[a.type]}${a.type === 'raise' ? ` ${bb(a.to!)}` : a.amount ? ` ${bb(a.amount)}` : ''}${a.allIn ? ' (all-in)' : ''}`)
      .join('; ');
    lines.push(`${head} (pot ${bb(acts[0].pot)}): ${body}`);
  }
  if (h.showdown.length) lines.push(`Showdown: ${h.showdown.map((p) => `${name(p)} ${h.players.find((x) => x.name === p)?.cards?.join(' ') ?? 'mucked'}`).join('; ')}`);
  lines.push(`Result for hero: ${netBB(h) >= 0 ? '+' : ''}${netBB(h).toFixed(1)} bb`);
  return lines.join('\n');
}

// ---- history ------------------------------------------------------------------------------------

const key = (topic: string) => `coach.chat.${topic}`;
export const loadChat = (topic: string): ChatMessage[] => load<ChatMessage[]>(key(topic), []);
export const saveChat = (topic: string, m: ChatMessage[]): void => save(key(topic), m.slice(-60));

// ---- streaming ----------------------------------------------------------------------------------

export class CoachError extends Error {}

/** Sends the conversation and calls `onText` with the reply so far as it streams in. */
export async function askCoach(context: string, messages: ChatMessage[], onText: (sofar: string) => void, signal?: AbortSignal): Promise<string> {
  const token = await accessToken();
  if (!token) throw new CoachError('Sign in to talk with the coach.');
  const res = await fetch(functionUrl('poker-coach'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, apikey: anonKey() },
    body: JSON.stringify({ context, messages }),
    signal,
  });
  if (!res.ok || !res.body) {
    const msg = await res
      .json()
      .then((j: { error?: string }) => j.error)
      .catch(() => null);
    throw new CoachError(msg ?? (res.status === 404 ? 'The coach is not set up yet.' : 'The coach is unavailable right now.'));
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  let text = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line) continue;
      const ev = JSON.parse(line) as { t: 'delta'; text: string } | { t: 'done' } | { t: 'error'; message: string };
      if (ev.t === 'delta') {
        text += ev.text;
        onText(text);
      } else if (ev.t === 'error') throw new CoachError(ev.message);
    }
  }
  return text;
}
