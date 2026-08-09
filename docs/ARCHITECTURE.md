# Architecture

## The one decision everything else follows from

**The rules live in a pure package that every tier imports.**

```
                 ┌──────────────────┐
                 │   @utt/engine    │   pure · immutable · zero deps
                 └────────┬─────────┘
        ┌─────────────────┼─────────────────┐
        ▼                 ▼                 ▼
   apps/api          apps/web          apps/mobile
   (authority)    (optimistic UI)    (optimistic UI
                                       + offline play)
        │
        ▼
   @utt/ai (search)
```

The server runs the engine to decide what is legal. The clients run the _same
bytes_ to render a move the instant it is clicked. Because both sides execute
identical code, an optimistic update is a prediction of the server's answer made
with the server's own logic — not an independent guess that has to be kept in
sync.

Two consequences worth stating plainly:

- **An illegal move never reaches the network.** The client's engine rejects it
  first. The server still re-validates everything, because the client is
  untrusted, but the common case costs nothing.
- **A whole class of cheat disappears.** Client/server rule divergence is the
  usual foothold in browser games. There is no divergence to find.

The cost is that the engine must stay dependency-free and platform-agnostic
forever. That is enforced by it having no imports at all.

---

## Request paths

### A move, end to end

```
click
  └─ client engine validates ──▶ rejected? stop. nothing sent.
  └─ optimistic state rendered  (mark placed, spotlight travels)
  └─ socket: game:move { move, expectedPly, seq, idempotencyKey }
       │
       ├─ gateway: authorise → rate limit → Zod parse       (before any handler)
       ├─ Redis: claim idempotency key                      (replay? drop)
       ├─ Redis: acquire lock on game:<id>                  (serialise the race)
       ├─ Postgres: load move list, replay to position       (server's own truth)
       ├─ check expectedPly matches                         (anti-replay)
       ├─ check flag has not fallen                          (clock authority)
       ├─ engine.applyMove(state, move, seat)                (the rules)
       ├─ Postgres: insert move + game update, one txn
       └─ emit MovePlayedEvent  ──▶ ratings, achievements, stats, notifications
  ◀─ ack { ply, positionHash, clock }
  └─ client compares hash ──▶ mismatch? discard local state, pull snapshot
```

Each step exists for a specific failure:

| Step                  | Prevents                                                             |
| --------------------- | -------------------------------------------------------------------- |
| Idempotency key       | A reconnect replaying an in-flight move as a second move             |
| Redis lock            | Two moves in the same tick both validating against the same position |
| Replay from move list | A modified client asserting a position that never existed            |
| `expectedPly`         | A captured frame being applied to a position it was not meant for    |
| Position hash in ack  | Silent divergence between client and server                          |

### Reconnection

Socket.IO reconnects with backoff. On `connect`, the client re-mints a realtime
token (the old one has very likely expired) and re-sends anything still in
flight. The idempotency key makes the resend a no-op if the server already
applied it, so resending is strictly safer than dropping.

A disconnected player has `HEARTBEAT.reconnectGraceMs` to return before
abandonment is considered.

---

## Why these technologies

Beyond the stack that was specified, these are the choices that were open:

| Decision                                                              | Alternatives                    | Reasoning                                                                                                                                                                                   |
| --------------------------------------------------------------------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Bitboard engine** — 9-bit masks per sub-board, 512-entry win lookup | 2D arrays and loops             | O(1) win detection, trivially serialisable, and fast enough that MCTS rollouts are practical. The AI would not be viable otherwise                                                          |
| **Glicko-2**                                                          | Elo, TrueSkill                  | Elo has no confidence notion, so newcomers and returning players distort the ladder for dozens of games. Glicko's deviation drives both faster convergence and confidence-aware matchmaking |
| **Public rating + hidden MMR**, updated separately                    | One rating                      | Sandbagging the visible number buys nothing, because MMR selects opponents and updates on unrated games too                                                                                 |
| **Moves stored, positions derived**                                   | Store the board                 | A stored board can silently disagree with its own move list. Two bytes per move also beats a board snapshot on size                                                                         |
| **Domain event bus**                                                  | Direct service calls            | Achievements, quests, battle passes, and tournament scoring become new listeners rather than new branches inside `playMove`                                                                 |
| **Redis for queue / presence / limits / locks**                       | Postgres for everything         | Sorted sets are the natural shape for MMR-banded matchmaking and leaderboards; and this state _should_ be lost on restart                                                                   |
| **Short-lived realtime token**, not the session cookie                | Cookie auth on the socket       | React Native has no cookie jar. A `realtime`-scoped token also cannot be replayed against the REST API if it leaks                                                                          |
| **Separate board components** per platform                            | One cross-platform component    | `View`/`Pressable` and DOM have no honest shared abstraction. The ~80 rendering lines differ; the engine, contracts, SDK, and tokens are shared                                             |
| **Nonce CSP + dynamic rendering**                                     | Static pages, `'unsafe-inline'` | A real CSP needs a per-request nonce, which prerendered HTML cannot carry. Nearly every page here is personalised anyway                                                                    |

---

## Concurrency and scale

**Per-game serialisation.** Moves in one game are serialised by a Redis lock
(`SET NX PX` with a random token, released by compare-and-delete). Different
games never contend, so this scales horizontally.

**Multi-node.** The Socket.IO Redis adapter lets any API instance address any
connected socket, so a match found on node A can notify a player held by node B.
Personal rooms are keyed by user id for exactly this reason.

**A caveat, stated deliberately.** The lock is single-primary correct. It assumes
one Redis primary with replicas. A multi-primary Redis topology would need
Redlock or a different coordination primitive — this is the prerequisite to
check before changing that topology, not after.

**Clocks survive restarts.** Remaining time is a function of `(stored,
measuredAt, now)` rather than a running timer, so a process that dies and comes
back computes exactly the same answer. There is no per-game timer to lose.

---

## Module boundaries

Each directory under `apps/api/src/modules/` is a bounded context. They
communicate through the event bus, not by importing each other — `games` does
not know that ratings or achievements exist.

They are currently registered in a single `AppModule` because the surface is
small enough that one file is the clearest description of the system. Promoting
any of them to a real `@Module` is mechanical when that stops being true.

---

## Deployment

Both apps are stateless containers behind a load balancer; all state is in
Postgres and Redis. That makes the deploy target interchangeable — VPS, Docker
Swarm, Kubernetes, Coolify, Railway, or Fly.io — with no code change.

Two health endpoints, deliberately distinct:

- `/health` — **liveness**. Touches nothing external. Making liveness depend on
  the database causes a cascading restart loop during a database blip: every
  replica fails its probe, all are killed, and nothing is left to serve when the
  database recovers.
- `/health/ready` — **readiness**. Checks Postgres and Redis. Fails a single
  instance out of the load balancer without restarting it.
