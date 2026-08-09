import type { Clock, TimeControl } from '@utt/contracts';
import type { Player } from '@utt/engine';

/**
 * Clock arithmetic, kept pure and separate from the game service.
 *
 * Every value here is derived from server timestamps only. The client sends no
 * timing information that affects the clock — a client that could contribute to
 * its own remaining time could simply never run out. Clients interpolate
 * between server updates purely for display.
 */

/** Initial clock for a time control, before the first move. */
export function initialClock(control: TimeControl, now: number): Clock | null {
  if (control.kind !== 'REAL_TIME') return null;
  const ms = control.initialSeconds * 1000;
  return { xMs: ms, oMs: ms, measuredAt: now, running: null };
}

/**
 * Applies a move to the clock: deducts the mover's elapsed time, adds their
 * increment, and starts the opponent's clock.
 *
 * Returns the elapsed time as well, because that number is persisted on the
 * move for time-usage analysis and is the input to the stalling detector.
 */
export function applyMoveToClock(
  clock: Clock | null,
  control: TimeControl,
  mover: Player,
  now: number,
  isFirstMove: boolean,
): { clock: Clock | null; elapsedMs: number } {
  if (clock === null || control.kind !== 'REAL_TIME') {
    return { clock: null, elapsedMs: 0 };
  }

  // The first move does not consume time: the clock starts when the position
  // is first acted on, so a player is not punished for the time between the
  // match being created and the board appearing on their screen.
  const elapsedMs = isFirstMove || clock.running === null ? 0 : Math.max(0, now - clock.measuredAt);
  const increment = control.incrementSeconds * 1000;

  const remaining = mover === 'X' ? clock.xMs : clock.oMs;
  const updated = Math.max(0, remaining - elapsedMs) + increment;

  return {
    clock: {
      xMs: mover === 'X' ? updated : clock.xMs,
      oMs: mover === 'O' ? updated : clock.oMs,
      measuredAt: now,
      running: mover === 'X' ? 'O' : 'X',
    },
    elapsedMs,
  };
}

/**
 * Remaining time for the side to move, right now.
 *
 * Used by the flag-fall check. Computed on demand rather than by a ticking
 * timer per game: a timer per game does not survive a process restart and does
 * not scale, whereas deriving from `measuredAt` is correct after any outage.
 */
export function remainingMs(clock: Clock | null, player: Player, now: number): number | null {
  if (clock === null) return null;
  const stored = player === 'X' ? clock.xMs : clock.oMs;
  if (clock.running !== player) return stored;
  return Math.max(0, stored - (now - clock.measuredAt));
}

/** True when the side to move has run out of time. */
export function hasFlagged(clock: Clock | null, player: Player, now: number): boolean {
  const remaining = remainingMs(clock, player, now);
  return remaining !== null && remaining <= 0;
}

/**
 * Freezes the clock at game end so the final values are stable.
 *
 * Without this, a finished game's clock would keep appearing to tick down for
 * anyone who loaded it later, because remaining time is derived from elapsed
 * wall-clock since `measuredAt`.
 */
export function stopClock(clock: Clock | null, now: number): Clock | null {
  if (clock === null) return null;
  const running = clock.running;
  if (running === null) return { ...clock, measuredAt: now, running: null };
  const elapsed = Math.max(0, now - clock.measuredAt);
  return {
    xMs: running === 'X' ? Math.max(0, clock.xMs - elapsed) : clock.xMs,
    oMs: running === 'O' ? Math.max(0, clock.oMs - elapsed) : clock.oMs,
    measuredAt: now,
    running: null,
  };
}
