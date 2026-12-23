/** First-visit tutorial: whether to show it, and where to go when it ends. */
import { load, save } from './storage';

const KEY = 'tutorial';
export const TUTORIAL_PATH = '/learn/tutorial';

/**
 * True on a visitor's first visit. Anyone who already has data in this browser (stats, settings,
 * a signed-in session) is a returning user: they're marked done and never see it.
 */
export function needsTutorial(): boolean {
  if (load(KEY, false)) return false;
  try {
    const returning = Object.keys(localStorage).some(
      (k) => (k.startsWith('bjlab.') && !k.startsWith('bjlab.table.')) || (k.startsWith('sb-') && k.endsWith('-auth-token')),
    );
    if (returning) {
      save(KEY, true);
      return false;
    }
  } catch {
    return false; // no storage: don't trap the visitor in a tutorial we can't remember finishing
  }
  return true;
}

export function tutorialDone(): boolean {
  return load(KEY, false);
}

export function markTutorialDone(): void {
  save(KEY, true);
}

/** Sends a first-time visitor to the tutorial, remembering the page they asked for. */
export function redirectToTutorial(from: string): void {
  const next = from && from !== TUTORIAL_PATH ? from : '/';
  window.location.replace(`#${TUTORIAL_PATH}?next=${encodeURIComponent(next)}`);
}

/** The page a first-visit tutorial returns to, or null when the tutorial was opened from the site. */
export function tutorialNext(): string | null {
  const q = window.location.hash.split('?')[1];
  if (!q) return null;
  const next = new URLSearchParams(q).get('next');
  return next && next.startsWith('/') ? next : null;
}
