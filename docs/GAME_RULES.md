# The ruleset

Ultimate Tic-Tac-Toe has no single governing body, and the popular descriptions
of it disagree on three points. This document states exactly which variant this
platform implements, and why — so a player who learned the game elsewhere knows
what changed, and so a future contributor does not "fix" a deliberate choice.

The authority is [`packages/engine`](../packages/engine). Everything below is
enforced there and covered by tests in `src/rules.test.ts`.

---

## The board

Nine 3×3 sub-boards arranged in a 3×3 grid. Both sub-boards and cells are
numbered `0`–`8` in reading order: left to right, top to bottom.

Squares are also written in absolute notation — files `a`–`i` left to right,
ranks `1`–`9` top to bottom. The top-left cell of the centre board is `d4`.

## Core rules

1. X moves first and may play any of the 81 squares.
2. Playing cell _n_ of any sub-board sends the opponent to sub-board _n_.
3. Winning three cells in a line within a sub-board wins that sub-board.
4. Winning three sub-boards in a line wins the game.

---

## The three ambiguous cases

### 1. Being sent to a finished board

**This platform: the constraint lifts entirely — you may play in any open board.**

The alternatives in circulation are "you lose your turn" and "you must play in
the finished board, wasting the move". Both are rare, and both make the game
markedly worse: the first hands out free tempo, the second creates dead moves.
Freeing the mover is the near-universal convention and is what the forced-board
rule's tension is balanced around.

A freed move still cannot be played into a closed board — see case 3.

### 2. A sub-board that fills with no winner

**This platform: it is drawn, and counts for neither player.**

The alternative — awarding a drawn board to whoever holds more cells in it — is
occasionally proposed to reduce draws. It is rejected here because it makes a
losing player's best strategy "fill boards you cannot win", which is dull to
play against and rewards stalling, a behaviour the platform otherwise penalises.

A drawn board is closed: no further moves land in it, and it can never form part
of a line for either player.

### 3. Playing into a won or drawn board on a free move

**This platform: forbidden. Closed boards are closed permanently.**

Some implementations allow a freed player to place a mark in an already-decided
board, on the grounds that it changes nothing. It is disallowed here for one
concrete reason: it lets a player pass their turn in all but name, sending the
opponent wherever they like while conceding no position. That converts the
game's central constraint into a manipulable resource.

---

## Ending

| Outcome | Condition                                           |
| ------- | --------------------------------------------------- |
| Win     | Three sub-boards in a line                          |
| Draw    | Every sub-board resolved, no line for either player |

Positions that are unwinnable while boards remain open are **not** adjudicated.
Like dead positions in chess, they play out. Detecting them reliably costs a
search, and a server that silently ends a game a player still hopes to win is
worse than one that lets them finish it.

Resignation, flag-fall, abandonment, and moderator voids also end games. Those
are server concerns, not rules — the engine knows nothing about clocks or
identities, so they are recorded as an end _reason_ alongside the outcome.

---

## Time control

Real-time games use Fischer increment: the increment is added _after_ the move
completes.

The first move of the game is not charged to the clock. A player should not lose
time to the gap between a match being made and the board appearing on screen.

Clocks are computed by the server from timestamps, never accumulated from client
reports, and never advanced by a client-side timer. Clients interpolate between
server updates purely for display.

---

## Notation

A game is written as a space-separated list of squares in absolute notation:

```
e5 d4 b2 e1 c4
```

Move lists are the stored form of a game — the database keeps moves, never
positions. A stored board can rot out of sync with the moves that supposedly
produced it and there is no way to detect it; a move list cannot disagree with
itself, and replaying it reproduces every position exactly.
