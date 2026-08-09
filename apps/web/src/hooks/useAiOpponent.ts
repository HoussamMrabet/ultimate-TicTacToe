'use client';

import { DIFFICULTY_PRESETS } from '@utt/ai';
import type { AiDifficulty } from '@utt/contracts';
import { toPosition, type GameState, type Move } from '@utt/engine';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { AiRequest, AiResponse } from '@/workers/ai.worker';

interface UseAiOpponentOptions {
  difficulty: AiDifficulty;
  /** Called when the bot has decided. */
  onMove: (move: Move) => void;
}

interface PendingSearch {
  readonly id: number;
  readonly startedAt: number;
  readonly floorMs: number;
}

/**
 * Runs the bot on a worker thread and reports when it is thinking.
 *
 * Two behaviours here exist for feel rather than correctness:
 *
 *  - **A minimum thinking time.** An instant reply reads as a form submission
 *    rather than an opponent, and it removes the beat a player needs to see
 *    what just happened. Easier tiers search for milliseconds, so without a
 *    floor they would answer before the player's own mark finished animating.
 *  - **Request correlation.** Every search carries an id, and a reply whose id
 *    is not the current one is discarded. Taking back a move mid-search would
 *    otherwise apply the bot's answer to a position that no longer exists.
 */
export function useAiOpponent({ difficulty, onMove }: UseAiOpponentOptions) {
  const workerRef = useRef<Worker | null>(null);
  const pendingRef = useRef<PendingSearch | null>(null);
  const nextId = useRef(0);
  const timerRef = useRef<number | null>(null);
  const [thinking, setThinking] = useState(false);

  // Read through a ref so changing the callback does not tear down and
  // recreate the worker, which would abandon an in-flight search.
  const onMoveRef = useRef(onMove);
  useEffect(() => {
    onMoveRef.current = onMove;
  }, [onMove]);

  useEffect(() => {
    // `new URL(..., import.meta.url)` is the form the bundler statically
    // analyses; a string path would not be traced and would 404 in production.
    const worker = new Worker(new URL('../workers/ai.worker.ts', import.meta.url));
    workerRef.current = worker;

    const handle = (event: MessageEvent<AiResponse>) => {
      const response = event.data;
      const pending = pendingRef.current;

      // A reply for a superseded or cancelled search is stale by definition.
      if (pending === null || response.id !== pending.id) return;

      const deliver = () => {
        pendingRef.current = null;
        timerRef.current = null;
        setThinking(false);
        if (response.ok) onMoveRef.current(response.move);
      };

      // The search already ran on the worker, so waiting out the remainder of
      // the floor costs no real time above it.
      const remaining = Math.max(0, pending.floorMs - (Date.now() - pending.startedAt));
      timerRef.current = window.setTimeout(deliver, remaining);
    };

    worker.addEventListener('message', handle);
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      worker.removeEventListener('message', handle);
      worker.terminate();
    };
  }, []);

  const requestMove = useCallback(
    (state: GameState) => {
      const worker = workerRef.current;
      if (worker === null || state.status !== 'IN_PROGRESS') return;

      const id = ++nextId.current;
      pendingRef.current = {
        id,
        startedAt: Date.now(),
        floorMs: DIFFICULTY_PRESETS[difficulty].thinkingDelayMs,
      };
      setThinking(true);

      const request: AiRequest = {
        id,
        position: toPosition(state),
        difficulty,
        // Not a security value — see the note in `@utt/ai`'s random module.
        seed: Math.floor(Math.random() * 0xffffffff),
      };
      worker.postMessage(request);
    },
    [difficulty],
  );

  /** Abandons any in-flight search, e.g. when the player takes a move back. */
  const cancel = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    pendingRef.current = null;
    setThinking(false);
  }, []);

  return { requestMove, cancel, thinking };
}
