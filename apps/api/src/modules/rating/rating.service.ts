import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import type { GameSpeed } from '@utt/contracts';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { GameFinishedEvent } from '../games/game.events.js';
import { DEFAULT_GLICKO, type GlickoRating, isProvisional, updateRating } from './glicko2.js';

/**
 * Applies rating changes when a game finishes.
 *
 * Subscribes to the domain event rather than being called by `GameService`, so
 * the rules module has no knowledge that ratings exist. Adding seasons, decay,
 * or a separate tournament ladder means adding listeners here, not editing the
 * code that validates moves.
 */
@Injectable()
export class RatingService {
  private readonly logger = new Logger(RatingService.name);

  constructor(private readonly prisma: PrismaService) {}

  @OnEvent(GameFinishedEvent.name)
  async onGameFinished(event: GameFinishedEvent): Promise<void> {
    // A voided game must not move ratings — that is the entire point of voiding.
    if (event.status === 'ABORTED' || event.reason === 'ADMIN_VOID') return;

    const game = await this.prisma.game.findUnique({
      where: { id: event.gameId },
      select: {
        id: true,
        rated: true,
        speed: true,
        playerXId: true,
        playerOId: true,
        ratingXDelta: true,
      },
    });

    if (game === null || game.playerXId === null || game.playerOId === null) return;
    // Already rated. Guards against a duplicate event delivery double-applying.
    if (game.ratingXDelta !== null) return;

    const scoreX = event.status === 'X_WON' ? 1 : event.status === 'O_WON' ? 0 : 0.5;

    await this.prisma.$transaction(async (tx) => {
      const [ratingX, ratingO] = await Promise.all([
        this.loadOrCreate(tx, game.playerXId as string, game.speed),
        this.loadOrCreate(tx, game.playerOId as string, game.speed),
      ]);

      const glickoX: GlickoRating = {
        rating: ratingX.rating,
        deviation: ratingX.deviation,
        volatility: ratingX.volatility,
      };
      const glickoO: GlickoRating = {
        rating: ratingO.rating,
        deviation: ratingO.deviation,
        volatility: ratingO.volatility,
      };

      // Both updates use the *pre-game* opponent values. Updating sequentially
      // against already-updated numbers would make the exchange asymmetric and
      // slowly inflate or deflate the whole pool.
      const nextX = updateRating(glickoX, [{ opponent: glickoO, score: scoreX }]);
      const nextO = updateRating(glickoO, [{ opponent: glickoX, score: 1 - scoreX }]);

      // The hidden MMR always moves, even for unrated games: matchmaking should
      // keep learning from casual play, and a player cannot dodge accurate
      // matchmaking by only queueing unrated.
      const mmrX = updateRating({ ...glickoX, rating: ratingX.mmr }, [
        { opponent: { ...glickoO, rating: ratingO.mmr }, score: scoreX },
      ]);
      const mmrO = updateRating({ ...glickoO, rating: ratingO.mmr }, [
        { opponent: { ...glickoX, rating: ratingX.mmr }, score: 1 - scoreX },
      ]);

      if (game.rated) {
        await this.persist(tx, ratingX.id, nextX, mmrX.rating, ratingX.peak);
        await this.persist(tx, ratingO.id, nextO, mmrO.rating, ratingO.peak);
        await tx.game.update({
          where: { id: game.id },
          data: {
            ratingXBefore: Math.round(ratingX.rating),
            ratingOBefore: Math.round(ratingO.rating),
            ratingXDelta: Math.round(nextX.rating - ratingX.rating),
            ratingODelta: Math.round(nextO.rating - ratingO.rating),
          },
        });
      } else {
        // Unrated: MMR only, public rating untouched.
        await tx.rating.update({ where: { id: ratingX.id }, data: { mmr: mmrX.rating } });
        await tx.rating.update({ where: { id: ratingO.id }, data: { mmr: mmrO.rating } });
      }
    });

    this.logger.log({ message: 'ratings updated', gameId: game.id, rated: game.rated });
  }

  private async loadOrCreate(
    tx: Parameters<Parameters<PrismaService['$transaction']>[0]>[0],
    userId: string,
    speed: GameSpeed,
  ) {
    const existing = await tx.rating.findUnique({ where: { userId_speed: { userId, speed } } });
    if (existing !== null) return existing;
    return tx.rating.create({
      data: {
        userId,
        speed,
        rating: DEFAULT_GLICKO.rating,
        deviation: DEFAULT_GLICKO.deviation,
        volatility: DEFAULT_GLICKO.volatility,
        mmr: DEFAULT_GLICKO.rating,
        peak: Math.round(DEFAULT_GLICKO.rating),
      },
    });
  }

  private async persist(
    tx: Parameters<Parameters<PrismaService['$transaction']>[0]>[0],
    id: string,
    next: GlickoRating,
    mmr: number,
    currentPeak: number,
  ): Promise<void> {
    await tx.rating.update({
      where: { id },
      data: {
        rating: next.rating,
        deviation: next.deviation,
        volatility: next.volatility,
        mmr,
        gamesPlayed: { increment: 1 },
        // Peak only counts once the rating is established; a provisional spike
        // is noise, and a "peak rating" badge earned in three games is not one.
        peak: isProvisional(next.deviation)
          ? currentPeak
          : Math.max(currentPeak, Math.round(next.rating)),
      },
    });
  }
}
