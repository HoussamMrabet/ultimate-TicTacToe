# Roadmap

An honest inventory. The brief describes a multi-year commercial platform; this
is the vertical slice, built so the rest drops in without rework.

---

## Built and verified

Verified means: tests pass, or it was exercised in a browser.

| Area                | State                                                                                                                                          |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| **Game engine**     | Complete. 53 tests, 98% statement coverage. Immutable API plus a mutable search twin, cross-validated against each other over 500 random games |
| **Rules**           | Every case, including the three ambiguous ones. Documented in `GAME_RULES.md`                                                                  |
| **Serialisation**   | Canonical position strings, FNV-1a hashing, notation, replay, game verification                                                                |
| **Contracts**       | 26 tests. Full REST + socket protocol, rate-limit budgets, error catalogue                                                                     |
| **AI**              | MCTS with UCT and a heuristic rollout policy. Five tiers, ordering verified by match series (Expert beats Beginner 9+/12)                      |
| **Glicko-2**        | Reproduces the published worked example exactly (1464.06 / 151.52 / 0.05999). 14 tests                                                         |
| **Game clock**      | 14 tests. Server-authoritative, restart-safe, increment, flag-fall                                                                             |
| **Design tokens**   | WCAG contrast asserted in both themes; CSS/TS parity enforced                                                                                  |
| **Database schema** | Complete and indexed — users, games, moves, ratings, social, achievements, moderation, tournaments                                             |
| **API core**        | Config validation, fail-closed exception filter, Zod pipe, Redis locks / sliding-window limits / idempotency, Prisma                           |
| **GameService**     | Server-authoritative move application with all five integrity controls                                                                         |
| **Socket gateway**  | Handshake auth, per-message authorise/throttle/validate                                                                                        |
| **Matchmaking**     | Redis sorted sets, widening MMR bands, sweep, timeout                                                                                          |
| **SDK**             | REST + realtime clients, optimistic moves, hash reconciliation, idempotent retry                                                               |
| **Web**             | Board, GSAP motion, nonce CSP, self-hosted fonts, PWA manifest, bot practice (Web Worker) and pass-and-play — **played in a browser**          |
| **Mobile**          | Expo Router app: bot practice and pass-and-play, haptics, Keychain token storage. Verified bundling under Metro                                |
| **Infra**           | Dockerfiles, Compose, GitHub Actions, initial migration, idempotent seed, one-command `pnpm setup`                                             |

---

## Scaffolded, not finished

Structure and contracts exist; the implementations do not. None of these need
architectural change — they are listeners, controllers, and screens.

- **Auth endpoints.** Better Auth is a dependency and the contracts, session
  model, and realtime-token service are written. The controllers are not.
- **REST controllers** for games, profiles, leaderboards, and social. The SDK
  already declares the exact routes and response schemas.
- **Achievements.** Catalogue table and event hooks exist; no rules implemented.
- **Social.** Schema and contracts complete; no service layer.
- **Admin panel.** Schema, moderation contracts, and the audit table exist; no UI.
- **Notifications.** Contract and table exist; no delivery service.
- **Spectating and replay UI.** Engine support is complete (`replay()` returns
  annotated frames); no screens.
- **Mobile beyond local play.** Online screens, auth flow, offline cache.
- **Auth-dependent screens.** Profiles, leaderboards, and match history have
  contracts and schemas but no controllers behind them.
- **E2E tests.** Playwright is wired; only the manual browser pass was done.

---

## Next, in order

1. **Auth end to end.** Everything user-facing is blocked on it.
2. **Game REST controllers**, so the SDK's declared surface becomes real.
3. **Wire the web board to the socket** — the SDK is ready, the board is ready,
   the seam between them is not written.
4. **Achievement rules** as event listeners — the first real test of whether the
   event bus earns its keep.
5. **E2E coverage** of the move path, reconnection, and desync recovery.

---

## Deliberately deferred

Designed for, not built. Listed so the reasoning is not lost:

- **Tournaments.** Tables exist and are empty on purpose. Adding them later
  usually forces a `Game` schema change, and altering a table with millions of
  rows is far more expensive than carrying an empty one.
- **Clans, season pass, shop, cosmetics, quests.** All are event-bus listeners
  plus tables. None touch the rules.
- **Puzzles and opening database.** The engine already provides what they need:
  position import/export, canonical hashing, and `analyse()`.
- **Regions.** Matchmaking pool keys are built by a function rather than
  concatenated at call sites, specifically so a region segment can be added in
  one place.
- **Localisation.** No user-facing string is constructed by concatenation, which
  is the thing that usually makes retrofitting i18n painful.

---

## Known risks

- **Redlock.** The per-game lock is single-primary correct. A multi-primary
  Redis topology needs a different primitive — check before changing topology.
- **AI on the JS thread, on mobile.** Web runs the search in a Web Worker.
  React Native has none, so mobile defers behind `InteractionManager` and can
  still stutter at the top tiers on older devices; a JSI worklet would fix it.
  Server-side bot games will need a worker thread or a queue for the same reason.
- **No MFA.** ASVS L2 expects it; the session model can carry it.
- **No load testing.** The concurrency design is sound in principle and
  unmeasured in practice.
- **Hoisted `node_modules`.** Expo cannot run under pnpm's isolated layout, so
  `.npmrc` sets `node-linker=hoisted` for the whole workspace. The alternative
  is moving mobile out of the workspace entirely; that trade is written up in
  `.npmrc`.
