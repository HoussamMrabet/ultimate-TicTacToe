import { bit } from './constants.js';
import { type Index9, INDICES, buildNonet, isIndex9 } from './nonet.js';
import { occupiedMask, statusOfGame, statusOfSubBoard } from './state.js';
import type { GameState, Player, SubBoard } from './types.js';

/**
 * Canonical position strings.
 *
 * Format: `<81 cells>|<turn>|<activeBoard>` — for example
 * `.........|........X|...|X|4`, except the cells run together with no
 * separators. Cells are `.`, `X`, or `O` in board-major reading order (all
 * nine cells of sub-board 0, then sub-board 1, ...). `activeBoard` is `0`..`8`
 * or `-` for a free move.
 *
 * Two properties make this the right canonical form:
 *
 *  1. **It is complete.** Sub-board statuses and the won/drawn masks are all
 *     recomputed by {@link fromPosition}, so nothing is lost and nothing can
 *     drift out of sync with the cells it is supposed to summarize.
 *  2. **It is readable.** A position in a log, a bug report, or a Redis key can
 *     be understood by a human without tooling — which matters far more in
 *     practice than the handful of bytes a packed binary encoding would save.
 *
 * Ply and last move are intentionally absent: they are history, not position.
 * The move list carries those, and omitting them means transpositions share a
 * key — exactly what the opening database and AI transposition table want.
 */
const POSITION_CELLS = 81;
const FREE_BOARD_MARKER = '-';

export function toPosition(state: GameState): string {
  let cells = '';
  for (const board of INDICES) {
    const sub = state.boards[board];
    for (const cell of INDICES) {
      cells += cellChar(sub, cell);
    }
  }
  const active = state.activeBoard === null ? FREE_BOARD_MARKER : String(state.activeBoard);
  return `${cells}|${state.turn}|${active}`;
}

/**
 * Parses a canonical position string back into a full state.
 *
 * Returns `null` rather than throwing on malformed input: positions arrive from
 * URLs (shared puzzles), stored replays, and client resync requests, all of
 * which are untrusted. Callers must handle the `null` — failing closed.
 */
export function fromPosition(position: string): GameState | null {
  const parts = position.split('|');
  const [cells, turn, active] = parts;
  if (parts.length !== 3 || cells === undefined || turn === undefined || active === undefined) {
    return null;
  }
  if (cells.length !== POSITION_CELLS) return null;
  if (turn !== 'X' && turn !== 'O') return null;

  const activeBoard = parseActiveBoard(active);
  if (activeBoard === undefined) return null;

  const masks = INDICES.map(() => ({ x: 0, o: 0 }));

  for (let index = 0; index < POSITION_CELLS; index++) {
    const char = cells[index];
    const boardIndex = Math.floor(index / 9);
    const cellIndex = index % 9;
    if (!isIndex9(boardIndex) || !isIndex9(cellIndex)) return null;
    const target = masks[boardIndex];
    if (target === undefined) return null;
    if (char === 'X') target.x |= bit(cellIndex);
    else if (char === 'O') target.o |= bit(cellIndex);
    else if (char !== '.') return null;
  }

  const rebuilt = buildNonet<SubBoard>((board) => {
    const mask = masks[board] ?? { x: 0, o: 0 };
    return { x: mask.x, o: mask.o, status: statusOfSubBoard(mask.x, mask.o) };
  });

  let wonX = 0;
  let wonO = 0;
  let drawn = 0;
  for (const board of INDICES) {
    const status = rebuilt[board].status;
    if (status === 'WON_X') wonX |= bit(board);
    else if (status === 'WON_O') wonO |= bit(board);
    else if (status === 'DRAWN') drawn |= bit(board);
  }

  // A free-move marker is only valid when the named board really is closed, and
  // a named board must really be open. Rejecting inconsistent pairs stops a
  // crafted position from granting its author moves the rules would not.
  if (activeBoard !== null && rebuilt[activeBoard].status !== 'OPEN') return null;

  return {
    boards: rebuilt,
    wonX,
    wonO,
    drawn,
    turn,
    activeBoard,
    status: statusOfGame(wonX, wonO, drawn),
    ply: countPly(rebuilt),
    lastMove: null,
  };
}

/**
 * A 32-bit FNV-1a digest of the canonical position, as eight hex characters.
 *
 * Used for desync detection: every server acknowledgement carries the hash of
 * the position it produced, and the client compares it against its own
 * optimistically-applied state. A mismatch triggers a full snapshot resync.
 *
 * This is a checksum, not a MAC — it detects accidental divergence, and is not
 * relied on for anything an attacker benefits from forging. Move legality is
 * always re-derived server-side from stored state.
 */
export function hashPosition(state: GameState | string): string {
  const input = typeof state === 'string' ? state : toPosition(state);
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    // FNV prime 16777619, via shifts to stay in 32-bit integer math.
    hash = (hash + ((hash << 1) + (hash << 4) + (hash << 7) + (hash << 8) + (hash << 24))) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

function cellChar(board: SubBoard, cell: Index9): string {
  const mask = bit(cell);
  if ((board.x & mask) !== 0) return 'X';
  if ((board.o & mask) !== 0) return 'O';
  return '.';
}

function parseActiveBoard(raw: string): Index9 | null | undefined {
  if (raw === FREE_BOARD_MARKER) return null;
  const parsed = Number(raw);
  return isIndex9(parsed) ? parsed : undefined;
}

function countPly(boards: ReturnType<typeof buildNonet<SubBoard>>): number {
  let total = 0;
  for (const board of INDICES) {
    const sub = boards[board];
    let mask = occupiedMask(sub);
    while (mask !== 0) {
      mask &= mask - 1;
      total++;
    }
  }
  return total;
}

/** The side that moves at a given ply. X is always on even plies. */
export function playerAtPly(ply: number): Player {
  return ply % 2 === 0 ? 'X' : 'O';
}
