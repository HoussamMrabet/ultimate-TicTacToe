import type { GameEndReason } from '@utt/contracts';
import type { GameState, Move, MoveEvent, Player } from '@utt/engine';

/**
 * Domain events.
 *
 * The seam that keeps the game rules independent of everything built on top of
 * them. `GameService` emits; achievements, statistics, ratings, notifications,
 * and the anti-cheat sampler subscribe. None of them are imported by the game
 * module, so any of them can be added, changed, or deleted without touching the
 * code that decides whether a move is legal.
 *
 * This is the mechanism behind the "future-ready" requirements in the brief:
 * quests, battle passes, and tournament scoring are all new listeners, not new
 * branches inside `playMove`.
 */

export class MovePlayedEvent {
  constructor(
    readonly gameId: string,
    readonly userId: string,
    readonly seat: Player,
    readonly move: Move,
    readonly resulting: GameState,
    readonly engineEvents: readonly MoveEvent[],
  ) {}
}

export class GameFinishedEvent {
  constructor(
    readonly gameId: string,
    readonly status: 'X_WON' | 'O_WON' | 'DRAW' | 'ABORTED',
    readonly reason: GameEndReason,
  ) {}
}

export class GameStartedEvent {
  constructor(
    readonly gameId: string,
    readonly playerXId: string | null,
    readonly playerOId: string | null,
    readonly rated: boolean,
  ) {}
}

export class PlayerDisconnectedEvent {
  constructor(
    readonly gameId: string,
    readonly userId: string,
    readonly graceExpiresAt: number,
  ) {}
}
