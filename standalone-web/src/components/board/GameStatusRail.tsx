'use client';

import { legalMoveCount, type GameState } from '@/game/engine';
import { Mark } from './Mark';

interface GameStatusRailProps {
  state: GameState;
  canUndo: boolean;
  onUndo: () => void;
  onRestart: () => void;
}

/**
 * The rail beside the board: whose turn, where they may play, and the controls.
 *
 * Its real job is teaching the forced-board rule in words, alongside the
 * spotlight that teaches it visually. New players need both — the animation
 * shows *that* something moved, the sentence says *why*.
 *
 * Copy follows the interface-writing rules: active voice, plain verbs, and a
 * control named for exactly what it does.
 */
export function GameStatusRail({ state, canUndo, onUndo, onRestart }: GameStatusRailProps) {
  const finished = state.status !== 'IN_PROGRESS';

  return (
    <div className="border-lattice bg-slate/80 flex flex-col gap-6 rounded-lg border p-5 backdrop-blur">
      <header className="flex items-center gap-3">
        {!finished && (
          <span className="h-9 w-9 shrink-0">
            <Mark player={state.turn} />
          </span>
        )}
        <div className="min-w-0">
          <h1 className="font-display text-xl leading-tight">{headline(state)}</h1>
          <p className="text-ash mt-0.5 text-sm">{instruction(state)}</p>
        </div>
      </header>

      <dl className="border-lattice grid grid-cols-2 gap-4 border-t pt-4">
        <div>
          <dt className="text-ash text-xs tracking-wide uppercase">Move</dt>
          <dd data-clock className="text-lg">
            {state.ply}
          </dd>
        </div>
        <div>
          <dt className="text-ash text-xs tracking-wide uppercase">Options</dt>
          <dd data-clock className="text-lg">
            {legalMoveCount(state)}
          </dd>
        </div>
      </dl>

      <div className="flex gap-2">
        <button
          type="button"
          onClick={onUndo}
          disabled={!canUndo}
          className="border-lattice hover:bg-steel focus-visible:ring-frost flex-1 rounded-md border px-4 py-2 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40"
        >
          Take back
        </button>
        <button
          type="button"
          onClick={onRestart}
          className="bg-ember text-void focus-visible:ring-frost flex-1 rounded-md px-4 py-2 text-sm font-semibold transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:outline-none"
        >
          New game
        </button>
      </div>
    </div>
  );
}

function headline(state: GameState): string {
  switch (state.status) {
    case 'X_WON':
      return 'X wins';
    case 'O_WON':
      return 'O wins';
    case 'DRAW':
      return 'Drawn';
    case 'IN_PROGRESS':
      return `${state.turn} to move`;
  }
}

/**
 * The one sentence that teaches the game.
 *
 * Names the constraint in the terms a player sees on screen — "any open board"
 * rather than "activeBoard is null" — and explains *why* they were freed, since
 * that is the part newcomers consistently miss.
 */
function instruction(state: GameState): string {
  if (state.status !== 'IN_PROGRESS') return 'Start another game when you are ready.';
  if (state.ply === 0) return 'Open anywhere. Your move sends your opponent to the matching board.';
  if (state.activeBoard === null) return 'That board is closed, so you may play in any open board.';
  return `Play in the highlighted board.`;
}
