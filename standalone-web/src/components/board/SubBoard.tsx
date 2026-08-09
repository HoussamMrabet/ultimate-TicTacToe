'use client';

import { INDICES, type GameState, type Index9, type Player } from '@/game/engine';
import { bitOf } from '@/lib/board';
import { Mark } from './Mark';

interface SubBoardProps {
  state: GameState;
  board: Index9;
  /** True when the mover may play in this sub-board right now. */
  playable: boolean;
  /** The viewer's seat, or null when spectating. */
  seat: Player | null;
  onPlay: (board: Index9, cell: Index9) => void;
  /** Cells forming the winning line, once this board is won. */
  winningLine: readonly boolean[] | null;
}

/**
 * One 3x3 sub-board.
 *
 * The recession applied to non-playable boards is the design's central idea:
 * an inactive board dims, desaturates, and shrinks very slightly. Most game
 * interfaces refuse to de-emphasise information, but here the recession *is*
 * the forced-board rule being drawn — a player should know where they may move
 * without reading a sentence about it.
 *
 * The values are tuned so a receded board stays fully readable: the whole
 * position must remain legible for planning, it is simply unmistakably
 * secondary at a glance.
 */
export function SubBoard({ state, board, playable, seat, onPlay, winningLine }: SubBoardProps) {
  const sub = state.boards[board];
  const resolved = sub.status !== 'OPEN';
  const yourTurn = seat !== null && seat === state.turn && state.status === 'IN_PROGRESS';

  return (
    <div
      data-board={board}
      data-playable={playable}
      data-resolved={resolved}
      className={[
        'bg-lattice relative grid grid-cols-3 gap-px rounded-md p-px',
        'transition-[opacity,transform,box-shadow] duration-300 ease-out',
        'motion-reduce:transition-none',
        /**
         * Only *playability* drives the recession — never ownership.
         *
         * An earlier pass dimmed resolved boards hardest, which put the single
         * most important fact on the board (who owns which square) at the
         * lowest contrast on screen. The meta-game must stay fully legible at
         * all times; what recedes is the invitation to click, not the state.
         *
         * The recession is also gentler than first drafted. It has to say
         * "not here" at a glance while leaving every mark readable, because
         * planning three moves ahead means reading boards you cannot play in.
         */
        playable ? 'spotlight opacity-100' : 'scale-[0.98] opacity-70 motion-reduce:scale-100',
      ].join(' ')}
    >
      {INDICES.map((cell) => {
        const owner = markAt(sub.x, sub.o, cell);
        const empty = owner === null;
        const selectable = playable && empty && yourTurn;
        const inWinningLine = winningLine?.[cell] === true;

        return (
          <button
            key={cell}
            type="button"
            disabled={!selectable}
            onClick={() => {
              onPlay(board, cell);
            }}
            data-cell={cell}
            aria-label={cellLabel(board, cell, owner, selectable)}
            className={[
              // `bg-slate` against the `bg-lattice` gap is what draws the 3x3
              // grid inside each sub-board. Without enough separation between
              // those two tokens the nesting disappears and the whole thing
              // reads as one flat 9x9 field — the most common way this game is
              // drawn badly.
              'bg-slate relative flex aspect-square items-center justify-center rounded-[3px] p-[12%]',
              'transition-colors duration-150 motion-reduce:transition-none',
              // The focus ring is never removed — keyboard play is a first-class
              // input here, not an afterthought.
              'focus-visible:ring-frost focus-visible:z-10 focus-visible:ring-2 focus-visible:outline-none',
              selectable ? 'hover:bg-steel cursor-pointer' : 'cursor-default',
              inWinningLine ? 'bg-steel' : '',
            ].join(' ')}
          >
            {owner !== null && <Mark player={owner} muted={resolved && !inWinningLine} />}

            {/* Hover affordance: a faint ghost of the mark you would place. */}
            {selectable && seat !== null && (
              <span className="pointer-events-none absolute inset-[12%] opacity-0 transition-opacity duration-150 group-hover:opacity-100 hover:opacity-30 motion-reduce:transition-none">
                <Mark player={seat} muted />
              </span>
            )}
          </button>
        );
      })}

      {/* A won board is overlaid with the winner's mark at large scale, so the
          meta-game reads from across the room. The scrim behind it suppresses
          the individual cells without touching the overlay's own contrast —
          the claimed square is the headline, its history is the footnote. */}
      {resolved && sub.status !== 'DRAWN' && (
        <div
          className="bg-void/55 pointer-events-none absolute inset-0 flex items-center justify-center rounded-md"
          data-board-overlay
        >
          <div className="h-3/4 w-3/4 drop-shadow-[0_0_18px_rgba(0,0,0,0.75)]">
            <Mark player={sub.status === 'WON_X' ? 'X' : 'O'} />
          </div>
        </div>
      )}

      {resolved && sub.status === 'DRAWN' && (
        <div className="bg-void/55 pointer-events-none absolute inset-0 flex items-center justify-center rounded-md">
          <span className="font-data text-ash text-xs tracking-wide uppercase">Drawn</span>
        </div>
      )}
    </div>
  );
}

function markAt(x: number, o: number, cell: Index9): Player | null {
  const mask = bitOf(cell);
  if ((x & mask) !== 0) return 'X';
  if ((o & mask) !== 0) return 'O';
  return null;
}

/**
 * The accessible name for a cell.
 *
 * Screen-reader users need the coordinate, the occupant, and whether the cell
 * is available — everything a sighted player reads from position and colour.
 */
function cellLabel(board: Index9, cell: Index9, owner: Player | null, selectable: boolean): string {
  const row = Math.floor(board / 3) * 3 + Math.floor(cell / 3) + 1;
  const column = 'abcdefghi'[(board % 3) * 3 + (cell % 3)] ?? '?';
  const square = `${column}${String(row)}`;

  if (owner !== null) return `${square}, ${owner}`;
  return selectable ? `${square}, empty, play here` : `${square}, empty, not available`;
}
