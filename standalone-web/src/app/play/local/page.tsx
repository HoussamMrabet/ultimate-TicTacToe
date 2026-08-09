'use client';

import { applyMove, createGame, type GameState, type Index9 } from '@/game/engine';
import { useCallback, useState } from 'react';
import { Board } from '@/components/board/Board';
import { GameStatusRail } from '@/components/board/GameStatusRail';

/**
 * Local pass-and-play.
 *
 * The simplest possible consumer of the engine, and the reason it is worth
 * having as a standalone package: no network, no auth, no server — the same
 * rules that adjudicate a ranked match run entirely in the browser here.
 *
 * There is no seat restriction: whoever holds the device is by definition the
 * side to move, so `seat` follows `state.turn`.
 */
export default function LocalGamePage() {
  const [state, setState] = useState<GameState>(createGame);
  const [history, setHistory] = useState<GameState[]>([]);

  const handleMove = useCallback((board: Index9, cell: Index9) => {
    setState((current) => {
      const result = applyMove(current, { board, cell });
      if (!result.ok) return current;
      setHistory((past) => [...past, current]);
      return result.state;
    });
  }, []);

  const undo = useCallback(() => {
    setHistory((past) => {
      const previous = past.at(-1);
      if (previous === undefined) return past;
      setState(previous);
      return past.slice(0, -1);
    });
  }, []);

  const restart = useCallback(() => {
    setState(createGame());
    setHistory([]);
  }, []);

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-7xl flex-col gap-6 p-4 lg:flex-row lg:items-center lg:gap-10 lg:p-8">
      <div className="order-2 flex-1 lg:order-1">
        <Board state={state} seat={state.turn} onMove={handleMove} />
      </div>

      <aside className="order-1 w-full lg:order-2 lg:w-80">
        <GameStatusRail
          state={state}
          canUndo={history.length > 0}
          onUndo={undo}
          onRestart={restart}
        />
      </aside>
    </main>
  );
}
