import type { AiDifficulty } from './types';
import type { GameState } from '@/game/engine';
import { DEFAULT_WEIGHTS } from './policy';
import { type SearchOptions, type SearchResult, search } from './search';

/**
 * `@utt/ai` — the bot, shared between the server and offline mobile play.
 *
 * One implementation runs in both places, which is what makes "practice on a
 * plane, then play the same bot online" behave identically. It has no I/O, no
 * dependencies beyond the engine, and is fully deterministic given a seed.
 */

/**
 * Difficulty tiers.
 *
 * Two independent dials rather than one. Search budget sets *ceiling* strength;
 * blunder rate sets *consistency*. Lowering the budget alone produces a bot
 * that plays a weaker but perfectly steady game, which does not feel like a
 * human opponent at any level — a beginner's defining trait is the occasional
 * outright mistake, not uniformly mediocre play. Splitting the dials lets each
 * tier be tuned for how it *feels* as well as how often it wins.
 *
 * `thinkingDelayMs` is a floor on how long a move takes to arrive. An instant
 * reply reads as dismissive and makes the game feel like a form, not an
 * opponent; it also removes the beat a player needs to register what happened.
 */
export const DIFFICULTY_PRESETS: Record<
  AiDifficulty,
  Pick<SearchOptions, 'iterations' | 'maxTimeMs' | 'blunderRate' | 'greediness' | 'exploration'> & {
    thinkingDelayMs: number;
    label: string;
    description: string;
  }
> = {
  BEGINNER: {
    iterations: 80,
    maxTimeMs: 120,
    blunderRate: 0.35,
    greediness: 0.4,
    exploration: 1.6,
    thinkingDelayMs: 450,
    label: 'Beginner',
    description: 'Learning the rules. Misses obvious wins.',
  },
  CASUAL: {
    iterations: 600,
    maxTimeMs: 300,
    blunderRate: 0.15,
    greediness: 0.6,
    exploration: 1.5,
    thinkingDelayMs: 600,
    label: 'Casual',
    description: 'Plays sensibly. Will not punish every slip.',
  },
  SKILLED: {
    iterations: 3000,
    maxTimeMs: 800,
    blunderRate: 0.04,
    greediness: 0.75,
    exploration: 1.4,
    thinkingDelayMs: 700,
    label: 'Skilled',
    description: 'Sees the forced-board traps. Rarely errs.',
  },
  EXPERT: {
    iterations: 12000,
    maxTimeMs: 2000,
    blunderRate: 0,
    greediness: 0.85,
    exploration: 1.35,
    thinkingDelayMs: 800,
    label: 'Expert',
    description: 'Plans several boards ahead. Punishes mistakes.',
  },
  MASTER: {
    iterations: 40000,
    maxTimeMs: 4000,
    blunderRate: 0,
    greediness: 0.9,
    exploration: 1.25,
    thinkingDelayMs: 900,
    label: 'Master',
    description: 'Full strength. Expect no gifts.',
  },
};

/**
 * Chooses a move at the given difficulty.
 *
 * `seed` defaults to a time-derived value so unseeded play varies; supply one
 * explicitly in tests and when reproducing a reported game.
 */
export function chooseMove(
  state: GameState,
  difficulty: AiDifficulty,
  seed: number = Date.now() ^ (Math.random() * 0xffffffff),
): SearchResult {
  const preset = DIFFICULTY_PRESETS[difficulty];
  return search(state, {
    iterations: preset.iterations,
    maxTimeMs: preset.maxTimeMs,
    exploration: preset.exploration,
    blunderRate: preset.blunderRate,
    greediness: preset.greediness,
    weights: DEFAULT_WEIGHTS,
    seed: seed >>> 0,
  });
}

/**
 * Evaluates a position without the difficulty handicaps.
 *
 * Used by the analysis board to label mistakes and critical moments after a
 * game, where the answer should always be the engine's best judgement rather
 * than whatever tier the opponent was set to.
 */
export function analyse(state: GameState, maxTimeMs = 1500, seed = 1): SearchResult {
  return search(state, {
    iterations: 30000,
    maxTimeMs,
    exploration: 1.3,
    blunderRate: 0,
    greediness: 0.85,
    weights: DEFAULT_WEIGHTS,
    seed,
  });
}

export { search } from './search';
export type { SearchOptions, SearchResult } from './search';
export { DEFAULT_WEIGHTS, scoreMove } from './policy';
export type { PolicyWeights } from './policy';
export type { AiDifficulty } from './types';
export { createRandom } from './random';
export type { Random } from './random';
