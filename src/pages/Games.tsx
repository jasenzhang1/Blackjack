import { Link } from '../router';
import { useSettings } from '../state/settings';

type Tile = { to: string; label: string; icon: string };
type Group = { label: string; tiles: Tile[] };

const BLACKJACK: Group[] = [
  {
    label: 'Start Here',
    tiles: [
      { to: '/learn/tutorial', label: 'Tutorial', icon: '▶' },
      { to: '/learn/rules', label: 'Rules Explained', icon: '§' },
    ],
  },
  {
    label: 'Basic Strategy',
    tiles: [
      { to: '/strategy', label: 'Strategy Chart', icon: '▦' },
      { to: '/strategy/mistakes', label: 'Mistake Chart', icon: '✕' },
      { to: '/strategy/tricks', label: 'Memory Tricks', icon: '✎' },
      { to: '/strategy/quiz', label: 'Grid Quiz', icon: '?' },
      { to: '/strategy/trainer', label: 'Table Trainer', icon: '♠' },
    ],
  },
  {
    label: 'Card Counting',
    tiles: [
      { to: '/counting/learn', label: 'Learn to Count', icon: '+1' },
      { to: '/counting/drills', label: 'Drills', icon: '⏱' },
      { to: '/counting/watch', label: 'Watch & Count', icon: '◉' },
      { to: '/counting/play', label: 'Count & Play', icon: '♦' },
    ],
  },
  {
    label: 'Play',
    tiles: [
      { to: '/play', label: 'Casino', icon: '$' },
      { to: '/reports', label: 'Report Cards', icon: 'A+' },
      { to: '/rules', label: 'Rules Lab', icon: '±' },
      { to: '/math', label: 'The Math', icon: '∑' },
    ],
  },
];

const HOLDEM: Group[] = [
  {
    label: 'Learn',
    tiles: [
      { to: '/learn/holdem', label: 'Tutorial', icon: '▶' },
      { to: '/holdem', label: 'Training Rooms', icon: '⌂' },
      { to: '/holdem/preflop', label: 'Preflop Ranges', icon: '▤' },
      { to: '/holdem/pot-odds', label: 'Pot Odds', icon: '%' },
      { to: '/holdem/implied-odds', label: 'Implied Odds', icon: '↗' },
      { to: '/holdem/semi-bluff', label: 'Semi-Bluffs', icon: '↯' },
      { to: '/holdem/reading', label: 'Reading Opponents', icon: '◎' },
    ],
  },
  {
    label: 'Play',
    tiles: [
      { to: '/holdem/play', label: 'Play Table', icon: '♣' },
      { to: '/holdem/coach', label: 'Poker Coach', icon: '✦' },
    ],
  },
];

function Hub({ name, suit, cls, groups, extra }: { name: string; suit: string; cls: string; groups: Group[]; extra?: React.ReactNode }) {
  return (
    <main className={`page hub ${cls}`}>
      <h1>
        <span className="hub-suit" aria-hidden>{suit}</span> {name}
      </h1>
      {groups.map((g, gi) => (
        <section key={g.label}>
          <h3>{g.label}</h3>
          <div className="app-grid">
            {g.tiles.map((t) => (
              <Link key={t.to} to={t.to} className="app-tile">
                <span className="app-icon" aria-hidden>{t.icon}</span>
                {t.label}
              </Link>
            ))}
            {gi === groups.length - 1 && extra}
          </div>
        </section>
      ))}
    </main>
  );
}

export function BlackjackHub() {
  const { openRules } = useSettings();
  return (
    <Hub
      name="Blackjack"
      suit="♠"
      cls="bj"
      groups={BLACKJACK}
      extra={
        <button className="app-tile" onClick={openRules}>
          <span className="app-icon" aria-hidden>⚙</span>
          Table Rules
        </button>
      }
    />
  );
}

export function HoldemHub() {
  return <Hub name="Texas Hold'em" suit="♣" cls="he" groups={HOLDEM} />;
}
