/// <reference lib="webworker" />

import type { AiDifficulty } from '@/game/ai';
import { chooseMove } from '@/game/ai';
import { fromPosition } from '@/game/engine';
import type { Move } from '@/game/engine';

/**
 * The AI, on its own thread.
 *
 * MCTS at the higher tiers runs for seconds. On the main thread that is not a
 * slow response, it is a frozen tab: no scroll, no hover, no clock repaint, and
 * the "thinking" indicator never even gets to render because the frame that
 * would draw it is blocked by the search itself.
 *
 * Moving it into a worker is the fix, and it is why `@utt/ai` was written with
 * no DOM and no I/O — it drops into a worker unchanged.
 *
 * The boundary passes a canonical position string rather than a `GameState`.
 * Structured cloning would work, but the string is smaller, and it means the
 * worker reconstructs the position through the engine's own validating parser
 * instead of trusting a shape posted to it.
 */

export interface AiRequest {
  /** Correlates the reply, so a stale result from an abandoned search is dropped. */
  readonly id: number;
  readonly position: string;
  readonly difficulty: AiDifficulty;
  readonly seed: number;
}

export type AiResponse =
  | {
      readonly id: number;
      readonly ok: true;
      readonly move: Move;
      readonly winProbability: number;
      readonly elapsedMs: number;
    }
  | { readonly id: number; readonly ok: false; readonly reason: string };

const worker = self as unknown as DedicatedWorkerGlobalScope;

worker.addEventListener('message', (event: MessageEvent<AiRequest>) => {
  const request = event.data;

  const state = fromPosition(request.position);
  if (state === null) {
    worker.postMessage({
      id: request.id,
      ok: false,
      reason: 'position could not be parsed',
    } satisfies AiResponse);
    return;
  }

  if (state.status !== 'IN_PROGRESS') {
    worker.postMessage({
      id: request.id,
      ok: false,
      reason: 'game is already over',
    } satisfies AiResponse);
    return;
  }

  try {
    const result = chooseMove(state, request.difficulty, request.seed);
    worker.postMessage({
      id: request.id,
      ok: true,
      move: result.move,
      winProbability: result.winProbability,
      elapsedMs: result.elapsedMs,
    } satisfies AiResponse);
  } catch (error) {
    worker.postMessage({
      id: request.id,
      ok: false,
      reason: error instanceof Error ? error.message : 'search failed',
    } satisfies AiResponse);
  }
});
