import { PlayingCard } from '../components/PlayingCard';
import type { Card } from '../engine/cards';
import { Link } from '../router';

const card = (id: number, face: Card['face'], suit: Card['suit'], rank: Card['rank']): Card => ({ id, face, suit, rank });

const DOORS: { to: string; name: string; cls: string; cards: [Card, Card] }[] = [
  { to: '/blackjack', name: 'Blackjack', cls: 'bj', cards: [card(1, 'A', 'S', 1), card(2, 'K', 'H', 10)] },
  { to: '/poker', name: "Texas Hold'em", cls: 'he', cards: [card(3, 'A', 'C', 1), card(4, 'A', 'D', 1)] },
];

/** Home: one door per game. Each door opens that game's page grid (see Games.tsx). */
export default function Home() {
  return (
    <main className="doors">
      {DOORS.map((d) => (
        <Link key={d.to} to={d.to} className={`door ${d.cls}`}>
          <div className="door-cards" aria-hidden>
            {d.cards.map((c) => (
              <PlayingCard key={c.id} card={c} />
            ))}
          </div>
          <h2>{d.name}</h2>
        </Link>
      ))}
    </main>
  );
}
