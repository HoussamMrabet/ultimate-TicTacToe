import { bit, findLine } from './constants.js';
import { type Index9, type Nonet, isIndex9, withAt } from './nonet.js';
import {
  isClosed,
  isTerminal,
  occupiedMask,
  opponent,
  statusOfGame,
  statusOfSubBoard,
} from './state.js';
import type {
  GameState,
  Move,
  MoveEvent,
  MoveRejection,
  MoveResult,
  Player,
  SubBoard,
} from './types.js';

function reject(reason: MoveRejection['reason'], detail: string): MoveResult {
  return { ok: false, rejection: { reason, detail } };
}

/**
 * Validates a move against the position without applying it.
 *
 * Split out from {@link applyMove} because the server needs to answer "is this
 * legal?" in contexts where it will not commit the result — pre-move queues,
 * anti-cheat sampling, and the abuse detector's replay of reported games.
 *
 * Checks run cheapest-and-most-fundamental first so a hostile client flooding
 * garbage is rejected before we touch the board.
 */
export function validateMove(
  state: GameState,
  move: Move,
  expectedPlayer?: Player,
): MoveRejection | null {
  if (isTerminal(state)) {
    return { reason: 'GAME_OVER', detail: `game already ended: ${state.status}` };
  }

  // Re-checked at runtime even though the type says Index9: this input crosses
  // a trust boundary from the network, where types are only a suggestion.
  if (!isIndex9(move.board) || !isIndex9(move.cell)) {
    return {
      reason: 'OUT_OF_RANGE',
      detail: `board and cell must be integers 0..8, got ${String(move.board)}/${String(move.cell)}`,
    };
  }

  if (expectedPlayer !== undefined && expectedPlayer !== state.turn) {
    return { reason: 'NOT_YOUR_TURN', detail: `${state.turn} to move` };
  }

  if (state.activeBoard !== null && state.activeBoard !== move.board) {
    return {
      reason: 'WRONG_BOARD',
      detail: `must play in board ${String(state.activeBoard)}`,
    };
  }

  const sub = state.boards[move.board];
  if (isClosed(sub)) {
    return { reason: 'BOARD_CLOSED', detail: `board ${String(move.board)} is ${sub.status}` };
  }

  if ((occupiedMask(sub) & bit(move.cell)) !== 0) {
    return {
      reason: 'CELL_OCCUPIED',
      detail: `cell ${String(move.cell)} of board ${String(move.board)} is taken`,
    };
  }

  return null;
}

/** True when the move is legal in the position. */
export function isLegalMove(state: GameState, move: Move, expectedPlayer?: Player): boolean {
  return validateMove(state, move, expectedPlayer) === null;
}

/**
 * Applies a move, returning the next position and everything that just became
 * true. Pure: `state` is never mutated.
 *
 * Pass `expectedPlayer` on the server so turn order is enforced by the same
 * code that enforces every other rule. Omit it for local pass-and-play, where
 * whoever holds the device is by definition the side to move.
 */
export function applyMove(state: GameState, move: Move, expectedPlayer?: Player): MoveResult {
  const rejection = validateMove(state, move, expectedPlayer);
  if (rejection !== null) return reject(rejection.reason, rejection.detail);

  const player = state.turn;
  const events: MoveEvent[] = [];
  const previous = state.boards[move.board];

  const nextSub = placeStone(previous, move.cell, player);
  const boards = withAt(state.boards, move.board, nextSub);

  let { wonX, wonO, drawn } = state;
  if (nextSub.status !== previous.status) {
    if (nextSub.status === 'WON_X') {
      wonX |= bit(move.board);
      events.push({
        type: 'SUB_BOARD_WON',
        board: move.board,
        player: 'X',
        line: lineOf(nextSub.x),
      });
    } else if (nextSub.status === 'WON_O') {
      wonO |= bit(move.board);
      events.push({
        type: 'SUB_BOARD_WON',
        board: move.board,
        player: 'O',
        line: lineOf(nextSub.o),
      });
    } else if (nextSub.status === 'DRAWN') {
      drawn |= bit(move.board);
      events.push({ type: 'SUB_BOARD_DRAWN', board: move.board });
    }
  }

  const status = statusOfGame(wonX, wonO, drawn);

  // The forced-board rule: you are sent to the sub-board matching the cell you
  // just played. If that board is already resolved, the constraint lifts and
  // your opponent may play anywhere.
  const destination: Index9 = move.cell;
  const destinationClosed = isClosed(boards[destination]);
  const activeBoard = destinationClosed ? null : destination;
  if (destinationClosed && status === 'IN_PROGRESS') {
    events.push({ type: 'FREE_MOVE_GRANTED', deniedBoard: destination });
  }

  if (status === 'X_WON' || status === 'O_WON') {
    const winner: Player = status === 'X_WON' ? 'X' : 'O';
    events.push({ type: 'GAME_WON', player: winner, line: lineOf(winner === 'X' ? wonX : wonO) });
  } else if (status === 'DRAW') {
    events.push({ type: 'GAME_DRAWN' });
  }

  return {
    ok: true,
    state: {
      boards,
      wonX,
      wonO,
      drawn,
      turn: opponent(player),
      activeBoard: status === 'IN_PROGRESS' ? activeBoard : null,
      status,
      ply: state.ply + 1,
      lastMove: move,
    },
    events,
  };
}

/**
 * Applies a move, throwing on rejection.
 *
 * For tests, fixtures, and local play where an illegal move is a programming
 * error rather than untrusted input. Server paths use {@link applyMove} so a
 * malformed frame is a typed rejection, not an exception in the socket loop.
 */
export function applyMoveOrThrow(state: GameState, move: Move, expectedPlayer?: Player): GameState {
  const result = applyMove(state, move, expectedPlayer);
  if (!result.ok) {
    throw new Error(`illegal move (${result.rejection.reason}): ${result.rejection.detail}`);
  }
  return result.state;
}

function placeStone(board: SubBoard, cell: Index9, player: Player): SubBoard {
  const x = player === 'X' ? board.x | bit(cell) : board.x;
  const o = player === 'O' ? board.o | bit(cell) : board.o;
  return { x, o, status: statusOfSubBoard(x, o) };
}

/** A line is guaranteed present here; the fallback keeps the function total. */
function lineOf(mask: number): Nonet<boolean> {
  // Unreachable fallback: only called after a win was already detected.
  return findLine(mask) ?? [false, false, false, false, false, false, false, false, false];
}
