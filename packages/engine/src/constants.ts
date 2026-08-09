import { type Index9, type Nonet, buildNonet } from './nonet.js';

/** Cells in a sub-board, and sub-boards in the game. Both are nine. */
export const NONET_SIZE = 9;

/** All nine cells occupied: `0b111111111`. */
export const FULL_MASK = 0b111_111_111;

/**
 * The eight three-in-a-row lines as 9-bit masks, in reading order: three rows,
 * three columns, then the two diagonals.
 */
export const LINE_MASKS: readonly number[] = [
  0b000_000_111, // top row
  0b000_111_000, // middle row
  0b111_000_000, // bottom row
  0b001_001_001, // left column
  0b010_010_010, // middle column
  0b100_100_100, // right column
  0b100_010_001, // top-left to bottom-right
  0b001_010_100, // top-right to bottom-left
];

/**
 * Lookup from any 9-bit occupancy mask to the winning line it contains.
 *
 * Stores `lineIndex + 1`, so `0` means "no line" and the table doubles as both
 * the predicate and the answer. 512 entries, built once at module load — this
 * is what makes win detection a single array read instead of eight loops, and
 * it is the reason MCTS rollouts in `@utt/ai` are fast enough to be useful.
 */
export const WIN_LOOKUP: Uint8Array = buildWinLookup();

function buildWinLookup(): Uint8Array {
  const table = new Uint8Array(FULL_MASK + 1);
  for (let mask = 0; mask <= FULL_MASK; mask++) {
    for (let line = 0; line < LINE_MASKS.length; line++) {
      const lineMask = LINE_MASKS[line];
      if (lineMask !== undefined && (mask & lineMask) === lineMask) {
        table[mask] = line + 1;
        break;
      }
    }
  }
  return table;
}

/** `true` if the mask contains at least one three-in-a-row. */
export function hasLine(mask: number): boolean {
  return (WIN_LOOKUP[mask & FULL_MASK] ?? 0) !== 0;
}

/**
 * The winning line in `mask` as a nine-slot boolean overlay, or `null`.
 *
 * Returned as an overlay rather than indices because every consumer — the
 * board renderer, the GSAP strike-through, the replay annotator — wants to ask
 * "is this particular cell part of the win?" per cell.
 */
export function findLine(mask: number): Nonet<boolean> | null {
  const found = WIN_LOOKUP[mask & FULL_MASK] ?? 0;
  if (found === 0) return null;
  const lineMask = LINE_MASKS[found - 1];
  if (lineMask === undefined) return null;
  return buildNonet((i) => (lineMask & bit(i)) !== 0);
}

/** The 9-bit mask with only `index` set. */
export function bit(index: Index9): number {
  return 1 << index;
}

/** Population count of a 9-bit mask. */
export function popcount(mask: number): number {
  let value = mask & FULL_MASK;
  let count = 0;
  while (value !== 0) {
    value &= value - 1;
    count++;
  }
  return count;
}
