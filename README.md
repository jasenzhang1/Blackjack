# ♠ Blackjack Lab

**Learn the math. Master the count.** Blackjack Lab is a basic-strategy and card-counting
trainer that shows its work. Every play in the strategy chart opens a step-by-step expected-value
proof computed exactly for your table's rules. You can practise the count against simulated
players and take a bankroll to the tables with a live coach.

Everything runs in the browser. A combinatorial engine computes exact card-removal EVs in a Web
Worker, with no server and no precomputed tables.

## Features

| Area | What you get |
|---|---|
| **Strategy chart** (spec BS-1) | Rule-aware chart. Click any cell to see the EV of every play and a full derivation: dealer outcome table, hit/double tables with recursive drill-down, the split Markov chain, surrender, composition weighting, and a dealer-draw tree explorer. Views: plays, plays + EV, "what is at stake" (decision margin heat-map), and your weak spots. |
| **Grid quiz** (BS-2) | Fill in the whole chart (or one section) by painting or by keyboard. Strict mode also requires the fallback codes (Dh/Ds, Rh/Rs/Rp). Graded cell by cell, with links to each proof and a history of attempts. |
| **Table trainer** (BS-3) | A live table with instant grading and the EV cost of each mistake. Deals more of the hands you miss or haven't seen in a while (switch it off for a natural deal). Spots with a backup play (double, else stand) are scored and drilled as two separate decisions. Hand filters: all, hard, soft, pairs, stiffs, doubles, surrender spots, close calls, your weak spots. Optional fast "first decision only" mode. |
| **Learn to count** (CC-1) | Seven lessons with live widgets: effects of removal and Hi-Lo betting correlation (engine-computed), tag drill, running and true count, exact edge-vs-true-count chart, index-play curves showing where each index comes from, and the insurance proof. |
| **Drills** | Card tags, running-count flash cards, deck countdown, true-count conversion, hand-group cancellation. Hi-Lo, KO, Hi-Opt I/II, Omega II, Zen and Wong Halves. |
| **Watch & count** (CC-2) | One to six simulated players (basic-strategy players, tourists, counters) at 0.5–4× speed, with count checks every round, every three rounds, at random, or at the end of the shoe. |
| **Count & play** (CC-3 / 3b) | Play at the table while counting. You're graded on count checks and basic strategy and, with deviations on, on the Illustrious 18 + Fab 4 at the live true count. Report card at the end. |
| **Casino** (P-1) | A practice bankroll and table limits. The live coach can be off, on request, warn-on-mistakes (intercepts a costly play), or always on (shows the recommended play and exact EVs for the actual shoe). Report card with grade, EV lost to mistakes, and luck vs. skill. |
| **Rules lab** | Exact house edge for any rules, the exact value of every individual rule (each variant re-solved), cost per hour, and a strategy diff between any two rule sets. |
| **The math** | All the proofs, in the app and in [`docs/MATH.md`](docs/MATH.md). |
| **Hold'em training rooms** | A Texas Hold'em section (`#/holdem`) with four rooms. **Pot odds**: count outs, price the call, call or fold. **Implied odds**: break-even future winnings, stack depth, draw disguise, reverse implied odds. **Semi-bluffs**: break-even fold equity, check vs. half-pot vs. pot. **Reading opponents**: player types from HUD stats, combo counting with blockers, betting-range breakdowns with a 13×13 range grid, and exploit questions. Opponents are five modelled archetypes (nit, TAG, LAG, calling station, maniac). Every spot is graded against exact equity, enumerated over every runout and every hand in the opponent's range. |
| **Hold'em preflop ranges** | 6-max, 100bb charts for opening from every seat, facing a raise (by opener and your seat) and facing tight, standard or light 3-bettors. A hand drill (fold / call / raise, graded against the chart with the chart shown afterwards), range painting from memory (drag to paint, scored by combos), and a chart reference. |
| **Hold'em play table** | Full hands at a 6-max table ($1/$2, $200 stacks) against five bots of different types; each hand one plays you heads-up and the rest fold. The coach (off, on request, warn on mistakes, always on) follows the charts preflop. After the flop it tracks the opponent's range by Bayes' rule from their actions and values every option with a one-street look-ahead (exact equity, modelled response, then checked down; all-ins exact). Hand reviews and a session report card with the costliest mistakes. |

**Rule variations:** 1, 2, 4, 5, 6, 8 or infinite decks · S17/H17 · blackjack pays 3:2, 7:5, 6:5 or
1:1 · no, late or early surrender · double on any two, 9–11 or 10–11 · DAS on/off · split to 2/3/4
hands · resplit aces · hit split aces · US peek or European no-hole-card · penetration.

## Quick start

Requires Node.js 20+.

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # engine, simulator and grading tests (about a minute)
npm run build      # static site in dist/ (deploy anywhere, e.g. GitHub Pages)
npm run preview    # serve the production build
```

The app uses hash routing and a relative base path, so `dist/` works from any static host or
sub-path.

## Deploying (GitHub Pages)

[`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) builds the site and publishes it on
every push to `main`. One-time setup: go to the repository's **Settings → Pages → Build and
deployment** and set **Source** to **GitHub Actions**. The site is then served at
**https://jasenzhang1.github.io/Blackjack/**. To redeploy without a code change, use
**Actions → Deploy to GitHub Pages → Run workflow**.

## Accounts (optional, Supabase)

Without configuration, a Sign in button is shown but disabled and stats stay in the browser. To let
people sign in with Google or email and keep their stats across devices:

1. Create a project at [supabase.com](https://supabase.com) (the free plan is enough).
2. **SQL Editor**: paste and run [`supabase/schema.sql`](supabase/schema.sql). It creates the stats tables with row-level security.
3. **Authentication → URL Configuration**: set **Site URL** to `https://jasenzhang1.github.io/Blackjack/` and add it, plus `http://localhost:5173/`, under **Redirect URLs**.
4. **Authentication → Sign In / Providers → Google**: enable it with a Google OAuth client ID and secret.
   In [Google Cloud Console](https://console.cloud.google.com/apis/credentials), create an OAuth client of type *Web application* and add Supabase's callback URL
   (`https://<project-ref>.supabase.co/auth/v1/callback`, shown on the Google provider page) as an authorized redirect URI.
5. **Project Settings → API**: copy the Project URL and the anon (or publishable) key into [`src/supabase.config.ts`](src/supabase.config.ts) and push.

Email/password sign-in is on by default. New users must confirm their email unless you turn that off under
**Authentication → Sign In / Providers → Email**. On sign-in, this device's progress and the account's are
merged, and every later save syncs automatically.

### Poker Coach chat (optional)

The Poker Coach's chat calls Claude through a Supabase Edge Function
([`supabase/functions/poker-coach`](supabase/functions/poker-coach/index.ts)), so the Anthropic API key
never reaches the browser. Only signed-in users can use it. With the [Supabase CLI](https://supabase.com/docs/guides/cli):

```sh
supabase login
supabase link --project-ref <project-ref>
supabase secrets set ANTHROPIC_API_KEY=sk-ant-...
supabase functions deploy poker-coach
```

Each reply is billed to that Anthropic key. Uploaded hands and chats stay in the browser; only the
conversation and the hand being discussed are sent to the function.

## How the numbers are computed

* **Dealer probabilities**: exact for a finite shoe. The probability of a draw sequence depends only
  on its multiset, so each upcard's terminal dealer hands are enumerated once and then evaluated
  for any shoe with falling factorials.
* **Player EVs**: Bellman recursion over exact card-removal states (composition-dependent), with
  stand, hit, double, split (exact resplit Markov chain) and surrender.
* **The dealer peek** is handled exactly by computing `E[payoff · 1{no dealer BJ}]`. That includes the
  effect of the hidden hole card on your own draws.
* **The chart**: each total is the probability-weighted mixture of its two-card compositions,
  which gives total-dependent basic strategy.

The engine is checked against brute force (to 1e-10 or better), the published infinite-deck dealer
table, the published 6-deck chart (cell for cell), published rule effects, and Monte Carlo
simulation through the table engine. See [`docs/MATH.md`](docs/MATH.md) for the derivations and
proofs.

## Project layout

```
src/
  engine/       pure TypeScript math and game logic (no DOM)
    dealer.ts     dealer distribution (multiset formula), dealer tree
    ev.ts         player EV engine + proof explanations
    strategy.ts   chart construction, house edge, advice lookups
    counting.ts   counting systems, true count, representative shoes
    deviations.ts Illustrious 18 / Fab 4 and grading
    game.ts       step-driven table simulator; bots.ts = simulated players
  holdem/       Texas Hold'em: 7-card evaluator, exact range equity, ranges/combos,
                opponent profiles, scenario generators, room UI
  worker/       Web Worker hosting the engine + promise client and React hooks
  table/        table controller hook, table UI, session table, report card
  components/   chart grid, proof drawer, charts (SVG), KaTeX, cards, UI kit
  pages/        one file per route (pages/holdem/ for the Hold'em rooms)
  state/        rules/preferences context, progress persistence (localStorage)
tests/          Vitest suites
docs/           DESIGN.md (plan), MATH.md (proofs)
```

## Documents

* [`App Specifications.md`](App%20Specifications.md): the original requirements.
* [`docs/DESIGN.md`](docs/DESIGN.md): the plan (sitemap, screens, visual language, architecture).
* [`docs/MATH.md`](docs/MATH.md): the mathematics, with proofs.

## License

MIT. See [LICENSE](LICENSE). Practice money only. Card counting with your own brain is legal, but
casinos may refuse your action.
