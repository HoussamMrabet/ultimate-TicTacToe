# Ultimate Tic-Tac-Toe

Nine boards inside one. Your move decides where your opponent plays next.

A server-authoritative multiplayer platform for Ultimate Tic-Tac-Toe, on web and
mobile, built as a TypeScript monorepo.

---

## Run it on the web

**Fastest path — playable in about 30 seconds, no database, no account:**

```bash
pnpm install
pnpm dev:web
```

Open **http://localhost:3000** and pick either:

- **Play the bot** (`/play/ai`) — five difficulty tiers, search runs in a Web Worker
- **Pass and play** (`/play/local`) — two people, one screen

Both run the game engine entirely in your browser. No server is involved, which
is why they work before any of the setup below.

**Full stack — API, Postgres, and Redis as well:**

```bash
pnpm setup     # installs, writes env files, starts Docker, migrates, seeds
pnpm dev       # API on :4000, web on :3000
```

`pnpm setup` is safe to re-run; it never overwrites a file you already have. It
will tell you to generate an auth secret — do that once:

```bash
openssl rand -base64 48        # paste into AUTH_SECRET in .env
```

Check the API came up:

```bash
curl localhost:4000/health          # {"status":"ok"}
curl localhost:4000/health/ready    # {"status":"ok","checks":{"database":true,"cache":true}}
```

`pnpm db:studio` opens a browser UI over the seeded data (three players and a
real 49-move game).

> Online multiplayer is not wired up yet — the socket layer and SDK are built
> and tested, but the auth and game REST controllers are not. The home page
> deliberately does not link to it. See the [roadmap](docs/ROADMAP.md).

---

## Run it on mobile

Needs the [Expo Go](https://expo.dev/go) app on your phone, or a simulator.

```bash
pnpm dev:mobile
```

Then either scan the QR code with Expo Go, or press `i` for the iOS simulator /
`a` for an Android emulator in the terminal that opens.

You get the same two offline modes as the web app — **Play the bot** and **Pass
and play** — sharing the same engine, the same AI, and the same design tokens.

Phone and computer must be on the same network. If the QR code will not connect,
`pnpm dev:mobile -- --tunnel` routes around it.

> On mobile the AI search runs on the JS thread (React Native has no Web
> Worker), deferred behind `InteractionManager` so the UI paints first. The
> higher tiers can still stutter briefly on older devices.

---

## Troubleshooting

| Symptom                                      | Cause and fix                                                                                      |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `AUTH_SECRET must be at least 32 characters` | Generate one: `openssl rand -base64 48`, paste into `.env`. Config is validated at boot on purpose |
| `Can't reach database server`                | `pnpm infra:up`, then `docker compose ps` to confirm both are healthy                              |
| Port 3000 or 4000 in use                     | `PORT=4001 pnpm dev:api`, or stop whatever holds it                                                |
| Metro fails to resolve a module              | `pnpm install` from the repo root — mobile relies on the hoisted layout set in `.npmrc`            |
| Schema changed and Prisma complains          | `pnpm db:reset` wipes and re-seeds the local database                                              |

---

## Layout

```
packages/
  engine/      the rules. pure, immutable, zero dependencies
  contracts/   Zod schemas for every REST body and socket frame
  ai/          MCTS opponent, shared by the server and offline mobile
  sdk/         typed REST + realtime client, shared by web and mobile
  tokens/      design tokens → Tailwind theme + React Native objects
  config/      shared tsconfig / eslint presets
apps/
  api/         NestJS · Prisma · Postgres · Redis · Socket.IO
  web/         Next.js 15 · React 19 · Tailwind v4 · GSAP
  mobile/      Expo · Expo Router · NativeWind
```

**The engine is the centre of the design.** The server runs it as the authority,
both clients run the same bytes to render moves optimistically, and the AI
searches with it. One implementation of the rules means the client and server
cannot disagree about what is legal — which removes an entire class of cheat
rather than defending against it.

---

## Commands

| Command                                                  | Does                                                  |
| -------------------------------------------------------- | ----------------------------------------------------- |
| `pnpm setup`                                             | Install, write env files, start Docker, migrate, seed |
| `pnpm dev`                                               | API + web in watch mode                               |
| `pnpm dev:web` / `dev:api` / `dev:mobile`                | One app at a time                                     |
| `pnpm build`                                             | Build all packages and apps                           |
| `pnpm test`                                              | Fast test suite                                       |
| `pnpm typecheck`                                         | Strict TypeScript across the workspace                |
| `pnpm lint`                                              | ESLint                                                |
| `pnpm --filter @utt/ai test:strength`                    | Bot-vs-bot match series (~2 min)                      |
| `pnpm infra:up` / `infra:down`                           | Postgres + Redis                                      |
| `pnpm db:migrate` / `db:seed` / `db:studio` / `db:reset` | Prisma                                                |
| `docker compose --profile full up --build`               | Production images locally                             |

---

## Documentation

- [Architecture](docs/ARCHITECTURE.md) — how the pieces fit, and why
- [Game rules](docs/GAME_RULES.md) — the exact ruleset, including the ambiguous cases
- [Security](docs/SECURITY.md) — threat model and controls, mapped to OWASP
- [Design system](docs/DESIGN_SYSTEM.md) — palette, type, motion
- [Roadmap](docs/ROADMAP.md) — what is built, what is next

---

## Status

**Playable now:** bot practice and pass-and-play, on both web and mobile,
offline. The API boots, migrates, seeds, and serves health checks against real
Postgres and Redis.

**Built and verified:** the engine (53 tests, 98% coverage), contracts, Glicko-2
ratings (reproduces the published worked example), the AI (tier ordering proven
by match series), the game clock, the design system, and both apps driven in a
real browser and a real Metro bundle.

**Not yet wired up:** online multiplayer. The socket gateway, matchmaking, and
SDK are written and tested, but auth and the game REST controllers are not, so
nothing links to it yet. See the [roadmap](docs/ROADMAP.md) for the full
breakdown.

---

## Licence

Unlicensed. All rights reserved.
