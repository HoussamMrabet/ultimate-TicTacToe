import { describe, expect, it } from 'vitest';
import { applyMoveOrThrow } from './apply.js';
import { MutableGame } from './fast.js';
import { isIndex9 } from './nonet.js';
import { toPosition } from './position.js';
import { createGame, legalMoves } from './state.js';
import type { GameState, Move } from './index.js';

/**
 * Deterministic PRNG (mulberry32) so a failure is reproducible from its seed.
 * A flaky rules test is worse than no rules test.
 */
function rng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function decode(encoded: number): Move {
  const board = Math.floor(encoded / 9);
  const cell = encoded % 9;
  if (!isIndex9(board) || !isIndex9(cell)) throw new Error(`bad encoded move ${String(encoded)}`);
  return { board, cell };
}

describe('MutableGame agrees with the immutable engine', () => {
  it('produces identical positions across 500 random games', () => {
    const random = rng(0x5eed);
    const buffer = new Int32Array(81);

    for (let game = 0; game < 500; game++) {
      let immutable: GameState = createGame();
      const mutable = new MutableGame();

      while (!mutable.isTerminal()) {
        const fastCount = mutable.generateMoves(buffer);
        const slowMoves = legalMoves(immutable);

        // Both engines must offer exactly the same options, in the same order.
        expect(fastCount).toBe(slowMoves.length);
        for (let i = 0; i < fastCount; i++) {
          expect(decode(buffer[i] ?? -1)).toEqual(slowMoves[i]);
        }
        expect(mutable.turn).toBe(immutable.turn);

        const pick = Math.floor(random() * fastCount);
        const encoded = buffer[pick] ?? 0;
        mutable.make(encoded);
        immutable = applyMoveOrThrow(immutable, decode(encoded));

        expect(mutable.gameStatus).toBe(immutable.status);
      }

      expect(toPosition(mutable.toState())).toBe(toPosition(immutable));
    }
  });

  it('restores the exact prior position on unmake', () => {
    const random = rng(0xc0ffee);
    const buffer = new Int32Array(81);
    const mutable = new MutableGame();
    const snapshots: string[] = [];

    while (!mutable.isTerminal()) {
      snapshots.push(toPosition(mutable.toState()));
      const count = mutable.generateMoves(buffer);
      mutable.make(buffer[Math.floor(random() * count)] ?? 0);
    }

    while (snapshots.length > 0) {
      mutable.unmake();
      expect(toPosition(mutable.toState())).toBe(snapshots.pop());
    }
    expect(mutable.ply).toBe(0);
  });

  it('reaches a terminal state in every random game', () => {
    const random = rng(1234);
    const buffer = new Int32Array(81);

    for (let game = 0; game < 200; game++) {
      const mutable = new MutableGame();
      let guard = 0;
      while (!mutable.isTerminal()) {
        const count = mutable.generateMoves(buffer);
        expect(count).toBeGreaterThan(0);
        mutable.make(buffer[Math.floor(random() * count)] ?? 0);
        expect(++guard).toBeLessThanOrEqual(81);
      }
      expect(['X_WON', 'O_WON', 'DRAW']).toContain(mutable.gameStatus);
    }
  });
});
