import type { Player } from '@/game/engine';

interface MarkProps {
  player: Player;
  /** Dims the mark when its sub-board is resolved or out of play. */
  muted?: boolean;
  className?: string;
}

/**
 * A player's mark, drawn as SVG.
 *
 * SVG rather than a glyph for three reasons: the stroke can be animated by
 * GSAP's DrawSVG-style `stroke-dashoffset` on placement, the shape stays crisp
 * at any board size without a font dependency, and — most importantly — the two
 * players differ by *shape* as well as colour.
 *
 * That last point is the accessibility floor: colour alone must never carry
 * meaning. Someone with deuteranopia, or playing on a washed-out phone screen
 * in sunlight, reads the board from the cross-versus-ring distinction, and the
 * ember/frost palette is a second channel rather than the only one.
 */
export function Mark({ player, muted = false, className }: MarkProps) {
  const color = player === 'X' ? 'text-ember' : 'text-frost';
  const opacity = muted ? 'opacity-45' : 'opacity-100';

  return (
    <svg
      viewBox="0 0 100 100"
      className={`${color} ${opacity} h-full w-full transition-opacity ${className ?? ''}`}
      // The cell's aria-label carries the meaning; the drawing is decorative.
      aria-hidden="true"
      focusable="false"
    >
      {player === 'X' ? (
        <g
          stroke="currentColor"
          strokeWidth={12}
          strokeLinecap="round"
          fill="none"
          data-mark-stroke
        >
          <line x1={24} y1={24} x2={76} y2={76} />
          <line x1={76} y1={24} x2={24} y2={76} />
        </g>
      ) : (
        <circle
          cx={50}
          cy={50}
          r={27}
          stroke="currentColor"
          strokeWidth={12}
          fill="none"
          data-mark-stroke
        />
      )}
    </svg>
  );
}
