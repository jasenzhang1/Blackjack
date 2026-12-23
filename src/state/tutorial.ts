/**
 * First-visit tutorials, one per game. A new visitor gets a game's tutorial the first time they
 * open any of that game's pages; the home page (where they pick a game) is never gated.
 */
import { load, save } from './storage';

export type TutorialGame = 'blackjack' | 'holdem';

export const TUTORIALS: Record<TutorialGame, { path: string; key: string }> = {
  blackjack: { path: '/learn/tutorial', key: 'tutorial' },
  holdem: { path: '/learn/holdem', key: 'tutorialHoldem' },
};
export const TUTORIAL_PATHS: readonly string[] = Object.values(TUTORIALS).map((t) => t.path);

/** Set once the visitor has seen an account prompt at the end of a tutorial. */
const ACCOUNT_KEY = 'tutorialAccount';

const BLACKJACK_PREFIXES = ['/blackjack', '/strategy', '/counting', '/play', '/reports', '/rules', '/house-edge', '/math'];

/** The game a page belongs to, or null for shared pages (home, about, the rules explainer…). */
export function gameOf(path: string): TutorialGame | null {
  if (path === '/poker' || path.startsWith('/holdem')) return 'holdem';
  if (BLACKJACK_PREFIXES.some((p) => path === p || path.startsWith(`${p}/`))) return 'blackjack';
  return null;
}

/**
 * True the first time a visitor opens one of this game's pages. Anyone who had data in this
 * browser before tutorials existed (stats, settings, a signed-in session) is a returning user:
 * both tutorials are marked done for them.
 */
export function needsTutorial(game: TutorialGame): boolean {
  if (load(TUTORIALS[game].key, false)) return false;
  try {
    const keys = Object.keys(localStorage);
    const tutorialKeys = new Set([...Object.values(TUTORIALS).map((t) => `bjlab.${t.key}`), `bjlab.${ACCOUNT_KEY}`]);
    // Someone who has already met a tutorial is known; their other data doesn't make them "returning".
    if (keys.some((k) => tutorialKeys.has(k))) return true;
    const returning = keys.some(
      (k) => (k.startsWith('bjlab.') && !k.startsWith('bjlab.table.')) || (k.startsWith('sb-') && k.endsWith('-auth-token')),
    );
    if (returning) {
      for (const t of Object.values(TUTORIALS)) save(t.key, true);
      return false;
    }
  } catch {
    return false; // no storage: don't trap the visitor in a tutorial we can't remember finishing
  }
  return true;
}

export function markTutorialDone(game: TutorialGame): void {
  save(TUTORIALS[game].key, true);
}

export function accountPrompted(): boolean {
  return load(ACCOUNT_KEY, false);
}

export function markAccountPrompted(): void {
  save(ACCOUNT_KEY, true);
}

/** Sends a first-time visitor to the game's tutorial, remembering the page they asked for. */
export function redirectToTutorial(game: TutorialGame, from: string): void {
  window.location.replace(`#${TUTORIALS[game].path}?next=${encodeURIComponent(from || '/')}`);
}

/** The page a first-visit tutorial returns to, or null when the tutorial was opened from the site. */
export function tutorialNext(): string | null {
  const q = window.location.hash.split('?')[1];
  if (!q) return null;
  const next = new URLSearchParams(q).get('next');
  return next && next.startsWith('/') && !TUTORIAL_PATHS.includes(next) ? next : null;
}
