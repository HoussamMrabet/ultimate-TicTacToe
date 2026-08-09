import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import Redis from 'ioredis';
import { loadEnv } from '../../config/env.js';

/**
 * Redis access, plus the three primitives the game depends on it for.
 *
 * Redis is used for state that is hot, short-lived, or shaped like a sorted set
 * — never as the system of record. Postgres holds truth; Redis holds speed. If
 * Redis is lost, games survive because moves are already persisted; only queues
 * and presence reset.
 */
@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  private readonly env = loadEnv();

  /** Main connection for commands. */
  readonly client: Redis;
  /**
   * Separate connection for pub/sub. A connection in subscriber mode cannot
   * issue ordinary commands, so sharing one would deadlock the first caller.
   */
  readonly subscriber: Redis;
  readonly publisher: Redis;

  constructor() {
    const options = {
      maxRetriesPerRequest: 3,
      enableReadyCheck: true,
      // Fail fast rather than queueing commands forever behind a dead server;
      // a request that cannot reach Redis should error, not hang.
      enableOfflineQueue: false,
      retryStrategy: (attempt: number) => Math.min(attempt * 200, 3000),
    };
    this.client = new Redis(this.env.REDIS_URL, options);
    this.subscriber = new Redis(this.env.REDIS_URL, options);
    this.publisher = new Redis(this.env.REDIS_URL, options);
  }

  onModuleInit(): void {
    for (const [name, connection] of Object.entries({
      client: this.client,
      subscriber: this.subscriber,
      publisher: this.publisher,
    })) {
      connection.on('error', (error: Error) => {
        this.logger.error(`redis ${name} error: ${error.message}`);
      });
    }
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.allSettled([this.client.quit(), this.subscriber.quit(), this.publisher.quit()]);
  }

  /**
   * Runs `work` while holding an exclusive lock on `key`.
   *
   * This is what serialises concurrent moves in one game. Two clients pressing
   * a cell in the same tick is the central race in the product: without a lock,
   * both reads see the same position, both validate, and both write — producing
   * two moves at the same ply, or a corrupt clock.
   *
   * Implemented as the standard `SET NX PX` lock with a random token, released
   * by a compare-and-delete script so a slow holder cannot delete a lock that
   * has since been acquired by someone else.
   *
   * Single-instance locking, not Redlock: the deployment uses one Redis primary
   * with replicas, so this is correct. Multi-primary Redis would need Redlock —
   * noted in `docs/ARCHITECTURE.md` as a prerequisite for that topology.
   */
  async withLock<T>(
    key: string,
    work: () => Promise<T>,
    options: { ttlMs?: number; waitMs?: number } = {},
  ): Promise<T> {
    const ttlMs = options.ttlMs ?? 5000;
    const waitMs = options.waitMs ?? 2000;
    const lockKey = `lock:${key}`;
    const token = randomUUID();
    const deadline = Date.now() + waitMs;

    while (Date.now() < deadline) {
      const acquired = await this.client.set(lockKey, token, 'PX', ttlMs, 'NX');
      if (acquired === 'OK') {
        try {
          return await work();
        } finally {
          await this.releaseLock(lockKey, token);
        }
      }
      // Short randomised backoff so contending workers do not synchronise.
      await sleep(8 + Math.floor(Math.random() * 16));
    }

    throw new Error(`could not acquire lock for ${key} within ${String(waitMs)}ms`);
  }

  private async releaseLock(lockKey: string, token: string): Promise<void> {
    // Compare-and-delete must be atomic: checking then deleting in two commands
    // can delete another holder's lock in the window between them.
    await this.client.eval(
      `if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end`,
      1,
      lockKey,
      token,
    );
  }

  /**
   * Sliding-window rate limit.
   *
   * A sorted set of request timestamps per key: drop everything older than the
   * window, count what remains, and add the current request if there is room.
   * Preferred over a fixed window because a fixed window lets a caller send
   * `2 × limit` requests across a boundary instant.
   *
   * Executed as one Lua script so the check and the insert cannot interleave —
   * a read-then-write in two round trips is exactly how rate limiters get
   * bypassed under concurrency.
   */
  async consumeRateLimit(
    key: string,
    limit: number,
    windowMs: number,
  ): Promise<{ allowed: boolean; remaining: number; retryAfterSeconds: number }> {
    const now = Date.now();
    const result = (await this.client.eval(
      RATE_LIMIT_SCRIPT,
      1,
      `rl:${key}`,
      String(now),
      String(windowMs),
      String(limit),
      randomUUID(),
    )) as [number, number];

    const [allowed, count] = result;
    return {
      allowed: allowed === 1,
      remaining: Math.max(0, limit - count),
      retryAfterSeconds: allowed === 1 ? 0 : Math.ceil(windowMs / 1000),
    };
  }

  /**
   * Records an idempotency key, returning `false` if it was already used.
   *
   * The retry-safety primitive for every mutating socket event. A reconnecting
   * client replays its in-flight intent; this makes the replay a no-op instead
   * of a second move, a second resignation, or a duplicate chat line.
   */
  async claimIdempotencyKey(key: string, ttlSeconds = 300): Promise<boolean> {
    const result = await this.client.set(`idem:${key}`, '1', 'EX', ttlSeconds, 'NX');
    return result === 'OK';
  }
}

const RATE_LIMIT_SCRIPT = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
local member = ARGV[4]

redis.call('ZREMRANGEBYSCORE', key, 0, now - window)
local count = redis.call('ZCARD', key)

if count < limit then
  redis.call('ZADD', key, now, member)
  redis.call('PEXPIRE', key, window)
  return {1, count + 1}
end

redis.call('PEXPIRE', key, window)
return {0, count}
`;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
