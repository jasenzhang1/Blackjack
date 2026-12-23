import { lazy, Suspense, useEffect, useState } from 'react';
import { AccountButton } from './components/Account';
import { GuestReminder } from './components/GuestReminder';
import { RulesDialog, SettingsButtons } from './components/RulesDialog';
import { Link, useRoute } from './router';
import { useSettings } from './state/settings';
import { TUTORIALS, TUTORIAL_PATHS, gameOf, needsTutorial, redirectToTutorial } from './state/tutorial';

const Home = lazy(() => import('./pages/Home'));
const BlackjackHub = lazy(() => import('./pages/Games').then((m) => ({ default: m.BlackjackHub })));
const HoldemHub = lazy(() => import('./pages/Games').then((m) => ({ default: m.HoldemHub })));
const StrategyChart = lazy(() => import('./pages/StrategyChart'));
const MistakeChart = lazy(() => import('./pages/MistakeChart'));
const GridQuiz = lazy(() => import('./pages/GridQuiz'));
const Trainer = lazy(() => import('./pages/Trainer'));
const MemoryTricksPage = lazy(() => import('./pages/MemoryTricksPage'));
const LearnCounting = lazy(() => import('./pages/LearnCounting'));
const Drills = lazy(() => import('./pages/Drills'));
const WatchCount = lazy(() => import('./pages/WatchCount'));
const CountPlay = lazy(() => import('./pages/CountPlay'));
const Casino = lazy(() => import('./pages/Casino'));
const Reports = lazy(() => import('./pages/Reports'));
const RulesLab = lazy(() => import('./pages/RulesLab'));
const RulesExplained = lazy(() => import('./pages/RulesExplained'));
const Tutorial = lazy(() => import('./pages/Tutorial'));
const HoldemTutorial = lazy(() => import('./pages/holdem/Tutorial'));
const HouseEdge = lazy(() => import('./pages/HouseEdge'));
const MathPage = lazy(() => import('./pages/MathPage'));
const About = lazy(() => import('./pages/About'));
const Contact = lazy(() => import('./pages/Contact'));
const HoldemLobby = lazy(() => import('./pages/holdem/Lobby'));
const PotOdds = lazy(() => import('./pages/holdem/PotOdds'));
const ImpliedOdds = lazy(() => import('./pages/holdem/ImpliedOdds'));
const SemiBluff = lazy(() => import('./pages/holdem/SemiBluff'));
const Reading = lazy(() => import('./pages/holdem/Reading'));
const Preflop = lazy(() => import('./pages/holdem/Preflop'));
const PlayTable = lazy(() => import('./pages/holdem/Play'));
const CoachOverview = lazy(() => import('./pages/holdem/coach/Overview'));
const CoachHands = lazy(() => import('./pages/holdem/coach/Hands'));
const CoachHand = lazy(() => import('./pages/holdem/coach/HandPage'));
const CoachTrends = lazy(() => import('./pages/holdem/coach/Trends'));
const CoachChatPage = lazy(() => import('./pages/holdem/coach/Chat'));
const CoachUploads = lazy(() => import('./pages/holdem/coach/Uploads'));

const ROUTES: Record<string, React.ComponentType> = {
  '/': Home,
  '/blackjack': BlackjackHub,
  '/poker': HoldemHub,
  '/strategy': StrategyChart,
  '/strategy/mistakes': MistakeChart,
  '/strategy/quiz': GridQuiz,
  '/strategy/trainer': Trainer,
  '/strategy/tricks': MemoryTricksPage,
  '/counting/learn': LearnCounting,
  '/counting/drills': Drills,
  '/counting/watch': WatchCount,
  '/counting/play': CountPlay,
  '/play': Casino,
  '/reports': Reports,
  '/rules': RulesLab,
  '/learn/rules': RulesExplained,
  [TUTORIALS.blackjack.path]: Tutorial,
  [TUTORIALS.holdem.path]: HoldemTutorial,
  '/house-edge': HouseEdge,
  '/math': MathPage,
  '/about': About,
  '/contact': Contact,
  '/holdem': HoldemLobby,
  '/holdem/pot-odds': PotOdds,
  '/holdem/implied-odds': ImpliedOdds,
  '/holdem/semi-bluff': SemiBluff,
  '/holdem/reading': Reading,
  '/holdem/preflop': Preflop,
  '/holdem/play': PlayTable,
  '/holdem/coach': CoachOverview,
  '/holdem/coach/hands': CoachHands,
  '/holdem/coach/hand': CoachHand,
  '/holdem/coach/trends': CoachTrends,
  '/holdem/coach/chat': CoachChatPage,
  '/holdem/coach/uploads': CoachUploads,
};

const GROUPS: { label: string; prefix: string; items: { to: string; label: string }[] }[] = [
  {
    label: 'Learn',
    prefix: '/learn',
    items: [
      { to: TUTORIALS.blackjack.path, label: 'Blackjack tutorial' },
      { to: TUTORIALS.holdem.path, label: "Hold'em tutorial" },
      { to: '/learn/rules', label: 'Rules Explained' },
    ],
  },
  {
    label: 'Basic Strategy',
    prefix: '/strategy',
    items: [
      { to: '/strategy', label: 'Strategy Chart' },
      { to: '/strategy/mistakes', label: 'Mistake Chart' },
      { to: '/strategy/tricks', label: 'Memory Tricks' },
      { to: '/strategy/quiz', label: 'Grid Quiz' },
      { to: '/strategy/trainer', label: 'Table Trainer' },
    ],
  },
  {
    label: 'Counting',
    prefix: '/counting',
    items: [
      { to: '/counting/learn', label: 'Learn to Count' },
      { to: '/counting/drills', label: 'Drills' },
      { to: '/counting/watch', label: 'Watch & Count' },
      { to: '/counting/play', label: 'Count & Play' },
    ],
  },
  {
    label: 'Play',
    prefix: '/play',
    items: [
      { to: '/play', label: 'Casino' },
      { to: '/reports', label: 'Report Cards' },
    ],
  },
  {
    label: "Hold'em",
    prefix: '/holdem',
    items: [
      { to: TUTORIALS.holdem.path, label: 'Tutorial' },
      { to: '/holdem', label: 'Training rooms' },
      { to: '/holdem/preflop', label: 'Preflop ranges' },
      { to: '/holdem/pot-odds', label: 'Pot odds' },
      { to: '/holdem/implied-odds', label: 'Implied odds' },
      { to: '/holdem/semi-bluff', label: 'Semi-bluffs' },
      { to: '/holdem/reading', label: 'Reading opponents' },
      { to: '/holdem/play', label: 'Play table' },
      { to: '/holdem/coach', label: 'Poker coach' },
    ],
  },
];

/** Where the phone/tablet back button goes: a lesson returns to its game's grid, a grid to Home. */
function backTarget(path: string): { to: string; label: string } {
  if (path === '/blackjack' || path === '/poker' || path === '/about' || path === '/contact') return { to: '/', label: 'Home' };
  if (path.startsWith('/holdem')) return { to: '/poker', label: "Hold'em" };
  return { to: '/blackjack', label: 'Blackjack' };
}

function TopNav() {
  const path = useRoute();
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => setOpen(null), [path]);
  const back = backTarget(path);
  return (
    <header className="topnav no-print">
      <div className="topnav-inner">
        <Link to="/" className="brand">
          <span className="brand-mark">♠</span>
          <span className="brand-text">Blackjack Lab</span>
        </Link>
        <nav className="nav" aria-label="Main">
          {GROUPS.map((g) => (
            <div
              key={g.label}
              className={`nav-group ${open === g.label ? 'open' : ''}`}
              onMouseLeave={() => setOpen((o) => (o === g.label ? null : o))}
            >
              <button
                className={`nav-btn ${path.startsWith(g.prefix) || g.items.some((i) => i.to === path) ? 'active' : ''}`}
                aria-expanded={open === g.label}
                onClick={() => setOpen((o) => (o === g.label ? null : g.label))}
              >
                {g.label} <span aria-hidden>▾</span>
              </button>
              <div className="nav-menu">
                {g.items.map((i) => (
                  <Link key={i.to} to={i.to}>
                    {i.label}
                  </Link>
                ))}
              </div>
            </div>
          ))}
        </nav>
        <div className="topnav-right">
          {/* Phones and tablets get no dropdown menu: the home page lists every game and lesson as a button. */}
          {path !== '/' && (
            <Link to={back.to} className="btn small home-btn">
              ← {back.label}
            </Link>
          )}
          <SettingsButtons />
          <AccountButton />
        </div>
      </div>
    </header>
  );
}

export default function App() {
  const path = useRoute();
  const { rulesDialogOpen, prefs } = useSettings();
  const Page = ROUTES[path] ?? Home;
  // Re-mount the page when account data is synced in, so it shows the merged stats.
  const [syncTick, setSyncTick] = useState(0);
  useEffect(() => {
    const on = () => setSyncTick((t) => t + 1);
    window.addEventListener('bjlab-sync', on);
    return () => window.removeEventListener('bjlab-sync', on);
  }, []);
  // First visit to a game: its tutorial comes before its pages (it can be skipped). An OAuth
  // return ("?code=") is left alone so the sign-in can finish.
  const game = gameOf(path);
  const gated = game !== null && needsTutorial(game) && !window.location.search.includes('code=');
  useEffect(() => {
    if (gated && game) redirectToTutorial(game, path);
  }, [gated, game, path]);
  if (gated) return null;
  if (TUTORIAL_PATHS.includes(path)) {
    // The tutorial has the screen to itself: no menus or footer.
    return (
      <div className={`app ${prefs.reduceMotion ? 'reduce-motion' : ''}`}>
        <Suspense fallback={<div className="page muted">Loading…</div>}>
          <Page />
        </Suspense>
      </div>
    );
  }
  return (
    <div className={`app ${prefs.reduceMotion ? 'reduce-motion' : ''}`}>
      <TopNav />
      <Suspense fallback={<div className="page muted">Loading…</div>}>
        <Page key={`${path}#${syncTick}`} />
      </Suspense>
      <footer className="footer no-print">
        <nav className="footer-links" aria-label="Site">
          <Link to="/about">About</Link>
          <Link to="/house-edge">House Edge</Link>
          <Link to="/math">The Math</Link>
          <Link to="/contact">Contact</Link>
        </nav>
      </footer>
      {rulesDialogOpen && <RulesDialog />}
      <GuestReminder />
    </div>
  );
}
