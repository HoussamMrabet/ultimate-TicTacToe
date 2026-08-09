import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { ApiError, ErrorCode } from '@utt/contracts';
import { ERROR_MESSAGES } from '@utt/contracts';
import type { Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { AppError } from '../errors/app.error.js';

/**
 * The single exit point for every error leaving the API.
 *
 * Three jobs, in order of importance:
 *
 *  1. **Never leak internals.** An unrecognised exception becomes a generic
 *     `INTERNAL_ERROR` with a fixed message. Stack traces, driver errors, and
 *     Prisma's helpfully detailed messages are logged, never returned. This is
 *     OWASP A10, and it is why the default branch is deliberately dumb.
 *  2. **Stay correlatable.** Every response carries a `requestId` that also
 *     appears in the log line holding the full detail, so support can find the
 *     cause from what the user saw without the user ever seeing the cause.
 *  3. **Stay uniform.** One response shape, defined in `@utt/contracts`, means
 *     clients have exactly one error path to handle.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const response = http.getResponse<Response>();
    const request = http.getRequest<Request>();

    const requestId = readRequestId(request);
    const { status, body, logContext } = this.translate(exception, requestId);

    if (status >= HttpStatus.INTERNAL_SERVER_ERROR) {
      this.logger.error(
        { requestId, path: request.url, method: request.method, ...logContext },
        exception instanceof Error ? exception.stack : String(exception),
      );
    } else {
      // 4xx is expected traffic; log at a level that will not drown real alerts,
      // but still log it — auth failures and rate limits are security signal.
      this.logger.warn({
        requestId,
        path: request.url,
        method: request.method,
        code: body.code,
        ...logContext,
      });
    }

    if (body.retryAfterSeconds !== undefined) {
      response.setHeader('Retry-After', String(body.retryAfterSeconds));
    }
    response.status(status).json(body);
  }

  private translate(
    exception: unknown,
    requestId: string,
  ): { status: number; body: ApiError; logContext: Record<string, unknown> } {
    if (exception instanceof AppError) {
      const body: ApiError = {
        code: exception.code,
        message: exception.message,
        requestId,
      };
      if (exception.retryAfterSeconds !== undefined) {
        body.retryAfterSeconds = exception.retryAfterSeconds;
      }
      // Field errors are the one piece of context that is safe to return: the
      // validation pipe builds them from messages written for display.
      const fields = exception.context['fields'];
      if (exception.code === 'VALIDATION_FAILED' && isFieldMap(fields)) {
        body.fields = fields;
      }
      return { status: exception.getStatus(), body, logContext: exception.context };
    }

    if (exception instanceof HttpException) {
      // Framework-raised (404 on an unknown route, 413 on a large body, and so
      // on). Map to the nearest contract code; do not forward the framework's
      // own message shape, which varies by Nest version.
      const status = exception.getStatus();
      const code = FRAMEWORK_STATUS_TO_CODE[status] ?? 'INTERNAL_ERROR';
      return {
        status,
        body: { code, message: ERROR_MESSAGES[code], requestId },
        logContext: { framework: exception.name },
      };
    }

    // Anything else is a bug. The client learns nothing beyond "it broke".
    return {
      status: HttpStatus.INTERNAL_SERVER_ERROR,
      body: {
        code: 'INTERNAL_ERROR',
        message: ERROR_MESSAGES.INTERNAL_ERROR,
        requestId,
      },
      logContext: { unexpected: true },
    };
  }
}

const FRAMEWORK_STATUS_TO_CODE: Record<number, ErrorCode> = {
  [HttpStatus.BAD_REQUEST]: 'VALIDATION_FAILED',
  [HttpStatus.UNAUTHORIZED]: 'UNAUTHENTICATED',
  [HttpStatus.FORBIDDEN]: 'FORBIDDEN',
  [HttpStatus.NOT_FOUND]: 'NOT_FOUND',
  [HttpStatus.CONFLICT]: 'CONFLICT',
  [HttpStatus.PAYLOAD_TOO_LARGE]: 'VALIDATION_FAILED',
  [HttpStatus.TOO_MANY_REQUESTS]: 'RATE_LIMITED',
  [HttpStatus.SERVICE_UNAVAILABLE]: 'SERVICE_UNAVAILABLE',
};

/**
 * Reads the correlation id set by the request middleware.
 *
 * A client-supplied `x-request-id` is accepted only if it looks like a UUID —
 * an unvalidated header would end up in logs, where a crafted value can forge
 * log lines or break downstream parsers (log injection).
 */
function readRequestId(request: Request): string {
  const header = request.headers['x-request-id'];
  const candidate = Array.isArray(header) ? header[0] : header;
  if (typeof candidate === 'string' && UUID_PATTERN.test(candidate)) return candidate;
  return randomUUID();
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isFieldMap(value: unknown): value is Record<string, string[]> {
  if (typeof value !== 'object' || value === null) return false;
  return Object.values(value).every(
    (entry) => Array.isArray(entry) && entry.every((item) => typeof item === 'string'),
  );
}
