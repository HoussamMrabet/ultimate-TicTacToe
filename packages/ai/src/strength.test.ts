import type { AiDifficulty } from '@utt/contracts';
import { applyMoveOrThrow, createGame, fromPosition, isLegalMove, legalMoves } from '@utt/engine';
import type { GameState, Player } from '@utt/engine';
import { describe, expect, it } from 'vitest';
import { DIFFICULTY_PRESETS, chooseMove } from './index.js';
import { DEFAULT_WEIGHTS } from './policy.js';
import { createRandom } from './random.js';
import { search } from './search.js';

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

describe('search correctness', () => {
  it('only ever returns a legal move', () => {
    const random = createRandom(42);
    let state: GameState = createGame();

    while (state.status === 'IN_PROGRESS') {
      const { move } = chooseMove(state, 'CASUAL', random.below(0xffffff));
      expect(isLegalMove(state, move)).toBe(true);
      state = applyMoveOrThrow(state, move);
    }
    expect(['X_WON', 'O_WON', 'DRAW']).toContain(state.status);
  });

  it('returns the only move without searching when the move is forced', () => {
    // X is confined to board 0, which has a single free cell.
    const forced = fromPosition(`XOXXOOOX.${'.'.repeat(72)}|X|0`);
    expect(forced).not.toBeNull();
    const options = legalMoves(forced as GameState);
    expect(options).toHaveLength(1);

    const result = chooseMove(forced as GameState, 'MASTER', 1);
    expect(result.move).toEqual(options[0]);
    // The whole point: no budget was spent deciding something already decided.
    expect(result.iterations).toBe(0);
  });

  it('is deterministic for a given seed', () => {
    const state = createGame();
    const a = chooseMove(state, 'SKILLED', 12345);
    const b = chooseMove(state, 'SKILLED', 12345);
    expect(a.move).toEqual(b.move);
    expect(a.winProbability).toBeCloseTo(b.winProbability, 10);
  });

  it('varies with the seed, so play is not identical every game', () => {
    const state = createGame();
    const moves = new Set(
      [1, 2, 3, 4, 5, 6, 7, 8].map((seed) =>
        JSON.stringify(chooseMove(state, 'CASUAL', seed).move),
      ),
    );
    expect(moves.size).toBeGreaterThan(1);
  });

  it('respects its time budget', () => {
    const state = createGame();
    const started = Date.now();
    search(state, {
      iterations: 10_000_000,
      maxTimeMs: 200,
      exploration: 1.4,
      blunderRate: 0,
      greediness: 0.8,
      weights: DEFAULT_WEIGHTS,
      seed: 7,
    });
    // Generous ceiling: the clock is sampled every 64 iterations, and CI is slow.
    expect(Date.now() - started).toBeLessThan(2000);
  });
});

describe('tactical competence', () => {
  it('completes a sub-board when handed a free win', () => {
    // X owns cells 0 and 1 of board 4 and is confined there; cell 2 wins it.
    const position = `${'.'.repeat(36)}XX.......${'.'.repeat(36)}|X|4`;
    const state = fromPosition(position);
    expect(state).not.toBeNull();

    const { move } = chooseMove(state as GameState, 'EXPERT', 99);
    expect(move).toEqual({ board: 4, cell: 2 });
  });

  it('blocks the opponent"s immediate sub-board win', () => {
    // O threatens cells 0,1,2 of board 4; X is confined to board 4 and must block.
    const position = `${'.'.repeat(36)}OO..X....${'.'.repeat(36)}|X|4`;
    const state = fromPosition(position);
    expect(state).not.toBeNull();

    const { move } = chooseMove(state as GameState, 'EXPERT', 5);
    expect(move).toEqual({ board: 4, cell: 2 });
  });
});
