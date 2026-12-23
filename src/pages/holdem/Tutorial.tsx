import type { ReactNode } from 'react';
import { Quiz, Term, TutorialShell, type TutorialStep } from '../../components/TutorialShell';
import { parseCards } from '../../holdem/cards';
import { HCards } from '../../holdem/ui';

/** A small poker felt: the board in the middle, optionally an opponent above and you below. */
function Felt({ board, you, them, slots = 5, note }: { board?: string; you?: string; them?: string; slots?: number; note?: ReactNode }) {
  return (
    <div className="tut-felt">
      {them && (
        <div className="tut-seat">
          <span className="tut-label">Opponent</span>
          <HCards cards={parseCards(them)} size="sm" />
        </div>
      )}
      {board !== undefined && (
        <div className="tut-seat">
          <span className="tut-label">Board</span>
          <HCards cards={parseCards(board)} size="sm" slots={slots} />
        </div>
      )}
      {you && (
        <div className="tut-seat">
          <span className="tut-label">You</span>
          <HCards cards={parseCards(you)} size="sm" />
        </div>
      )}
      {note && <div className="tut-note">{note}</div>}
    </div>
  );
}

const RANKINGS: [string, string, string][] = [
  ['Straight flush', '9h8h7h6h5h', 'Five in a row, all one suit. Ace-high is a royal flush.'],
  ['Four of a kind', 'QsQhQdQc7s', 'Four cards of one rank.'],
  ['Full house', 'KsKhKd4c4s', 'Three of a kind plus a pair.'],
  ['Flush', 'AdJd8d6d2d', 'Five cards of one suit.'],
  ['Straight', 'Tc9d8h7s6c', 'Five in a row. The ace can be high or low (A-2-3-4-5).'],
  ['Three of a kind', '7s7h7dKc2h', 'Three cards of one rank.'],
  ['Two pair', 'JsJh5d5cAs', 'Two different pairs.'],
  ['One pair', 'AhAc9s6d3h', 'Two cards of one rank.'],
  ['High card', 'AsQd9c6h3s', 'Nothing else. The highest card counts.'],
];

function Seat({ pos, name }: { pos: string; name: string }) {
  return (
    <div className="tut-pos">
      <span className="chip gold">{pos}</span>
      <span className="small muted">{name}</span>
    </div>
  );
}

function Action({ k, children }: { k: string; children: ReactNode }) {
  return (
    <div className="tut-move tut-action">
      <span className="tut-key">{k}</span>
      <div className="text-2">{children}</div>
    </div>
  );
}

const STEPS: TutorialStep[] = [
  {
    title: 'The goal',
    body: (
      <>
        <p>
          Texas Hold'em is played against the other players. Everyone puts chips into the middle, the <strong>pot</strong>, and one player wins it.
        </p>
        <p>There are two ways to win:</p>
        <ul className="tut-list">
          <li>
            Have the <strong>best five-card hand</strong> when the cards are shown at the end (the <strong>showdown</strong>).
          </li>
          <li>
            Bet so that <strong>everyone else folds</strong>. Then you win without showing your cards.
          </li>
        </ul>
      </>
    ),
  },
  {
    title: 'Your cards and the board',
    body: (
      <>
        <p>
          You get two private cards, your <strong>hole cards</strong>. Five shared cards, the <strong>board</strong>, are dealt face up in the middle for everyone to use.
        </p>
        <p>Your hand is the best five cards out of those seven. You can use both of your cards, one, or none.</p>
        <Felt board="Kc9h5h2sJh" you="AhKh" note="A♥ K♥ J♥ 9♥ 5♥: a flush" />
      </>
    ),
  },
  {
    title: 'Hand rankings',
    body: (
      <>
        <p>From best to worst:</p>
        <div className="tut-ranks">
          {RANKINGS.map(([name, cards, what], i) => (
            <div key={name} className="tut-rank">
              <span className="tut-rank-n">{i + 1}</span>
              <div>
                <strong>{name}</strong>
                <div className="small muted">{what}</div>
              </div>
              <HCards cards={parseCards(cards)} size="xs" />
            </div>
          ))}
        </div>
        <Quiz q="Which wins: a flush or a straight?" options={['Flush', 'Straight', 'They tie']} answer="Flush" why="A flush ranks above a straight." />
      </>
    ),
  },
  {
    title: 'Blinds and the button',
    body: (
      <>
        <p>
          Before any cards are dealt, two players post forced bets called the <strong>blinds</strong>: the <strong>small blind</strong> and the <strong>big blind</strong> (in a
          $1/$2 game, $1 and $2). They give everyone something to play for.
        </p>
        <p>
          The <strong>button</strong> marks the dealer's seat and moves one seat left every hand. The blinds sit just left of it. This site uses a six-seat table:
        </p>
        <div className="tut-seats">
          <Seat pos="UTG" name="Under the gun" />
          <Seat pos="HJ" name="Hijack" />
          <Seat pos="CO" name="Cutoff" />
          <Seat pos="BTN" name="Button" />
          <Seat pos="SB" name="Small blind" />
          <Seat pos="BB" name="Big blind" />
        </div>
        <p>
          After the flop the button always acts last. Acting after your opponents, being <strong>in position</strong>, is a big advantage: you see what they do before you
          decide.
        </p>
      </>
    ),
  },
  {
    title: 'Four betting rounds',
    body: (
      <>
        <p>There is a round of betting after each deal:</p>
        <div className="tut-streets">
          <div>
            <strong>Preflop</strong>
            <span className="small muted">Hole cards dealt. Starts left of the big blind (UTG).</span>
            <HCards cards={[]} size="xs" slots={5} />
          </div>
          <div>
            <strong>Flop</strong>
            <span className="small muted">Three board cards.</span>
            <HCards cards={parseCards('Kc9h5h')} size="xs" slots={5} />
          </div>
          <div>
            <strong>Turn</strong>
            <span className="small muted">A fourth card.</span>
            <HCards cards={parseCards('Kc9h5h2s')} size="xs" slots={5} />
          </div>
          <div>
            <strong>River</strong>
            <span className="small muted">The fifth and last card.</span>
            <HCards cards={parseCards('Kc9h5h2sJh')} size="xs" />
          </div>
        </div>
        <p style={{ marginTop: 14 }}>If two or more players are left after the river betting, they show their cards: the showdown.</p>
      </>
    ),
  },
  {
    title: 'Your moves',
    body: (
      <div className="stack">
        <Action k="Fold">Throw your hand away. You lose what you've already put in, but nothing more.</Action>
        <Action k="Check">Pass without betting. Only when nobody has bet yet this round.</Action>
        <Action k="Bet">Put the first chips of the round into the pot.</Action>
        <Action k="Call">Match the current bet to stay in.</Action>
        <Action k="Raise">Make the bet bigger. Everyone else must call the new amount or fold. The first re-raise before the flop is a 3-bet.</Action>
        <Action k="All-in">Bet every chip you have. In no-limit Hold'em you may bet any amount up to your stack.</Action>
      </div>
    ),
  },
  {
    title: 'Showdown',
    body: (
      <>
        <p>
          The best five-card hand wins. If two hands have the same ranking, the higher cards decide: a pair of kings with an ace beats a pair of kings with a queen. The
          extra card is the <strong>kicker</strong>. Exactly equal hands <strong>split the pot</strong>.
        </p>
        <Felt them="KhQc" board="Ks9d4c2h7s" you="AcKd" />
        <Quiz q="Who wins?" options={['You', 'Opponent', 'Split pot']} answer="You" why="Both have a pair of kings, and your ace kicker beats the queen." />
      </>
    ),
  },
  {
    title: 'Outs and pot odds',
    body: (
      <>
        <p>
          <strong>Outs</strong> are the unseen cards that would make your hand. With four hearts after the flop, 9 hearts are left: a flush draw has 9 outs.
        </p>
        <Felt board="Kc9h5h" slots={3} you="AhTh" note="Flush draw: 9 outs" />
        <p>
          <strong>Equity</strong> is your share of the pot on average if all the cards were dealt out. Quick estimate: outs × 4 on the flop, outs × 2 on the turn. 9 outs ≈ 36%.
        </p>
        <p>
          <strong>Pot odds</strong> say how much equity a call needs. The pot is $20 and your opponent bets $10. You call $10 to make a $40 pot, so you need 10 ÷ 40 = 25%.
        </p>
        <Quiz q="The pot is $30 and your opponent bets $30. What equity does a call need?" options={['25%', '33%', '50%']} answer="33%" why="You call $30 into a $90 pot: 30 ÷ 90." />
      </>
    ),
  },
  {
    title: 'Ranges and hand notation',
    body: (
      <>
        <p>
          You can't see your opponent's cards, so you think about every hand they could have: their <strong>range</strong>. Ranges are written in a short notation:
        </p>
        <div className="stack">
          <Term k="AKs">Ace-king suited: both cards the same suit.</Term>
          <Term k="AKo">Ace-king offsuit: different suits.</Term>
          <Term k="77">A pair of sevens.</Term>
          <Term k="22+">Every pair, twos and up.</Term>
          <Term k="ATo+">AT, AJ, AQ and AK offsuit.</Term>
        </div>
        <Quiz q="What is KQs?" options={['King-queen, same suit', 'King-queen, different suits', 'Any king-queen']} answer="King-queen, same suit" why="The s means suited." />
      </>
    ),
  },
  {
    title: 'Words you will see',
    body: (
      <div className="stack">
        <Term k="3-bet">The first re-raise: a raise over someone's raise.</Term>
        <Term k="Implied odds">Money you expect to win on later streets when your draw hits.</Term>
        <Term k="Semi-bluff">Betting a draw: you win if they fold, and can still hit if they call.</Term>
        <Term k="Fold equity">The extra you win from the times your bet makes them fold.</Term>
        <Term k="Nuts">The best possible hand on this board.</Term>
        <Term k="Blocker">A card you hold that makes some of their hands impossible.</Term>
        <Term k="VPIP · PFR">How often a player puts money in, and raises, before the flop.</Term>
        <Term k="Tight · Loose">Plays few hands, or many.</Term>
        <Term k="Passive · Aggressive">Mostly calls, or mostly bets and raises.</Term>
      </div>
    ),
  },
];

export default function HoldemTutorial() {
  return <TutorialShell game="holdem" steps={STEPS} hub="/poker" />;
}
