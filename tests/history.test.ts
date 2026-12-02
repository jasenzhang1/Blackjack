import { describe, expect, it } from 'vitest';
import { firstInSpots, heroStats, parseHistory, positionNames } from '../src/holdem/history';

const STARS = `PokerStars Hand #250000000001:  Hold'em No Limit ($0.05/$0.10 USD) - 2024/03/01 20:15:00 ET
Table 'Alcyone II' 6-max Seat #4 is the button
Seat 1: alice ($10.00 in chips)
Seat 2: Hero ($10.00 in chips)
Seat 3: carol ($12.40 in chips)
Seat 4: dave ($9.10 in chips)
Seat 5: erin ($10.00 in chips)
Seat 6: frank ($3.50 in chips) is sitting out
erin: posts small blind $0.05
alice: posts big blind $0.10
*** HOLE CARDS ***
Dealt to Hero [Ah Kd]
Hero: raises $0.20 to $0.30
carol: folds
dave: calls $0.30
erin: folds
alice: folds
*** FLOP *** [Kc 7d 2s]
Hero: bets $0.40
dave: calls $0.40
*** TURN *** [Kc 7d 2s] [9h]
Hero: bets $1.00
dave: folds
Uncalled bet ($1.00) returned to Hero
Hero collected $1.48 from pot
Hero: doesn't show hand
*** SUMMARY ***
Total pot $1.55 | Rake $0.07
Board [Kc 7d 2s 9h]
Seat 2: Hero collected ($1.48)



PokerStars Hand #250000000002:  Hold'em No Limit ($0.05/$0.10 USD) - 2024/03/01 20:16:00 ET
Table 'Alcyone II' 6-max Seat #5 is the button
Seat 1: alice ($9.90 in chips)
Seat 2: Hero ($10.88 in chips)
Seat 3: carol ($12.40 in chips)
Seat 4: dave ($8.40 in chips)
Seat 5: erin ($9.95 in chips)
alice: posts small blind $0.05
Hero: posts big blind $0.10
*** HOLE CARDS ***
Dealt to Hero [7c 2d]
carol: raises $0.20 to $0.30
dave: folds
erin: folds
alice: folds
Hero: folds
Uncalled bet ($0.20) returned to carol
carol collected $0.25 from pot
*** SUMMARY ***
Total pot $0.25 | Rake $0
`;

const GG = `Poker Hand #RC1000000001: Hold'em No Limit ($0.02/$0.05) - 2024/05/10 11:00:00
Table 'RushAndCash1' 6-max Seat #1 is the button
Seat 1: Hero ($5.00 in chips)
Seat 2: a1b2c3 ($5.00 in chips)
Seat 3: d4e5f6 ($5.00 in chips)
a1b2c3: posts small blind $0.02
d4e5f6: posts big blind $0.05
*** HOLE CARDS ***
Dealt to Hero [Ts Tc]
Dealt to a1b2c3
Dealt to d4e5f6
Hero: raises $0.10 to $0.15
a1b2c3: folds
d4e5f6: raises $0.35 to $0.50
Hero: calls $0.35
*** FLOP *** [2h 3h 4c]
d4e5f6: bets $0.50
Hero: calls $0.50
*** TURN *** [2h 3h 4c] [Jd]
d4e5f6: checks
Hero: checks
*** RIVER *** [2h 3h 4c Jd] [8s]
d4e5f6: bets $1.00
Hero: calls $1.00
*** SHOWDOWN ***
d4e5f6: shows [Qs Qd] (a pair of Queens)
Hero: shows [Ts Tc] (a pair of Tens)
d4e5f6 collected $3.94 from pot
*** SUMMARY ***
Total pot $4.02 | Rake $0.08
`;

describe('hand-history parser', () => {
  it('reads PokerStars hands: seats, positions, board and net', () => {
    const r = parseHistory(STARS);
    expect(r.hands).toHaveLength(2);
    expect(r.skipped).toBe(0);
    const h = r.hands[0];
    expect(h.id).toBe('PokerStars:250000000001');
    expect(h.bb).toBe(0.1);
    expect(h.hero).toBe('Hero');
    expect(h.heroCards).toEqual(['Ah', 'Kd']);
    expect(h.board).toEqual(['Kc', '7d', '2s', '9h']);
    // frank sits out: 5 dealt, button seat 4 → erin SB, alice BB, Hero UTG→HJ? (5-handed: HJ, CO)
    const pos = Object.fromEntries(h.players.map((p) => [p.name, p.pos]));
    expect(pos).toEqual({ erin: 'SB', alice: 'BB', Hero: 'HJ', carol: 'CO', dave: 'BTN' });
    // Hero put in 0.30 + 0.40 + 1.00 − 1.00 returned = 0.70, collected 1.48.
    expect(h.net.Hero).toBeCloseTo(0.78);
    expect(h.net.dave).toBeCloseTo(-0.7);
    const bet = h.actions.find((a) => a.street === 'turn' && a.type === 'bet')!;
    expect(bet.pot).toBeCloseTo(1.55);
  });

  it('reads GGPoker hands with a 3-bet and a showdown', () => {
    const [h] = parseHistory(GG).hands;
    expect(h.site).toBe('GGPoker');
    expect(h.players.map((p) => p.pos)).toEqual(['SB', 'BB', 'BTN']);
    expect(h.showdown).toEqual(['d4e5f6', 'Hero']);
    expect(h.net.Hero).toBeCloseTo(-2);
    expect(h.net.d4e5f6).toBeCloseTo(1.94);
    const threeBet = h.actions.find((a) => a.player === 'd4e5f6' && a.type === 'raise')!;
    expect(threeBet.amount).toBeCloseTo(0.45);
    expect(threeBet.toCall).toBeCloseTo(0.1);
  });

  it('skips non-Hold’em hands and reports unknown text', () => {
    const omaha = STARS.replace(/Hold'em No Limit/g, 'Omaha Pot Limit');
    expect(parseHistory(omaha).hands).toHaveLength(0);
    expect(parseHistory(omaha).skipped).toBe(2);
    expect(parseHistory('hello world').unknownFormat).toBe(true);
  });

  it('names positions from the button back', () => {
    expect(positionNames(6)).toEqual(['SB', 'BB', 'UTG', 'HJ', 'CO', 'BTN']);
    expect(positionNames(9)).toEqual(['SB', 'BB', 'UTG', 'UTG+1', 'UTG+2', 'LJ', 'HJ', 'CO', 'BTN']);
    expect(positionNames(2)).toEqual(['BTN', 'BB']);
  });
});

describe('hero stats', () => {
  it('counts VPIP, PFR, 3-bets, c-bets and showdowns', () => {
    const hands = [...parseHistory(STARS).hands, ...parseHistory(GG).hands];
    const s = heroStats(hands);
    expect(s.hands).toBe(3);
    expect(s.vpip).toEqual({ n: 2, of: 3 });
    expect(s.pfr).toEqual({ n: 2, of: 3 });
    expect(s.cbet).toEqual({ n: 1, of: 1 });
    expect(s.foldTo3Bet).toEqual({ n: 0, of: 1 });
    expect(s.wtsd).toEqual({ n: 1, of: 2 });
    expect(s.wsd).toEqual({ n: 0, of: 1 });
    expect(s.netBB).toBeCloseTo(7.8 - 1 - 40);
  });

  it('grades first-in spots against the opening charts', () => {
    const spots = firstInSpots(parseHistory(STARS + '\n\n' + GG).hands);
    // Stars hand 1: HJ opens AKo (chart raise). GG: BTN opens TT (chart raise).
    expect(spots.map((s) => [s.pos, s.label, s.did, s.ok])).toEqual([
      ['HJ', 'AKo', 'raise', true],
      ['BTN', 'TT', 'raise', true],
    ]);
  });
});

describe('coach context', () => {
  it('describes a hand street by street in big blinds', async () => {
    const { handContext } = await import('../src/holdem/coachApi');
    const [h] = parseHistory(GG).hands;
    const t = handContext(h);
    expect(t).toContain('Hero: BTN with Ts Tc');
    expect(t).toContain('Preflop (pot 0 bb): SB a1b2c3 posts 0.4 bb; BB d4e5f6 posts 1 bb; BTN HERO raises to 3 bb; SB a1b2c3 folds; BB d4e5f6 raises to 10 bb; BTN HERO calls 7 bb');
    expect(t).toContain('River [2h 3h 4c Jd 8s]');
    expect(t).toContain('Showdown: d4e5f6 Qs Qd; HERO Ts Tc');
    expect(t).toContain('Result for hero: -40.0 bb');
  });
});

describe('Poker Now JSON', () => {
  const ev = (type: number, extra: Record<string, unknown> = {}) => ({ at: 0, payload: { type, ...extra } });
  const file = JSON.stringify({
    playerId: 'me',
    tournamentSlug: 'test-mtt',
    hands: [
      {
        id: 'h1',
        gameType: 'th',
        cents: false,
        smallBlind: 50,
        bigBlind: 100,
        dealerSeat: 1,
        startedAt: 1700000000000,
        players: [
          { id: 'a', seat: 1, name: 'Ann', stack: 5000 },
          { id: 'me', seat: 2, name: 'Me', stack: 5000, hand: ['Ah', 'Kh'] },
          { id: 'b', seat: 3, name: 'Bob', stack: 2000, hand: ['Qs', 'Qd'] },
        ],
        events: [
          ev(3, { seat: 2, value: 50 }),
          ev(2, { seat: 3, value: 100 }),
          ev(11, { seat: 1 }),
          ev(8, { seat: 2, value: 300 }),
          ev(7, { seat: 3, value: 300 }),
          ev(9, { turn: 1, run: 1, cards: ['Kd', '7c', '2s'] }),
          ev(8, { seat: 2, value: 400 }),
          ev(8, { seat: 3, value: 1700 }),
          ev(7, { seat: 2, value: 1700 }),
          ev(9, { turn: 2, run: 1, cards: ['3h'] }),
          ev(9, { turn: 3, run: 1, cards: ['9c'] }),
          ev(12, { seat: 2, cards: ['Ah', 'Kh'] }),
          ev(12, { seat: 3, cards: ['Qs', 'Qd'] }),
          ev(10, { seat: 2, value: 4000, pot: 4000 }),
          ev(15),
        ],
      },
      { id: 'h2', gameType: 'omaha', smallBlind: 50, bigBlind: 100, dealerSeat: 1, players: [], events: [] },
    ],
  });

  it('reads hands, finds the player, and balances the chips', () => {
    const r = parseHistory(file);
    expect(r.hands).toHaveLength(1);
    expect(r.skipped).toBe(1);
    const h = r.hands[0];
    expect(h.site).toBe('Poker Now');
    expect(h.tournament).toBe(true);
    expect(h.hero).toBe('Me');
    expect(h.heroCards).toEqual(['Ah', 'Kh']);
    expect(h.players.map((p) => [p.name, p.pos])).toEqual([
      ['Me', 'SB'],
      ['Bob', 'BB'],
      ['Ann', 'BTN'],
    ]);
    expect(h.board).toEqual(['Kd', '7c', '2s', '3h', '9c']);
    expect(h.net).toEqual({ Me: 2000, Bob: -2000, Ann: 0 });
    const shove = h.actions.find((a) => a.player === 'Bob' && a.street === 'flop')!;
    expect(shove).toMatchObject({ type: 'raise', to: 1700, amount: 1700, allIn: true, toCall: 400 });
    expect(h.showdown).toEqual(['Me', 'Bob']);
  });
});

describe('hand scores and replay', () => {
  it('scores a preflop fold as boring and correct, and a chart open as correct', async () => {
    const { gradeHand } = await import('../src/holdem/grade');
    const [open, fold] = parseHistory(STARS).hands;
    const g1 = gradeHand(open)!;
    expect(g1.boring).toBe(false);
    expect(g1.decisions[0]).toMatchObject({ street: 'preflop', verdict: 'correct' });
    expect(g1.summary).toMatch(/^A♥K♦ in the hijack: preflop you raised to 3 bb; on the flop you bet 4 bb; on the turn you bet 10 bb\. Everyone else folded\. Won 7\.8 bb\./);
    const g2 = gradeHand(fold)!;
    expect(g2.boring).toBe(true);
    expect(g2.verdict).toBe('correct');
    expect(g2.label).toBe('Boring · Correct');
  });

  it('flags calling the river with nothing', async () => {
    const { gradeHand } = await import('../src/holdem/grade');
    const air = GG.replace('Dealt to Hero [Ts Tc]', 'Dealt to Hero [Kd 9c]').replace('Hero: shows [Ts Tc] (a pair of Tens)', 'Hero: shows [Kd 9c] (high card)');
    const [h] = parseHistory(air).hands;
    const g = gradeHand(h)!;
    const river = g.decisions.find((d) => d.street === 'river')!;
    expect(river.verdict).toBe('mistake');
    expect(g.verdict).toBe('mistake');
  });

  it('builds one step per action and street, ending with the result', async () => {
    const { buildSteps } = await import('../src/holdem/Replayer');
    const [h] = parseHistory(STARS).hands;
    const steps = buildSteps(h);
    expect(steps[0]).toEqual({ kind: 'start' });
    expect(steps.filter((s) => s.kind === 'street').map((s) => (s as { street: string }).street)).toEqual(['flop', 'turn']);
    expect(steps.filter((s) => s.kind === 'act')).toHaveLength(h.actions.filter((a) => a.type !== 'blind' && a.type !== 'ante').length);
    expect(steps[steps.length - 1]).toEqual({ kind: 'end' });
    expect(h.returned).toEqual({ Hero: 1 });
  });
});
