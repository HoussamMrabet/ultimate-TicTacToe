import { INDICES, isClosed, type GameState, type Index9, type Player } from '@utt/engine';
import * as Haptics from 'expo-haptics';
import { useCallback } from 'react';
import { Pressable, View } from 'react-native';
import { Mark } from './Mark';

interface BoardProps {
  state: GameState;
  seat: Player | null;
  onMove: (board: Index9, cell: Index9) => void;
  locked?: boolean;
}

/**
 * The mobile board.
 *
 * Deliberately *not* a shared component with the web board. React Native's
 * primitives (`View`, `Pressable`) have no DOM equivalent, and a cross-platform
 * abstraction over both would be a lowest-common-denominator wrapper that fits
 * neither — the standard mistake in "write once" mobile projects.
 *
 * What *is* shared is everything that matters: `@utt/engine` decides legality,
 * `@utt/contracts` defines the wire format, `@utt/sdk` handles the socket, and
 * `@utt/tokens` supplies the palette. Only the ~80 lines of platform rendering
 * differ, which is the correct seam.
 *
 * Two things this version adds that the web cannot: haptics on placement, and
 * touch targets sized for thumbs rather than cursors.
 */
export function Board({ state, seat, onMove, locked = false }: BoardProps) {
  const yourTurn = seat !== null && seat === state.turn && state.status === 'IN_PROGRESS';

  const handlePress = useCallback(
    (board: Index9, cell: Index9) => {
      if (locked || !yourTurn) return;
      // Haptics carry the confirmation that a hover state gives on desktop —
      // on a touch screen your finger covers the cell you just tapped.
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      onMove(board, cell);
    },
    [locked, yourTurn, onMove],
  );

  return (
    <View className="aspect-square w-full flex-row flex-wrap gap-1.5 p-1">
      {INDICES.map((board) => {
        const sub = state.boards[board];
        const playable = isPlayable(state, board);
        const resolved = sub.status !== 'OPEN';

        return (
          <View
            key={board}
            className="overflow-hidden rounded-md bg-lattice"
            style={{
              width: '31.5%',
              aspectRatio: 1,
              // The recession, matched to the web values so the two platforms
              // teach the forced-board rule identically.
              opacity: playable ? 1 : 0.7,
              transform: [{ scale: playable ? 1 : 0.98 }],
            }}
          >
            <View className="flex-1 flex-row flex-wrap gap-px p-px">
              {INDICES.map((cell) => {
                const owner = markAt(sub.x, sub.o, cell);
                const selectable = playable && owner === null && yourTurn;

                return (
                  <Pressable
                    key={cell}
                    onPress={() => {
                      handlePress(board, cell);
                    }}
                    disabled={!selectable}
                    accessibilityRole="button"
                    accessibilityLabel={cellLabel(board, cell, owner, selectable)}
                    accessibilityState={{ disabled: !selectable }}
                    // `hitSlop` widens the touch target past the visual cell.
                    // Nine cells inside a third of a phone screen are below the
                    // 44pt minimum, so without this the board is unplayable for
                    // anyone without precise aim.
                    hitSlop={4}
                    className="items-center justify-center rounded-sm bg-slate"
                    style={{ width: '32.6%', aspectRatio: 1, padding: '10%' }}
                  >
                    {owner !== null && <Mark player={owner} muted={resolved} />}
                  </Pressable>
                );
              })}
            </View>

            {resolved && sub.status !== 'DRAWN' && (
              <View className="absolute inset-0 items-center justify-center bg-void/55">
                <View style={{ width: '70%', height: '70%' }}>
                  <Mark player={sub.status === 'WON_X' ? 'X' : 'O'} />
                </View>
              </View>
            )}
          </View>
        );
      })}
    </View>
  );
}

function isPlayable(state: GameState, board: Index9): boolean {
  if (state.status !== 'IN_PROGRESS') return false;
  if (isClosed(state.boards[board])) return false;
  return state.activeBoard === null || state.activeBoard === board;
}

function markAt(x: number, o: number, cell: Index9): Player | null {
  const mask = 1 << cell;
  if ((x & mask) !== 0) return 'X';
  if ((o & mask) !== 0) return 'O';
  return null;
}

function cellLabel(board: Index9, cell: Index9, owner: Player | null, selectable: boolean): string {
  const row = Math.floor(board / 3) * 3 + Math.floor(cell / 3) + 1;
  const column = 'abcdefghi'[(board % 3) * 3 + (cell % 3)] ?? '?';
  const square = `${column}${String(row)}`;
  if (owner !== null) return `${square}, ${owner}`;
  return selectable ? `${square}, empty, play here` : `${square}, empty, not available`;
}
