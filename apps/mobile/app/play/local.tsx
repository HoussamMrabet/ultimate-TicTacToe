import { applyMove, createGame, legalMoveCount, type GameState, type Index9 } from '@utt/engine';
import * as Haptics from 'expo-haptics';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { Board } from '../../src/components/Board';

/**
 * Pass-and-play, offline.
 *
 * Runs entirely on-device with no network: the same `@utt/engine` that
 * adjudicates ranked matches on the server decides every move here. That is the
 * payoff of keeping the rules in a dependency-free package — offline play is
 * not a reimplementation to keep in sync, it is the same code.
 */
export default function LocalGameScreen() {
  const [state, setState] = useState<GameState>(createGame);
  const [history, setHistory] = useState<GameState[]>([]);

  const handleMove = useCallback((board: Index9, cell: Index9) => {
    setState((current) => {
      const result = applyMove(current, { board, cell });
      if (!result.ok) return current;

      // A won sub-board is a real event in the game; it earns a stronger haptic
      // than an ordinary placement so the two are distinguishable by feel.
      if (result.events.some((event) => event.type === 'SUB_BOARD_WON')) {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      }
      setHistory((past) => [...past, current]);
      return result.state;
    });
  }, []);

  const undo = useCallback(() => {
    setHistory((past) => {
      const previous = past.at(-1);
      if (previous === undefined) return past;
      setState(previous);
      return past.slice(0, -1);
    });
  }, []);

  const restart = useCallback(() => {
    setState(createGame());
    setHistory([]);
  }, []);

  return (
    <ScrollView contentContainerClassName="p-4 gap-5">
      <View className="gap-1 rounded-lg border border-lattice bg-slate p-4">
        <Text className="font-display text-xl text-chalk">{headline(state)}</Text>
        <Text className="text-sm text-ash">{instruction(state)}</Text>
        <View className="mt-3 flex-row gap-8 border-t border-lattice pt-3">
          <Stat label="Move" value={String(state.ply)} />
          <Stat label="Options" value={String(legalMoveCount(state))} />
        </View>
      </View>

      <Board state={state} seat={state.turn} onMove={handleMove} />

      <View className="flex-row gap-2">
        <Pressable
          onPress={undo}
          disabled={history.length === 0}
          accessibilityRole="button"
          className="flex-1 items-center rounded-md border border-lattice py-3"
          style={{ opacity: history.length === 0 ? 0.4 : 1 }}
        >
          <Text className="text-sm font-medium text-chalk">Take back</Text>
        </Pressable>
        <Pressable
          onPress={restart}
          accessibilityRole="button"
          className="flex-1 items-center rounded-md bg-ember py-3"
        >
          <Text className="text-sm font-semibold text-void">New game</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View>
      <Text className="text-xs uppercase text-ash">{label}</Text>
      <Text className="font-data text-lg text-chalk">{value}</Text>
    </View>
  );
}

function headline(state: GameState): string {
  switch (state.status) {
    case 'X_WON':
      return 'X wins';
    case 'O_WON':
      return 'O wins';
    case 'DRAW':
      return 'Drawn';
    case 'IN_PROGRESS':
      return `${state.turn} to move`;
  }
}

function instruction(state: GameState): string {
  if (state.status !== 'IN_PROGRESS') return 'Start another game when you are ready.';
  if (state.ply === 0) return 'Open anywhere. Your move sends your opponent to the matching board.';
  if (state.activeBoard === null) return 'That board is closed, so you may play in any open board.';
  return 'Play in the highlighted board.';
}
