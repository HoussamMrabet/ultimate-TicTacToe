import { DIFFICULTY_PRESETS, chooseMove } from '@utt/ai';
import type { AiDifficulty } from '@utt/contracts';
import {
  applyMove,
  createGame,
  legalMoveCount,
  type GameState,
  type Index9,
  type Player,
} from '@utt/engine';
import * as Haptics from 'expo-haptics';
import { useCallback, useEffect, useRef, useState } from 'react';
import { InteractionManager, Pressable, ScrollView, Text, View } from 'react-native';
import { Board } from '../../src/components/Board';

const DIFFICULTIES: AiDifficulty[] = ['BEGINNER', 'CASUAL', 'SKILLED', 'EXPERT', 'MASTER'];
const HUMAN: Player = 'X';
const BOT: Player = 'O';

/**
 * Practice against the bot, offline.
 *
 * React Native has no Web Worker, so unlike the web build the search runs on
 * the JS thread. Two things keep that from freezing the UI:
 *
 *  - The search is deferred behind `InteractionManager.runAfterInteractions`,
 *    so the tap's own animation and the "thinking" state both paint before the
 *    thread is occupied.
 *  - `maxTimeMs` in the difficulty presets caps every tier, and the top tiers
 *    are the only ones that approach it.
 *
 * A JSI worklet or a native module would remove the block entirely; that is
 * noted in the roadmap rather than pretended away.
 */
export default function AiGameScreen() {
  const [difficulty, setDifficulty] = useState<AiDifficulty>('CASUAL');
  const [state, setState] = useState<GameState>(createGame);
  const [history, setHistory] = useState<GameState[]>([]);
  const [thinking, setThinking] = useState(false);

  // Guards against a second search being issued for the same position.
  const searchedFor = useRef<string | null>(null);

  useEffect(() => {
    if (state.status !== 'IN_PROGRESS' || state.turn !== BOT) return;

    const key = `${String(state.ply)}:${state.turn}`;
    if (searchedFor.current === key) return;
    searchedFor.current = key;

    setThinking(true);
    let cancelled = false;

    const task = InteractionManager.runAfterInteractions(() => {
      if (cancelled) return;
      const { move } = chooseMove(state, difficulty);
      if (cancelled) return;

      setState((current) => {
        const result = applyMove(current, move, BOT);
        return result.ok ? result.state : current;
      });
      setThinking(false);
    });

    return () => {
      cancelled = true;
      task.cancel();
    };
  }, [state, difficulty]);

  const handleMove = useCallback((board: Index9, cell: Index9) => {
    setState((current) => {
      const result = applyMove(current, { board, cell }, HUMAN);
      if (!result.ok) return current;
      if (result.events.some((event) => event.type === 'SUB_BOARD_WON')) {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      }
      setHistory((past) => [...past, current]);
      return result.state;
    });
  }, []);

  const reset = useCallback((next?: AiDifficulty) => {
    searchedFor.current = null;
    setThinking(false);
    if (next !== undefined) setDifficulty(next);
    setState(createGame());
    setHistory([]);
  }, []);

  const takeBack = useCallback(() => {
    searchedFor.current = null;
    setThinking(false);
    setHistory((past) => {
      // Step back to the player's own decision, not to a position they cannot act on.
      const isHumanTurn = past.at(-1)?.turn === HUMAN;
      const target = isHumanTurn ? past.at(-1) : past.at(-2);
      if (target === undefined) return past;
      setState(target);
      return past.slice(0, isHumanTurn ? -1 : -2);
    });
  }, []);

  const preset = DIFFICULTY_PRESETS[difficulty];

  return (
    <ScrollView contentContainerClassName="p-4 gap-5">
      <View className="gap-1 rounded-lg border border-lattice bg-slate p-4">
        <Text className="font-display text-xl text-chalk">{headline(state)}</Text>
        <Text className="text-sm text-ash">{instruction(state, thinking)}</Text>

        <Text className="mt-4 text-xs uppercase text-ash">Opponent</Text>
        <View className="mt-1 flex-row flex-wrap gap-1">
          {DIFFICULTIES.map((option) => {
            const active = option === difficulty;
            return (
              <Pressable
                key={option}
                onPress={() => {
                  reset(option);
                }}
                accessibilityRole="radio"
                accessibilityState={{ selected: active }}
                className={
                  active
                    ? 'rounded-md bg-ember px-3 py-2'
                    : 'rounded-md border border-lattice px-3 py-2'
                }
              >
                <Text className={active ? 'text-xs font-semibold text-void' : 'text-xs text-ash'}>
                  {DIFFICULTY_PRESETS[option].label}
                </Text>
              </Pressable>
            );
          })}
        </View>
        <Text className="mt-2 text-sm text-ash">{preset.description}</Text>

        <View className="mt-3 flex-row gap-8 border-t border-lattice pt-3">
          <Stat label="Move" value={String(state.ply)} />
          <Stat label="Options" value={String(legalMoveCount(state))} />
        </View>
      </View>

      <Board
        state={state}
        seat={HUMAN}
        onMove={handleMove}
        locked={thinking || state.turn === BOT}
      />

      <View className="flex-row gap-2">
        <Pressable
          onPress={takeBack}
          disabled={history.length === 0 || thinking}
          accessibilityRole="button"
          className="flex-1 items-center rounded-md border border-lattice py-3"
          style={{ opacity: history.length === 0 || thinking ? 0.4 : 1 }}
        >
          <Text className="text-sm font-medium text-chalk">Take back</Text>
        </Pressable>
        <Pressable
          onPress={() => {
            reset();
          }}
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
      return 'You win';
    case 'O_WON':
      return 'The bot wins';
    case 'DRAW':
      return 'Drawn';
    case 'IN_PROGRESS':
      return state.turn === HUMAN ? 'Your turn' : 'Bot to move';
  }
}

function instruction(state: GameState, thinking: boolean): string {
  if (state.status !== 'IN_PROGRESS') return 'Start another game when you are ready.';
  if (thinking) return 'The bot is thinking.';
  if (state.turn !== HUMAN) return 'Waiting for the bot.';
  if (state.ply === 0) return 'Open anywhere. Your move sends the bot to the matching board.';
  if (state.activeBoard === null) return 'That board is closed, so you may play in any open board.';
  return 'Play in the highlighted board.';
}
