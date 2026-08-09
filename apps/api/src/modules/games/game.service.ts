import { Injectable, Logger } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import type { GameEndReason, MoveRequest, TimeControl } from '@utt/contracts';
import {
  applyMove,
  hashPosition,
  isIndex9,
  legalMoveCount,
  replayToState,
  type GameState,
  type Move,
  type MoveEvent,
  type Player,
} from '@utt/engine';
import { AppError } from '../../common/errors/app.error.js';
import { RedisService } from '../../infra/redis/redis.service.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { applyMoveToClock, hasFlagged, remainingMs, stopClock } from './game-clock.js';
import { GameFinishedEvent, MovePlayedEvent } from './game.events.js';

/**
 * The authoritative game service.
 *
 * Every rule decision in the product passes through `playMove`. The contract it
 * upholds:
 *
 *  - The client's board is **never** consulted. The position is rebuilt from
 *    the persisted move list on every move, so a modified client cannot assert
 *    a position that never existed.
 *  - Concurrent moves in one game are **serialised** by a Redis lock. Without
 *    it, two moves arriving in the same tick both read the same position, both
 *    validate, and both write.
 *  - A replayed frame is **idempotent**, via the client's idempotency key, and
 *    a stale frame is **rejected**, via the expected ply. Together these make a
 *    reconnecting client safe to retry and a captured frame useless to replay.
 *  - Anything unexpected **fails closed**: the move is refused, not applied.
 */
@Injectable()
export class GameService {
  private readonly logger = new Logger(GameService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly events: EventEmitter2,
  ) {}

  /**
   * Validates and applies a move.
   *
   * Returns the new position and the engine events it produced, which the
   * gateway broadcasts and the domain listeners turn into achievements, stats,
   * and notifications.
   */
  async playMove(
    userId: string,
    request: MoveRequest,
  ): Promise<{
    state: GameState;
    ply: number;
    player: Player;
    positionHash: string;
    elapsedMs: number;
    clock: ReturnType<typeof applyMoveToClock>['clock'];
    engineEvents: readonly MoveEvent[];
    finished: boolean;
  }> {
    // Idempotency is claimed before the lock: a replayed frame should be cheap
    // to discard and must not queue behind a lock it will not use.
    const fresh = await this.redis.claimIdempotencyKey(`move:${request.idempotencyKey}`);
    if (!fresh) {
      throw new AppError('DUPLICATE_MOVE', {
        context: { gameId: request.gameId, userId },
      });
    }

    return this.redis.withLock(`game:${request.gameId}`, async () => {
      const game = await this.prisma.game.findUnique({
        where: { id: request.gameId },
        include: { moves: { orderBy: { ply: 'asc' } } },
      });

      if (game === null) throw new AppError('GAME_NOT_FOUND');
      if (game.status !== 'IN_PROGRESS') throw new AppError('GAME_ALREADY_ENDED');

      const seat = this.seatOf(game.playerXId, game.playerOId, userId);
      if (seat === null) {
        throw new AppError('NOT_A_PARTICIPANT', { context: { gameId: game.id, userId } });
      }

      // Rebuild from the move list. This is the line that makes the server
      // authoritative — nothing about the position comes from the request.
      const persisted: Move[] = game.moves.map((move) => {
        if (!isIndex9(move.board) || !isIndex9(move.cell)) {
          // A stored move outside 0..8 means the database has been tampered
          // with or corrupted. Refuse rather than guess.
          throw new AppError('INTERNAL_ERROR', {
            context: { gameId: game.id, ply: move.ply, reason: 'corrupt move record' },
          });
        }
        return { board: move.board, cell: move.cell };
      });

      const state = replayToState(persisted);
      if (state === null) {
        throw new AppError('INTERNAL_ERROR', {
          context: { gameId: game.id, reason: 'stored move list is not replayable' },
        });
      }

      // Anti-replay: the client states the position it believes it is moving
      // from. A frame captured and re-sent, or one that raced a reconnect,
      // names a ply the game has already passed.
      if (request.expectedPly !== state.ply) {
        throw new AppError('STALE_MOVE', {
          context: { gameId: game.id, expected: request.expectedPly, actual: state.ply },
        });
      }

      const now = Date.now();
      const timeControl = this.timeControlOf(game);
      const lastMoveAt = game.moves.at(-1)?.createdAt ?? null;
      const clock = this.clockOf(game, state, lastMoveAt);

      // Flag-fall is checked before the move: a player whose time expired does
      // not get to move, even if their frame arrives first.
      if (hasFlagged(clock, state.turn, now)) {
        const loser = state.turn;
        await this.finishGame(game.id, loser === 'X' ? 'O_WON' : 'X_WON', 'TIMEOUT', state, now);
        throw new AppError('GAME_ALREADY_ENDED', {
          context: { gameId: game.id, reason: 'flag fell' },
        });
      }

      if (!isIndex9(request.move.board) || !isIndex9(request.move.cell)) {
        throw new AppError('ILLEGAL_MOVE', { context: { reason: 'coordinates out of range' } });
      }

      const move: Move = { board: request.move.board, cell: request.move.cell };
      const options = legalMoveCount(state);
      const result = applyMove(state, move, seat);

      if (!result.ok) {
        // Illegal moves are a security signal as well as a UX one: a legitimate
        // client cannot produce them, because it runs the same engine.
        this.logger.warn({
          message: 'illegal move rejected',
          gameId: game.id,
          userId,
          reason: result.rejection.reason,
          detail: result.rejection.detail,
        });
        throw new AppError(
          result.rejection.reason === 'NOT_YOUR_TURN' ? 'NOT_YOUR_TURN' : 'ILLEGAL_MOVE',
          { context: { gameId: game.id, rejection: result.rejection } },
        );
      }

      const next = result.state;
      const { clock: nextClock, elapsedMs } = applyMoveToClock(
        clock,
        timeControl,
        seat,
        now,
        state.ply === 0,
      );

      const finished = next.status !== 'IN_PROGRESS';
      const positionHash = hashPosition(next);

      // Persist the move and any terminal transition in one transaction, so a
      // crash between them cannot leave a finished game marked in-progress.
      await this.prisma.$transaction(async (tx) => {
        await tx.move.create({
          data: {
            gameId: game.id,
            ply: next.ply,
            board: move.board,
            cell: move.cell,
            elapsedMs,
            options,
          },
        });

        await tx.game.update({
          where: { id: game.id },
          data: {
            clockXMs: nextClock?.xMs ?? null,
            clockOMs: nextClock?.oMs ?? null,
            ...(finished
              ? {
                  status:
                    next.status === 'X_WON' ? 'X_WON' : next.status === 'O_WON' ? 'O_WON' : 'DRAW',
                  endReason: (next.status === 'DRAW'
                    ? 'BOARD_FULL'
                    : 'LINE') satisfies GameEndReason,
                  winnerId:
                    next.status === 'X_WON'
                      ? game.playerXId
                      : next.status === 'O_WON'
                        ? game.playerOId
                        : null,
                  endedAt: new Date(now),
                  finalPositionHash: positionHash,
                }
              : {}),
          },
        });
      });

      // Domain events, not direct calls. Achievements, stats, ratings, and
      // notifications all subscribe here — which is what lets those systems be
      // added, changed, or removed without touching the rules.
      this.events.emit(
        MovePlayedEvent.name,
        new MovePlayedEvent(game.id, userId, seat, move, next, result.events),
      );
      if (finished) {
        this.events.emit(
          GameFinishedEvent.name,
          new GameFinishedEvent(
            game.id,
            next.status,
            next.status === 'DRAW' ? 'BOARD_FULL' : 'LINE',
          ),
        );
      }

      return {
        state: next,
        ply: next.ply,
        player: seat,
        positionHash,
        elapsedMs,
        clock: finished ? stopClock(nextClock, now) : nextClock,
        engineEvents: result.events,
        finished,
      };
    });
  }

  /**
   * Ends a game for a reason the engine does not know about — resignation,
   * flag-fall, abandonment, or a moderator void.
   */
  async finishGame(
    gameId: string,
    status: 'X_WON' | 'O_WON' | 'DRAW' | 'ABORTED',
    reason: GameEndReason,
    state: GameState,
    now = Date.now(),
  ): Promise<void> {
    const game = await this.prisma.game.findUnique({ where: { id: gameId } });
    if (game === null || game.status !== 'IN_PROGRESS') return;

    await this.prisma.game.update({
      where: { id: gameId },
      data: {
        status,
        endReason: reason,
        winnerId: status === 'X_WON' ? game.playerXId : status === 'O_WON' ? game.playerOId : null,
        endedAt: new Date(now),
        finalPositionHash: hashPosition(state),
      },
    });

    this.events.emit(GameFinishedEvent.name, new GameFinishedEvent(gameId, status, reason));
  }

  /** Which seat a user occupies, or `null` if they are only a spectator. */
  seatOf(playerXId: string | null, playerOId: string | null, userId: string): Player | null {
    if (playerXId === userId) return 'X';
    if (playerOId === userId) return 'O';
    return null;
  }

  /** Reconstructs the time control from its decomposed columns. */
  private timeControlOf(game: {
    initialSeconds: number | null;
    incrementSeconds: number | null;
    daysPerMove: number | null;
  }): TimeControl {
    if (game.initialSeconds !== null && game.incrementSeconds !== null) {
      return {
        kind: 'REAL_TIME',
        initialSeconds: game.initialSeconds,
        incrementSeconds: game.incrementSeconds,
      };
    }
    if (game.daysPerMove !== null) {
      return { kind: 'CORRESPONDENCE', daysPerMove: game.daysPerMove };
    }
    return { kind: 'UNLIMITED' };
  }

  /**
   * Rebuilds the live clock.
   *
   * `measuredAt` must be when the previous move actually landed, not when the
   * game started — otherwise every player's remaining time would be computed
   * against the start of the game and would collapse to zero within minutes.
   * Before move one there is no previous move, so the game's start is correct.
   */
  private clockOf(
    game: { clockXMs: number | null; clockOMs: number | null; startedAt: Date },
    state: GameState,
    lastMoveAt: Date | null,
  ) {
    if (game.clockXMs === null || game.clockOMs === null) return null;
    return {
      xMs: game.clockXMs,
      oMs: game.clockOMs,
      measuredAt: (lastMoveAt ?? game.startedAt).getTime(),
      running: state.ply === 0 ? null : state.turn,
    };
  }

  /** Remaining time for a side, for the clock broadcast. */
  remaining(
    clock: Parameters<typeof remainingMs>[0],
    player: Player,
    now = Date.now(),
  ): number | null {
    return remainingMs(clock, player, now);
  }
}
