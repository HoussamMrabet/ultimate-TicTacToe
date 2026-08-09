import type { Index9, Nonet } from './nonet.js';

/** The two sides. Strings (not 0/1) so JSON, logs, and the database read plainly. */
export type Player = 'X' | 'O';

/** Lifecycle of a single 3x3 sub-board. */
export type BoardStatus = 'OPEN' | 'WON_X' | 'WON_O' | 'DRAWN';

/** Lifecycle of the overall game, from the rules' point of view alone. */
export type GameStatus = 'IN_PROGRESS' | 'X_WON' | 'O_WON' | 'DRAW';

/**
 * A move: which sub-board, and which cell inside it.
 *
 * Both are 0..8 in reading order (left-to-right, top-to-bottom), so sub-board 0
 * is top-left and cell 8 is its bottom-right square.
 */
export interface Move {
  readonly board: Index9;
  readonly cell: Index9;
}

/** One 3x3 sub-board, as a pair of 9-bit occupancy masks plus its status. */
export interface SubBoard {
  /** Bitmask of cells occupied by X. Bit `n` set means cell `n` is X's. */
  readonly x: number;
  /** Bitmask of cells occupied by O. */
  readonly o: number;
  readonly status: BoardStatus;
}

/**
 * A complete, immutable game position.
 *
 * Everything here is derivable from the 81 cells alone; the extra fields are
 * cached so hot paths (legal-move generation, win checks) stay allocation-free.
 * {@link fromPosition} rebuilds them all from a bare position string, which is
 * what makes the canonical string a true serialization rather than a lossy one.
 */
export interface GameState {
  readonly boards: Nonet<SubBoard>;
  /** Bitmask over sub-boards won by X. */
  readonly wonX: number;
  /** Bitmask over sub-boards won by O. */
  readonly wonO: number;
  /** Bitmask over sub-boards that filled without a winner. */
  readonly drawn: number;
  /** Side to move. Meaningless once `status` is terminal. */
  readonly turn: Player;
  /**
   * The sub-board the mover is confined to, or `null` when they may play in
   * any open board — which happens on move one and whenever the previous move
   * pointed at a board that is already won or drawn.
   */
  readonly activeBoard: Index9 | null;
  readonly status: GameStatus;
  /** Half-moves played so far. */
  readonly ply: number;
  readonly lastMove: Move | null;
}

/** Why a move was refused. Every rejection is one of these — never an exception. */
export type MoveRejectionReason =
  /** The game already finished. */
  | 'GAME_OVER'
  /** `board` or `cell` was not an integer in 0..8. */
  | 'OUT_OF_RANGE'
  /** It is the other player's turn. */
  | 'NOT_YOUR_TURN'
  /** The mover is confined to another sub-board. */
  | 'WRONG_BOARD'
  /** That sub-board is already won or drawn. */
  | 'BOARD_CLOSED'
  /** That cell is already taken. */
  | 'CELL_OCCUPIED';

export interface MoveRejection {
  readonly reason: MoveRejectionReason;
  /** Operator-facing detail. Safe to log; never rendered raw to an opponent. */
  readonly detail: string;
}

/**
 * Something that became true because of a move.
 *
 * These drive three consumers from one source: the client's animation timeline,
 * the server's domain event bus (achievements, stats, notifications), and the
 * annotated replay. Deriving them in the engine means all three agree.
 */
export type MoveEvent =
  | {
      readonly type: 'SUB_BOARD_WON';
      readonly board: Index9;
      readonly player: Player;
      readonly line: Nonet<boolean>;
    }
  | { readonly type: 'SUB_BOARD_DRAWN'; readonly board: Index9 }
  | { readonly type: 'FREE_MOVE_GRANTED'; readonly deniedBoard: Index9 }
  | { readonly type: 'GAME_WON'; readonly player: Player; readonly line: Nonet<boolean> }
  | { readonly type: 'GAME_DRAWN' };

/** Result of attempting a move. A discriminated union — never throws. */
export type MoveResult =
  | { readonly ok: true; readonly state: GameState; readonly events: readonly MoveEvent[] }
  | { readonly ok: false; readonly rejection: MoveRejection };
