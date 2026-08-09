import type { AiDifficulty } from '@utt/contracts';
import { applyMoveOrThrow, createGame } from '@utt/engine';
import type { GameState, Player } from '@utt/engine';
import { describe, expect, it } from 'vitest';
import { DIFFICULTY_PRESETS, chooseMove } from './index.js';

/**
 * Bot-versus-bot match series.
 *
 * Split out from the fast suite because a full Expert series takes ~100s — too
 * slow to sit in the loop a developer runs on every save, but exactly the thing
 * that must not silently regress. Run by `pnpm test:strength` and in CI on a
 * schedule rather than on every push.
 */

/** Plays one bot against another and returns the winner, or null for a draw. */
function playMatch(x: AiDifficulty, o: AiDifficulty, seed: number): Player | null {
  let state: GameState = createGame();
  let ply = 0;
  while (state.status === 'IN_PROGRESS' && ply < 81) {
    const difficulty = state.turn === 'X' ? x : o;
    const { move } = chooseMove(state, difficulty, seed + ply * 7919);
    state = applyMoveOrThrow(state, move);
    ply++;
  }
  if (state.status === 'X_WON') return 'X';
  if (state.status === 'O_WON') return 'O';
  return null;
}

describe('difficulty tiers are actually ordered', () => {
  // The load-bearing test for the whole package. A difficulty system where the
  // tiers do not differ in measurable strength is decoration, and users notice.
  it('has Expert beat Beginner across a match series', () => {
    let expertWins = 0;
    const games = 12;

    for (let game = 0; game < games; game++) {
      // Alternate colours so the first-move advantage cancels out.
      const expertPlaysX = game % 2 === 0;
      const winner = expertPlaysX
        ? playMatch('EXPERT', 'BEGINNER', game * 1013)
        : playMatch('BEGINNER', 'EXPERT', game * 1013);
      const expertColor: Player = expertPlaysX ? 'X' : 'O';
      if (winner === expertColor) expertWins++;
    }

    expect(expertWins).toBeGreaterThanOrEqual(9);
  }, 120_000);

  it('has Skilled beat Beginner more often than not', () => {
    let skilledWins = 0;
    const games = 8;

    for (let game = 0; game < games; game++) {
      const skilledPlaysX = game % 2 === 0;
      const winner = skilledPlaysX
        ? playMatch('SKILLED', 'BEGINNER', 7000 + game * 331)
        : playMatch('BEGINNER', 'SKILLED', 7000 + game * 331);
      const skilledColor: Player = skilledPlaysX ? 'X' : 'O';
      if (winner === skilledColor) skilledWins++;
    }

    expect(skilledWins).toBeGreaterThanOrEqual(5);
  }, 120_000);

  it('increases search budget monotonically across tiers', () => {
    const order: AiDifficulty[] = ['BEGINNER', 'CASUAL', 'SKILLED', 'EXPERT', 'MASTER'];
    for (let i = 1; i < order.length; i++) {
      const previous = DIFFICULTY_PRESETS[order[i - 1] as AiDifficulty];
      const current = DIFFICULTY_PRESETS[order[i] as AiDifficulty];
      expect(current.iterations).toBeGreaterThan(previous.iterations);
      expect(current.blunderRate).toBeLessThanOrEqual(previous.blunderRate);
    }
  });

  it('discloses a thinking delay for every tier', () => {
    // An instant reply reads as a form submission rather than an opponent.
    for (const preset of Object.values(DIFFICULTY_PRESETS)) {
      expect(preset.thinkingDelayMs).toBeGreaterThan(0);
      expect(preset.label).toBeTruthy();
      expect(preset.description).toBeTruthy();
    }
  });
});
