import type { Index9 } from '@/game/engine';

/** The 9-bit mask with only `cell` set. */
export function bitOf(cell: Index9): number {
  return 1 << cell;
}

/** Tailwind class for a player's ink. Kept here so the mapping lives in one place. */
export function inkClass(player: 'X' | 'O'): string {
  return player === 'X' ? 'text-ember' : 'text-frost';
}

/**
 * Formats a clock for display.
 *
 * Below ten seconds it shows tenths, which is standard for timed games and is
 * the only point where the extra precision changes a decision. Above that the
 * tenth would just be visual noise ticking away in the corner of the eye.
 */
export function formatClock(ms: number): string {
  const safe = Math.max(0, ms);
  const totalSeconds = safe / 1000;

  if (totalSeconds < 10) return totalSeconds.toFixed(1);

  const minutes = Math.floor(totalSeconds / 60);
  const seconds = Math.floor(totalSeconds % 60);
  return `${String(minutes)}:${String(seconds).padStart(2, '0')}`;
}
