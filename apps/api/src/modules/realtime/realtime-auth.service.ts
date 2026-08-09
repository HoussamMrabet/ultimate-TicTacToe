import { Injectable, Logger } from '@nestjs/common';
import { RealtimeTokenClaimsSchema, type Role, type TimeControl, speedOf } from '@utt/contracts';
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Socket } from 'socket.io';
import { loadEnv } from '../../config/env.js';
import { AppError } from '../../common/errors/app.error.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { RedisService } from '../../infra/redis/redis.service.js';

export interface SocketIdentity {
  readonly userId: string;
  readonly role: Role;
  readonly sessionId: string;
  readonly suspended: boolean;
}

/**
 * Socket authentication.
 *
 * Uses a short-lived, narrowly-scoped token rather than the session cookie, for
 * two reasons:
 *
 *  1. React Native's WebSocket client has no cookie jar, so a cookie-only
 *     scheme would force a second, weaker auth path for mobile — and the weaker
 *     path is the one attackers use.
 *  2. A token scoped to `realtime` alone cannot be replayed against the REST
 *     API. If one leaks from a log or a crash report, the blast radius is a
 *     socket connection for a few minutes, not full account access.
 *
 * The token is an HMAC-signed compact payload rather than a full JWT library:
 * the claim set is fixed, the algorithm is not negotiable, and `alg: none` and
 * algorithm-confusion attacks are impossible when there is no algorithm field
 * to confuse.
 */
@Injectable()
export class RealtimeAuthService {
  private readonly logger = new Logger(RealtimeAuthService.name);
  private readonly env = loadEnv();
  private static readonly IDENTITY_KEY = 'identity';

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  /** Mints a realtime token for an already-authenticated user. */
  issueToken(
    userId: string,
    role: Role,
    sessionId: string,
  ): { token: string; expiresInSeconds: number } {
    const ttl = this.env.REALTIME_TOKEN_TTL_SECONDS;
    const now = Math.floor(Date.now() / 1000);
    const claims = {
      sub: userId,
      role,
      scope: 'realtime' as const,
      sessionId,
      iat: now,
      exp: now + ttl,
    };

    const payload = base64Url(JSON.stringify(claims));
    return { token: `${payload}.${this.sign(payload)}`, expiresInSeconds: ttl };
  }

  /**
   * Authenticates a handshake.
   *
   * Every failure path throws the same error with no detail, so a caller cannot
   * distinguish "expired" from "forged" from "unknown user" — that distinction
   * is exactly what an attacker probes for.
   */
  async authenticate(socket: Socket): Promise<SocketIdentity> {
    const token = readToken(socket);
    if (token === null) throw AppError.unauthenticated({ reason: 'no token' });

    const [payload, signature] = token.split('.');
    if (payload === undefined || signature === undefined) {
      throw AppError.unauthenticated({ reason: 'malformed token' });
    }

    // Constant-time comparison: a fast-exit `===` leaks the signature byte by
    // byte to an attacker who can measure response timing.
    if (!this.verify(payload, signature)) {
      throw AppError.unauthenticated({ reason: 'bad signature' });
    }

    const decoded: unknown = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    const claims = RealtimeTokenClaimsSchema.safeParse(decoded);
    if (!claims.success) throw AppError.unauthenticated({ reason: 'bad claims' });

    if (claims.data.exp * 1000 < Date.now()) {
      throw AppError.unauthenticated({ reason: 'expired' });
    }

    // The token proves the bearer held a session when it was minted; it does
    // not prove the session still exists. A signed-out or banned user must not
    // keep a working socket for the remainder of the token's life, so the
    // session is re-checked against the database here.
    const session = await this.prisma.session.findUnique({
      where: { id: claims.data.sessionId },
      include: { user: { select: { id: true, role: true, status: true } } },
    });

    if (
      session === null ||
      session.revokedAt !== null ||
      session.expiresAt.getTime() < Date.now() ||
      session.user.id !== claims.data.sub
    ) {
      throw AppError.unauthenticated({ reason: 'session not active' });
    }

    if (session.user.status === 'BANNED' || session.user.status === 'ANONYMISED') {
      throw AppError.unauthenticated({ reason: 'account not permitted' });
    }

    return {
      userId: session.user.id,
      // Role comes from the database, never from the token: a role change must
      // take effect immediately, and a token is a claim about the past.
      role: session.user.role,
      sessionId: session.id,
      suspended: session.user.status === 'SUSPENDED',
    };
  }

  attach(socket: Socket, identity: SocketIdentity): void {
    socket.data[RealtimeAuthService.IDENTITY_KEY] = identity;
  }

  identityOf(socket: Socket): SocketIdentity | null {
    const stored: unknown = socket.data[RealtimeAuthService.IDENTITY_KEY];
    if (stored === null || typeof stored !== 'object') return null;
    return stored as SocketIdentity;
  }

  userRoom(userId: string): string {
    return `user:${userId}`;
  }

  async markOnline(userId: string): Promise<void> {
    // TTL-backed presence: if a node dies without running its disconnect
    // handler, the key expires on its own rather than leaving a ghost online
    // forever. Refreshed by the heartbeat.
    await this.redis.client.set(`presence:${userId}`, 'ONLINE', 'EX', 60);
  }

  async markOffline(userId: string): Promise<void> {
    await this.redis.client.del(`presence:${userId}`);
    await this.prisma.user
      .update({ where: { id: userId }, data: { lastSeenAt: new Date() } })
      .catch((error: unknown) => {
        // Presence is best-effort; a failure here must not break disconnection.
        this.logger.warn(`could not record lastSeenAt: ${describe(error)}`);
      });
  }

  /** The hidden matchmaking rating for a user in the relevant speed bucket. */
  async mmrFor(userId: string, control: TimeControl): Promise<number> {
    const speed = speedOf(control);
    const rating = await this.prisma.rating.findUnique({
      where: { userId_speed: { userId, speed } },
      select: { mmr: true },
    });
    return rating?.mmr ?? 1500;
  }

  private sign(payload: string): string {
    return createHmac('sha256', this.env.AUTH_SECRET).update(payload).digest('base64url');
  }

  private verify(payload: string, signature: string): boolean {
    const expected = Buffer.from(this.sign(payload));
    const provided = Buffer.from(signature);
    if (expected.length !== provided.length) return false;
    return timingSafeEqual(expected, provided);
  }
}

function base64Url(value: string): string {
  return Buffer.from(value, 'utf8').toString('base64url');
}

/**
 * Reads the token from the handshake.
 *
 * `auth` is preferred over a query parameter because query strings end up in
 * access logs and browser history; the query fallback exists only for clients
 * that cannot set handshake auth.
 */
function readToken(socket: Socket): string | null {
  const fromAuth: unknown = socket.handshake.auth['token'];
  if (typeof fromAuth === 'string' && fromAuth.length > 0) return fromAuth;

  const fromQuery = socket.handshake.query['token'];
  if (typeof fromQuery === 'string' && fromQuery.length > 0) return fromQuery;

  return null;
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
