# Ultimate Tic-Tac-Toe

Nine boards inside one. Your move decides where your opponent plays next.

Play a friend on one screen, or a bot that runs entirely in your browser. No
account, no server, no database.

---

## Run it

```bash
npm install
npm run dev
```

Open **http://localhost:3000**.

| Route         | What it is                             |
| ------------- | -------------------------------------- |
| `/`           | The rules, in one sentence             |
| `/play/ai`    | Play the bot — five difficulty tiers   |
| `/play/local` | Pass and play — two people, one screen |

---

## Deploy to Vercel

Push this directory to GitHub, then import it at
[vercel.com/new](https://vercel.com/new). Everything is auto-detected:

| Setting               | Value                    |
| --------------------- | ------------------------ |
| Framework             | Next.js (detected)       |
| Build command         | `next build` (detected)  |
| Install command       | `npm install` (detected) |
| Environment variables | **none**                 |

There is nothing to configure because there is nothing to connect to. The game
runs in the browser.

---

## How the game works

**The rules live in one place.** `src/game/engine` is a pure, dependency-free
module that decides what is legal — nothing else in the app is allowed an
opinion. The board renders from it, the bot searches with it, and every rule
test exercises it directly.

**The board is a bitboard.** Each of the nine sub-boards is a pair of 9-bit
masks, and wins are detected with a 512-entry lookup table built once at load.
That is why the bot can run thousands of simulated games per move without
noticeable delay.

**The bot is Monte Carlo Tree Search.** Ultimate Tic-Tac-Toe has no reliable
static evaluation — the value of a move depends on where the forced-board chain
leads, which a shallow heuristic cannot see. MCTS sidesteps that by playing
positions out to the end and counting. Difficulty is two independent dials:
search budget sets ceiling strength, and a deliberate blunder rate sets
consistency, because a beginner's defining trait is the occasional real mistake
rather than uniformly mediocre play.

**It runs in a Web Worker.** At the higher tiers the search takes seconds. On
the main thread that is not a slow reply, it is a frozen tab — and the
"thinking" indicator never even paints, because the frame that would draw it is
blocked by the search itself.

---

## The design

Dark-first, because this is a game people play at night. The two players are
opposed inks — warm `ember` for X, cool `frost` for O — separated by lightness
as well as hue, and additionally by shape (a cross and a ring), so the board
still reads if colour is lost.

**The one real risk it takes:** sub-boards you cannot play in visibly recede.
Most game interfaces refuse to de-emphasise any information. Here the recession
_is_ the forced-board rule being drawn, and a lit trace runs from the cell you
just played to the board it sends your opponent to. That is the single rule
newcomers find hard, so it is shown rather than explained.

Ownership never drives dimming — only playability. A won board keeps full
contrast, because who owns which square is the most important fact on screen.

Palette, type, motion, and accessibility rules live in `src/game/tokens.ts` and
`src/styles/theme.css`, and a test asserts the two stay in step and that every
colour pair clears WCAG AA in both themes.

---

## Tests

```bash
npm test
```

82 tests. The interesting ones:

- **Rules** — every case including the three the popular descriptions disagree
  on (see below), plus 500 random games cross-checked between the engine's
  immutable API and its faster search-only twin.
- **Bot** — that it finds a free win, blocks an immediate threat, is
  deterministic given a seed, and never returns an illegal move.
- **Board** — that legality gates input, that spectators cannot play, and that
  every square has an accessible name carrying its coordinate and availability.
- **Design tokens** — contrast ratios and light/dark parity.

---

## The ruleset

Ultimate Tic-Tac-Toe has no governing body, and descriptions disagree on three
points. This implementation:

1. **Sent to a finished board?** The constraint lifts — play in any open board.
2. **A sub-board fills with no winner?** Drawn, and it counts for neither side.
3. **May a freed player play into a closed board?** No. Allowing it would let
   someone pass their turn in all but name, sending the opponent wherever they
   like while conceding nothing.

Squares are written in absolute notation: files `a`–`i` left to right, ranks
`1`–`9` top to bottom. The centre of the centre board is `e5`.

---

## Layout

```
src/
  app/            routes: home, /play/ai, /play/local
  components/     board, sub-board, marks, side rails
  hooks/          GSAP motion; the bot's worker client
  workers/        the AI, on its own thread
  game/
    engine/       the rules — pure, no dependencies
    ai/           MCTS search and rollout policy
    tokens.ts     the design system
  middleware.ts   per-request nonce CSP
```

---

## Provenance

Extracted from a larger monorepo that also contains a server-authoritative
multiplayer backend (NestJS, Postgres, Redis, Socket.IO) and a React Native
app. The engine, the AI, and the design tokens here are the same source that
server runs — vendored into `src/game/` so this app builds on its own.

Online play is not part of this build.

---

## Licence

Unlicensed. All rights reserved.
