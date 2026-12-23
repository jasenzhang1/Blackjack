import { useEffect, useState, type ReactNode } from 'react';
import { HandView } from '../components/PlayingCard';
import { fmtPct } from '../components/ui';
import { faceRank, type Card, type Face, type Suit } from '../engine/cards';
import { rulesKey } from '../engine/rules';
import { useSettings } from '../state/settings';
import { useEngine } from '../worker/client';
import type { RuleEffect } from '../worker/protocol';

let nextId = 1;
const c = (face: Face, suit: Suit): Card => ({ id: nextId++, face, suit, rank: faceRank(face) });

function Example({ hands }: { hands: { label: string; cards: Card[]; holeDown?: boolean }[] }) {
  return (
    <div className="rx-example">
      {hands.map((h) => (
        <div key={h.label} className="tut-seat">
          <span className="tut-label">{h.label}</span>
          <HandView cards={h.cards} holeDown={h.holeDown} showTotal={!h.holeDown} size="sm" spread />
        </div>
      ))}
    </div>
  );
}

/** Exact house edge of every option of one rule, everything else at the user's table rules. */
function Effect({ group, effects }: { group: string; effects: RuleEffect[] | null }) {
  const list = effects?.filter((e) => e.group === group);
  if (!list) return <div className="muted small rx-effect">Solving…</div>;
  return (
    <table className="data rx-effect">
      <thead>
        <tr>
          <th>Option</th>
          <th className="num">House edge</th>
          <th className="num">Change</th>
        </tr>
      </thead>
      <tbody>
        {list.map((e) => (
          <tr key={e.id} className={e.current ? 'hl' : ''}>
            <td>
              {e.label}
              {e.current && <span className="muted small"> · yours</span>}
            </td>
            <td className="num">{fmtPct(e.houseEdge, 2)}</td>
            <td className={`num ${e.delta > 1e-6 ? 'bad' : e.delta < -1e-6 ? 'good' : 'muted'}`}>{e.current ? '—' : `${e.delta > 0 ? '+' : '−'}${Math.abs(e.delta * 100).toFixed(2)}%`}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

type Section = { id: string; title: string; tags?: string[]; group?: string; body: ReactNode };

const PAYOUTS: [string, number][] = [
  ['3:2', 1.5],
  ['7:5', 1.4],
  ['6:5', 1.2],
  ['1:1', 1],
];

const SECTIONS: Section[] = [
  {
    id: 'payout',
    title: 'Blackjack pays',
    tags: ['3:2', '7:5', '6:5', '1:1'],
    group: 'Blackjack pays',
    body: (
      <>
        <p>
          How much a blackjack (ace + 10-value card as your first two cards) wins. Read it as <strong>win : bet</strong>. 3:2 means you win $3 for every $2 bet.
        </p>
        <table className="data rx-pay">
          <thead>
            <tr>
              <th>Bet</th>
              {PAYOUTS.map(([l]) => (
                <th key={l} className="num">
                  {l}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[10, 25, 100].map((b) => (
              <tr key={b}>
                <td>${b}</td>
                {PAYOUTS.map(([l, m]) => (
                  <td key={l} className="num">
                    wins ${(b * m).toFixed(b * m % 1 ? 2 : 0)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <p>
          You get a blackjack about once every 21 hands, so the payout matters more than any other rule. A 6:5 table costs you more than the entire house edge of a good 3:2 game.
          The sign is printed on the felt: look for "Blackjack pays 3 to 2".
        </p>
        <p className="muted">A dealer blackjack doesn't pay anything extra: you just lose your bet. Blackjack against blackjack is a push.</p>
      </>
    ),
  },
  {
    id: 's17',
    title: 'Dealer on soft 17',
    tags: ['S17', 'H17'],
    group: 'Soft 17',
    body: (
      <>
        <p>
          A <strong>soft 17</strong> is a 17 that contains an ace counted as 11, like ace-6.
        </p>
        <Example hands={[{ label: 'Dealer', cards: [c('A', 'H'), c('6', 'C')] }]} />
        <ul className="tut-list">
          <li>
            <strong>S17</strong>: the dealer stands on it. Felt: "Dealer must stand on all 17s".
          </li>
          <li>
            <strong>H17</strong>: the dealer must take another card. Felt: "Dealer must hit soft 17".
          </li>
        </ul>
        <p>Hitting soft 17 often turns it into 18–21, so H17 is worse for you. It also changes a few plays on the strategy chart.</p>
      </>
    ),
  },
  {
    id: 'das',
    title: 'Double after split',
    tags: ['DAS', 'No DAS'],
    group: 'Double after split',
    body: (
      <>
        <p>
          After you split a pair, each new hand gets a second card. <strong>DAS</strong> means you may double down on those hands.
        </p>
        <Example
          hands={[
            { label: 'Dealer', cards: [c('6', 'D'), c('Q', 'S')], holeDown: true },
            { label: 'Hand 1', cards: [c('8', 'S'), c('3', 'H')] },
            { label: 'Hand 2', cards: [c('8', 'C'), c('K', 'D')] },
          ]}
        />
        <p>
          You split 8s against a 6, and the first hand draws a 3 for 11. With DAS you double it. Without DAS you can only hit.
        </p>
        <p>DAS also makes it worth splitting more small pairs (2s, 3s, 4s, 6s) against weak upcards, because a good draw can be doubled.</p>
      </>
    ),
  },
  {
    id: 'surrender',
    title: 'Surrender',
    tags: ['Late', 'Early', 'None'],
    group: 'Surrender',
    body: (
      <>
        <p>
          Give up your hand as your first move and get <strong>half your bet back</strong>. Worth it only when you'd lose more than half on average, like hard 16 against a 10.
        </p>
        <Example
          hands={[
            { label: 'Dealer', cards: [c('10', 'S'), c('9', 'C')], holeDown: true },
            { label: 'You', cards: [c('10', 'H'), c('6', 'D')] },
          ]}
        />
        <ul className="tut-list">
          <li>
            <strong>Late surrender</strong>: allowed after the dealer checks for blackjack. If the dealer has one, the hand is over and you lose your whole bet.
          </li>
          <li>
            <strong>Early surrender</strong>: allowed before the dealer checks, so you save half even against a dealer blackjack. Very rare today.
          </li>
          <li>
            <strong>None</strong>: you must play every hand.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: 'double',
    title: 'Double down on',
    tags: ['Any two cards', '9–11', '10–11'],
    group: 'Doubling',
    body: (
      <>
        <p>Which two-card hands you may double on.</p>
        <ul className="tut-list">
          <li>
            <strong>Any two cards</strong>: every first two cards, including soft hands like ace-7.
          </li>
          <li>
            <strong>9–11</strong>: only hard 9, 10 and 11.
          </li>
          <li>
            <strong>10–11</strong>: only hard 10 and 11.
          </li>
        </ul>
        <p>Restricting doubles takes away profitable plays such as ace-6 against a 5, or 9 against a 3.</p>
      </>
    ),
  },
  {
    id: 'decks',
    title: 'Decks',
    tags: ['1', '2', '6', '8', '∞'],
    group: 'Decks',
    body: (
      <>
        <p>
          How many 52-card decks are shuffled together. Six or eight decks sit in a box called the <strong>shoe</strong>. One- and two-deck games are dealt from the hand
          (pitch games).
        </p>
        <p>Fewer decks are better for you: blackjacks come slightly more often, and each card you see changes the odds of the next one more.</p>
        <p>
          <strong>∞</strong> (infinite deck) is the textbook model where every card is equally likely every time. It's close to a continuous shuffling machine.
        </p>
      </>
    ),
  },
  {
    id: 'splits',
    title: 'Splitting',
    tags: ['Split to 2–4', 'RSA', 'Hit split aces'],
    group: 'Split up to',
    body: (
      <>
        <p>
          <strong>Split up to N hands</strong>: if a split hand gets another card of the same rank, you may split again (resplit), up to N hands in total. 2 hands means no
          resplits.
        </p>
        <p>
          <strong>Resplit aces (RSA)</strong>: whether split aces may be split again when you draw another ace.
        </p>
        <p>
          <strong>Hit split aces</strong>: split aces normally get exactly one card each. Some casinos let you keep hitting them.
        </p>
        <Example
          hands={[
            { label: 'Hand 1', cards: [c('A', 'S'), c('A', 'D')] },
            { label: 'Hand 2', cards: [c('A', 'C'), c('7', 'H')] },
          ]}
        />
        <p className="muted">Split aces, and hand 1 draws another ace. With RSA you may split it again; without it, that hand is soft 12 and stays.</p>
      </>
    ),
  },
  {
    id: 'hole',
    title: 'Dealer hole card',
    tags: ['Peek', 'ENHC'],
    group: 'Hole card',
    body: (
      <>
        <ul className="tut-list">
          <li>
            <strong>Peek (US)</strong>: with an ace or 10 up, the dealer checks the hole card before you play. A dealer blackjack ends the hand at once, and you lose only
            your original bet.
          </li>
          <li>
            <strong>No hole card (ENHC, European)</strong>: the dealer takes a second card only after everyone has played. If it makes a blackjack, you also lose any extra
            money you put out to double or split.
          </li>
        </ul>
        <p>That's why ENHC strategy doubles and splits less against an ace or 10.</p>
      </>
    ),
  },
  {
    id: 'penetration',
    title: 'Penetration',
    body: (
      <>
        <p>How much of the shoe is dealt before the reshuffle, marked by a plastic cut card. 75% means 4½ of 6 decks are dealt.</p>
        <p>It doesn't change basic strategy or the house edge. It matters for card counting: the deeper the cut, the more often the count gets high enough to bet big.</p>
      </>
    ),
  },
];

const GLOSSARY: [string, ReactNode][] = [
  ['Upcard', "The dealer's face-up card."],
  ['Hole card', "The dealer's face-down card."],
  ['Blackjack / natural', 'An ace and a 10-value card as your first two cards.'],
  ['Bust', 'Going over 21. A busted hand loses.'],
  ['Push', 'A tie. Your bet is returned.'],
  ['Hard hand', 'A hand with no ace, or with every ace counted as 1.'],
  ['Soft hand', 'A hand with an ace counted as 11. It can take a card without busting.'],
  ['Hit', 'Take another card.'],
  ['Stand', 'Take no more cards.'],
  ['Double down', 'Double your bet and take exactly one more card.'],
  ['Split', 'Turn a pair into two hands, each with its own bet.'],
  ['Surrender', 'Give up the hand for half your bet back.'],
  ['Insurance', 'A side bet, offered when the dealer shows an ace, that the dealer has blackjack. Pays 2:1.'],
  ['Even money', 'Taking insurance when you have a blackjack: you get paid 1:1 right away.'],
  ['Shoe', 'The box the cards are dealt from, holding several decks.'],
  ['Cut card', 'The card that marks when to reshuffle.'],
  ['House edge', 'The share of each bet the casino keeps over the long run.'],
  ['Basic strategy', 'The best move for every hand against every upcard, ignoring which cards have been seen.'],
  ['EV (expected value)', 'What a play wins or loses per bet, on average. −0.20 means you lose 20% of the bet per hand over time.'],
  ['Running count', 'The sum of the card-counting values of every card seen since the shuffle.'],
  ['True count', 'The running count divided by the decks left. It sets bets and strategy changes.'],
  ['Deviation / index', 'A play that differs from basic strategy at a given true count.'],
  ['Unit', 'Your base bet. Bets and results are often measured in units.'],
];

// The split section's effect table covers all three split rules.
const SPLIT_GROUPS = ['Split up to', 'Resplit aces', 'Hit split aces'];
const SHOWN = SECTIONS;

export default function RulesExplained() {
  const { rules } = useSettings();
  const { data: effects } = useEngine<'ruleEffects'>(`effects|${rulesKey(rules)}`, () => ({ type: 'ruleEffects', rules }));
  const [active, setActive] = useState(SHOWN[0].id);

  // Highlight the section being read.
  useEffect(() => {
    const els = [...SHOWN.map((s) => document.getElementById(`rx-${s.id}`)), document.getElementById('rx-glossary')].filter(Boolean) as HTMLElement[];
    const io = new IntersectionObserver(
      (entries) => {
        const vis = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (vis) setActive(vis.target.id.slice(3));
      },
      { rootMargin: '-80px 0px -60% 0px' },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);

  const jump = (id: string) => document.getElementById(`rx-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  return (
    <main className="page">
      <div className="page-head">
        <h1>Rules Explained</h1>
      </div>
      <div className="lesson-layout">
        <nav className="lesson-nav" aria-label="Rules">
          {SHOWN.map((s) => (
            <button key={s.id} className={active === s.id ? 'on' : ''} onClick={() => jump(s.id)}>
              {s.title}
            </button>
          ))}
          <button className={active === 'glossary' ? 'on' : ''} onClick={() => jump('glossary')}>
            Vocabulary
          </button>
        </nav>
        <div className="lesson stack" style={{ gap: 16 }}>
          {SHOWN.map((s) => (
            <section key={s.id} id={`rx-${s.id}`} className="panel rx-section">
              <h2>{s.title}</h2>
              {s.tags && (
                <div className="row tight" style={{ marginBottom: 12 }}>
                  {s.tags.map((t) => (
                    <span key={t} className="chip gold">
                      {t}
                    </span>
                  ))}
                </div>
              )}
              {s.body}
              {s.group &&
                (s.id === 'splits' ? (
                  <div className="rx-effects">
                    {SPLIT_GROUPS.map((g) => (
                      <div key={g}>
                        <h4>{g}</h4>
                        <Effect group={g} effects={effects} />
                      </div>
                    ))}
                  </div>
                ) : (
                  <Effect group={s.group} effects={effects} />
                ))}
            </section>
          ))}
          <section id="rx-glossary" className="panel rx-section">
            <h2>Vocabulary</h2>
            <dl className="rx-glossary">
              {GLOSSARY.map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
          </section>
        </div>
      </div>
    </main>
  );
}
