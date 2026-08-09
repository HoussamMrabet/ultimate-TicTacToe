import { colors } from '@utt/tokens';
import type { Player } from '@utt/engine';
import Svg, { Circle, Line } from 'react-native-svg';

interface MarkProps {
  player: Player;
  muted?: boolean;
}

/**
 * A player's mark.
 *
 * Mirrors the web `Mark` exactly, including the shape distinction: X is a
 * cross, O is a ring. Colour is never the only channel that identifies a
 * player, on either platform.
 *
 * Colours come from `@utt/tokens`, so the two apps cannot drift apart — a
 * palette tweak lands on web and mobile in the same commit.
 */
export function Mark({ player, muted = false }: MarkProps) {
  const color = player === 'X' ? colors.ember : colors.frost;
  const opacity = muted ? 0.6 : 1;

  return (
    <Svg viewBox="0 0 100 100" width="100%" height="100%" opacity={opacity}>
      {player === 'X' ? (
        <>
          <Line
            x1={24}
            y1={24}
            x2={76}
            y2={76}
            stroke={color}
            strokeWidth={12}
            strokeLinecap="round"
          />
          <Line
            x1={76}
            y1={24}
            x2={24}
            y2={76}
            stroke={color}
            strokeWidth={12}
            strokeLinecap="round"
          />
        </>
      ) : (
        <Circle cx={50} cy={50} r={27} stroke={color} strokeWidth={12} fill="none" />
      )}
    </Svg>
  );
}
