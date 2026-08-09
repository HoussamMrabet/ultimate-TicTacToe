'use client';

import { DIFFICULTY_PRESETS } from '@utt/ai';
import type { AiDifficulty } from '@utt/contracts';
import { applyMove, createGame, type GameState, type Index9, type Player } from '@utt/engine';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Board } from '@/components/board/Board';
import { AiGameRail } from '@/components/board/AiGameRail';
import { useAiOpponent } from '@/hooks/useAiOpponent';

const DIFFICULTIES: AiDifficulty[] = ['BEGINNER', 'CASUAL', 'SKILLED', 'EXPERT', 'MASTER'];

/**
 * Practice against the bot.
 *
 * Entirely client-side: no account, no server, no network. The same
 * `@utt/engine` that adjudicates ranked matches decides every move, and the
 * same `@utt/ai` the server would use runs in a worker beside it.
 *
 * The player is always X and therefore always moves first. That is deliberate
 * for a practice mode — a bot opening the game before the player has done
 * anything is disorienting, and first-move advantage does not matter when
 * nothing is at stake.
 */
export default function AiGamePage() {
  const [difficulty, setDifficulty] = useState<AiDifficulty>('CASUAL');
  const [state, setState] = useState<GameState>(createGame);
  const [history, setHistory] = useState<GameState[]>([]);

  const humanSeat: Player = 'X';
  const botSeat: Player = 'O';

  const applyBotMove = useCallback((board: Index9, cell: Index9) => {
    setState((current) => {
      const result = applyMove(current, { board, cell }, botSeat);
      // The bot only ever proposes moves its own engine generated, so a
      // rejection here would mean the two disagreed — refuse rather than
      // corrupt the position.
      return result.ok ? result.state : current;
    });
  }, []);

  const { requestMove, cancel, thinking } = useAiOpponent({
    difficulty,
    onMove: (move) => {
      applyBotMove(move.board, move.cell);
    },
  });

  const handleMove = useCallback((board: Index9, cell: Index9) => {
    setState((current) => {
      const result = applyMove(current, { board, cell }, humanSeat);
      if (!result.ok) return current;
      setHistory((past) => [...past, current]);
      return result.state;
    });
  }, []);

  // Hand the position to the bot whenever it is on move. Driven by an effect
  // rather than called from the click handler so it also fires after a take-back
  // that lands back on the bot's turn.
  const lastRequested = useRef<string | null>(null);
  useEffect(() => {
    if (state.status !== 'IN_PROGRESS' || state.turn !== botSeat) return;
    // Guard against React 19 strict-mode double-invocation issuing two searches.
    const key = `${String(state.ply)}:${state.turn}`;
    if (lastRequested.current === key) return;
    lastRequested.current = key;
    requestMove(state);
  }, [state, requestMove]);

  const takeBack = useCallback(() => {
    cancel();
    lastRequested.current = null;
    setHistory((past) => {
      // Step back over the bot's reply as well, so a take-back returns the
      // player to their own decision rather than to a position they cannot act on.
      const target = past.at(-1)?.turn === humanSeat ? past.at(-1) : past.at(-2);
      if (target === undefined) return past;
      setState(target);
      return past.slice(0, past.at(-1)?.turn === humanSeat ? -1 : -2);
    });
  }, [cancel]);

  const restart = useCallback(() => {
    cancel();
    lastRequested.current = null;
    setState(createGame());
    setHistory([]);
  }, [cancel]);

  const changeDifficulty = useCallback(
    (next: AiDifficulty) => {
      cancel();
      lastRequested.current = null;
      setDifficulty(next);
      setState(createGame());
      setHistory([]);
    },
    [cancel],
  );

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-7xl flex-col gap-6 p-4 lg:flex-row lg:items-center lg:gap-10 lg:p-8">
      <div className="order-2 flex-1 lg:order-1">
        <Board
          state={state}
          seat={humanSeat}
          onMove={handleMove}
          locked={thinking || state.turn === botSeat}
        />
      </div>

      <aside className="order-1 w-full lg:order-2 lg:w-80">
        <AiGameRail
          state={state}
          difficulty={difficulty}
          difficulties={DIFFICULTIES}
          presets={DIFFICULTY_PRESETS}
          thinking={thinking}
          humanSeat={humanSeat}
          canTakeBack={history.length > 0}
          onDifficultyChange={changeDifficulty}
          onTakeBack={takeBack}
          onRestart={restart}
        />
      </aside>
    </main>
  );
}
