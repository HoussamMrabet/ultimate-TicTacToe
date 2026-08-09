'use client';

import {
  INDICES,
  applyMove,
  globalWinningLine,
  isClosed,
  subBoardWinningLine,
  type GameState,
  type Index9,
  type Player,
} from '@/game/engine';
import { useCallback, useRef } from 'react';
import { useBoardMotion } from '@/hooks/useBoardMotion';
import { SubBoard } from './SubBoard';

interface BoardProps {
  state: GameState;
  /** The viewer's seat. `null` means spectating — the board becomes read-only. */
  seat: Player | null;
  onMove: (board: Index9, cell: Index9) => void;
  /** Blocks input while a move is in flight or the socket is reconnecting. */
  locked?: boolean;
}

/**
 * The board.
 *
 * A square that owns its own aspect ratio and scales to whatever space it is
 * given — the play screen has no hero section because the board *is* the hero.
 *
 * Two structural decisions worth naming:
 *
 *  - **Sub-board gutters are wider than cell gaps.** The nesting has to be
 *    visible in the geometry itself; a uniform grid of 81 cells reads as one
 *    9x9 board, which is the wrong mental model and the most common way this
 *    game is drawn badly.
 *  - **Legality is computed, never trusted from props.** `playable` comes from
 *    the engine on every render, so the rendered affordances cannot drift from
 *    the rules.
 */
export function Board({ state, seat, onMove, locked = false }: BoardProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const { playMoveEvents } = useBoardMotion(containerRef);

  const yourTurn = seat !== null && seat === state.turn && state.status === 'IN_PROGRESS';
  const globalLine = globalWinningLine(state);

  const handlePlay = useCallback(
    (board: Index9, cell: Index9) => {
      if (locked || !yourTurn) return;

      // The move is applied locally first purely to learn which events it
      // produces, so the animation can start on the same frame as the click
      // rather than waiting for a state update to propagate down.
      const preview = applyMove(state, { board, cell }, seat ?? undefined);
      if (!preview.ok) return;

      playMoveEvents(board, cell, preview.events, preview.state.activeBoard);
      onMove(board, cell);
    },
    [locked, yourTurn, state, seat, playMoveEvents, onMove],
  );

  return (
    <div
      ref={containerRef}
      className="relative mx-auto aspect-square w-full max-w-[min(88vh,44rem)] select-none"
      role="grid"
      aria-label="Ultimate Tic-Tac-Toe board"
      aria-busy={locked}
    >
      {/* The travelling spotlight. Absolutely positioned and transform-only, so
          it never triggers layout while moving across the board. */}
      <div
        data-spotlight-beam
        aria-hidden="true"
        className="bg-ember/70 pointer-events-none absolute top-0 left-0 h-8 w-8 -translate-x-1/2 -translate-y-1/2 rounded-full opacity-0 blur-xl will-change-transform"
      />

      <div className="grid h-full w-full grid-cols-3 gap-2 sm:gap-3">
        {INDICES.map((board) => (
          <SubBoard
            key={board}
            state={state}
            board={board}
            playable={isPlayable(state, board)}
            seat={seat}
            onPlay={handlePlay}
            winningLine={subBoardWinningLine(state, board)}
          />
        ))}
      </div>

      {globalLine !== null && (
        <div className="pointer-events-none absolute inset-0" aria-hidden="true">
          {/* The winning three boards are highlighted by the victory timeline;
              this ring frames the result once the motion settles. */}
          <div className="ring-gold/40 absolute inset-0 animate-pulse rounded-lg ring-2 motion-reduce:animate-none" />
        </div>
      )}

      {/* A single live region announces turn changes. Announcing every cell
          would flood a screen reader on every move. */}
      <p className="sr-only" aria-live="polite">
        {liveStatus(state, seat)}
      </p>
    </div>
  );
}

/** Whether the side to move may play in this sub-board. */
function isPlayable(state: GameState, board: Index9): boolean {
  if (state.status !== 'IN_PROGRESS') return false;
  if (isClosed(state.boards[board])) return false;
  return state.activeBoard === null || state.activeBoard === board;
}

function liveStatus(state: GameState, seat: Player | null): string {
  if (state.status === 'X_WON') return 'X wins the game.';
  if (state.status === 'O_WON') return 'O wins the game.';
  if (state.status === 'DRAW') return 'The game is drawn.';

  const whose = seat === state.turn ? 'Your turn' : `${state.turn} to move`;
  if (state.activeBoard === null) return `${whose}. Play in any open board.`;
  return `${whose}. Play in board ${String(state.activeBoard + 1)}.`;
}
