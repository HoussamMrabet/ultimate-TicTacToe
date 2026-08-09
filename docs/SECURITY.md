# Security

Target: **OWASP ASVS 5.0 Level 2**. Controls are mapped to OWASP Top 10:2025 and
ASVS chapters throughout.

The organising principle is that the interesting attacks on a competitive game
are not the generic web ones. Nobody is trying to dump this database; they are
trying to win games they should have lost, farm rating from accounts they
control, and stay in the queue while dodging opponents. Those are **A06 Insecure
Design** problems, and they are addressed in the design rather than patched
later.

---

## Threat model

| Actor               | Wants                                                    | Primary controls                                                                    |
| ------------------- | -------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Modified client     | Illegal moves, extra time, a position that never existed | Server-authoritative engine; position rebuilt from stored moves; server-side clocks |
| Frame replayer      | Re-apply a captured move                                 | `expectedPly` + idempotency key + short-lived tokens                                |
| Rating manipulator  | Inflate rating, farm weak opponents                      | Hidden MMR; conservative leaderboard rating; win-trading detection surface          |
| Queue abuser        | Dodge opponents, occupy multiple slots                   | One queue entry per user; disconnect leaves the queue                               |
| Spammer / harasser  | Flood chat, mass-invite                                  | Per-event rate limits; blocks; reports; audited moderation                          |
| Credential attacker | Account takeover                                         | Argon2id; breached-password check; httpOnly cookies; device sessions                |
| Scraper             | Bulk-harvest profiles                                    | Cursor pagination with caps; rate limits                                            |

---

## Game integrity

**The server never reads a board from a client.** On every move the position is
rebuilt by replaying the persisted move list through `@utt/engine`. The request
supplies only _which square_, and the engine decides whether that is legal.

**Concurrency.** Moves within a game are serialised by a Redis lock. Two moves
arriving in the same tick cannot both validate against the same position.

**Replay resistance.** Every move carries `expectedPly` (the position the client
believes it is moving from) and a UUID idempotency key. A stale frame names a
ply the game has passed and is rejected; a duplicate frame's key is already
claimed and is dropped.

**Clock authority.** Remaining time is derived from server timestamps only.
Nothing a client sends contributes to a clock value. Flag-fall is checked
_before_ a move is applied, so a player whose time expired does not get to move
even if their frame arrives first.

**Illegal moves are logged.** A legitimate client cannot produce one — it runs
the same engine — so an illegal move is a signal, not a user error.

**Verifiable history.** `verifyGame(moves, hash)` replays a stored game and
checks it against its recorded final position, so a disputed or reported game
can be re-derived from scratch rather than trusted.

---

## Authentication and sessions

- **Argon2id** for password hashing (A04, ASVS V6).
- **12-character minimum**, no composition rules, checked against Have I Been
  Pwned via k-anonymity — the password never leaves the server (ASVS V2.1.1,
  V2.1.6).
- **httpOnly, Secure, SameSite cookies** on web. JavaScript cannot read the
  session, so an XSS bug does not become account takeover.
- **Session tokens are stored hashed.** A database dump does not hand the
  attacker a set of working sessions.
- **Device sessions** are listed and individually revocable.
- **Realtime tokens** are HMAC-signed, `realtime`-scoped, and live for minutes.
  They are _not_ JWTs with a negotiable algorithm — there is no `alg` field to
  confuse, so `alg: none` and algorithm-substitution attacks do not apply. The
  session is re-checked against the database on every handshake, so a signed-out
  or banned user cannot ride out the token's remaining lifetime.
- **Roles come from the database, never the token.** A demotion takes effect on
  the next request rather than when a token expires.
- **On mobile**, tokens live in the iOS Keychain / Android Keystore via
  `expo-secure-store`, not `AsyncStorage` — which is unencrypted files in the
  app sandbox and is frequently included in device backups.

---

## The WebSocket surface (ASVS V17)

New in ASVS 5.0, and the control most often missed: a socket must be authorised
**per message**, not only at the handshake.

Every inbound frame passes through one gate before any handler runs:

1. **Account status** — a suspension mid-session terminates the socket.
2. **Rate limit** — per user, per event, budgets declared alongside the protocol
   in `@utt/contracts`. A protocol test fails the build if an event has no
   budget, so an unthrottled event cannot ship.
3. **Zod parse** — against the schema registry. Validation cannot be forgotten
   on a new event because dispatch goes through one function.

Frames are capped at 16 KB at the transport, so an oversized payload never
reaches the parser. Handlers re-check participation on every action: being a
participant at connect time is not assumed to hold later.

---

## Injection and output (A05)

- **Prisma everywhere.** All queries are parameterised by construction. No raw
  SQL exists in this codebase; `$queryRawUnsafe` is never used.
- **Prototype pollution** — the JS/TS-specific footgun called out in the OWASP
  language reference. Zod `.object()` strips unknown keys, so `__proto__` in a
  payload is discarded rather than merged. Field-error maps are built on
  `Object.create(null)`.
- **XSS** — React and React Native escape by default; `dangerouslySetInnerHTML`
  appears nowhere. Free text additionally has C0/C1 controls, zero-width
  characters, and bidirectional overrides stripped at the contract boundary —
  the "Trojan Source" class, which is invisible in most renderers.
- **Homoglyph impersonation** — usernames are ASCII-only. Spelling "admin" with
  a Cyrillic _а_ reads as staff to every other player.
- **Open redirect** — notification links are constrained to in-app paths
  (`startsWith('/')`); an absolute URL cannot be stored.

---

## Browser hardening

A **nonce-based CSP** is generated per request in `apps/web/src/middleware.ts`
with `strict-dynamic`. `'unsafe-inline'` is _not_ present on `script-src` — it
would make CSP useless as an XSS control, which is its only job.

This forces dynamic rendering: a nonce must be unique per response, and
prerendered HTML has none to carry. That trade is documented in the root layout.
`'unsafe-inline'` remains on `style-src`, a deliberate and understood exception
for Next's critical CSS — style injection is a far lower-severity sink.

Also set: HSTS with preload, `X-Content-Type-Options: nosniff`, `frame-ancestors
'none'`, `Referrer-Policy`, and a `Permissions-Policy` denying camera,
microphone, and geolocation outright.

CORS is an explicit origin allowlist with credentials. A wildcard origin is
**rejected at configuration validation** in production — with credentials it is
either a browser error or, with a reflected origin, a total bypass of the
same-origin policy protecting the session.

---

## Errors, logging, and failure (A09, A10)

- **One exit point.** Every error leaves through `AllExceptionsFilter`. An
  unrecognised exception becomes a generic `INTERNAL_ERROR` with a fixed
  message. Stack traces, driver errors, and Prisma's detailed messages are
  logged, never returned.
- **Correlation without disclosure.** Every response carries a `requestId` that
  also appears in the log line holding the full detail.
- **Log injection** — a client-supplied `x-request-id` is accepted only if it is
  a valid UUID.
- **Fail closed, everywhere.** A rate limiter that cannot reach Redis denies. A
  session lookup that errors logs the socket out. A malformed position parses to
  `null` rather than a guessed board. A move list that will not replay is an
  error, not a partial game.
- **Audit trail.** Moderation actions are append-only rows naming the actor,
  target, and a required reason. An audit log that can be edited is not one.

---

## Configuration (A02)

Environment is validated by Zod at boot; the process **exits** on anything
missing or malformed. A misconfigured deploy never receives traffic.

Secrets have no defaults — a default secret is worse than a missing one, because
it boots successfully and is identical across every install. `AUTH_SECRET` has a
32-character floor. Production additionally rejects wildcard CORS and a non-HTTPS
`AUTH_URL`.

Containers run as an unprivileged user, carry no compiler or source, and use
`--frozen-lockfile` so the build fails rather than silently resolving untested
versions (A03). CI audits dependencies at high severity and above — gating on
every low-severity transitive advisory trains people to ignore the job.

---

## Privacy

- IP addresses are truncated to /24 (or /48 for IPv6) before storage: enough to
  spot session theft from a new network, not enough to track someone.
- Device labels are derived ("Chrome on macOS"), never the raw user agent, which
  fingerprints.
- Account deletion anonymises rather than hard-deletes, so opponents' finished
  games keep referential integrity.
- Query logging is development-only: query text contains usernames and messages.

---

## Known gaps

Stated rather than omitted:

- **MFA** is not implemented. ASVS L2 expects it for sensitive operations; the
  session and device models are in place to carry it.
- **Cheat detection** currently covers move legality and rate limits. Engine-
  correlation analysis (flagging accounts whose moves match the AI's top choice
  at an implausible rate) is designed for — every move is stored with the
  options count and time spent — but not yet implemented.
- **Win-trading and sandbagging detection** have their data captured (hidden
  MMR, rating deltas, report categories) but no detector runs yet.
- **Penetration testing** has not been performed.
