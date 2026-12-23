import { useEffect, useState, type ReactNode } from 'react';
import { AuthModal } from '../components/Account';
import { HandView, PlayingCard } from '../components/PlayingCard';
import { Tag, useKeys } from '../components/ui';
import { faceRank, type Card, type Face, type Suit } from '../engine/cards';
import { Link, navigate } from '../router';
import { useCloud } from '../state/cloud';
import { markTutorialDone, tutorialNext } from '../state/tutorial';

let nextId = 1;
const c = (face: Face, suit: Suit): Card => ({ id: nextId++, face, suit, rank: faceRank(face) });

/** A small felt with an optional dealer hand above the player's hand. */
function Felt({ dealer, you, holeDown, note }: { dealer?: Card[]; you?: Card[]; holeDown?: boolean; note?: ReactNode }) {
  return (
    <div className="tut-felt">
      {dealer && (
        <div className="tut-seat">
          <span className="tut-label">Dealer</span>
          <HandView cards={dealer} holeDown={holeDown} showTotal={!holeDown} size="sm" spread />
        </div>
      )}
      {you && (
        <div className="tut-seat">
          <span className="tut-label">You</span>
          <HandView cards={you} size="sm" spread />
        </div>
      )}
      {note && <div className="tut-note">{note}</div>}
    </div>
  );
}

/** One multiple-choice check. */
function Quiz({ q, options, answer, why }: { q: ReactNode; options: string[]; answer: string; why: ReactNode }) {
  const [pick, setPick] = useState<string | null>(null);
  return (
    <div className="tut-quiz">
      <div className="tut-q">{q}</div>
      <div className="row tight">
        {options.map((o) => (
          <button key={o} className={`btn ${pick === o ? (o === answer ? 'right' : 'wrong') : ''}`} onClick={() => setPick(o)} disabled={pick === answer}>
            {o}
          </button>
        ))}
      </div>
      {pick && <div className={`small ${pick === answer ? 'good' : 'bad'}`}>{pick === answer ? <>Right. {why}</> : 'Not quite. Try again.'}</div>}
    </div>
  );
}

function Move({ a, name, children }: { a: string; name: string; children: ReactNode }) {
  return (
    <div className="tut-move">
      <Tag a={a} />
      <div>
        <strong>{name}</strong>
        <div className="text-2">{children}</div>
      </div>
    </div>
  );
}

function Term({ k, children }: { k: string; children: ReactNode }) {
  return (
    <div className="tut-term">
      <span className="chip gold">{k}</span>
      <span className="text-2">{children}</span>
    </div>
  );
}

type Step = { title: string; body: ReactNode };

const STEPS: Step[] = [
  {
    title: 'The goal',
    body: (
      <>
        <p>You play against the dealer, not the other players. Get a higher total than the dealer without going over 21.</p>
        <p>Go over 21 and you <strong>bust</strong>: you lose straight away.</p>
        <Felt dealer={[c('10', 'C'), c('7', 'D')]} you={[c('K', 'S'), c('9', 'H')]} note="19 beats 17. You win." />
      </>
    ),
  },
  {
    title: 'Card values',
    body: (
      <>
        <div className="tut-values">
          <div>
            <div className="tut-cards">
              <PlayingCard card={c('2', 'H')} size="sm" />
              <PlayingCard card={c('7', 'C')} size="sm" />
              <PlayingCard card={c('10', 'D')} size="sm" />
            </div>
            <strong>2–10</strong>
            <span className="muted">The number</span>
          </div>
          <div>
            <div className="tut-cards">
              <PlayingCard card={c('J', 'S')} size="sm" />
              <PlayingCard card={c('Q', 'H')} size="sm" />
              <PlayingCard card={c('K', 'C')} size="sm" />
            </div>
            <strong>J Q K</strong>
            <span className="muted">10</span>
          </div>
          <div>
            <div className="tut-cards">
              <PlayingCard card={c('A', 'D')} size="sm" />
            </div>
            <strong>Ace</strong>
            <span className="muted">1 or 11</span>
          </div>
        </div>
        <p>Suits don't matter. Your total is the sum of your cards.</p>
        <Quiz q="Queen + 8 = ?" options={['8', '18', '28']} answer="18" why="A queen counts 10." />
      </>
    ),
  },
  {
    title: 'Soft and hard hands',
    body: (
      <>
        <p>
          A hand with an ace counted as 11 is <strong>soft</strong>. One more card can't bust it: if you go over 21, the ace just drops to 1.
        </p>
        <p>
          Any other hand is <strong>hard</strong>.
        </p>
        <div className="tut-pair">
          <Felt you={[c('A', 'H'), c('6', 'S')]} note="Soft 17 (7 or 17)" />
          <Felt you={[c('A', 'H'), c('6', 'S'), c('9', 'C')]} note="Draw a 9: hard 16" />
        </div>
        <Quiz q="Ace + 5 is…" options={['Soft 16', 'Hard 16', 'Hard 6']} answer="Soft 16" why="The ace counts 11, so it's 16, and it's soft." />
      </>
    ),
  },
  {
    title: 'Blackjack',
    body: (
      <>
        <p>
          An ace and a 10-value card as your first two cards is a <strong>blackjack</strong> (also called a <strong>natural</strong>). It beats every other hand, even a 21 made with
          more cards.
        </p>
        <Felt you={[c('A', 'S'), c('J', 'D')]} />
        <p>
          A blackjack usually pays <strong>3:2</strong>: bet $10, win $15. Some tables pay only <strong>6:5</strong> ($12). Avoid them.
        </p>
      </>
    ),
  },
  {
    title: 'The deal',
    body: (
      <>
        <p>Everyone bets, then gets two cards face up.</p>
        <p>
          The dealer gets one card face up, the <strong>upcard</strong>, and one face down, the <strong>hole card</strong>. You decide what to do based on your hand and the upcard.
        </p>
        <Felt dealer={[c('6', 'H'), c('K', 'S')]} holeDown you={[c('8', 'C'), c('4', 'D')]} note="Upcard 6 · hole card hidden · you have 12" />
      </>
    ),
  },
  {
    title: 'Your moves',
    body: (
      <div className="stack">
        <Move a="H" name="Hit">
          Take another card. Repeat as often as you like.
        </Move>
        <Move a="S" name="Stand">
          Keep your total and end your turn.
        </Move>
        <Move a="D" name="Double down">
          Double your bet and take exactly one more card. Only on your first two cards.
        </Move>
        <Move a="P" name="Split">
          Two cards of the same rank? Make them two hands, with a second equal bet, and play each one.
        </Move>
        <Move a="R" name="Surrender">
          Give up the hand and get half your bet back. Only as your first move, and not every casino allows it.
        </Move>
      </div>
    ),
  },
  {
    title: "The dealer's turn",
    body: (
      <>
        <p>When every player is done, the dealer turns over the hole card and plays by a fixed rule: draw until the total is 17 or more.</p>
        <p>The dealer never chooses. The only variation is soft 17: some tables make the dealer stand on it (S17), some make the dealer hit (H17).</p>
        <div className="tut-pair">
          <Felt dealer={[c('6', 'H'), c('K', 'S')]} note="16: must hit" />
          <Felt dealer={[c('6', 'H'), c('K', 'S'), c('5', 'D')]} note="21: stands" />
        </div>
      </>
    ),
  },
  {
    title: 'Who wins',
    body: (
      <>
        <ul className="tut-list">
          <li>
            <strong>You bust:</strong> you lose, even if the dealer busts later. You play first, and that's the casino's edge.
          </li>
          <li>
            <strong>Dealer busts:</strong> every hand still in play wins.
          </li>
          <li>
            <strong>Higher total wins.</strong> A win pays 1:1: bet $10, win $10.
          </li>
          <li>
            <strong>Same total:</strong> a <strong>push</strong>. You get your bet back.
          </li>
        </ul>
        <Quiz q="You have 18, the dealer has 18." options={['You win', 'Push', 'You lose']} answer="Push" why="A tie returns your bet." />
      </>
    ),
  },
  {
    title: 'Insurance',
    body: (
      <>
        <p>
          When the dealer's upcard is an ace, you're offered <strong>insurance</strong>: a side bet of half your bet that pays 2:1 if the dealer has blackjack.
        </p>
        <Felt dealer={[c('A', 'C'), c('9', 'H')]} holeDown note="Insurance?" />
        <p>
          It loses money in the long run. Basic strategy always declines it, including <strong>even money</strong> (insurance when you have a blackjack).
        </p>
      </>
    ),
  },
  {
    title: 'Basic strategy',
    body: (
      <>
        <p>
          For every hand against every upcard there is one best move. The table of those moves is <strong>basic strategy</strong>.
        </p>
        <p>
          Play it perfectly at a good table and the casino keeps well under 1% of what you bet. That cut is the <strong>house edge</strong>.
        </p>
        <p>
          <strong>Card counting</strong> goes further: track which cards are left, and bet more when the rest of the shoe favours you.
        </p>
        <p className="muted">This site teaches both, with the math behind every move.</p>
      </>
    ),
  },
  {
    title: 'Table rules',
    body: (
      <>
        <p>Every casino tweaks the rules, and each tweak moves the house edge. You'll see these on table signs and in this site's Table rules.</p>
        <div className="stack">
          <Term k="3:2 · 7:5 · 6:5">What a blackjack pays. 3:2 is the good one.</Term>
          <Term k="S17 · H17">The dealer stands on soft 17, or hits it.</Term>
          <Term k="DAS">Double after split: you may double on a hand made by splitting.</Term>
          <Term k="Surrender">Whether you may give up half your bet.</Term>
          <Term k="Decks">How many decks are shuffled together in the shoe. Fewer is better for you.</Term>
        </div>
        <p className="muted" style={{ marginTop: 14 }}>
          Every rule, with examples: Blackjack → Rules Explained.
        </p>
      </>
    ),
  },
];

const LAST = STEPS.length; // the account step comes after the lessons

export default function Tutorial() {
  const next = tutorialNext(); // set on a first visit; null when opened from the site
  const { user } = useCloud();
  const [step, setStep] = useState(0);
  const [auth, setAuth] = useState<'signin' | 'create' | null>(null);
  const [warned, setWarned] = useState(false);

  const finish = () => {
    markTutorialDone();
    if (next) window.location.replace(`#${next}`);
    else navigate('/blackjack');
  };

  // Signing in on a first visit (in the dialog, or back from Google's redirect) ends the tutorial.
  useEffect(() => {
    if (next && user) finish();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  const go = (s: number) => {
    setStep(Math.max(0, Math.min(LAST, s)));
    window.scrollTo({ top: 0 });
  };
  // On a first visit, skipping still ends on the account step; from the site it just leaves.
  const skip = () => (next && !user ? go(LAST) : finish());

  useKeys(
    (k) => {
      if (auth) return;
      if (k === 'arrowright' && step < LAST) go(step + 1);
      if (k === 'arrowleft' && step > 0) go(step - 1);
    },
    [step, auth],
  );

  const lesson = step < LAST ? STEPS[step] : null;

  return (
    <div className="tutorial">
      <header className="tut-top">
        <span className="brand">
          <span className="brand-mark">♠</span>
          <span className="brand-text">Blackjack Lab</span>
        </span>
        <div className="tut-dots" aria-hidden>
          {[...STEPS, null].map((_, i) => (
            <span key={i} className={i === step ? 'on' : i < step ? 'done' : ''} />
          ))}
        </div>
        {step < LAST ? (
          <button className="btn small ghost" onClick={skip}>
            Skip tutorial
          </button>
        ) : (
          <span />
        )}
      </header>

      <main className="tut-body">
        {lesson ? (
          <>
            <div className="tut-step muted small">
              {step + 1} / {STEPS.length}
            </div>
            <h1>{lesson.title}</h1>
            <div key={step} className="tut-content">
              {lesson.body}
            </div>
          </>
        ) : user ? (
          <>
            <h1>You're ready</h1>
            <p className="text-2">Signed in as {user.email ?? user.name}. Your progress is saved to your account.</p>
            <div className="row" style={{ marginTop: 20 }}>
              <button className="btn primary big" onClick={finish}>
                Start
              </button>
            </div>
          </>
        ) : (
          <>
            <h1>Save your progress</h1>
            <p className="text-2">Create a free account to keep your stats, mistakes and sessions on every device.</p>
            <div className="stack tut-account">
              <button className="btn primary big" onClick={() => setAuth('create')}>
                Create account
              </button>
              <button className="btn big" onClick={() => setAuth('signin')}>
                I have an account
              </button>
              {!warned ? (
                <button className="btn ghost" onClick={() => setWarned(true)}>
                  Skip for now
                </button>
              ) : (
                <div className="callout bad">
                  <strong>Your progress won't be saved.</strong> Without an account it stays only in this browser, and it's gone if you clear your browsing data or switch
                  devices.
                  <div className="row" style={{ marginTop: 12 }}>
                    <button className="btn" onClick={finish}>
                      Continue without an account
                    </button>
                  </div>
                </div>
              )}
            </div>
          </>
        )}
      </main>

      {step < LAST && (
        <footer className="tut-foot">
          <button className="btn" onClick={() => go(step - 1)} disabled={step === 0}>
            ← Back
          </button>
          <button className="btn primary" onClick={() => go(step + 1)}>
            {step === LAST - 1 ? 'Finish' : 'Next →'}
          </button>
        </footer>
      )}
      {step === LAST && (
        <footer className="tut-foot">
          <button className="btn" onClick={() => go(LAST - 1)}>
            ← Back
          </button>
          {!next && (
            <Link to="/blackjack" className="btn ghost">
              Close
            </Link>
          )}
        </footer>
      )}

      {auth && <AuthModal initialMode={auth} onClose={() => setAuth(null)} />}
    </div>
  );
}
