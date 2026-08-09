import { Controller, Get, HttpCode, HttpStatus, VERSION_NEUTRAL } from '@nestjs/common';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { RedisService } from '../../infra/redis/redis.service.js';

/**
 * Health endpoints.
 *
 * Two distinct checks, because orchestrators need to distinguish "restart this
 * container" from "stop sending it traffic":
 *
 *  - `/health` is **liveness**: the process is running. It touches nothing
 *    external. Making liveness depend on the database causes a cascading
 *    restart loop during a database blip — every replica fails its probe and is
 *    killed, so nothing is left to serve the moment the database recovers.
 *  - `/health/ready` is **readiness**: dependencies are reachable, so this
 *    instance can usefully serve requests.
 *
 * Neither leaks version numbers, hostnames, or connection strings. A health
 * endpoint is unauthenticated by necessity and is the first thing scanned.
 */
/**
 * Version-neutral, and outside the `/api` prefix.
 *
 * Probes are configured once in an orchestrator and must not break when the API
 * version changes — a Kubernetes liveness probe pointing at `/api/v1/health`
 * would start failing the day `v2` ships, killing every healthy pod. The URL is
 * infrastructure, not part of the versioned contract.
 */
@Controller({ path: 'health', version: VERSION_NEUTRAL })
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  @Get()
  @HttpCode(HttpStatus.OK)
  live(): { status: 'ok' } {
    return { status: 'ok' };
  }

  @Get('ready')
  async ready(): Promise<{ status: 'ok' | 'degraded'; checks: Record<string, boolean> }> {
    const [database, cache] = await Promise.all([this.checkDatabase(), this.checkRedis()]);
    const healthy = database && cache;
    return {
      status: healthy ? 'ok' : 'degraded',
      checks: { database, cache },
    };
  }

  private async checkDatabase(): Promise<boolean> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return true;
    } catch {
      return false;
    }
  }

  private async checkRedis(): Promise<boolean> {
    try {
      return (await this.redis.client.ping()) === 'PONG';
    } catch {
      return false;
    }
  }
}
