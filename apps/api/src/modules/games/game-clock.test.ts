import type { Clock, TimeControl } from '@utt/contracts';
import { describe, expect, it } from 'vitest';
import {
  applyMoveToClock,
  hasFlagged,
  initialClock,
  remainingMs,
  stopClock,
} from './game-clock.js';

const BLITZ: TimeControl = { kind: 'REAL_TIME', initialSeconds: 180, incrementSeconds: 2 };
const UNLIMITED: TimeControl = { kind: 'UNLIMITED' };
const T0 = 1_700_000_000_000;

describe('initial clock', () => {
  it('gives both sides the full time, with neither running', () => {
    const clock = initialClock(BLITZ, T0);
    expect(clock).toEqual({ xMs: 180_000, oMs: 180_000, measuredAt: T0, running: null });
  });

  it('is absent for untimed games', () => {
    expect(initialClock(UNLIMITED, T0)).toBeNull();
    expect(initialClock({ kind: 'CORRESPONDENCE', daysPerMove: 3 }, T0)).toBeNull();
  });
});

describe('applying a move', () => {
  it('does not charge the first move', () => {
    // The clock starts when the position is first acted on, so a player is not
    // punished for the gap between the match being made and the board loading.
    const clock = initialClock(BLITZ, T0) as Clock;
    const { clock: next, elapsedMs } = applyMoveToClock(clock, BLITZ, 'X', T0 + 30_000, true);
    expect(elapsedMs).toBe(0);
    expect(next?.xMs).toBe(180_000 + 2000);
    expect(next?.running).toBe('O');
  });

  it('deducts thinking time and adds the increment', () => {
    const clock: Clock = { xMs: 100_000, oMs: 90_000, measuredAt: T0, running: 'X' };
    const { clock: next, elapsedMs } = applyMoveToClock(clock, BLITZ, 'X', T0 + 5000, false);
    expect(elapsedMs).toBe(5000);
    expect(next?.xMs).toBe(100_000 - 5000 + 2000);
    // The opponent's clock is untouched until it is their turn to burn time.
    expect(next?.oMs).toBe(90_000);
    expect(next?.running).toBe('O');
  });

  it('never lets remaining time go negative', () => {
    const clock: Clock = { xMs: 1000, oMs: 90_000, measuredAt: T0, running: 'X' };
    const { clock: next } = applyMoveToClock(clock, BLITZ, 'X', T0 + 60_000, false);
    // Floored at zero, then the increment applies.
    expect(next?.xMs).toBe(2000);
  });

  it('is a no-op for untimed games', () => {
    const { clock, elapsedMs } = applyMoveToClock(null, UNLIMITED, 'X', T0, false);
    expect(clock).toBeNull();
    expect(elapsedMs).toBe(0);
  });
});

describe('remaining time is derived, never accumulated', () => {
  it('counts down only for the side whose clock is running', () => {
    const clock: Clock = { xMs: 60_000, oMs: 45_000, measuredAt: T0, running: 'X' };
    expect(remainingMs(clock, 'X', T0 + 10_000)).toBe(50_000);
    expect(remainingMs(clock, 'O', T0 + 10_000)).toBe(45_000);
  });

  it('survives a server restart, because it is computed from a timestamp', () => {
    // The value is a function of (stored, measuredAt, now) — there is no timer
    // to lose, so a process that dies and returns computes the same answer.
    const clock: Clock = { xMs: 60_000, oMs: 60_000, measuredAt: T0, running: 'X' };
    expect(remainingMs(clock, 'X', T0 + 25_000)).toBe(35_000);
  });

  it('is null when there is no clock', () => {
    expect(remainingMs(null, 'X', T0)).toBeNull();
  });
});

describe('flag fall', () => {
  it('detects when the running side has run out', () => {
    const clock: Clock = { xMs: 5000, oMs: 60_000, measuredAt: T0, running: 'X' };
    expect(hasFlagged(clock, 'X', T0 + 4999)).toBe(false);
    expect(hasFlagged(clock, 'X', T0 + 5000)).toBe(true);
  });

  it('does not flag the player who is not on move', () => {
    const clock: Clock = { xMs: 0, oMs: 60_000, measuredAt: T0, running: 'O' };
    expect(hasFlagged(clock, 'O', T0 + 1000)).toBe(false);
  });

  it('never flags an untimed game', () => {
    expect(hasFlagged(null, 'X', T0)).toBe(false);
  });
});

describe('stopping the clock', () => {
  it('freezes the running side at its true remaining time', () => {
    // Without this a finished game would appear to keep ticking for anyone who
    // opened it later, since remaining time is derived from elapsed wall-clock.
    const clock: Clock = { xMs: 60_000, oMs: 45_000, measuredAt: T0, running: 'X' };
    const stopped = stopClock(clock, T0 + 12_000);
    expect(stopped).toEqual({ xMs: 48_000, oMs: 45_000, measuredAt: T0 + 12_000, running: null });
  });

  it('is stable when applied twice', () => {
    const clock: Clock = { xMs: 60_000, oMs: 45_000, measuredAt: T0, running: 'X' };
    const once = stopClock(clock, T0 + 12_000);
    const twice = stopClock(once, T0 + 99_000);
    expect(twice?.xMs).toBe(48_000);
    expect(twice?.oMs).toBe(45_000);
  });
});
