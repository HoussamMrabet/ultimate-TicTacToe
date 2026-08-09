import { applyMove } from './apply.js';
import { hashPosition } from './position.js';
import { createGame, legalMoveCount } from './state.js';
import type { GameState, Move, MoveEvent, MoveRejection } from './types.js';

/** One position in a replay, with everything the reviewer needs to annotate it. */
export interface ReplayFrame {
  /** Half-move number. Frame 0 is the starting position, before any move. */
  readonly ply: number;
  /** The position *after* `move` was played. */
  readonly state: GameState;
  /** The move that produced this frame; `null` only for frame 0. */
  readonly move: Move | null;
  /** What became true on this move — board wins, free moves, the final result. */
  readonly events: readonly MoveEvent[];
  /** How many legal moves the mover had. The basis for "forced move" markers. */
  readonly options: number;
}

export type ReplayResult =
  | { readonly ok: true; readonly frames: readonly ReplayFrame[] }
  | { readonly ok: false; readonly rejection: MoveRejection; readonly atPly: number };

/**
 * Rebuilds every position of a game from its move list.
 *
 * The database stores moves, never positions — moves are 2 bytes each and
 * cannot disagree with themselves, whereas a stored position can rot out of
 * sync with the moves that supposedly produced it. Everything downstream
 * (replay scrubbing, analysis, anti-cheat re-validation, the opening database)
 * is derived from this one function, so all of them see identical games.
 *
 * Fails closed: a move list containing an illegal move yields the rejection and
 * the ply it occurred at, rather than a partial or silently-repaired game.
 */
export function replay(moves: readonly Move[], from: GameState = createGame()): ReplayResult {
  const frames: ReplayFrame[] = [
    { ply: 0, state: from, move: null, events: [], options: countOptions(from) },
  ];

  let state = from;
  for (let index = 0; index < moves.length; index++) {
    const move = moves[index];
    if (move === undefined) continue;
    const result = applyMove(state, move);
    if (!result.ok) {
      return { ok: false, rejection: result.rejection, atPly: index };
    }
    state = result.state;
    frames.push({
      ply: index + 1,
      state,
      move,
      events: result.events,
      options: countOptions(state),
    });
  }

  return { ok: true, frames };
}

/**
 * Fast-forwards a move list to its final position without keeping the frames.
 *
 * Used on the server's hot path, where reconnecting a player means rebuilding
 * one position rather than the whole history.
 */
export function replayToState(
  moves: readonly Move[],
  from: GameState = createGame(),
): GameState | null {
  let state = from;
  for (const move of moves) {
    const result = applyMove(state, move);
    if (!result.ok) return null;
    state = result.state;
  }
  return state;
}

/**
 * Verifies that a move list produces the position it claims to.
 *
 * The anti-cheat and dispute paths call this before trusting any stored or
 * client-supplied game record.
 */
export function verifyGame(moves: readonly Move[], expectedHash: string): boolean {
  const state = replayToState(moves);
  return state !== null && hashPosition(state) === expectedHash;
}

function countOptions(state: GameState): number {
  return legalMoveCount(state);
}
