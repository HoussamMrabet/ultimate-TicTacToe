import { describe, expect, it } from 'vitest';
import { findLine, hasLine, popcount } from './constants.js';
import { MutableGame } from './fast.js';
import { buildNonet, isIndex9, withAt } from './nonet.js';
import { fromCoordinate, movesToNotation, toCoordinate } from './notation.js';
import { fromPosition, playerAtPly } from './position.js';
import { replayToState } from './replay.js';
import { createGame, isTerminal, legalMoveCount, maskOf, occupiedMask, opponent } from './state.js';
import type { GameState, Move } from './index.js';

describe('bit helpers', () => {
  it('detects lines in every winning mask and no others', () => {
    expect(hasLine(0b000_000_111)).toBe(true); // top row
    expect(hasLine(0b100_010_001)).toBe(true); // diagonal
    expect(hasLine(0b000_000_011)).toBe(false); // two in a row
    expect(hasLine(0)).toBe(false);
  });

  it('returns the specific line that won', () => {
    expect(findLine(0b100_100_100)).toEqual([
      false,
      false,
      true,
      false,
      false,
      true,
      false,
      false,
      true,
    ]);
    expect(findLine(0b000_000_011)).toBeNull();
  });

  it('counts set bits', () => {
    expect(popcount(0)).toBe(0);
    expect(popcount(0b111_111_111)).toBe(9);
    expect(popcount(0b101_010_101)).toBe(5);
  });
});

describe('nonet helpers', () => {
  it('accepts only integers 0..8 as indices', () => {
    expect(isIndex9(0)).toBe(true);
    expect(isIndex9(8)).toBe(true);
    expect(isIndex9(9)).toBe(false);
    expect(isIndex9(-1)).toBe(false);
    expect(isIndex9(3.5)).toBe(false);
    expect(isIndex9(Number.NaN)).toBe(false);
  });

  it('builds and updates without mutating the source', () => {
    const original = buildNonet((i) => i * 2);
    const updated = withAt(original, 3, 99);
    expect(updated[3]).toBe(99);
    expect(original[3]).toBe(6);
    expect(updated).toHaveLength(9);
  });
});

describe('state helpers', () => {
  it('flips the player', () => {
    expect(opponent('X')).toBe('O');
    expect(opponent('O')).toBe('X');
  });

  it('reads each side"s mask and the combined occupancy', () => {
    const board = { x: 0b000_000_101, o: 0b000_010_000, status: 'OPEN' as const };
    expect(maskOf(board, 'X')).toBe(0b000_000_101);
    expect(maskOf(board, 'O')).toBe(0b000_010_000);
    expect(occupiedMask(board)).toBe(0b000_010_101);
  });

  it('reports zero legal moves once the game ends', () => {
    const finished = fromPosition(`${'XXX......'.repeat(3)}${'.'.repeat(54)}|O|-`) as GameState;
    expect(isTerminal(finished)).toBe(true);
    expect(legalMoveCount(finished)).toBe(0);
  });

  it('knows X owns the even plies', () => {
    expect(playerAtPly(0)).toBe('X');
    expect(playerAtPly(1)).toBe('O');
    expect(playerAtPly(80)).toBe('X');
  });
});

describe('coordinates', () => {
  it('round-trips every square through absolute coordinates', () => {
    for (let board = 0; board < 9; board++) {
      for (let cell = 0; cell < 9; cell++) {
        const move = { board, cell } as Move;
        expect(fromCoordinate(toCoordinate(move))).toEqual(move);
      }
    }
  });

  it('rejects coordinates off the 9x9 grid', () => {
    expect(fromCoordinate({ row: -1, column: 0 })).toBeNull();
    expect(fromCoordinate({ row: 0, column: 9 })).toBeNull();
    expect(fromCoordinate({ row: 1.5, column: 0 })).toBeNull();
  });

  it('renders a move list as notation', () => {
    const moves: Move[] = [
      { board: 4, cell: 0 },
      { board: 0, cell: 4 },
    ];
    expect(movesToNotation(moves)).toBe('d4 b2');
    expect(movesToNotation([])).toBe('');
  });
});

describe('replayToState', () => {
  it('returns null on an illegal move list instead of a partial game', () => {
    const illegal: Move[] = [
      { board: 4, cell: 0 },
      { board: 5, cell: 5 }, // forced to board 0, played board 5
    ];
    expect(replayToState(illegal)).toBeNull();
  });

  it('returns the starting position for an empty move list', () => {
    expect(replayToState([])?.ply).toBe(0);
  });
});

describe('MutableGame construction and evaluation hooks', () => {
  it('adopts an existing immutable position', () => {
    const position = fromPosition(`${'XXX......'}${'OOO......'}${'.'.repeat(63)}|X|-`) as GameState;
    const game = MutableGame.fromState(position);

    expect(game.turn).toBe('X');
    expect(game.gameStatus).toBe('IN_PROGRESS');
    expect(game.boardsWonBy('X')).toBe(1);
    expect(game.boardsWonBy('O')).toBe(1);
    expect(game.boardClosed(0)).toBe(true);
    expect(game.boardClosed(2)).toBe(false);
  });

  it('counts a player"s stones inside a sub-board', () => {
    const game = new MutableGame();
    game.make(4 * 9 + 0); // X
    game.make(0 * 9 + 4); // O
    expect(game.cellsIn(4, 'X')).toBe(1);
    expect(game.cellsIn(0, 'O')).toBe(1);
    expect(game.cellsIn(8, 'X')).toBe(0);
  });

  it('decodes its own history back into moves', () => {
    const game = new MutableGame();
    game.make(4 * 9 + 0);
    game.make(0 * 9 + 4);
    expect(game.moveList()).toEqual([
      { board: 4, cell: 0 },
      { board: 0, cell: 4 },
    ]);
    expect(game.ply).toBe(2);
  });

  it('ignores unmake on a fresh game rather than corrupting state', () => {
    const game = new MutableGame();
    game.unmake();
    expect(game.ply).toBe(0);
    expect(game.turn).toBe('X');
    expect(game.toState()).toEqual(createGame());
  });
});
