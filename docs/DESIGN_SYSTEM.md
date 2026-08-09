# Design system

**Direction: "tactical lattice" — a drafting table at night.**

The product is a game about nested constraint, so the interface is built to make
the constraint legible rather than to decorate it. A deep blue-black ground, a
hairline grid, and two opposed inks standing in for the two players.

Source of truth: [`packages/tokens`](../packages/tokens). The TypeScript module
feeds React Native; the generated `theme.css` feeds Tailwind v4. A test asserts
the two hold identical values, so a change in one file and not the other fails
CI rather than drifting silently.

---

## Colour

| Token     | Dark      | Light     | Use                              |
| --------- | --------- | --------- | -------------------------------- |
| `void`    | `#070A12` | `#F5F7FB` | Ground                           |
| `slate`   | `#0F1522` | `#FFFFFF` | Surfaces, cells                  |
| `steel`   | `#151D2E` | `#EDF1F7` | Raised surfaces, hover           |
| `lattice` | `#1E2839` | `#D3DAE6` | Grid lines, borders — never text |
| `ash`     | `#7A889F` | `#5C6980` | Secondary text                   |
| `chalk`   | `#E8ECF4` | `#0B1020` | Primary text                     |
| `ember`   | `#FF8A3D` | `#C2560B` | **Player X**                     |
| `frost`   | `#4DD8E6` | `#0E7C8C` | **Player O**                     |
| `mint`    | `#3DDC97` | `#0F7A4E` | Success, "your turn"             |
| `rust`    | `#FF5C5C` | `#C22B2B` | Destructive, flag-fall           |
| `gold`    | `#F4C361` | `#8A6410` | Achievements only                |

Dark-first: this is a game people play at night, and a bright field behind a
high-contrast grid is fatiguing over a long session.

Light mode is a **remap, not an inversion** — `ember` and `frost` at their
dark-theme values fail AA on a pale ground, so they are darkened rather than
flipped.

**The two inks are separated by lightness as well as hue**, so the board still
reads under the common colour-vision deficiencies. Colour is never the only
channel: X is a cross and O is a ring, on both platforms. Contrast ratios and the
lightness separation are asserted in `tokens.test.ts`.

---

## Type

| Role    | Face                                     | Why                                                              |
| ------- | ---------------------------------------- | ---------------------------------------------------------------- |
| Display | **Archivo**, variable width axis at 115% | Wide technical grotesk. Used with restraint, at large sizes only |
| Body    | **Inter** 400/500/600                    | Unshowy, exceptional at interface sizes                          |
| Data    | **JetBrains Mono** 500                   | Clocks, ratings, move lists                                      |

Mono for data is not an affectation. Clocks need `tabular-nums` or the digits
visibly jitter every tick, and leaderboard ratings that do not align are harder
to scan. It is a correctness requirement dressed as typography.

All three are self-hosted through `next/font`: no external host in the CSP, no
visitor IP handed to a font CDN, and a size-matched fallback so the swap does not
reflow the board under a player's cursor mid-move.

---

## Motion

Durations are short by design. In a timed game every animation sits between the
player and their clock, so motion must inform without ever delaying.

| Token       | Seconds | Used for                     |
| ----------- | ------- | ---------------------------- |
| `instant`   | 0.12    | State flips                  |
| `fast`      | 0.20    | Hover, focus                 |
| `base`      | 0.32    | Placement, board transitions |
| `slow`      | 0.50    | Panels, page transitions     |
| `celebrate` | 0.90    | Post-result only             |

A test asserts every interactive duration stays at or under half a second.

**What earns motion, and nothing else:**

- **Placement** — a mark lands with a slight overshoot (`back.out(2.2)`). The
  most-repeated interaction in the product should feel physical.
- **The travelling spotlight** — the signature. Light runs from the played cell
  along the lattice to the sub-board it just sent the opponent to, which lifts
  while the others fall back. It states the game's one hard-to-learn rule in a
  single gesture, and is impossible in ordinary tic-tac-toe.
- **Board capture** — a won sub-board's mark scales in. A real change in the
  meta-game.
- **The winning line** — drawn once, at the end, when nothing waits on it.

Everything animates transform and opacity only — never `width`, `height`, `top`,
or `left` — so the compositor does the work and the main thread stays free.
`prefers-reduced-motion` is honoured through `gsap.matchMedia()`, which also
reverts every tween it created when the query stops matching.

---

## The board

The design's one real risk: **non-playable sub-boards recede** — dimmed to 70%
and scaled to 98%. Most game interfaces refuse to de-emphasise any information.
Here the recession _is_ the forced-board rule being rendered.

Two corrections were made after seeing it on screen, both worth recording:

1. **The first pass receded too far** (42% opacity, desaturated). Planning three
   moves ahead means reading boards you cannot play in, so the recession has to
   say "not here" while leaving every mark legible.
2. **Ownership must never drive dimming.** The first pass dimmed _resolved_
   boards hardest, which put the single most important fact on the board — who
   owns which square — at the lowest contrast on screen. Only playability
   recedes now; a won board keeps full contrast and gains a scrim that suppresses
   its individual cells instead. The claimed square is the headline, its history
   is the footnote.

Sub-board gutters are wider than cell gaps. The nesting has to be visible in the
geometry itself, or the board reads as one flat 9×9 field — the most common way
this game is drawn badly.

---

## Copy

Words are design material. The rules applied throughout:

- **Active voice, plain verbs.** "Take back", not "Undo action".
- **An action keeps its name** through the whole flow.
- **Errors say what happened and what to do**, in the interface's voice, without
  apologising. "The board moved on. Your view has been refreshed."
- **Empty states are invitations**, not apologies.
- **Name things as players see them.** "Play in the highlighted board", never
  "activeBoard is 4".

The status rail teaches the forced-board rule in words alongside the spotlight
that teaches it visually. New players need both: the animation shows _that_
something moved, the sentence says _why_.

---

## Accessibility floor

Non-negotiable, and built in rather than retrofitted:

- Focus is always visible — styled, never removed.
- Every cell has an accessible name carrying its coordinate, occupant, and
  availability.
- One `aria-live` region announces turn changes. Announcing every cell would
  flood a screen reader on every move.
- A skip link precedes the board, which is otherwise a large tab trap.
- Touch targets on mobile use `hitSlop` to clear 44pt; nine cells inside a third
  of a phone screen are below the minimum without it.
- `prefers-reduced-motion` collapses transitions rather than removing them, so
  state changes still register.
