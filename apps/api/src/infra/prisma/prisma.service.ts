import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { loadEnv } from '../../config/env.js';

/**
 * Prisma client lifecycle.
 *
 * Prisma is used for every database access, and its parameterised query builder
 * is what makes SQL injection structurally impossible here rather than a thing
 * developers have to remember (OWASP A05). Raw SQL is not used anywhere in this
 * codebase; if it ever is, it must go through `$queryRaw` tagged templates,
 * never `$queryRawUnsafe`.
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);

  constructor() {
    const env = loadEnv();
    super({
      datasources: { db: { url: env.DATABASE_URL } },
      // Query logging is a development aid only: query text can contain
      // usernames and message bodies, which do not belong in production logs.
      log: env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
    });
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
    this.logger.log('database connected');
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
