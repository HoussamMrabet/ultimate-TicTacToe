/**
 * `@utt/engine` — the rules of Ultimate Tic-Tac-Toe.
 *
 * Pure, immutable, and dependency-free by design. This package is the single
 * definition of what is legal in this product: the server runs it as the
 * authority, the web and mobile clients run the same bytes to render moves
 * optimistically, and `@utt/ai` searches with it. One implementation means the
 * client and server can never disagree about a rule — which removes an entire
 * category of cheat, and is why the rules do not live inside the API service.
 *
 * It knows nothing about players, clocks, ratings, or persistence. Those are
 * the server's concerns and are layered on top.
 */

export type {
  BoardStatus,
  GameState,
  GameStatus,
  Move,
  MoveEvent,
  MoveRejection,
  MoveRejectionReason,
  MoveResult,
  Player,
  SubBoard,
} from './types.js';

export type { Index9, Nonet } from './nonet.js';
export { INDICES, isIndex9 } from './nonet.js';

export { FULL_MASK, NONET_SIZE, findLine, hasLine, popcount } from './constants.js';

export {
  createGame,
  globalWinningLine,
  isClosed,
  isTerminal,
  legalMoveCount,
  legalMoves,
  maskOf,
  occupiedMask,
  opponent,
  playableBoards,
  statusOfGame,
  statusOfSubBoard,
  subBoardWinningLine,
  winnerOf,
} from './state.js';

export { applyMove, applyMoveOrThrow, isLegalMove, validateMove } from './apply.js';

export { fromPosition, hashPosition, playerAtPly, toPosition } from './position.js';

export type { Coordinate } from './notation.js';
export {
  destinationBoard,
  fromCoordinate,
  fromNotation,
  movesFromNotation,
  movesToNotation,
  toCoordinate,
  toNotation,
} from './notation.js';

export type { ReplayFrame, ReplayResult } from './replay.js';
export { replay, replayToState, verifyGame } from './replay.js';

export { MutableGame } from './fast.js';
