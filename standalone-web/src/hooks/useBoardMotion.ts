'use client';

import { useGSAP } from '@gsap/react';
import type { Index9, MoveEvent, Player } from '@/game/engine';
import gsap from 'gsap';
import { useCallback, useRef } from 'react';

/**
 * The board's motion layer.
 *
 * Every animation here has a job. In a timed game motion sits between the
 * player and their clock, so anything decorative is a cost paid on every move.
 * What survived that test:
 *
 *  - **Placement** — a mark lands with a small overshoot. The most-repeated
 *    interaction in the product should feel physical rather than instantaneous.
 *  - **The travelling spotlight** — light runs from the played cell to the
 *    sub-board it just sent the opponent to. This is the signature: it renders
 *    the one rule that makes this game hard to learn.
 *  - **Board capture** — a won sub-board's mark scales in over the cells,
 *    marking a genuine change in the meta-game.
 *  - **The winning line** — drawn once, at the end, when nothing is waiting on it.
 *
 * Everything runs on transform and opacity only, per GSAP's performance
 * guidance: no `width`, `height`, `top`, or `left`, so the compositor does the
 * work and the main thread stays free for the game.
 *
 * `prefers-reduced-motion` is honoured through `gsap.matchMedia()`, which also
 * reverts every tween it created when the query stops matching.
 */
export function useBoardMotion(containerRef: React.RefObject<HTMLElement | null>) {
  const reducedMotion = useRef(false);

  const { contextSafe } = useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add('(prefers-reduced-motion: reduce)', () => {
        reducedMotion.current = true;
        return () => {
          reducedMotion.current = false;
        };
      });
      // matchMedia creates its own context and reverts on cleanup; no manual
      // ctx.revert() here, which would double-revert.
    },
    { scope: containerRef },
  );

  /**
   * Animates a placed mark.
   *
   * `contextSafe` is essential: this runs from a click handler, long after
   * `useGSAP` executed. An unwrapped tween created here would not belong to the
   * hook's context and so would never be reverted — the classic React/GSAP leak
   * that keeps animating detached nodes after unmount.
   */
  const animatePlacement = contextSafe((board: Index9, cell: Index9) => {
    const container = containerRef.current;
    if (container === null) return;

    const target = container.querySelector<HTMLElement>(
      `[data-board="${String(board)}"] [data-cell="${String(cell)}"] svg`,
    );
    if (target === null) return;

    if (reducedMotion.current) {
      gsap.set(target, { scale: 1, autoAlpha: 1 });
      return;
    }

    gsap.fromTo(
      target,
      { scale: 0.4, autoAlpha: 0, rotate: -8 },
      { scale: 1, autoAlpha: 1, rotate: 0, duration: 0.32, ease: 'back.out(2.2)' },
    );
  });

  /**
   * The signature moment: light travelling from the played cell to the board it
   * points at, which then lifts while the rest fall back.
   *
   * Uses a single timeline rather than chained delays, per GSAP's guidance, so
   * the whole sequence can be killed or reversed as one unit if the next move
   * arrives before it finishes — which happens constantly in bullet.
   */
  const animateSpotlight = contextSafe(
    (fromBoard: Index9, fromCell: Index9, toBoard: Index9 | null) => {
      const container = containerRef.current;
      if (container === null || reducedMotion.current) return;

      const source = container.querySelector<HTMLElement>(
        `[data-board="${String(fromBoard)}"] [data-cell="${String(fromCell)}"]`,
      );
      const beam = container.querySelector<HTMLElement>('[data-spotlight-beam]');
      if (source === null || beam === null) return;

      const destination =
        toBoard === null
          ? null
          : container.querySelector<HTMLElement>(`[data-board="${String(toBoard)}"]`);

      const containerBox = container.getBoundingClientRect();
      const sourceBox = source.getBoundingClientRect();

      // All reads happen before any writes: interleaving them forces the
      // browser to re-layout on every iteration.
      const start = {
        x: sourceBox.left - containerBox.left + sourceBox.width / 2,
        y: sourceBox.top - containerBox.top + sourceBox.height / 2,
      };
      const end =
        destination === null
          ? { x: containerBox.width / 2, y: containerBox.height / 2 }
          : (() => {
              const box = destination.getBoundingClientRect();
              return {
                x: box.left - containerBox.left + box.width / 2,
                y: box.top - containerBox.top + box.height / 2,
              };
            })();

      const timeline = gsap.timeline();
      timeline
        .set(beam, { x: start.x, y: start.y, scale: 0.2, autoAlpha: 0 })
        .to(beam, { autoAlpha: 0.9, scale: 1, duration: 0.12, ease: 'power2.out' })
        .to(beam, { x: end.x, y: end.y, duration: 0.34, ease: 'power3.inOut' }, '>-0.02')
        .to(beam, { autoAlpha: 0, scale: 1.6, duration: 0.22, ease: 'power2.in' });

      // A free move has no single destination, so the whole board flashes
      // rather than one square lighting up — "play anywhere" made visible.
      if (destination === null) {
        timeline.fromTo(
          container.querySelectorAll('[data-board]'),
          { filter: 'brightness(1)' },
          {
            filter: 'brightness(1.25)',
            duration: 0.18,
            yoyo: true,
            repeat: 1,
            stagger: { amount: 0.15, from: 'center' },
          },
          '<',
        );
      }
    },
  );

  /** A sub-board being captured — the meta-game's real currency. */
  const animateCapture = contextSafe((board: Index9, _player: Player) => {
    const container = containerRef.current;
    if (container === null) return;

    const overlay = container.querySelector<HTMLElement>(
      `[data-board="${String(board)}"] [data-board-overlay]`,
    );
    if (overlay === null) return;

    if (reducedMotion.current) {
      gsap.set(overlay, { scale: 1, autoAlpha: 1 });
      return;
    }

    gsap
      .timeline()
      .fromTo(
        overlay,
        { scale: 0.2, autoAlpha: 0, rotate: -12 },
        { scale: 1, autoAlpha: 1, rotate: 0, duration: 0.45, ease: 'back.out(1.8)' },
      )
      .fromTo(
        `[data-board="${String(board)}"]`,
        { filter: 'brightness(1.6)' },
        { filter: 'brightness(1)', duration: 0.5, ease: 'power2.out' },
        '<',
      );
  });

  /** The final flourish. Only runs once the result is already decided. */
  const animateVictory = contextSafe((line: readonly boolean[]) => {
    const container = containerRef.current;
    if (container === null || reducedMotion.current) return;

    const boards = line
      .map((won, index) =>
        won ? container.querySelector(`[data-board="${String(index)}"]`) : null,
      )
      .filter((element): element is Element => element !== null);

    gsap
      .timeline()
      .fromTo(
        boards,
        { scale: 1 },
        { scale: 1.06, duration: 0.4, ease: 'back.out(2)', stagger: 0.09, yoyo: true, repeat: 1 },
      );
  });

  /**
   * Runs the right animations for a move's engine events.
   *
   * Driving motion from the engine's own event list — rather than from a diff
   * of before/after board arrays — means the animation can never disagree with
   * what the rules say happened.
   */
  const playMoveEvents = useCallback(
    (board: Index9, cell: Index9, events: readonly MoveEvent[], nextActiveBoard: Index9 | null) => {
      animatePlacement(board, cell);
      animateSpotlight(board, cell, nextActiveBoard);

      for (const event of events) {
        if (event.type === 'SUB_BOARD_WON') animateCapture(event.board, event.player);
        if (event.type === 'GAME_WON') animateVictory(event.line);
      }
    },
    [animatePlacement, animateSpotlight, animateCapture, animateVictory],
  );

  return { playMoveEvents, animatePlacement, animateSpotlight, animateCapture, animateVictory };
}
