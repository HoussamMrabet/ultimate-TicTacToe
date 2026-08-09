/**
 * A seedable PRNG (mulberry32).
 *
 * The search is deliberately reproducible. `Math.random()` would make a losing
 * bot move impossible to reproduce from a bug report, and would make the
 * strength tests flaky — a test that fails one run in twenty gets muted, and a
 * muted test protects nothing.
 *
 * This is not cryptographic and is never used where unpredictability matters
 * for security. Colour assignment, join codes, and tokens all use the platform
 * CSPRNG on the server instead.
 */
export interface Random {
  /** Uniform in [0, 1). */
  next(): number;
  /** Uniform integer in [0, bound). */
  below(bound: number): number;
}

export function createRandom(seed: number): Random {
  let state = seed >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    below: (bound: number) => Math.floor(next() * bound),
  };
}
