import { FULL_MASK, bit, findLine, hasLine, popcount } from './constants.js';
import { type Index9, type Nonet, INDICES, buildNonet } from './nonet.js';
import type { BoardStatus, GameState, GameStatus, Move, Player, SubBoard } from './types.js';

const EMPTY_BOARD: SubBoard = { x: 0, o: 0, status: 'OPEN' };

/** A fresh game. X moves first and may play anywhere. */
export function createGame(): GameState {
  return {
    boards: buildNonet(() => EMPTY_BOARD),
    wonX: 0,
    wonO: 0,
    drawn: 0,
    turn: 'X',
    activeBoard: null,
    status: 'IN_PROGRESS',
    ply: 0,
    lastMove: null,
  };
}

/** The other side. */
export function opponent(player: Player): Player {
  return player === 'X' ? 'O' : 'X';
}

/** The occupancy mask belonging to `player` within `board`. */
export function maskOf(board: SubBoard, player: Player): number {
  return player === 'X' ? board.x : board.o;
}

/** Every cell in `board` that is taken, by either side. */
export function occupiedMask(board: SubBoard): number {
  return board.x | board.o;
}

/** A sub-board is closed once it is won or drawn; no further moves land in it. */
export function isClosed(board: SubBoard): boolean {
  return board.status !== 'OPEN';
}

/** Whether the game has finished under the rules. */
export function isTerminal(state: GameState): boolean {
  return state.status !== 'IN_PROGRESS';
}

/** The winner, or `null` for a draw or an unfinished game. */
export function winnerOf(state: GameState): Player | null {
  if (state.status === 'X_WON') return 'X';
  if (state.status === 'O_WON') return 'O';
  return null;
}

/**
 * The winning line of sub-boards, once the game is won.
 *
 * Derived rather than stored, which keeps `GameState` minimal enough that the
 * canonical position string can round-trip it exactly.
 */
export function globalWinningLine(state: GameState): Nonet<boolean> | null {
  if (state.status === 'X_WON') return findLine(state.wonX);
  if (state.status === 'O_WON') return findLine(state.wonO);
  return null;
}

/** The winning line inside a sub-board that has been won, else `null`. */
export function subBoardWinningLine(state: GameState, board: Index9): Nonet<boolean> | null {
  const sub = state.boards[board];
  if (sub.status === 'WON_X') return findLine(sub.x);
  if (sub.status === 'WON_O') return findLine(sub.o);
  return null;
}

/**
 * Recomputes a sub-board's status from its two masks.
 *
 * A filled board with no line is drawn and counts for neither side — the
 * standard ruleset. See `docs/GAME_RULES.md` for the variants we deliberately
 * do not implement.
 */
export function statusOfSubBoard(x: number, o: number): BoardStatus {
  if (hasLine(x)) return 'WON_X';
  if (hasLine(o)) return 'WON_O';
  if (((x | o) & FULL_MASK) === FULL_MASK) return 'DRAWN';
  return 'OPEN';
}

/**
 * Decides the overall game status.
 *
 * A global draw is reached when no sub-board remains open and no player holds a
 * line. Note that the game can also become unwinnable while boards are still
 * open; we do not adjudicate that — like chess's dead positions, it plays out.
 */
export function statusOfGame(wonX: number, wonO: number, drawn: number): GameStatus {
  if (hasLine(wonX)) return 'X_WON';
  if (hasLine(wonO)) return 'O_WON';
  if (((wonX | wonO | drawn) & FULL_MASK) === FULL_MASK) return 'DRAW';
  return 'IN_PROGRESS';
}

/**
 * Every legal move in the position, in board-then-cell reading order.
 *
 * Order is deterministic so that replays, AI search, and test fixtures agree
 * across machines and runs.
 */
export function legalMoves(state: GameState): readonly Move[] {
  if (isTerminal(state)) return [];
  const moves: Move[] = [];
  for (const board of INDICES) {
    if (state.activeBoard !== null && state.activeBoard !== board) continue;
    const sub = state.boards[board];
    if (isClosed(sub)) continue;
    const free = ~occupiedMask(sub) & FULL_MASK;
    for (const cell of INDICES) {
      if ((free & bit(cell)) !== 0) moves.push({ board, cell });
    }
  }
  return moves;
}

/** How many legal moves the side to move has. Cheaper than building the list. */
export function legalMoveCount(state: GameState): number {
  if (isTerminal(state)) return 0;
  let total = 0;
  for (const board of INDICES) {
    if (state.activeBoard !== null && state.activeBoard !== board) continue;
    const sub = state.boards[board];
    if (isClosed(sub)) continue;
    total += 9 - popcount(occupiedMask(sub));
  }
  return total;
}

/** Which sub-boards the side to move is allowed to play in. */
export function playableBoards(state: GameState): readonly Index9[] {
  if (isTerminal(state)) return [];
  return INDICES.filter((board) => {
    if (state.activeBoard !== null && state.activeBoard !== board) return false;
    return !isClosed(state.boards[board]);
  });
}
