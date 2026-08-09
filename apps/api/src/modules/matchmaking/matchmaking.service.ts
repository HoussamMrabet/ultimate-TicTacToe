import { Injectable, Logger } from '@nestjs/common';
import type { GameSpeed, TimeControl } from '@utt/contracts';
import { speedOf } from '@utt/contracts';
import { AppError } from '../../common/errors/app.error.js';
import { RedisService } from '../../infra/redis/redis.service.js';

/**
 * Matchmaking.
 *
 * A Redis sorted set per (mode, speed) pool, scored by hidden MMR. Pairing is
 * "find the nearest rating within a window that widens over time" — the
 * standard approach, and the right one here because it degrades gracefully:
 * at peak hours players match instantly at a tight rating, and at 4am they
 * still match, just against a wider band.
 *
 * Why a sorted set rather than a table: the query is "give me everyone within
 * ±N of this score", which `ZRANGEBYSCORE` answers in O(log n + m) without a
 * scan, and the queue is ephemeral by nature — it should not survive a restart,
 * because the players holding those queue entries will not either.
 *
 * Matching against the *hidden* MMR rather than the public rating is what makes
 * sandbagging pointless: deliberately losing rated games to farm weaker
 * opponents lowers the visible number but barely moves the number that actually
 * selects opponents.
 */
@Injectable()
export class MatchmakingService {
  private readonly logger = new Logger(MatchmakingService.name);

  /** Rating band at t=0, and how fast it widens. */
  private static readonly INITIAL_WINDOW = 60;
  private static readonly WIDEN_PER_SECOND = 25;
  private static readonly MAX_WINDOW = 900;
  /** Give up and tell the player, rather than leaving them staring at a spinner. */
  private static readonly QUEUE_TIMEOUT_MS = 120_000;

  constructor(private readonly redis: RedisService) {}

  /**
   * Adds a player to the queue and immediately attempts a pairing.
   *
   * Returning the opponent synchronously when one exists is what makes a match
   * feel instant at peak hours; the background sweep only handles the case
   * where nobody was waiting at the moment of joining.
   */
  async join(
    userId: string,
    mode: 'QUICK_MATCH' | 'RANKED',
    timeControl: TimeControl,
    mmr: number,
  ): Promise<{ matched: false } | { matched: true; opponentId: string }> {
    const speed = speedOf(timeControl);
    const pool = this.poolKey(mode, speed, timeControl);

    // One queue entry per player, globally. Without this check a client that
    // spams "join" occupies several slots and skews every other player's pool.
    const existing = await this.redis.client.get(this.membershipKey(userId));
    if (existing !== null) {
      throw new AppError('ALREADY_IN_QUEUE', { context: { userId, pool: existing } });
    }

    const opponent = await this.findOpponent(pool, userId, mmr, 0);
    if (opponent !== null) {
      await this.removeFromPool(pool, opponent);
      return { matched: true, opponentId: opponent };
    }

    const now = Date.now();
    await this.redis.client
      .multi()
      .zadd(pool, mmr, userId)
      .hset(this.metaKey(pool, userId), { joinedAt: now, mmr })
      .expire(this.metaKey(pool, userId), 300)
      .set(this.membershipKey(userId), pool, 'EX', 300)
      .exec();

    return { matched: false };
  }

  /** Removes a player from whichever pool they are in. Safe to call twice. */
  async leave(userId: string): Promise<void> {
    const pool = await this.redis.client.get(this.membershipKey(userId));
    if (pool === null) return;
    await this.removeFromPool(pool, userId);
  }

  /** Queue position and a wait estimate, for the searching screen. */
  async status(userId: string): Promise<{
    inQueue: boolean;
    waitedMs: number;
    estimatedWaitMs: number | null;
    ratingWindow: number;
  }> {
    const pool = await this.redis.client.get(this.membershipKey(userId));
    if (pool === null) {
      return { inQueue: false, waitedMs: 0, estimatedWaitMs: null, ratingWindow: 0 };
    }

    const meta = await this.redis.client.hgetall(this.metaKey(pool, userId));
    const joinedAt = Number(meta['joinedAt'] ?? Date.now());
    const waitedMs = Math.max(0, Date.now() - joinedAt);
    const poolSize = await this.redis.client.zcard(pool);

    return {
      inQueue: true,
      waitedMs,
      // A crude but honest estimate: with N others waiting in this pool, a
      // match is likely within roughly one widening step. Better to show a
      // rough number than a spinner with no information.
      estimatedWaitMs: poolSize > 1 ? 3000 : Math.max(5000, 20000 - waitedMs),
      ratingWindow: this.windowFor(waitedMs),
    };
  }

  /**
   * Sweeps every pool, pairing whoever can now be paired.
   *
   * Run on an interval by the scheduler. This is what eventually matches the
   * lone player who joined an empty queue, and what widens bands over time.
   */
  async sweep(): Promise<{ pairs: [string, string][]; timedOut: string[] }> {
    const pools = await this.redis.client.keys('mm:pool:*');
    const pairs: [string, string][] = [];
    const timedOut: string[] = [];

    for (const pool of pools) {
      // Lock per pool so two API instances cannot pair the same player twice.
      await this.redis.withLock(
        `mm:${pool}`,
        async () => {
          const waiting = await this.redis.client.zrange(pool, 0, -1, 'WITHSCORES');

          // Entries come back as [member, score, member, score, ...].
          const entries: { userId: string; mmr: number; waitedMs: number }[] = [];
          for (let i = 0; i < waiting.length; i += 2) {
            const userId = waiting[i];
            const score = waiting[i + 1];
            if (userId === undefined || score === undefined) continue;
            const meta = await this.redis.client.hgetall(this.metaKey(pool, userId));
            const joinedAt = Number(meta['joinedAt'] ?? Date.now());
            entries.push({ userId, mmr: Number(score), waitedMs: Date.now() - joinedAt });
          }

          const paired = new Set<string>();
          // Sorted by MMR already, so adjacent entries are the closest pairs.
          for (let i = 0; i < entries.length; i++) {
            const a = entries[i];
            if (a === undefined || paired.has(a.userId)) continue;

            if (a.waitedMs > MatchmakingService.QUEUE_TIMEOUT_MS) {
              timedOut.push(a.userId);
              paired.add(a.userId);
              await this.removeFromPool(pool, a.userId);
              continue;
            }

            for (let j = i + 1; j < entries.length; j++) {
              const b = entries[j];
              if (b === undefined || paired.has(b.userId)) continue;

              // Either player having waited long enough opens the window: the
              // one who has been waiting should not be held back by a newcomer.
              const window = Math.max(this.windowFor(a.waitedMs), this.windowFor(b.waitedMs));
              if (Math.abs(a.mmr - b.mmr) <= window) {
                paired.add(a.userId);
                paired.add(b.userId);
                pairs.push([a.userId, b.userId]);
                await this.removeFromPool(pool, a.userId);
                await this.removeFromPool(pool, b.userId);
                break;
              }
            }
          }
        },
        { ttlMs: 3000, waitMs: 500 },
      );
    }

    if (pairs.length > 0 || timedOut.length > 0) {
      this.logger.log(
        `matchmaking sweep: ${String(pairs.length)} pairs, ${String(timedOut.length)} timeouts`,
      );
    }
    return { pairs, timedOut };
  }

  /**
   * Finds the closest opponent within the current window.
   *
   * Deliberately picks the *nearest* rating rather than the longest-waiting
   * player: a close match is the thing players actually value, and the sweep
   * already guarantees nobody waits indefinitely.
   */
  private async findOpponent(
    pool: string,
    userId: string,
    mmr: number,
    waitedMs: number,
  ): Promise<string | null> {
    const window = this.windowFor(waitedMs);
    const candidates = await this.redis.client.zrangebyscore(
      pool,
      mmr - window,
      mmr + window,
      'WITHSCORES',
    );

    let best: string | null = null;
    let bestDistance = Number.POSITIVE_INFINITY;

    for (let i = 0; i < candidates.length; i += 2) {
      const candidate = candidates[i];
      const score = candidates[i + 1];
      if (candidate === undefined || score === undefined || candidate === userId) continue;
      const distance = Math.abs(Number(score) - mmr);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = candidate;
      }
    }

    return best;
  }

  private windowFor(waitedMs: number): number {
    const widened =
      MatchmakingService.INITIAL_WINDOW + (waitedMs / 1000) * MatchmakingService.WIDEN_PER_SECOND;
    return Math.min(MatchmakingService.MAX_WINDOW, Math.round(widened));
  }

  private async removeFromPool(pool: string, userId: string): Promise<void> {
    await this.redis.client
      .multi()
      .zrem(pool, userId)
      .del(this.metaKey(pool, userId))
      .del(this.membershipKey(userId))
      .exec();
  }

  /**
   * Pool key.
   *
   * Includes the exact time control, not just the speed bucket: someone who
   * queued for 3+2 should not be handed a 5+0 game. Region will be appended
   * here when it lands, which is why the key is built rather than concatenated
   * at call sites.
   */
  private poolKey(mode: string, speed: GameSpeed, control: TimeControl): string {
    const signature =
      control.kind === 'REAL_TIME'
        ? `${String(control.initialSeconds)}+${String(control.incrementSeconds)}`
        : control.kind === 'CORRESPONDENCE'
          ? `d${String(control.daysPerMove)}`
          : 'unlimited';
    return `mm:pool:${mode}:${speed}:${signature}`;
  }

  private metaKey(pool: string, userId: string): string {
    return `${pool}:meta:${userId}`;
  }

  /** Reverse index so `leave` and the duplicate check are O(1). */
  private membershipKey(userId: string): string {
    return `mm:member:${userId}`;
  }
}
