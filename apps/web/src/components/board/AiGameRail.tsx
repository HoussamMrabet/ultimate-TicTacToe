'use client';

import type { AiDifficulty } from '@utt/contracts';
import { legalMoveCount, type GameState, type Player } from '@utt/engine';
import { Mark } from './Mark';

interface DifficultyPreset {
  readonly label: string;
  readonly description: string;
}

interface AiGameRailProps {
  state: GameState;
  difficulty: AiDifficulty;
  difficulties: readonly AiDifficulty[];
  presets: Record<AiDifficulty, DifficultyPreset>;
  thinking: boolean;
  humanSeat: Player;
  canTakeBack: boolean;
  onDifficultyChange: (difficulty: AiDifficulty) => void;
  onTakeBack: () => void;
  onRestart: () => void;
}

/**
 * The rail for a game against the bot.
 *
 * Says plainly that the opponent is a bot and at what strength. An AI opponent
 * presented ambiguously is the kind of thing that erodes trust in everything
 * else the product tells you, so the disclosure is the heading rather than a
 * footnote.
 */
export function AiGameRail({
  state,
  difficulty,
  difficulties,
  presets,
  thinking,
  humanSeat,
  canTakeBack,
  onDifficultyChange,
  onTakeBack,
  onRestart,
}: AiGameRailProps) {
  const finished = state.status !== 'IN_PROGRESS';
  const preset = presets[difficulty];

  return (
    <div className="border-lattice bg-slate/80 flex flex-col gap-6 rounded-lg border p-5 backdrop-blur">
      <header className="flex items-center gap-3">
        {!finished && (
          <span className="h-9 w-9 shrink-0">
            <Mark player={state.turn} />
          </span>
        )}
        <div className="min-w-0">
          <h1 className="font-display text-xl leading-tight">{headline(state, humanSeat)}</h1>
          <p className="text-ash mt-0.5 text-sm">{instruction(state, humanSeat, thinking)}</p>
        </div>
      </header>

      <section className="border-lattice border-t pt-4">
        <h2 className="text-ash mb-2 text-xs tracking-wide uppercase">Opponent</h2>
        {/* Wraps rather than sitting in five fixed columns: "Beginner" is far
            wider than "Casual", and an equal-width grid clips the longest
            label at the rail's width. */}
        <div role="radiogroup" aria-label="Bot difficulty" className="flex flex-wrap gap-1">
          {difficulties.map((option) => {
            const active = option === difficulty;
            return (
              <button
                key={option}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => {
                  onDifficultyChange(option);
                }}
                title={presets[option].description}
                className={[
                  'focus-visible:ring-frost grow rounded-md px-2.5 py-2 text-xs font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:outline-none',
                  active ? 'bg-ember text-void' : 'border-lattice hover:bg-steel text-ash border',
                ].join(' ')}
              >
                {presets[option].label}
              </button>
            );
          })}
        </div>
        <p className="text-ash mt-2 text-sm">{preset.description}</p>
        <p className="text-ash mt-1 text-xs">Changing difficulty starts a new game.</p>
      </section>

      <dl className="border-lattice grid grid-cols-2 gap-4 border-t pt-4">
        <div>
          <dt className="text-ash text-xs tracking-wide uppercase">Move</dt>
          <dd data-clock className="text-lg">
            {state.ply}
          </dd>
        </div>
        <div>
          <dt className="text-ash text-xs tracking-wide uppercase">Options</dt>
          <dd data-clock className="text-lg">
            {legalMoveCount(state)}
          </dd>
        </div>
      </dl>

      <div className="flex gap-2">
        <button
          type="button"
          onClick={onTakeBack}
          disabled={!canTakeBack || thinking}
          className="border-lattice hover:bg-steel focus-visible:ring-frost flex-1 rounded-md border px-4 py-2 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40"
        >
          Take back
        </button>
        <button
          type="button"
          onClick={onRestart}
          className="bg-ember text-void focus-visible:ring-frost flex-1 rounded-md px-4 py-2 text-sm font-semibold transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:outline-none"
        >
          New game
        </button>
      </div>
    </div>
  );
}

function headline(state: GameState, humanSeat: Player): string {
  switch (state.status) {
    case 'X_WON':
      return humanSeat === 'X' ? 'You win' : 'The bot wins';
    case 'O_WON':
      return humanSeat === 'O' ? 'You win' : 'The bot wins';
    case 'DRAW':
      return 'Drawn';
    case 'IN_PROGRESS':
      return state.turn === humanSeat ? 'Your turn' : 'Bot to move';
  }
}

function instruction(state: GameState, humanSeat: Player, thinking: boolean): string {
  if (state.status !== 'IN_PROGRESS') return 'Start another game when you are ready.';
  if (thinking) return 'The bot is thinking.';
  if (state.turn !== humanSeat) return 'Waiting for the bot.';
  if (state.ply === 0) return 'Open anywhere. Your move sends the bot to the matching board.';
  if (state.activeBoard === null) return 'That board is closed, so you may play in any open board.';
  return 'Play in the highlighted board.';
}
