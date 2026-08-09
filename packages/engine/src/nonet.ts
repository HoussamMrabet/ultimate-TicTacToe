/**
 * Type-safe primitives for the fixed-length groups of nine that this game is
 * built out of (nine sub-boards, nine cells per sub-board).
 *
 * Why this module exists: the repo compiles with `noUncheckedIndexedAccess`,
 * which makes every `array[i]` read `T | undefined`. Bitboard code indexes
 * constantly, so without help it would drown in non-null assertions — exactly
 * the kind of unchecked escape hatch this codebase bans.
 *
 * Instead we model "exactly nine of something" as a tuple and constrain the
 * index to the literal union `0..8`. TypeScript can then prove every read is
 * in-bounds, so the engine contains zero assertions and zero `any`.
 */

/** A read-only tuple of exactly nine `T`. */
export type Nonet<T> = readonly [T, T, T, T, T, T, T, T, T];

/** Any valid index into a {@link Nonet}. */
export type Index9 = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

/** All nine indices, in order. Iterate this instead of a numeric `for` loop. */
export const INDICES: Nonet<Index9> = [0, 1, 2, 3, 4, 5, 6, 7, 8];

/** Narrows an arbitrary number to a valid nonet index. */
export function isIndex9(value: number): value is Index9 {
  return Number.isInteger(value) && value >= 0 && value <= 8;
}

/**
 * Builds a nonet by calling `fn` for each index.
 *
 * The single cast here is the price of admission for the whole type-safe
 * scheme: `Array.from` cannot express "this produced exactly nine elements".
 * It is provably correct because the source array is `INDICES`, which has
 * length nine by its own type.
 */
export function buildNonet<T>(fn: (index: Index9) => T): Nonet<T> {
  return INDICES.map(fn) as unknown as Nonet<T>;
}

/** Returns a copy of `nonet` with `index` replaced by `value`. */
export function withAt<T>(nonet: Nonet<T>, index: Index9, value: T): Nonet<T> {
  return buildNonet((i) => (i === index ? value : nonet[i]));
}
