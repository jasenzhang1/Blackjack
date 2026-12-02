/**
 * Hand-history import: parses the text files poker sites let players download (PokerStars, GGPoker,
 * and the ACR / WPN format that copies PokerStars) into a compact hand record, then computes the
 * hero's stats and the preflop spots that can be checked against the opening charts.
 */
import { parseCard, type HCard } from './cards';
import { actOf, RFI, type Pos } from './preflop';
import { classOf } from './ranges';

export type Street = 'preflop' | 'flop' | 'turn' | 'river';
export const STREETS: readonly Street[] = ['preflop', 'flop', 'turn', 'river'];

export type ActType = 'blind' | 'ante' | 'fold' | 'check' | 'call' | 'bet' | 'raise';

export interface HandAction {
  street: Street;
  player: string;
  type: ActType;
  /** Chips put in by this action (for a raise: the extra chips, not the raise-to total). */
  amount: number;
  /** Raise-to total on this street (raises only). */
  to?: number;
  allIn?: boolean;
  /** Pot before the action. */
  pot: number;
  /** Chips the player had to put in to call, before acting. */
  toCall: number;
}

export interface HandPlayer {
  seat: number;
  name: string;
  stack: number;
  pos: string;
  /** Cards shown (or dealt, for the hero). */
  cards?: string[];
}

export interface Hand {
  /** Site-prefixed hand number (unique across uploads). */
  id: string;
  site: string;
  date: number | null;
  sb: number;
  bb: number;
  tournament: boolean;
  table: string;
  maxSeats: number;
  players: HandPlayer[];
  hero: string | null;
  heroCards: string[] | null;
  board: string[];
  actions: HandAction[];
  /** Net result per player, in chips (after rake). */
  net: Record<string, number>;
  /** Players who showed cards at showdown. */
  showdown: string[];
  /** Uncalled bets given back, per player. */
  returned?: Record<string, number>;
}

export interface ParseResult {
  hands: Hand[];
  /** Hands that were not Hold'em or could not be read. */
  skipped: number;
  /** Text that held no recognisable hands at all. */
  unknownFormat: boolean;
}

const NUM = String.raw`[$€£]?[\d,]*\.?\d+`;
const num = (s: string): number => Number(s.replace(/[$€£,\s]/g, ''));

function cardList(s: string): string[] {
  return s
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((c) => (c.startsWith('10') ? 'T' + c.slice(2) : c))
    .map((c) => c[0].toUpperCase() + c[1].toLowerCase());
}

/** Cards from every [ ... ] group on a line, in order. */
const bracketCards = (line: string): string[] => [...line.matchAll(/\[([^\]]*)\]/g)].flatMap((m) => cardList(m[1]));

/** Position names for `n` dealt players, starting with the small blind and ending with the button. */
export function positionNames(n: number): string[] {
  if (n <= 1) return ['BTN'];
  if (n === 2) return ['BTN', 'BB']; // heads-up: the button posts the small blind
  const middle = n - 3;
  const names = ['UTG', 'UTG+1', 'UTG+2', 'LJ', 'HJ', 'CO'].slice(6 - middle);
  if (middle >= 3) names[0] = 'UTG';
  return ['SB', 'BB', ...names, 'BTN'];
}

const HAND_START = /^(?:PokerStars|Poker|Game|GGPoker)\b.*Hand #/;

/** Splits a file into the text of each hand. */
function splitHands(text: string): string[] {
  const lines = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n').split('\n');
  const out: string[][] = [];
  let cur: string[] | null = null;
  for (const raw of lines) {
    const line = raw.trimEnd();
    if (HAND_START.test(line.replace(/^﻿/, ''))) {
      cur = [line];
      out.push(cur);
    } else if (cur) cur.push(line);
  }
  return out.map((l) => l.join('\n'));
}

function siteOf(first: string): string {
  if (/^PokerStars/.test(first)) return 'PokerStars';
  if (/^Poker Hand #/.test(first)) return 'GGPoker';
  if (/^Game Hand #/.test(first)) return 'ACR';
  return 'Other';
}

/** Parses one hand, or returns null when it is not Hold'em or cannot be read. */
export function parseHand(text: string): Hand | null {
  const lines = text.split('\n').map((l) => l.trim());
  const first = lines[0];
  if (!/hold.?em/i.test(first) || /omaha|stud|razz|draw/i.test(first)) return null;
  const idMatch = first.match(/Hand #([\w-]+)/);
  if (!idMatch) return null;
  const site = siteOf(first);
  const dm = text.match(/(\d{4})[/-](\d{2})[/-](\d{2})[ T](\d{1,2}):(\d{2}):(\d{2})/);
  const date = dm ? Date.UTC(+dm[1], +dm[2] - 1, +dm[3], +dm[4], +dm[5], +dm[6]) : null;
  const tournament = /Tournament/i.test(first);

  let table = '';
  let maxSeats = 9;
  let buttonSeat = 0;
  const seats: { seat: number; name: string; stack: number; out: boolean }[] = [];
  let hero: string | null = null;
  let heroCards: string[] | null = null;
  const shown = new Map<string, string[]>();
  const actions: HandAction[] = [];
  const net: Record<string, number> = {};
  const showdown: string[] = [];
  const returned: Record<string, number> = {};
  let board: string[] = [];
  let street: Street = 'preflop';
  let inSummary = false;
  let sb = 0;
  let bb = 0;

  // Money tracking.
  const total = new Map<string, number>(); // chips put in over the hand
  let streetIn = new Map<string, number>(); // chips put in on this street (blinds count, antes do not)
  let pot = 0;
  const add = (p: string, x: number) => total.set(p, (total.get(p) ?? 0) + x);
  const maxIn = () => Math.max(0, ...streetIn.values());

  for (const line of lines.slice(1)) {
    if (!line) continue;
    let m: RegExpMatchArray | null;
    if ((m = line.match(/^Table '([^']*)'\s+(\d+)-max.*?Seat #(\d+) is the button/))) {
      table = m[1];
      maxSeats = +m[2];
      buttonSeat = +m[3];
      continue;
    }
    if ((m = line.match(/^Table '([^']*)'.*?Seat #(\d+) is the button/))) {
      table = m[1];
      buttonSeat = +m[2];
      continue;
    }
    if (/^\*\*\* SUMMARY/.test(line)) {
      inSummary = true;
      continue;
    }
    if (inSummary) continue;
    if ((m = line.match(new RegExp(`^Seat (\\d+): (.+?) \\((${NUM}) in chips(?:[^)]*)\\)(.*)$`)))) {
      seats.push({ seat: +m[1], name: m[2], stack: num(m[3]), out: /sitting out/i.test(m[4]) });
      continue;
    }
    if ((m = line.match(/^\*\*\* (?:FIRST )?(FLOP|TURN|RIVER) \*\*\*/))) {
      street = m[1].toLowerCase() as Street;
      board = bracketCards(line);
      streetIn = new Map();
      continue;
    }
    if (/^\*\*\* (SECOND|THIRD) /.test(line)) {
      // Run-it-twice boards: keep the first run only.
      inSummary = true;
      continue;
    }
    if ((m = line.match(/^Dealt to (.+?) \[([^\]]+)\]/))) {
      hero = m[1];
      heroCards = cardList(m[2]);
      continue;
    }
    if ((m = line.match(new RegExp(`^Uncalled bet \\((${NUM})\\) returned to (.+)$`)))) {
      const x = num(m[1]);
      returned[m[2]] = (returned[m[2]] ?? 0) + x;
      add(m[2], -x);
      streetIn.set(m[2], (streetIn.get(m[2]) ?? 0) - x);
      pot -= x;
      continue;
    }
    if ((m = line.match(new RegExp(`^(.+?) collected (${NUM}) from`)))) {
      net[m[1]] = (net[m[1]] ?? 0) + num(m[2]);
      continue;
    }
    if ((m = line.match(/^(.+?): mucks hand/))) {
      if (!showdown.includes(m[1])) showdown.push(m[1]);
      continue;
    }
    if ((m = line.match(/^(.+?): shows \[([^\]]+)\]/))) {
      shown.set(m[1], cardList(m[2]));
      if (!showdown.includes(m[1])) showdown.push(m[1]);
      continue;
    }
    const am = line.match(/^(.+?): (posts|folds|checks|calls|bets|raises)\b(.*)$/);
    if (!am) continue;
    const [, player, verb, rest] = am;
    const allIn = /all-in/i.test(rest);
    const owed = maxIn() - (streetIn.get(player) ?? 0);
    const base = { street, player, pot, toCall: Math.max(0, owed), allIn: allIn || undefined };
    if (verb === 'posts') {
      const nums = [...rest.matchAll(new RegExp(NUM, 'g'))].map((x) => num(x[0]));
      const x = nums[nums.length - 1] ?? 0;
      if (/ante/i.test(rest)) {
        add(player, x);
        pot += x;
        actions.push({ ...base, type: 'ante', amount: x });
      } else {
        if (/small blind/i.test(rest) && !/big/i.test(rest)) sb ||= x;
        if (/big blind/i.test(rest) && !/small/i.test(rest)) bb ||= x;
        // "small & big blinds": the small part is dead money, the big blind counts as this street's bet.
        const live = /small (?:&|and) big/i.test(rest) && bb ? Math.min(x, bb) : x;
        add(player, x);
        pot += x;
        streetIn.set(player, (streetIn.get(player) ?? 0) + live);
        actions.push({ ...base, type: 'blind', amount: x });
      }
      continue;
    }
    if (verb === 'folds' || verb === 'checks') {
      actions.push({ ...base, type: verb === 'folds' ? 'fold' : 'check', amount: 0 });
      continue;
    }
    const nums = [...rest.matchAll(new RegExp(NUM, 'g'))].map((x) => num(x[0]));
    if (verb === 'raises') {
      const to = nums[1] ?? nums[0] ?? 0;
      const x = to - (streetIn.get(player) ?? 0);
      add(player, x);
      pot += x;
      streetIn.set(player, to);
      actions.push({ ...base, type: 'raise', amount: x, to });
    } else {
      const x = nums[0] ?? 0;
      add(player, x);
      pot += x;
      streetIn.set(player, (streetIn.get(player) ?? 0) + x);
      actions.push({ ...base, type: verb === 'calls' ? 'call' : 'bet', amount: x });
    }
  }

  if (!seats.length || !actions.length) return null;
  if (!bb) {
    const hm = first.match(new RegExp(`\\((${NUM})/(${NUM})`));
    if (hm) {
      sb = num(hm[1]);
      bb = num(hm[2]);
    }
  }
  if (!bb) return null;

  // Dealt players: seated, not sitting out (or seen acting).
  const acted = new Set(actions.map((a) => a.player));
  const dealt = seats.filter((s) => !s.out || acted.has(s.name)).sort((a, b) => a.seat - b.seat);
  // Order from the seat after the button, so the button comes last.
  const after = dealt.findIndex((s) => s.seat > buttonSeat);
  const order = after < 0 ? dealt : [...dealt.slice(after), ...dealt.slice(0, after)];
  const names = positionNames(order.length);
  if (order.length === 2) order.reverse(); // heads-up: [BTN, BB]
  const players: HandPlayer[] = order.map((s, i) => ({ seat: s.seat, name: s.name, stack: s.stack, pos: names[i], cards: s.name === hero && heroCards ? heroCards : shown.get(s.name) }));

  for (const p of players) net[p.name] = round2((net[p.name] ?? 0) - (total.get(p.name) ?? 0));

  return {
    id: `${site}:${idMatch[1]}`,
    site,
    date,
    sb,
    bb,
    tournament,
    table,
    maxSeats,
    players,
    hero,
    heroCards,
    board,
    actions,
    net,
    showdown,
    returned,
  };
}

const round2 = (x: number) => Math.round(x * 100) / 100;

// ---------------------------------------------------------------------------------------------
// Poker Now (JSON export)
// ---------------------------------------------------------------------------------------------

interface PNPlayer {
  id: string;
  seat: number;
  name: string;
  stack: number;
  hand?: string[];
}
interface PNEvent {
  at?: number;
  payload: { type: number; seat?: number; value?: number; turn?: number; run?: number | string; cards?: string[]; runNumber?: string };
}
interface PNHand {
  id: string;
  number?: string;
  gameType?: string;
  cents?: boolean;
  smallBlind: number;
  bigBlind: number;
  dealerSeat: number;
  startedAt?: number;
  players: PNPlayer[];
  events: PNEvent[];
}

// Event codes in Poker Now's export.
const PN = { check: 0, bigBlind: 2, smallBlind: 3, call: 7, betRaise: 8, board: 9, win: 10, fold: 11, show: 12, uncalled: 16 } as const;
const PN_STREET: Record<number, Street> = { 1: 'flop', 2: 'turn', 3: 'river' };

function parsePokerNowHand(raw: PNHand, heroId: string | null, tournament: boolean, table: string): Hand | null {
  if (raw.gameType && raw.gameType !== 'th') return null; // Hold'em only (Omaha is "omaha"/"plo")
  const unit = raw.cents ? 100 : 1;
  const money = (x: number | undefined) => (x ?? 0) / unit;
  const bySeat = new Map(raw.players.map((p) => [p.seat, p]));
  const heroP = raw.players.find((p) => p.id === heroId) ?? (raw.players.filter((p) => p.hand).length === 1 ? raw.players.find((p) => p.hand) : undefined);
  const hero = heroP?.name ?? null;

  const actions: HandAction[] = [];
  const net: Record<string, number> = {};
  const total = new Map<string, number>();
  const stackLeft = new Map(raw.players.map((p) => [p.name, money(p.stack)]));
  let streetIn = new Map<string, number>();
  let street: Street = 'preflop';
  let board: string[] = [];
  let pot = 0;
  const showdown: string[] = [];
  const returned: Record<string, number> = {};
  const add = (p: string, x: number) => {
    total.set(p, (total.get(p) ?? 0) + x);
    stackLeft.set(p, (stackLeft.get(p) ?? 0) - x);
    pot += x;
  };

  for (const ev of raw.events) {
    const e = ev.payload;
    const p = e.seat !== undefined ? bySeat.get(e.seat)?.name : undefined;
    if (e.type === PN.board) {
      if (Number(e.run ?? 1) !== 1) continue; // run-it-twice: keep the first board
      street = PN_STREET[e.turn ?? 1] ?? street;
      board = [...board, ...cardList((e.cards ?? []).join(' '))];
      streetIn = new Map();
      continue;
    }
    if (!p) continue;
    const inNow = streetIn.get(p) ?? 0;
    const toCall = Math.max(0, Math.max(0, ...streetIn.values()) - inNow);
    const base = { street, player: p, pot, toCall };
    switch (e.type) {
      case PN.smallBlind:
      case PN.bigBlind: {
        const x = money(e.value);
        add(p, x);
        streetIn.set(p, inNow + x);
        actions.push({ ...base, type: 'blind', amount: x });
        break;
      }
      case PN.fold:
        actions.push({ ...base, type: 'fold', amount: 0 });
        break;
      case PN.check:
        actions.push({ ...base, type: 'check', amount: 0 });
        break;
      case PN.call:
      case PN.betRaise: {
        // Both carry the player's total for the street.
        const to = money(e.value);
        const x = Math.max(0, to - inNow);
        const allIn = x > 0 && Math.abs((stackLeft.get(p) ?? 0) - x) < 1e-9;
        add(p, x);
        streetIn.set(p, to);
        const type: ActType = e.type === PN.call ? 'call' : Math.max(0, ...[...streetIn.entries()].filter(([n]) => n !== p).map(([, v]) => v)) > 0 ? 'raise' : 'bet';
        actions.push({ ...base, type, amount: x, ...(type === 'raise' ? { to } : {}), allIn: allIn || undefined });
        break;
      }
      case PN.uncalled: {
        const x = money(e.value);
        returned[p] = (returned[p] ?? 0) + x;
        total.set(p, (total.get(p) ?? 0) - x);
        stackLeft.set(p, (stackLeft.get(p) ?? 0) + x);
        streetIn.set(p, inNow - x);
        pot -= x;
        break;
      }
      case PN.show:
        if (!showdown.includes(p)) showdown.push(p);
        break;
      case PN.win:
        net[p] = (net[p] ?? 0) + money(e.value);
        break;
    }
  }
  if (!actions.length) return null;

  const dealt = [...raw.players].sort((a, b) => a.seat - b.seat);
  const after = dealt.findIndex((s) => s.seat > raw.dealerSeat);
  const order = after < 0 ? dealt : [...dealt.slice(after), ...dealt.slice(0, after)];
  const names = positionNames(order.length);
  if (order.length === 2) order.reverse();
  const players: HandPlayer[] = order.map((s, i) => ({ seat: s.seat, name: s.name, stack: money(s.stack), pos: names[i], cards: s.hand ? cardList(s.hand.join(' ')) : undefined }));
  for (const pl of players) net[pl.name] = round2((net[pl.name] ?? 0) - (total.get(pl.name) ?? 0));

  return {
    id: `PokerNow:${raw.id}`,
    site: 'Poker Now',
    date: raw.startedAt ?? null,
    sb: money(raw.smallBlind),
    bb: money(raw.bigBlind),
    tournament,
    table,
    maxSeats: Math.max(9, ...raw.players.map((p) => p.seat)),
    players,
    hero,
    heroCards: heroP?.hand ? cardList(heroP.hand.join(' ')) : null,
    board,
    actions,
    net,
    showdown,
    returned,
  };
}

/** Poker Now's JSON export: { playerId, tournamentSlug?, hands: [...] } (or a bare array of hands). */
function parsePokerNow(text: string): ParseResult | null {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  const obj = (Array.isArray(data) ? { hands: data } : data) as { hands?: unknown; playerId?: string; tournamentSlug?: string; gameId?: string };
  if (!obj || !Array.isArray(obj.hands)) return null;
  const hands: Hand[] = [];
  let skipped = 0;
  for (const raw of obj.hands as PNHand[]) {
    try {
      if (!raw || !Array.isArray(raw.players) || !Array.isArray(raw.events)) {
        skipped++;
        continue;
      }
      const h = parsePokerNowHand(raw, obj.playerId ?? null, Boolean(obj.tournamentSlug), obj.tournamentSlug ?? obj.gameId ?? '');
      if (h) hands.push(h);
      else skipped++;
    } catch {
      skipped++;
    }
  }
  return { hands, skipped, unknownFormat: obj.hands.length === 0 };
}

export function parseHistory(text: string): ParseResult {
  const t = text.trim();
  if (t.startsWith('{') || t.startsWith('[')) {
    const pn = parsePokerNow(t);
    if (pn) return pn;
  }
  const blocks = splitHands(text);
  const hands: Hand[] = [];
  let skipped = 0;
  for (const b of blocks) {
    try {
      const h = parseHand(b);
      if (h) hands.push(h);
      else skipped++;
    } catch {
      skipped++;
    }
  }
  return { hands, skipped, unknownFormat: blocks.length === 0 };
}

// ---------------------------------------------------------------------------------------------
// Hero stats
// ---------------------------------------------------------------------------------------------

export const heroOf = (h: Hand): HandPlayer | undefined => (h.hero ? h.players.find((p) => p.name === h.hero) : undefined);
export const netBB = (h: Hand): number => (h.hero ? (h.net[h.hero] ?? 0) / h.bb : 0);

/** Hero's hole cards as engine cards, when known. */
export function heroHCards(h: Hand): HCard[] | null {
  try {
    return h.heroCards && h.heroCards.length === 2 ? h.heroCards.map(parseCard) : null;
  } catch {
    return null;
  }
}

export interface Ratio {
  n: number;
  of: number;
}

export interface HeroStats {
  hands: number;
  netBB: number;
  /** Big blinds won per 100 hands. */
  bb100: number;
  vpip: Ratio;
  pfr: Ratio;
  threeBet: Ratio;
  foldTo3Bet: Ratio;
  cbet: Ratio;
  foldToCbet: Ratio;
  /** Postflop bets + raises, and calls. */
  aggr: { aggressive: number; calls: number };
  wtsd: Ratio;
  wsd: Ratio;
  byPos: Record<string, { hands: number; netBB: number; vpip: number }>;
}

const ratio = (): Ratio => ({ n: 0, of: 0 });
export const rate = (r: Ratio): number | null => (r.of ? r.n / r.of : null);

const isVoluntary = (a: HandAction) => a.type === 'call' || a.type === 'bet' || a.type === 'raise';

export function heroStats(hands: readonly Hand[]): HeroStats {
  const s: HeroStats = {
    hands: 0,
    netBB: 0,
    bb100: 0,
    vpip: ratio(),
    pfr: ratio(),
    threeBet: ratio(),
    foldTo3Bet: ratio(),
    cbet: ratio(),
    foldToCbet: ratio(),
    aggr: { aggressive: 0, calls: 0 },
    wtsd: ratio(),
    wsd: ratio(),
    byPos: {},
  };
  for (const h of hands) {
    const me = heroOf(h);
    if (!me) continue;
    s.hands++;
    const nb = netBB(h);
    s.netBB += nb;
    const pos = (s.byPos[me.pos] ??= { hands: 0, netBB: 0, vpip: 0 });
    pos.hands++;
    pos.netBB += nb;

    const pre = h.actions.filter((a) => a.street === 'preflop' && a.type !== 'blind' && a.type !== 'ante');
    const mine = pre.filter((a) => a.player === h.hero);
    const vol = mine.some(isVoluntary);
    s.vpip.of++;
    s.pfr.of++;
    if (vol) {
      s.vpip.n++;
      pos.vpip++;
    }
    if (mine.some((a) => a.type === 'raise')) s.pfr.n++;

    // 3-bet: hero's first decision came after exactly one raise.
    let raises = 0;
    let heroFirstFacing = -1;
    let heroRaisedFirst = false;
    for (const a of pre) {
      if (a.player === h.hero && heroFirstFacing < 0) {
        heroFirstFacing = raises;
        heroRaisedFirst = a.type === 'raise';
      }
      if (a.type === 'raise') raises++;
    }
    if (heroFirstFacing === 1) {
      s.threeBet.of++;
      const first = mine[0];
      if (first?.type === 'raise') s.threeBet.n++;
    }
    // Fold to 3-bet: hero opened (first raise) and someone re-raised.
    if (heroFirstFacing === 0 && heroRaisedFirst) {
      const iOpen = pre.findIndex((a) => a.player === h.hero && a.type === 'raise');
      const reRaise = pre.findIndex((a, i) => i > iOpen && a.type === 'raise' && a.player !== h.hero);
      if (reRaise >= 0) {
        const reply = pre.find((a, i) => i > reRaise && a.player === h.hero);
        if (reply) {
          s.foldTo3Bet.of++;
          if (reply.type === 'fold') s.foldTo3Bet.n++;
        }
      }
    }

    // Postflop.
    const flop = h.actions.filter((a) => a.street === 'flop');
    const lastPreRaiser = [...pre].reverse().find((a) => a.type === 'raise')?.player;
    const heroSawFlop = flop.some((a) => a.player === h.hero);
    if (heroSawFlop && lastPreRaiser) {
      if (lastPreRaiser === h.hero) {
        // C-bet chance: nobody bet before hero on the flop.
        const iMe = flop.findIndex((a) => a.player === h.hero);
        if (!flop.slice(0, iMe).some((a) => a.type === 'bet')) {
          s.cbet.of++;
          if (flop[iMe].type === 'bet') s.cbet.n++;
        }
      } else {
        // Facing a c-bet: the raiser bet first and hero answers.
        const iBet = flop.findIndex((a) => a.type === 'bet');
        if (iBet >= 0 && flop[iBet].player === lastPreRaiser) {
          const reply = flop.find((a, i) => i > iBet && a.player === h.hero);
          if (reply) {
            s.foldToCbet.of++;
            if (reply.type === 'fold') s.foldToCbet.n++;
          }
        }
      }
    }
    for (const a of h.actions) {
      if (a.player !== h.hero || a.street === 'preflop') continue;
      if (a.type === 'bet' || a.type === 'raise') s.aggr.aggressive++;
      if (a.type === 'call') s.aggr.calls++;
    }
    if (heroSawFlop) {
      s.wtsd.of++;
      const folded = h.actions.some((a) => a.player === h.hero && a.type === 'fold');
      if (!folded && h.showdown.length >= 2 && h.showdown.includes(h.hero!)) {
        s.wtsd.n++;
        s.wsd.of++;
        if ((h.net[h.hero!] ?? 0) > 0) s.wsd.n++;
      }
    }
  }
  s.netBB = round2(s.netBB);
  s.bb100 = s.hands ? (s.netBB / s.hands) * 100 : 0;
  return s;
}

// ---------------------------------------------------------------------------------------------
// Strengths and leaks
// ---------------------------------------------------------------------------------------------

export interface Verdict {
  id: string;
  label: string;
  value: number | null;
  sample: number;
  /** Healthy range for a winning 6-max cash player. */
  lo: number;
  hi: number;
  /** 'good' inside the range, 'high' / 'low' outside, 'few' when the sample is too small. */
  status: 'good' | 'high' | 'low' | 'few';
  /** What being outside the range usually means. */
  high: string;
  low: string;
  good: string;
  /** Minimum opportunities before judging. */
  min: number;
  pct: boolean;
}

interface Bench {
  id: string;
  label: string;
  lo: number;
  hi: number;
  min: number;
  pct?: boolean;
  high: string;
  low: string;
  good: string;
}

const BENCH: Bench[] = [
  { id: 'vpip', label: 'VPIP', lo: 0.2, hi: 0.28, min: 50, high: 'You play too many hands.', low: 'You play too few hands and miss profitable spots.', good: 'You choose your starting hands well.' },
  { id: 'pfr', label: 'PFR', lo: 0.16, hi: 0.24, min: 50, high: 'You raise more hands than strong players do.', low: 'You limp or call when raising would win more.', good: 'You raise with the right share of hands.' },
  { id: 'gap', label: 'VPIP − PFR', lo: 0, hi: 0.06, min: 50, high: 'Too many hands are called rather than raised preflop.', low: '', good: 'You enter pots by raising, not calling.' },
  { id: 'threeBet', label: '3-bet', lo: 0.06, hi: 0.11, min: 30, high: 'You 3-bet very often; good players will 4-bet you light.', low: 'You rarely 3-bet, so your opponents open freely.', good: 'You 3-bet at a healthy rate.' },
  { id: 'foldTo3Bet', label: 'Fold to 3-bet', lo: 0.4, hi: 0.6, min: 15, high: 'You give up too often when re-raised.', low: 'You continue too often after being 3-bet.', good: 'You defend against 3-bets at a sound rate.' },
  { id: 'cbet', label: 'Flop c-bet', lo: 0.45, hi: 0.7, min: 20, high: 'You c-bet almost every flop; observant players will float and raise.', low: 'You give up the initiative too often on the flop.', good: 'You c-bet the flop at a sound rate.' },
  { id: 'foldToCbet', label: 'Fold to c-bet', lo: 0.35, hi: 0.55, min: 20, high: 'You fold too often to flop bets.', low: 'You call flop bets too often.', good: 'You defend against c-bets at a sound rate.' },
  { id: 'af', label: 'Aggression', lo: 2, hi: 4, min: 30, pct: false, high: 'You bet and raise far more than you call; check whether you bluff too much.', low: 'You call much more than you bet; you are playing passively after the flop.', good: 'Your postflop aggression is balanced.' },
  { id: 'wtsd', label: 'Went to showdown', lo: 0.24, hi: 0.32, min: 40, high: 'You call down too often.', low: 'You fold too often before showdown.', good: 'You reach showdown at a sound rate.' },
  { id: 'wsd', label: 'Won at showdown', lo: 0.48, hi: 0.6, min: 20, high: 'You win most showdowns: you may be folding too much earlier.', low: 'You lose too many showdowns: you call with weak hands.', good: 'Your showdown hands are strong enough.' },
];

export function verdicts(s: HeroStats): Verdict[] {
  const val: Record<string, { v: number | null; n: number }> = {
    vpip: { v: rate(s.vpip), n: s.vpip.of },
    pfr: { v: rate(s.pfr), n: s.pfr.of },
    gap: { v: s.vpip.of ? (s.vpip.n - s.pfr.n) / s.vpip.of : null, n: s.vpip.of },
    threeBet: { v: rate(s.threeBet), n: s.threeBet.of },
    foldTo3Bet: { v: rate(s.foldTo3Bet), n: s.foldTo3Bet.of },
    cbet: { v: rate(s.cbet), n: s.cbet.of },
    foldToCbet: { v: rate(s.foldToCbet), n: s.foldToCbet.of },
    af: { v: s.aggr.calls ? s.aggr.aggressive / s.aggr.calls : s.aggr.aggressive ? Infinity : null, n: s.aggr.aggressive + s.aggr.calls },
    wtsd: { v: rate(s.wtsd), n: s.wtsd.of },
    wsd: { v: rate(s.wsd), n: s.wsd.of },
  };
  return BENCH.map((b) => {
    const { v, n } = val[b.id];
    const status: Verdict['status'] = v === null || n < b.min ? 'few' : v > b.hi ? 'high' : v < b.lo ? 'low' : 'good';
    return { ...b, value: v, sample: n, status, pct: b.pct ?? true };
  });
}

// ---------------------------------------------------------------------------------------------
// Preflop chart check (first-in spots)
// ---------------------------------------------------------------------------------------------

export interface PreflopSpot {
  handId: string;
  pos: Pos;
  label: string;
  /** What the hero did when folded to: raise, limp (call) or fold. */
  did: 'raise' | 'call' | 'fold';
  chart: 'raise' | 'fold';
  ok: boolean;
}

const RFI_POS = new Set(['UTG', 'HJ', 'CO', 'BTN', 'SB']);

/** Hands where everyone folded to the hero preflop, at tables of up to six, graded against the opening charts. */
export function firstInSpots(hands: readonly Hand[]): PreflopSpot[] {
  const out: PreflopSpot[] = [];
  for (const h of hands) {
    const me = heroOf(h);
    const cards = heroHCards(h);
    if (!me || !cards || h.players.length > 6 || h.players.length < 3 || !RFI_POS.has(me.pos)) continue;
    const pre = h.actions.filter((a) => a.street === 'preflop' && a.type !== 'blind' && a.type !== 'ante');
    const i = pre.findIndex((a) => a.player === h.hero);
    if (i < 0 || pre.slice(0, i).some((a) => a.type !== 'fold')) continue;
    const did = pre[i].type === 'raise' ? 'raise' : pre[i].type === 'call' ? 'call' : 'fold';
    if (pre[i].type !== 'raise' && pre[i].type !== 'call' && pre[i].type !== 'fold') continue;
    const pos = me.pos as Exclude<Pos, 'BB'>;
    const label = classOf(cards[0], cards[1]).label;
    const chart = actOf(RFI[pos], label) === 'raise' ? 'raise' : 'fold';
    out.push({ handId: h.id, pos, label, did, chart, ok: did === chart });
  }
  return out;
}
