import { describe, expect, it } from 'vitest';
import { applyMove, applyMoveOrThrow, validateMove } from './apply.js';
import { movesFromNotation, toNotation } from './notation.js';
import { fromPosition, hashPosition, toPosition } from './position.js';
import { replay, replayToState, verifyGame } from './replay.js';
import {
  createGame,
  globalWinningLine,
  isTerminal,
  legalMoveCount,
  legalMoves,
  playableBoards,
  subBoardWinningLine,
  winnerOf,
} from './state.js';
import type { GameState, Index9, Move } from './index.js';

/**
 * A legal sequence handing board 0 to X down its middle column.
 *
 * Written out because every "closed board" scenario needs a genuinely reachable
 * position, and the forced-board rule makes those non-obvious to construct: X
 * can only return to board 0 when O's previous move was in cell 0.
 */
const BOARD_0_TO_X = '0.1 1.0 0.4 4.0 0.7';

/** Plays a sequence written as `board.cell` pairs, asserting each is legal. */
function play(moves: string, from: GameState = createGame()): GameState {
  let state = from;
  for (const token of moves.trim().split(/\s+/).filter(Boolean)) {
    const [board, cell] = token.split('.').map(Number);
    state = applyMoveOrThrow(state, { board: board as Index9, cell: cell as Index9 });
  }
  return state;
}

describe('initial position', () => {
  it('starts with X to move, anywhere on the board', () => {
    const game = createGame();
    expect(game.turn).toBe('X');
    expect(game.activeBoard).toBeNull();
    expect(game.status).toBe('IN_PROGRESS');
    expect(game.ply).toBe(0);
    expect(game.lastMove).toBeNull();
  });

  it('offers all 81 squares', () => {
    expect(legalMoves(createGame())).toHaveLength(81);
    expect(legalMoveCount(createGame())).toBe(81);
    expect(playableBoards(createGame())).toHaveLength(9);
  });
});

describe('the forced-board rule', () => {
  it('sends the opponent to the sub-board matching the cell just played', () => {
    const game = play('4.0');
    expect(game.activeBoard).toBe(0);
    expect(game.turn).toBe('O');
    expect(legalMoves(game).every((move) => move.board === 0)).toBe(true);
    expect(legalMoveCount(game)).toBe(9);
  });

  it('refuses a move outside the forced board', () => {
    const game = play('4.0');
    const rejection = validateMove(game, { board: 5, cell: 5 });
    expect(rejection?.reason).toBe('WRONG_BOARD');
  });

  it('grants a free move when the destination board is already won', () => {
    // X takes board 0 down its middle column (cells 1, 4, 7). Each X move there
    // banishes O to another board, and O's replies at cell 0 send X back.
    const game = play(BOARD_0_TO_X);
    expect(game.boards[0].status).toBe('WON_X');
    // X's last move was 0.7, pointing O at board 7 — still open, so no freedom yet.
    expect(game.activeBoard).toBe(7);

    // O plays 7.0, sending X to board 0, which X already won.
    const next = play('7.0', game);
    expect(next.activeBoard).toBeNull();
    expect(playableBoards(next)).not.toContain(0);
  });

  it('emits FREE_MOVE_GRANTED naming the board that was denied', () => {
    const game = play(`${BOARD_0_TO_X} 7.0`);
    // Playing cell 0 of any board points at board 0, which is closed.
    const result = applyMove(game, { board: 3, cell: 0 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.events).toContainEqual({ type: 'FREE_MOVE_GRANTED', deniedBoard: 0 });
  });

  it('never offers a closed board on a free move', () => {
    const game = play(`${BOARD_0_TO_X} 7.0`);
    expect(game.activeBoard).toBeNull();
    expect(legalMoves(game).some((move) => move.board === 0)).toBe(false);
  });
});

describe('sub-board resolution', () => {
  it('marks a sub-board won and reports its line', () => {
    const game = play(BOARD_0_TO_X);
    expect(game.boards[0].status).toBe('WON_X');
    expect(subBoardWinningLine(game, 0)).toEqual([
      false,
      true,
      false,
      false,
      true,
      false,
      false,
      true,
      false,
    ]);
  });

  it('emits SUB_BOARD_WON on the move that completes it', () => {
    const before = play('0.1 1.0 0.4 4.0');
    const result = applyMove(before, { board: 0, cell: 7 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const won = result.events.find((event) => event.type === 'SUB_BOARD_WON');
    expect(won).toMatchObject({ board: 0, player: 'X' });
  });

  it('draws a full sub-board and credits it to neither side', () => {
    // Board 4 one move from a dead draw: X at 0,2,3,7 and O at 1,4,5,6.
    // Reaching this via legal play would take a contrived 40-move game, so the
    // position is set up directly — which is also what puzzle import will do.
    const almostDrawn = 'XOXXOOOX.';
    const state = fromPosition(`${'.'.repeat(36)}${almostDrawn}${'.'.repeat(36)}|X|4`);
    expect(state).not.toBeNull();
    expect(state?.boards[4].status).toBe('OPEN');

    const filled = applyMoveOrThrow(state as GameState, { board: 4, cell: 8 });
    expect(filled.boards[4].status).toBe('DRAWN');
    expect(filled.wonX & (1 << 4)).toBe(0);
    expect(filled.wonO & (1 << 4)).toBe(0);
  });

  it('emits SUB_BOARD_DRAWN when a board fills with no winner', () => {
    const state = fromPosition(`${'.'.repeat(36)}XOXXOOOX.${'.'.repeat(36)}|X|4`) as GameState;
    const result = applyMove(state, { board: 4, cell: 8 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.events).toContainEqual({ type: 'SUB_BOARD_DRAWN', board: 4 });
  });
});

describe('global resolution', () => {
  it('declares a winner on three sub-boards in a line', () => {
    // X wins boards 0, 1, 2 — the top row.
    const position = `${'XXX......'.repeat(3)}${'.'.repeat(54)}|X|-`;
    const state = fromPosition(position);
    expect(state).not.toBeNull();
    expect(state?.status).toBe('X_WON');
    expect(winnerOf(state as GameState)).toBe('X');
    expect(globalWinningLine(state as GameState)).toEqual([
      true,
      true,
      true,
      false,
      false,
      false,
      false,
      false,
      false,
    ]);
  });

  it('rejects any move once the game is over', () => {
    const position = `${'XXX......'.repeat(3)}${'.'.repeat(54)}|O|-`;
    const state = fromPosition(position) as GameState;
    expect(isTerminal(state)).toBe(true);
    expect(legalMoves(state)).toHaveLength(0);
    expect(validateMove(state, { board: 8, cell: 8 })?.reason).toBe('GAME_OVER');
  });

  it('draws when every sub-board resolves with no line', () => {
    // Middle row of sub-boards (3,4,5) drawn, which kills six of the eight
    // global lines outright. The surviving two are the top and bottom rows, and
    // neither is monochrome: X X O across the top, O O X across the bottom.
    const x = 'XXX......';
    const o = 'OOO......';
    const d = 'XOXXOOOXX'; // full, no line for either side
    const layout = [x, x, o, d, d, d, o, o, x];
    const state = fromPosition(`${layout.join('')}|X|-`);
    expect(state).not.toBeNull();
    expect(state?.status).toBe('DRAW');
    expect(winnerOf(state as GameState)).toBeNull();
    expect(globalWinningLine(state as GameState)).toBeNull();
  });
});

describe('move validation refuses illegal input', () => {
  const game = createGame();

  it('rejects out-of-range coordinates from the network', () => {
    // Cast through unknown: this is exactly the shape a hostile client sends.
    const hostile = { board: 42, cell: -1 } as unknown as Move;
    expect(validateMove(game, hostile)?.reason).toBe('OUT_OF_RANGE');
  });

  it('rejects non-integer coordinates', () => {
    const hostile = { board: 1.5, cell: 0 } as unknown as Move;
    expect(validateMove(game, hostile)?.reason).toBe('OUT_OF_RANGE');
  });

  it('rejects a move by the wrong player when a player is asserted', () => {
    expect(validateMove(game, { board: 0, cell: 0 }, 'O')?.reason).toBe('NOT_YOUR_TURN');
    expect(validateMove(game, { board: 0, cell: 0 }, 'X')).toBeNull();
  });

  it('rejects an occupied cell', () => {
    const after = play('4.4');
    expect(validateMove(after, { board: 4, cell: 4 })?.reason).toBe('CELL_OCCUPIED');
  });

  it('never mutates the input state', () => {
    const before = createGame();
    const snapshot = toPosition(before);
    applyMove(before, { board: 4, cell: 4 });
    expect(toPosition(before)).toBe(snapshot);
  });
});

describe('position serialization', () => {
  it('round-trips an arbitrary game', () => {
    const game = play('4.0 0.4 4.1 1.4 4.2 2.4 8.8');
    const restored = fromPosition(toPosition(game));
    expect(restored).not.toBeNull();
    expect(toPosition(restored as GameState)).toBe(toPosition(game));
    expect(restored?.turn).toBe(game.turn);
    expect(restored?.activeBoard).toBe(game.activeBoard);
    expect(restored?.status).toBe(game.status);
    expect(restored?.ply).toBe(game.ply);
  });

  it('rejects malformed input rather than guessing', () => {
    expect(fromPosition('')).toBeNull();
    expect(fromPosition('too-short|X|-')).toBeNull();
    expect(fromPosition(`${'.'.repeat(81)}|Q|-`)).toBeNull();
    expect(fromPosition(`${'.'.repeat(81)}|X|9`)).toBeNull();
    expect(fromPosition(`${'Z'.repeat(81)}|X|-`)).toBeNull();
  });

  it('rejects a crafted position pointing at a closed board', () => {
    // Board 0 is won by X, yet the position claims X must play there.
    const crafted = `XXX......${'.'.repeat(72)}|O|0`;
    expect(fromPosition(crafted)).toBeNull();
  });

  it('hashes equal positions equally and different ones differently', () => {
    const a = play('4.0 0.4');
    const b = play('4.0 0.4');
    const c = play('4.0 0.5');
    expect(hashPosition(a)).toBe(hashPosition(b));
    expect(hashPosition(a)).not.toBe(hashPosition(c));
    expect(hashPosition(a)).toMatch(/^[0-9a-f]{8}$/);
  });
});

describe('notation', () => {
  it('maps the centre board top-left to d4', () => {
    expect(toNotation({ board: 4, cell: 0 })).toBe('d4');
  });

  it('maps corners of the flattened grid', () => {
    expect(toNotation({ board: 0, cell: 0 })).toBe('a1');
    expect(toNotation({ board: 8, cell: 8 })).toBe('i9');
    expect(toNotation({ board: 2, cell: 2 })).toBe('i1');
    expect(toNotation({ board: 6, cell: 6 })).toBe('a9');
  });

  it('round-trips every square', () => {
    for (let board = 0; board < 9; board++) {
      for (let cell = 0; cell < 9; cell++) {
        const move = { board: board as Index9, cell: cell as Index9 };
        expect(movesFromNotation(toNotation(move))).toEqual([move]);
      }
    }
  });

  it('rejects squares off the grid', () => {
    expect(movesFromNotation('j1')).toBeNull();
    expect(movesFromNotation('a0')).toBeNull();
    expect(movesFromNotation('zz')).toBeNull();
  });
});

describe('replay', () => {
  const moves: Move[] = [
    { board: 4, cell: 0 },
    { board: 0, cell: 4 },
    { board: 4, cell: 1 },
    { board: 1, cell: 4 },
    { board: 4, cell: 2 },
  ];

  it('produces one frame per ply plus the starting position', () => {
    const result = replay(moves);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.frames).toHaveLength(moves.length + 1);
    expect(result.frames[0]?.move).toBeNull();
    expect(result.frames[5]?.state.boards[4].status).toBe('WON_X');
  });

  it('records the events that fired at each ply', () => {
    const result = replay(moves);
    if (!result.ok) return;
    const final = result.frames[5];
    expect(final?.events.some((event) => event.type === 'SUB_BOARD_WON')).toBe(true);
  });

  it('reports how many options the mover had, for forced-move detection', () => {
    const result = replay(moves);
    if (!result.ok) return;
    expect(result.frames[0]?.options).toBe(81);
    expect(result.frames[1]?.options).toBe(9);
  });

  it('fails closed on an illegal move list and names the ply', () => {
    const tampered: Move[] = [...moves, { board: 7, cell: 7 }];
    const result = replay(tampered);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.atPly).toBe(5);
    expect(result.rejection.reason).toBe('WRONG_BOARD');
  });

  it('verifies a game against its final hash', () => {
    const final = replayToState(moves);
    expect(final).not.toBeNull();
    const hash = hashPosition(final as GameState);
    expect(verifyGame(moves, hash)).toBe(true);
    expect(verifyGame(moves.slice(0, -1), hash)).toBe(false);
  });
});
