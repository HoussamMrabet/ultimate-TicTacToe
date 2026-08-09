import { Module } from '@nestjs/common';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { ScheduleModule } from '@nestjs/schedule';
import { PrismaService } from './infra/prisma/prisma.service.js';
import { RedisService } from './infra/redis/redis.service.js';
import { GameService } from './modules/games/game.service.js';
import { HealthController } from './modules/health/health.controller.js';
import { MatchmakingService } from './modules/matchmaking/matchmaking.service.js';
import { RatingService } from './modules/rating/rating.service.js';
import { RealtimeAuthService } from './modules/realtime/realtime-auth.service.js';
import { RealtimeGateway } from './modules/realtime/realtime.gateway.js';

/**
 * Application composition.
 *
 * Kept as one module while the surface is small enough to read at a glance.
 * The split points are already drawn — each directory under `modules/` is a
 * bounded context with its own service, and they communicate through the event
 * bus rather than by importing each other. Promoting any of them to a real
 * `@Module` is a mechanical change when the team grows past the point where a
 * single file is the clearest description of the system.
 */
@Module({
  imports: [
    // `wildcard` lets a listener subscribe to `game.*`, which the analytics and
    // audit listeners use rather than enumerating every event.
    EventEmitterModule.forRoot({ wildcard: true, delimiter: '.', maxListeners: 32 }),
    ScheduleModule.forRoot(),
  ],
  controllers: [HealthController],
  providers: [
    PrismaService,
    RedisService,
    GameService,
    MatchmakingService,
    RatingService,
    RealtimeAuthService,
    RealtimeGateway,
  ],
})
export class AppModule {}
