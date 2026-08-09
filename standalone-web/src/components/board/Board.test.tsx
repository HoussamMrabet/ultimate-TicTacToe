import {
  applyMoveOrThrow,
  createGame,
  fromPosition,
  type GameState,
  type Index9,
} from '@/game/engine';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Board } from './Board';

/** Plays a legal sequence written as `board.cell` pairs. */
function play(moves: string, from: GameState = createGame()): GameState {
  let state = from;
  for (const token of moves.trim().split(/\s+/).filter(Boolean)) {
    const [board, cell] = token.split('.').map(Number);
    state = applyMoveOrThrow(state, { board: board as Index9, cell: cell as Index9 });
  }
  return state;
}

describe('the board renders the rules', () => {
  it('offers all 81 squares at the start', () => {
    render(<Board state={createGame()} seat="X" onMove={vi.fn()} />);
    const playable = screen.getAllByRole('button', { name: /play here$/ });
    expect(playable).toHaveLength(81);
  });

  it('offers only the forced board once a move has been played', () => {
    // X plays cell 1 of board 0, sending O to board 1.
    const state = play('0.1');
    render(<Board state={state} seat="O" onMove={vi.fn()} />);

    const playable = screen.getAllByRole('button', { name: /play here$/ });
    expect(playable).toHaveLength(9);
    // Board 1 occupies rows 1-3, columns d-f in absolute notation.
    for (const button of playable) {
      expect(button.getAttribute('aria-label')).toMatch(/^[def][123],/);
    }
  });

  it('marks every other square unavailable rather than hiding it', () => {
    // The whole position must stay readable for planning; only the invitation
    // to click is withdrawn.
    const state = play('0.1');
    render(<Board state={state} seat="O" onMove={vi.fn()} />);
    expect(screen.getAllByRole('button', { name: /not available$/ })).toHaveLength(71);
  });

  it('never offers a square in a closed board on a free move', () => {
    // X takes board 0 down its middle column, then O sends X back to it.
    const state = play('0.1 1.0 0.4 4.0 0.7 7.0');
    expect(state.boards[0].status).toBe('WON_X');
    expect(state.activeBoard).toBeNull();

    render(<Board state={state} seat="X" onMove={vi.fn()} />);
    for (const button of screen.getAllByRole('button', { name: /play here$/ })) {
      // Board 0 is columns a-c, rows 1-3.
      expect(button.getAttribute('aria-label')).not.toMatch(/^[abc][123],/);
    }
  });
});

describe('input is gated by the rules, not by the caller', () => {
  it('reports a legal move', async () => {
    const onMove = vi.fn();
    render(<Board state={createGame()} seat="X" onMove={onMove} />);

    await userEvent.click(screen.getByRole('button', { name: /^e5, empty, play here$/ }));
    // e5 is the centre cell of the centre board.
    expect(onMove).toHaveBeenCalledWith(4, 4);
  });

  it('ignores a click when it is not your turn', async () => {
    const onMove = vi.fn();
    render(<Board state={createGame()} seat="O" onMove={onMove} />);

    const target = screen.getByRole('button', { name: /^e5, empty, not available$/ });
    await userEvent.click(target);
    expect(onMove).not.toHaveBeenCalled();
  });

  it('ignores clicks while locked', async () => {
    const onMove = vi.fn();
    render(<Board state={createGame()} seat="X" onMove={onMove} locked />);
    await userEvent.click(screen.getByRole('button', { name: /^e5, empty, play here$/ }));
    expect(onMove).not.toHaveBeenCalled();
  });

  it('is read-only for spectators', () => {
    render(<Board state={createGame()} seat={null} onMove={vi.fn()} />);
    expect(screen.queryAllByRole('button', { name: /play here$/ })).toHaveLength(0);
  });

  it('accepts no input once the game is over', () => {
    const finished = fromPosition(`${'XXX......'.repeat(3)}${'.'.repeat(54)}|O|-`) as GameState;
    render(<Board state={finished} seat="O" onMove={vi.fn()} />);
    expect(screen.queryAllByRole('button', { name: /play here$/ })).toHaveLength(0);
  });
});

describe('accessibility', () => {
  it('announces the constraint, not just the turn', () => {
    const state = play('0.1');
    render(<Board state={state} seat="O" onMove={vi.fn()} />);
    expect(screen.getByText(/Your turn\. Play in board 2\./)).toBeInTheDocument();
  });

  it('announces when the constraint lifts, and why', () => {
    const state = play('0.1 1.0 0.4 4.0 0.7 7.0');
    render(<Board state={state} seat="X" onMove={vi.fn()} />);
    expect(screen.getByText(/Play in any open board\./)).toBeInTheDocument();
  });

  it('announces the result', () => {
    const finished = fromPosition(`${'XXX......'.repeat(3)}${'.'.repeat(54)}|O|-`) as GameState;
    render(<Board state={finished} seat="O" onMove={vi.fn()} />);
    expect(screen.getByText('X wins the game.')).toBeInTheDocument();
  });

  it('names every square with its coordinate and occupant', () => {
    const state = play('4.4');
    render(<Board state={state} seat="O" onMove={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'e5, X' })).toBeInTheDocument();
  });
});
