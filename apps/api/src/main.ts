import 'reflect-metadata';
import { Logger, VersioningType } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { AppModule } from './app.module.js';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter.js';
import { corsOrigins, loadEnv } from './config/env.js';

/**
 * API bootstrap.
 *
 * Ordering matters here and is deliberate: configuration is validated before
 * anything else so a misconfigured process exits rather than serving traffic;
 * security headers are applied before routes so no handler can respond without
 * them; and the catch-all exception filter is registered last so it wraps
 * everything above it.
 */
async function bootstrap(): Promise<void> {
  // Throws and exits on invalid configuration. Nothing below runs otherwise.
  const env = loadEnv();
  const logger = new Logger('bootstrap');

  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    // Nest's own logger is replaced by structured logging in production; keep
    // the pretty logger in development where a human is reading it.
    logger:
      env.NODE_ENV === 'production' ? ['error', 'warn', 'log'] : ['error', 'warn', 'log', 'debug'],
    bufferLogs: true,
  });

  /**
   * Security headers.
   *
   * The API serves JSON only, never HTML, so the CSP is maximally restrictive:
   * nothing may be loaded, framed, or executed. If a response is ever rendered
   * in a browser — a misconfigured proxy, a developer pasting a URL — there is
   * nothing for it to execute.
   */
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'none'"],
          frameAncestors: ["'none'"],
          baseUri: ["'none'"],
          formAction: ["'none'"],
        },
      },
      // Referrer would otherwise carry authenticated URLs to third parties.
      referrerPolicy: { policy: 'no-referrer' },
      crossOriginResourcePolicy: { policy: 'same-site' },
      hsts:
        env.NODE_ENV === 'production'
          ? { maxAge: 31_536_000, includeSubDomains: true, preload: true }
          : false,
    }),
  );

  /**
   * CORS.
   *
   * An explicit allowlist with credentials enabled. A wildcard origin is
   * rejected at config validation in production, because `*` plus credentials
   * is either a browser error or — with a reflected origin — a total bypass of
   * the same-origin policy protecting the session cookie.
   */
  const origins = corsOrigins(env);
  app.enableCors({
    origin: (origin, callback) => {
      // Same-origin and server-to-server requests send no Origin header.
      if (origin === undefined || origins.includes(origin)) {
        callback(null, true);
        return;
      }
      callback(new Error('origin not allowed'), false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id'],
    maxAge: 600,
  });

  /**
   * Body size cap.
   *
   * Every legitimate request to this API is small — the largest is a bio at 280
   * characters. A megabyte-scale default is free memory pressure for an
   * attacker to exploit.
   */
  app.useBodyParser('json', { limit: '64kb' });

  /** Correlation id, attached before anything can fail. */
  app.use((request: Request, response: Response, next: NextFunction) => {
    const incoming = request.headers['x-request-id'];
    const id = typeof incoming === 'string' && UUID.test(incoming) ? incoming : randomUUID();
    request.headers['x-request-id'] = id;
    response.setHeader('X-Request-Id', id);
    next();
  });

  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
  app.setGlobalPrefix('api', { exclude: ['health', 'health/ready'] });
  app.useGlobalFilters(new AllExceptionsFilter());

  // Give in-flight games a chance to finish writing before the process dies.
  app.enableShutdownHooks();

  await app.listen(env.PORT, '0.0.0.0');
  logger.log(`API listening on port ${String(env.PORT)} (${env.NODE_ENV})`);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

void bootstrap().catch((error: unknown) => {
  // Nothing is running yet, so console is the only sink guaranteed to exist.
  console.error('failed to start API:', error);
  process.exit(1);
});
