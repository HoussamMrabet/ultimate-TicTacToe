import { applyMoveOrThrow } from './apply.js';
import { FULL_MASK, bit, hasLine, popcount } from './constants.js';
import { type Index9, INDICES, isIndex9 } from './nonet.js';
import { createGame } from './state.js';
import type { GameState, GameStatus, Move, Player } from './types.js';

/**
 * A mutable, allocation-free game with make/unmake — the search-only twin of
 * the immutable {@link GameState} API.
 *
 * Why both exist: application code wants immutability (React re-renders on
 * identity, replays keep every frame alive, and a pure engine cannot be
 * corrupted by a caller). Tree search wants the opposite — an MCTS playout
 * touches thousands of positions per move and cannot afford to allocate nine
 * objects each time.
 *
 * Rather than reimplement the rules a second time and risk them diverging,
 * this class is the *same* rules over flat typed arrays, and the test suite
 * cross-checks the two implementations against each other on random games. If
 * they ever disagree, CI fails.
 *
 * Not exported from the package root: only `@utt/ai` should reach for it.
 */
export class MutableGame {
  /** Per-sub-board occupancy for X and O, indexed 0..8. */
  private readonly x = new Int32Array(9);
  private readonly o = new Int32Array(9);
  /** Sub-board masks: won by X, won by O, drawn. */
  private wonX = 0;
  private wonO = 0;
  private drawn = 0;

  private turnIsX = true;
  private active: number = -1; // -1 means free move
  private status: GameStatus = 'IN_PROGRESS';

  /** Undo journal: one entry per made move. */
  private readonly history: {
    board: number;
    cell: number;
    wonX: number;
    wonO: number;
    drawn: number;
    active: number;
    status: GameStatus;
  }[] = [];

  static fromState(state: GameState): MutableGame {
    const game = new MutableGame();
    for (const board of INDICES) {
      game.x[board] = state.boards[board].x;
      game.o[board] = state.boards[board].o;
    }
    game.wonX = state.wonX;
    game.wonO = state.wonO;
    game.drawn = state.drawn;
    game.turnIsX = state.turn === 'X';
    game.active = state.activeBoard ?? -1;
    game.status = state.status;
    return game;
  }

  get ply(): number {
    return this.history.length;
  }

  get turn(): Player {
    return this.turnIsX ? 'X' : 'O';
  }

  get gameStatus(): GameStatus {
    return this.status;
  }

  isTerminal(): boolean {
    return this.status !== 'IN_PROGRESS';
  }

  /**
   * Writes every legal move into `out` as `board * 9 + cell` and returns the
   * count. Callers reuse one buffer across the whole search.
   */
  generateMoves(out: Int32Array): number {
    if (this.status !== 'IN_PROGRESS') return 0;
    let count = 0;
    for (let board = 0; board < 9; board++) {
      if (this.active >= 0 && this.active !== board) continue;
      if (this.boardClosed(board)) continue;
      const free = ~((this.x[board] ?? 0) | (this.o[board] ?? 0)) & FULL_MASK;
      for (let cell = 0; cell < 9; cell++) {
        if ((free & (1 << cell)) !== 0) {
          out[count++] = board * 9 + cell;
        }
      }
    }
    return count;
  }

  /** Applies an encoded `board * 9 + cell` move. Assumes it is legal. */
  make(encoded: number): void {
    const board = Math.floor(encoded / 9);
    const cell = encoded % 9;

    this.history.push({
      board,
      cell,
      wonX: this.wonX,
      wonO: this.wonO,
      drawn: this.drawn,
      active: this.active,
      status: this.status,
    });

    const mine = this.turnIsX ? this.x : this.o;
    const updated = (mine[board] ?? 0) | (1 << cell);
    mine[board] = updated;

    const boardBit = 1 << board;
    if (hasLine(updated)) {
      if (this.turnIsX) this.wonX |= boardBit;
      else this.wonO |= boardBit;
    } else if ((((this.x[board] ?? 0) | (this.o[board] ?? 0)) & FULL_MASK) === FULL_MASK) {
      this.drawn |= boardBit;
    }

    if (hasLine(this.wonX)) this.status = 'X_WON';
    else if (hasLine(this.wonO)) this.status = 'O_WON';
    else if (((this.wonX | this.wonO | this.drawn) & FULL_MASK) === FULL_MASK) this.status = 'DRAW';

    this.active = this.boardClosed(cell) ? -1 : cell;
    this.turnIsX = !this.turnIsX;
  }

  /** Reverts the most recent {@link make}. */
  unmake(): void {
    const last = this.history.pop();
    if (last === undefined) return;

    this.turnIsX = !this.turnIsX;
    const mine = this.turnIsX ? this.x : this.o;
    mine[last.board] = (mine[last.board] ?? 0) & ~(1 << last.cell);

    this.wonX = last.wonX;
    this.wonO = last.wonO;
    this.drawn = last.drawn;
    this.active = last.active;
    this.status = last.status;
  }

  /** The moves made so far, decoded. Used to hand a search result back out. */
  moveList(): Move[] {
    const moves: Move[] = [];
    for (const entry of this.history) {
      if (isIndex9(entry.board) && isIndex9(entry.cell)) {
        moves.push({ board: entry.board, cell: entry.cell });
      }
    }
    return moves;
  }

  /** Sub-boards held, for heuristic evaluation. */
  boardsWonBy(player: Player): number {
    return popcount(player === 'X' ? this.wonX : this.wonO);
  }

  /** Occupancy of one sub-board for one player, for heuristic evaluation. */
  cellsIn(board: Index9, player: Player): number {
    return popcount(this.rawMask(board, player));
  }

  /**
   * The raw 9-bit occupancy mask of one sub-board for one player.
   *
   * Exposed for the rollout policy, which scores candidate moves by testing
   * masks directly. Returning the number rather than a `SubBoard` keeps the
   * policy allocation-free on a path that runs millions of times per search.
   */
  rawMask(board: number, player: Player): number {
    return ((player === 'X' ? this.x[board] : this.o[board]) ?? 0) & FULL_MASK;
  }

  /** Whether a sub-board is resolved and therefore unplayable. */
  boardClosed(board: number): boolean {
    const boardBit = bit(board as Index9);
    return ((this.wonX | this.wonO | this.drawn) & boardBit) !== 0;
  }

  /** Rebuilds an immutable state, for handing results back to application code. */
  toState(): GameState {
    let state = createGame();
    for (const move of this.moveList()) {
      state = applyMoveOrThrow(state, move);
    }
    return state;
  }
}
