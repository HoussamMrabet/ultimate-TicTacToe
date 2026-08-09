import { MutableGame, isIndex9 } from '@utt/engine';
import type { GameState, Move, Player } from '@utt/engine';
import { DEFAULT_WEIGHTS, type PolicyWeights, selectPlayoutMove } from './policy.js';
import { type Random, createRandom } from './random.js';

/**
 * Monte Carlo Tree Search with UCT.
 *
 * Chosen over minimax for this game specifically. Ultimate Tic-Tac-Toe has a
 * modest branching factor but no reliable static evaluation — the value of a
 * position depends on where the forced-board chain leads, which is exactly what
 * a shallow evaluation cannot see. MCTS sidesteps the need for an evaluation
 * function by sampling to the end of the game, and it degrades gracefully:
 * stopping early gives a worse answer rather than no answer, which is what lets
 * one implementation serve every difficulty tier by budget alone.
 */

export interface SearchOptions {
  /** Hard cap on iterations. The primary strength dial. */
  iterations: number;
  /** Wall-clock cap. Whichever limit is hit first stops the search. */
  maxTimeMs: number;
  /** UCT exploration constant. ~1.4 is the standard starting point. */
  exploration: number;
  /**
   * Probability of discarding the search result for a uniformly random legal
   * move. This is how the easier tiers are made to feel human: a weaker *search*
   * still plays consistently well and simply loses, whereas an occasional real
   * blunder is what a beginner actually experiences playing another beginner.
   */
  blunderRate: number;
  /** How greedily rollouts follow the heuristic policy. */
  greediness: number;
  weights: PolicyWeights;
  /** Seed for reproducibility. Supply one in tests. */
  seed: number;
}

export interface SearchResult {
  move: Move;
  /** Estimated win probability for the side to move, in [0, 1]. */
  winProbability: number;
  iterations: number;
  elapsedMs: number;
  /** Principal variation, deepest-visited line first. For analysis and hints. */
  principalVariation: Move[];
  /** True when `blunderRate` fired and the search result was discarded. */
  deliberateBlunder: boolean;
}

interface TreeNode {
  readonly move: number;
  readonly parent: TreeNode | null;
  /** Side that moved *into* this node; wins are counted from its perspective. */
  readonly mover: Player;
  visits: number;
  score: number;
  children: TreeNode[];
  /** Legal moves not yet expanded. Emptied as children are created. */
  untried: number[];
  terminal: boolean;
}

const WIN = 1;
const DRAW = 0.5;
const LOSS = 0;

export function search(state: GameState, options: SearchOptions): SearchResult {
  const started = Date.now();
  const random = createRandom(options.seed);
  const root = MutableGame.fromState(state);
  const rootPlayer = root.turn;
  const buffer = new Int32Array(81);

  const rootMoveCount = root.generateMoves(buffer);
  if (rootMoveCount === 0) {
    throw new Error('search called on a position with no legal moves');
  }

  // A forced move needs no search, and spending the budget on it would only
  // delay an inevitable reply — which reads as the bot "thinking" about nothing.
  if (rootMoveCount === 1) {
    return {
      move: decode(buffer[0] ?? 0),
      winProbability: 0.5,
      iterations: 0,
      elapsedMs: Date.now() - started,
      principalVariation: [decode(buffer[0] ?? 0)],
      deliberateBlunder: false,
    };
  }

  const tree: TreeNode = {
    move: -1,
    parent: null,
    mover: rootPlayer === 'X' ? 'O' : 'X',
    visits: 0,
    score: 0,
    children: [],
    untried: Array.from(buffer.subarray(0, rootMoveCount)),
    terminal: false,
  };

  let iterations = 0;
  // Checking the clock every iteration is a measurable share of a short search,
  // so it is sampled instead.
  const clockCheckInterval = 64;

  while (iterations < options.iterations) {
    if (iterations % clockCheckInterval === 0 && Date.now() - started >= options.maxTimeMs) break;
    iterations++;

    const game = MutableGame.fromState(state);
    let node = tree;

    // 1. Selection — descend fully-expanded nodes by UCT.
    while (node.untried.length === 0 && node.children.length > 0) {
      node = selectChild(node, options.exploration, random);
      game.make(node.move);
    }

    // 2. Expansion — add one child for an untried move.
    if (node.untried.length > 0 && !game.isTerminal()) {
      const index = random.below(node.untried.length);
      const move = node.untried[index] ?? 0;
      // Swap-remove: order does not matter and this avoids an O(n) splice.
      const last = node.untried.pop();
      if (index < node.untried.length && last !== undefined) node.untried[index] = last;

      const mover = game.turn;
      game.make(move);
      const moveCount = game.generateMoves(buffer);
      const child: TreeNode = {
        move,
        parent: node,
        mover,
        visits: 0,
        score: 0,
        children: [],
        untried: Array.from(buffer.subarray(0, moveCount)),
        terminal: game.isTerminal(),
      };
      node.children.push(child);
      node = child;
    }

    // 3. Simulation — play to the end under the rollout policy.
    const outcome = rollout(game, buffer, random, options);

    // 4. Backpropagation — credit each node from its own mover's perspective.
    for (let current: TreeNode | null = node; current !== null; current = current.parent) {
      current.visits++;
      current.score += outcomeFor(outcome, current.mover);
    }
  }

  const best = mostVisitedChild(tree);
  const winProbability = best.visits > 0 ? best.score / best.visits : 0.5;

  // The blunder roll happens after the search so the reported win probability
  // still reflects genuine evaluation — the analysis board must not lie about
  // the position just because an easy bot chose to throw the move away.
  const shouldBlunder = options.blunderRate > 0 && random.next() < options.blunderRate;
  // Regenerate the root moves: `buffer` was reused throughout the search.
  const rootMoveCountNow = root.generateMoves(buffer);
  const chosen = shouldBlunder ? (buffer[random.below(rootMoveCountNow)] ?? best.move) : best.move;

  return {
    move: decode(chosen),
    winProbability,
    iterations,
    elapsedMs: Date.now() - started,
    principalVariation: shouldBlunder ? [decode(chosen)] : variationFrom(tree),
    deliberateBlunder: shouldBlunder,
  };
}

/** UCT: exploitation plus an exploration bonus that decays with visits. */
function selectChild(node: TreeNode, exploration: number, random: Random): TreeNode {
  let best = node.children[0];
  let bestValue = Number.NEGATIVE_INFINITY;
  const logParent = Math.log(Math.max(node.visits, 1));

  for (const child of node.children) {
    // An unvisited child is always taken first; its UCT value is infinite.
    const value =
      child.visits === 0
        ? Number.POSITIVE_INFINITY
        : child.score / child.visits + exploration * Math.sqrt(logParent / child.visits);
    if (value > bestValue) {
      bestValue = value;
      best = child;
    }
  }

  if (best === undefined) {
    // Unreachable while children is non-empty; keeps the function total.
    return node.children[random.below(node.children.length)] ?? node;
  }
  return best;
}

/**
 * Plays the position out under the policy and returns the winner.
 *
 * `null` means a draw. Capped at 81 plies because a game cannot last longer —
 * the guard exists so a rules bug becomes a bounded failure instead of a hang
 * that takes the server's event loop with it.
 */
function rollout(
  game: MutableGame,
  buffer: Int32Array,
  random: Random,
  options: SearchOptions,
): Player | null {
  let depth = 0;
  while (!game.isTerminal() && depth < 81) {
    const count = game.generateMoves(buffer);
    if (count === 0) break;
    const mover = game.turn;
    game.make(
      selectPlayoutMove(game, buffer, count, mover, random, options.greediness, options.weights),
    );
    depth++;
  }
  const status = game.gameStatus;
  if (status === 'X_WON') return 'X';
  if (status === 'O_WON') return 'O';
  return null;
}

function outcomeFor(winner: Player | null, mover: Player): number {
  if (winner === null) return DRAW;
  return winner === mover ? WIN : LOSS;
}

/**
 * Picks the most-visited child rather than the highest-scoring one.
 *
 * Visit count is the more robust criterion: a child with a great average over
 * three visits is noise, whereas one the search returned to thousands of times
 * has actually been verified. This is standard MCTS practice.
 */
function mostVisitedChild(node: TreeNode): TreeNode {
  let best = node.children[0];
  for (const child of node.children) {
    if (best === undefined || child.visits > best.visits) best = child;
  }
  if (best === undefined) throw new Error('search produced no children');
  return best;
}

function variationFrom(root: TreeNode): Move[] {
  const line: Move[] = [];
  let node: TreeNode | undefined = root;
  while (node !== undefined && node.children.length > 0) {
    node = mostVisitedChild(node);
    line.push(decode(node.move));
    if (line.length >= 8) break;
  }
  return line;
}

function decode(encoded: number): Move {
  const board = Math.floor(encoded / 9);
  const cell = encoded % 9;
  if (!isIndex9(board) || !isIndex9(cell)) {
    throw new Error(`search produced an invalid move: ${String(encoded)}`);
  }
  return { board, cell };
}

export { DEFAULT_WEIGHTS };
export type { PolicyWeights };
