import { MutableGame, hasLine } from '@/game/engine';
import type { Player } from '@/game/engine';
import type { Random } from './random';

/**
 * The rollout policy.
 *
 * Plain random playouts are famously weak in Ultimate Tic-Tac-Toe: the branching
 * factor is small but the consequences of a move are almost entirely positional
 * — where you *send* the opponent matters more than the square you take. A
 * uniformly random playout almost never plays the constraint, so its result
 * carries little information and MCTS needs an impractical number of iterations
 * to converge.
 *
 * This is a "heavy" playout instead: each move is scored by a handful of cheap
 * heuristics and chosen with a softmax-ish bias toward the best. It costs more
 * per playout but converges in far fewer, which is the right trade when the
 * budget is a fixed number of milliseconds.
 */

/** Centre cell of a 3x3, and the four corners — the strong squares. */
const CENTRE = 4;
const CORNERS = [0, 2, 6, 8];

export interface PolicyWeights {
  /** Completing a sub-board. */
  winsBoard: number;
  /** Denying the opponent an immediate sub-board win. */
  blocksBoard: number;
  /** Taking a strong square within a sub-board. */
  strongSquare: number;
  /** Handing the opponent a free choice of board. Almost always bad. */
  grantsFreeMove: number;
  /** Sending the opponent into a board they are close to winning. */
  feedsOpponent: number;
}

export const DEFAULT_WEIGHTS: PolicyWeights = {
  winsBoard: 12,
  blocksBoard: 8,
  strongSquare: 2,
  grantsFreeMove: -9,
  feedsOpponent: -4,
};

/**
 * Scores one candidate move in the current position.
 *
 * Cheap by construction: every term is a bitmask test, no sub-board is copied,
 * and nothing allocates. This runs millions of times per search.
 */
export function scoreMove(
  game: MutableGame,
  encoded: number,
  mover: Player,
  weights: PolicyWeights = DEFAULT_WEIGHTS,
): number {
  const board = Math.floor(encoded / 9);
  const cell = encoded % 9;
  let score = 0;

  const mine = game.rawMask(board, mover);
  const theirs = game.rawMask(board, mover === 'X' ? 'O' : 'X');
  const placed = mine | (1 << cell);

  // Completing a sub-board is the single most valuable local outcome.
  if (hasLine(placed)) {
    score += weights.winsBoard;
  } else if (hasLine(theirs | (1 << cell))) {
    // The opponent would have completed this board here next turn.
    score += weights.blocksBoard;
  }

  if (cell === CENTRE) score += weights.strongSquare;
  else if (CORNERS.includes(cell)) score += weights.strongSquare / 2;

  // The positional core of the game: where does this send them?
  if (game.boardClosed(cell)) {
    score += weights.grantsFreeMove;
  } else {
    // Sending them somewhere they already have two in a row hands them a board.
    const theirDestination = game.rawMask(cell, mover === 'X' ? 'O' : 'X');
    if (nearlyWon(theirDestination)) score += weights.feedsOpponent;
  }

  return score;
}

/** True when a mask is one cell short of a line. */
function nearlyWon(mask: number): boolean {
  for (let cell = 0; cell < 9; cell++) {
    const candidate = mask | (1 << cell);
    if (candidate !== mask && hasLine(candidate)) return true;
  }
  return false;
}

/**
 * Picks a playout move: the best-scoring one most of the time, a uniformly
 * random one otherwise.
 *
 * The random fraction is what keeps playouts diverse. A fully greedy policy
 * makes every playout from a position identical, which collapses MCTS into a
 * single deterministic line and destroys the value of sampling.
 */
export function selectPlayoutMove(
  game: MutableGame,
  moves: Int32Array,
  count: number,
  mover: Player,
  random: Random,
  greediness: number,
  weights: PolicyWeights = DEFAULT_WEIGHTS,
): number {
  if (count === 1) return moves[0] ?? 0;
  if (random.next() > greediness) return moves[random.below(count)] ?? 0;

  let best = moves[0] ?? 0;
  let bestScore = Number.NEGATIVE_INFINITY;
  let ties = 1;

  for (let i = 0; i < count; i++) {
    const candidate = moves[i] ?? 0;
    const score = scoreMove(game, candidate, mover, weights);
    if (score > bestScore) {
      bestScore = score;
      best = candidate;
      ties = 1;
    } else if (score === bestScore) {
      // Reservoir-sample among equals so ordering does not bias the choice.
      ties++;
      if (random.below(ties) === 0) best = candidate;
    }
  }
  return best;
}
