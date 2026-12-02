import type { ReactNode } from 'react';

const CARD = /((?:10|[2-9TJQKA])[♠♥♦♣])/g;

/** Text with every card ("A♥", "10♣") drawn as a small card chip: red hearts and diamonds, black spades and clubs. */
export function SuitText({ text }: { text: string }): ReactNode {
  const parts = text.split(CARD);
  return parts.map((p, i) =>
    i % 2 === 1 ? (
      <span key={i} className={`ctext ${/[♥♦]/.test(p) ? 'red' : 'black'}`}>
        {p.replace(/^T/, '10')}
      </span>
    ) : (
      p
    ),
  );
}
