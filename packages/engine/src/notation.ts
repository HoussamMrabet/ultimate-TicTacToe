import { type Index9, isIndex9 } from './nonet.js';
import type { Move } from './types.js';

/**
 * Human-readable move notation.
 *
 * A move is written as its square on the flattened 9x9 grid: files `a`-`i`
 * left to right, ranks `1`-`9` top to bottom. Sub-board 4 cell 0 — the
 * top-left square of the centre board — is `d4`.
 *
 * Why absolute coordinates rather than a `board/cell` pair: it is how players
 * actually describe positions to each other, it sorts and greps sensibly, and
 * it gives the future opening database a key that reads like chess notation
 * instead of like an array index.
 */
const FILES = 'abcdefghi';

/** Absolute grid coordinates of a move, both 0-based, row from the top. */
export interface Coordinate {
  readonly row: number;
  readonly column: number;
}

export function toCoordinate(move: Move): Coordinate {
  return {
    row: Math.floor(move.board / 3) * 3 + Math.floor(move.cell / 3),
    column: (move.board % 3) * 3 + (move.cell % 3),
  };
}

export function fromCoordinate(coordinate: Coordinate): Move | null {
  const { row, column } = coordinate;
  if (!Number.isInteger(row) || !Number.isInteger(column)) return null;
  if (row < 0 || row > 8 || column < 0 || column > 8) return null;
  const board = Math.floor(row / 3) * 3 + Math.floor(column / 3);
  const cell = (row % 3) * 3 + (column % 3);
  if (!isIndex9(board) || !isIndex9(cell)) return null;
  return { board, cell };
}

/** Renders a move as e.g. `d4`. */
export function toNotation(move: Move): string {
  const { row, column } = toCoordinate(move);
  return `${FILES[column] ?? '?'}${String(row + 1)}`;
}

/** Parses `d4` back into a move, or `null` if it is not a valid square. */
export function fromNotation(notation: string): Move | null {
  const trimmed = notation.trim().toLowerCase();
  if (trimmed.length !== 2) return null;
  const column = FILES.indexOf(trimmed[0] ?? '');
  const row = Number(trimmed[1]) - 1;
  if (column < 0 || Number.isNaN(row)) return null;
  return fromCoordinate({ row, column });
}

/** Renders a full game as space-separated notation, e.g. `e5 d4 b2`. */
export function movesToNotation(moves: readonly Move[]): string {
  return moves.map(toNotation).join(' ');
}

/** Parses a space-separated notation string. Returns `null` if any square is bad. */
export function movesFromNotation(notation: string): Move[] | null {
  const tokens = notation.trim().split(/\s+/).filter(Boolean);
  const moves: Move[] = [];
  for (const token of tokens) {
    const move = fromNotation(token);
    if (move === null) return null;
    moves.push(move);
  }
  return moves;
}

/** The sub-board a move sends the opponent to, before considering closures. */
export function destinationBoard(move: Move): Index9 {
  return move.cell;
}
