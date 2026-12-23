/** The frame shared by the first-visit tutorials: step dots, skip, back/next and the account step. */
import { useEffect, useState, type ReactNode } from 'react';
import { Link, navigate } from '../router';
import { useCloud } from '../state/cloud';
import { accountPrompted, markAccountPrompted, markTutorialDone, tutorialNext, type TutorialGame } from '../state/tutorial';
import { AuthModal } from './Account';
import { useKeys } from './ui';

export type TutorialStep = { title: string; body: ReactNode };

/** One multiple-choice check. */
export function Quiz({ q, options, answer, why }: { q: ReactNode; options: string[]; answer: string; why: ReactNode }) {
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

/** A term chip with its meaning. */
export function Term({ k, children }: { k: string; children: ReactNode }) {
  return (
    <div className="tut-term">
      <span className="chip gold">{k}</span>
      <span className="text-2">{children}</span>
    </div>
  );
}

export function TutorialShell({ game, steps, hub, cls }: { game: TutorialGame; steps: TutorialStep[]; hub: string; cls?: string }) {
  const next = tutorialNext(); // set on a first visit; null when opened from the site
  const { user } = useCloud();
  // Someone who already saw the account prompt in the other game's tutorial isn't asked twice.
  const [askAccount] = useState(() => !accountPrompted());
  const last = steps.length; // index of the account step, after the lessons
  const [step, setStep] = useState(0);
  const [auth, setAuth] = useState<'signin' | 'create' | null>(null);
  const [warned, setWarned] = useState(false);

  const finish = () => {
    markTutorialDone(game);
    if (step === last || user) markAccountPrompted();
    if (next) window.location.replace(`#${next}`);
    else navigate(hub);
  };

  // Signing in on a first visit (in the dialog, or back from Google's redirect) ends the tutorial.
  useEffect(() => {
    if (next && user) finish();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  const showAccount = Boolean(next) && !user && askAccount;
  const go = (s: number) => {
    if (s >= last && !showAccount && !user) return finish();
    setStep(Math.max(0, Math.min(last, s)));
    window.scrollTo({ top: 0 });
  };
  // On a first visit, skipping still ends on the account step; from the site it just leaves.
  const skip = () => (showAccount ? go(last) : finish());

  useKeys(
    (k) => {
      if (auth) return;
      if (k === 'arrowright' && step < last) go(step + 1);
      if (k === 'arrowleft' && step > 0) go(step - 1);
    },
    [step, auth],
  );

  const lesson = step < last ? steps[step] : null;
  const dots = showAccount || user ? last + 1 : last;

  return (
    <div className={`tutorial ${cls ?? ''}`}>
      <header className="tut-top">
        <span className="brand">
          <span className="brand-mark">♠</span>
          <span className="brand-text">Blackjack Lab</span>
        </span>
        <div className="tut-dots" aria-hidden>
          {Array.from({ length: dots }, (_, i) => (
            <span key={i} className={i === step ? 'on' : i < step ? 'done' : ''} />
          ))}
        </div>
        {step < last ? (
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
              {step + 1} / {steps.length}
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

      <footer className="tut-foot">
        {step < last ? (
          <>
            <button className="btn" onClick={() => go(step - 1)} disabled={step === 0}>
              ← Back
            </button>
            <button className="btn primary" onClick={() => go(step + 1)}>
              {step === last - 1 ? 'Finish' : 'Next →'}
            </button>
          </>
        ) : (
          <>
            <button className="btn" onClick={() => go(last - 1)}>
              ← Back
            </button>
            {!next && (
              <Link to={hub} className="btn ghost">
                Close
              </Link>
            )}
          </>
        )}
      </footer>

      {auth && <AuthModal initialMode={auth} onClose={() => setAuth(null)} />}
    </div>
  );
}
