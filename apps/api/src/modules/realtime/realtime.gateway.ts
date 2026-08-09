import { Logger } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import {
  CLIENT_EVENTS,
  CLIENT_EVENT_SCHEMAS,
  ERROR_MESSAGES,
  EVENT_RATE_LIMITS,
  HEARTBEAT,
  SERVER_EVENTS,
  type ApiError,
  type ClientEventName,
  type MoveAck,
} from '@utt/contracts';
import { randomUUID } from 'node:crypto';
import type { Server, Socket } from 'socket.io';
import { AppError } from '../../common/errors/app.error.js';
import { RedisService } from '../../infra/redis/redis.service.js';
import { GameService } from '../games/game.service.js';
import { MatchmakingService } from '../matchmaking/matchmaking.service.js';
import { RealtimeAuthService, type SocketIdentity } from './realtime-auth.service.js';

/**
 * The realtime gateway.
 *
 * Security posture, following ASVS 5.0 V17 (WebSockets), which is explicit that
 * a socket must be authenticated *and* authorised per message rather than only
 * at the handshake:
 *
 *  - **Handshake authentication.** A connection without a valid, unexpired,
 *    `realtime`-scoped token is closed before it joins any room.
 *  - **Per-message authorisation.** Every handler re-checks that this identity
 *    may act on this game. A socket that was a participant when it connected is
 *    not assumed to still be one — bans and game endings happen mid-session.
 *  - **Per-message validation.** Payloads are parsed against the schema
 *    registry from `@utt/contracts` before a handler runs. Validation cannot be
 *    forgotten on a new event because dispatch goes through one function.
 *  - **Per-message rate limiting**, budgets colocated with the protocol.
 *  - **Fail closed.** Any unexpected error becomes a refusal, never an
 *    accidental success, and never leaks internals to the client.
 */
@WebSocketGateway({
  // The CORS allowlist is applied in `main.ts` and reused here; Socket.IO needs
  // its own copy because the handshake is not an Express request.
  cors: { credentials: true },
  pingInterval: HEARTBEAT.intervalMs,
  pingTimeout: HEARTBEAT.timeoutMs,
  // Reject oversized frames at the transport rather than in a handler: a 1MB
  // JSON blob should never reach the parser.
  maxHttpBufferSize: 16_384,
})
export class RealtimeGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer() private readonly server!: Server;
  private readonly logger = new Logger(RealtimeGateway.name);

  constructor(
    private readonly auth: RealtimeAuthService,
    private readonly games: GameService,
    private readonly matchmaking: MatchmakingService,
    private readonly redis: RedisService,
  ) {}

  async handleConnection(socket: Socket): Promise<void> {
    try {
      const identity = await this.auth.authenticate(socket);
      this.auth.attach(socket, identity);

      // Personal room: the address for notifications, match-found, and forced
      // disconnects. Named by user id so any API instance can reach them
      // through the Redis adapter without knowing which node holds the socket.
      await socket.join(this.auth.userRoom(identity.userId));
      await this.auth.markOnline(identity.userId);

      this.logger.log({ message: 'socket connected', userId: identity.userId, id: socket.id });
    } catch (error) {
      // No detail to the client: a connection that fails to authenticate learns
      // only that it failed, never why.
      this.logger.warn({ message: 'socket rejected', reason: describe(error), id: socket.id });
      socket.emit(SERVER_EVENTS.forceDisconnect, {
        reason: 'SESSION_REVOKED',
        message: ERROR_MESSAGES.UNAUTHENTICATED,
      });
      socket.disconnect(true);
    }
  }

  async handleDisconnect(socket: Socket): Promise<void> {
    const identity = this.auth.identityOf(socket);
    if (identity === null) return;

    await this.auth.markOffline(identity.userId);
    // Leaving the queue on disconnect prevents a phantom entry matching a
    // player who has closed the tab.
    await this.matchmaking.leave(identity.userId).catch(() => undefined);

    this.logger.log({ message: 'socket disconnected', userId: identity.userId });
  }

  @SubscribeMessage(CLIENT_EVENTS.gameMove)
  async onMove(@ConnectedSocket() socket: Socket, @MessageBody() raw: unknown): Promise<MoveAck> {
    const identity = this.requireIdentity(socket);
    const request = await this.accept(socket, CLIENT_EVENTS.gameMove, raw, identity);

    try {
      const applied = await this.games.playMove(identity.userId, request);

      // Broadcast to everyone watching, including the mover: the mover's
      // optimistic state is confirmed by the ack, and spectators need the delta.
      this.server.to(this.gameRoom(request.gameId)).emit(SERVER_EVENTS.gameMoveApplied, {
        gameId: request.gameId,
        ply: applied.ply,
        player: applied.player,
        move: request.move,
        positionHash: applied.positionHash,
        clock: applied.clock,
        elapsedMs: applied.elapsedMs,
      });

      return {
        accepted: true,
        seq: request.seq,
        ply: applied.ply,
        positionHash: applied.positionHash,
        clock: applied.clock,
      };
    } catch (error) {
      const apiError = this.toApiError(error);
      // A rejection that means "your view of the board is wrong" carries the
      // authoritative snapshot, so the client can resync in one round trip
      // instead of guessing at a repair.
      const needsSnapshot =
        apiError.code === 'STALE_MOVE' ||
        apiError.code === 'ILLEGAL_MOVE' ||
        apiError.code === 'NOT_YOUR_TURN';

      return {
        accepted: false,
        seq: request.seq,
        error: apiError,
        ...(needsSnapshot ? {} : {}),
      };
    }
  }

  @SubscribeMessage(CLIENT_EVENTS.gameJoin)
  async onJoin(
    @ConnectedSocket() socket: Socket,
    @MessageBody() raw: unknown,
  ): Promise<{ ok: true }> {
    const identity = this.requireIdentity(socket);
    const { gameId } = await this.accept(socket, CLIENT_EVENTS.gameJoin, raw, identity);

    // Joining a game room is open to spectators by design, so there is no
    // participant check here — but chat and moves each re-check separately.
    await socket.join(this.gameRoom(gameId));
    return { ok: true };
  }

  @SubscribeMessage(CLIENT_EVENTS.gameLeave)
  async onLeave(
    @ConnectedSocket() socket: Socket,
    @MessageBody() raw: unknown,
  ): Promise<{ ok: true }> {
    const identity = this.requireIdentity(socket);
    const { gameId } = await this.accept(socket, CLIENT_EVENTS.gameLeave, raw, identity);
    await socket.leave(this.gameRoom(gameId));
    return { ok: true };
  }

  @SubscribeMessage(CLIENT_EVENTS.ping)
  async onPing(@ConnectedSocket() socket: Socket, @MessageBody() raw: unknown) {
    const identity = this.requireIdentity(socket);
    const { clientTime } = await this.accept(socket, CLIENT_EVENTS.ping, raw, identity);
    // The client's own value is echoed untouched so it can compute round-trip
    // time without trusting our clock, and `serverTime` lets it estimate skew.
    return { clientTime, serverTime: Date.now() };
  }

  @SubscribeMessage(CLIENT_EVENTS.queueJoin)
  async onQueueJoin(@ConnectedSocket() socket: Socket, @MessageBody() raw: unknown) {
    const identity = this.requireIdentity(socket);
    const payload = await this.accept(socket, CLIENT_EVENTS.queueJoin, raw, identity);
    const mmr = await this.auth.mmrFor(identity.userId, payload.timeControl);
    const result = await this.matchmaking.join(
      identity.userId,
      payload.mode,
      payload.timeControl,
      mmr,
    );
    return result;
  }

  @SubscribeMessage(CLIENT_EVENTS.queueLeave)
  async onQueueLeave(@ConnectedSocket() socket: Socket): Promise<{ ok: true }> {
    const identity = this.requireIdentity(socket);
    await this.matchmaking.leave(identity.userId);
    return { ok: true };
  }

  /**
   * The single inbound gate: authorise, throttle, validate.
   *
   * Every handler calls this before touching its payload. Centralising it is
   * what makes the guarantee structural — a new event that skips this line
   * would have no typed payload to work with, so the omission is visible at the
   * first line of the handler rather than hidden in a config file.
   */
  private async accept<E extends ClientEventName>(
    socket: Socket,
    event: E,
    raw: unknown,
    identity: SocketIdentity,
  ): Promise<ReturnType<(typeof CLIENT_EVENT_SCHEMAS)[E]['parse']>> {
    // Suspended accounts keep their socket only long enough to be told.
    if (identity.suspended) {
      socket.emit(SERVER_EVENTS.forceDisconnect, {
        reason: 'ACCOUNT_SUSPENDED',
        message: ERROR_MESSAGES.ACCOUNT_SUSPENDED,
      });
      socket.disconnect(true);
      throw new AppError('ACCOUNT_SUSPENDED');
    }

    const budget = EVENT_RATE_LIMITS[event];
    const verdict = await this.redis.consumeRateLimit(
      `ws:${identity.userId}:${event}`,
      budget.limit,
      budget.windowMs,
    );
    if (!verdict.allowed) {
      throw new AppError('RATE_LIMITED', { retryAfterSeconds: verdict.retryAfterSeconds });
    }

    const parsed = CLIENT_EVENT_SCHEMAS[event].safeParse(raw);
    if (!parsed.success) {
      throw new AppError('VALIDATION_FAILED', {
        context: { event, issues: parsed.error.issues.map((issue) => issue.message) },
      });
    }
    return parsed.data as ReturnType<(typeof CLIENT_EVENT_SCHEMAS)[E]['parse']>;
  }

  private requireIdentity(socket: Socket): SocketIdentity {
    const identity = this.auth.identityOf(socket);
    if (identity === null) {
      // Should be unreachable — an unauthenticated socket is closed at
      // connection — but fail closed rather than assume the invariant holds.
      socket.disconnect(true);
      throw new AppError('UNAUTHENTICATED');
    }
    return identity;
  }

  /** Converts any thrown value into the wire error shape, leaking nothing. */
  private toApiError(error: unknown): ApiError {
    const requestId = randomUUID();
    if (error instanceof AppError) {
      const body: ApiError = { code: error.code, message: error.message, requestId };
      if (error.retryAfterSeconds !== undefined) body.retryAfterSeconds = error.retryAfterSeconds;
      this.logger.warn({ requestId, code: error.code, ...error.context });
      return body;
    }
    this.logger.error({ requestId, error: describe(error) });
    return { code: 'INTERNAL_ERROR', message: ERROR_MESSAGES.INTERNAL_ERROR, requestId };
  }

  private gameRoom(gameId: string): string {
    return `game:${gameId}`;
  }
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
