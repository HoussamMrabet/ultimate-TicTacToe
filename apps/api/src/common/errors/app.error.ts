import { HttpException, HttpStatus } from '@nestjs/common';
import { ERROR_MESSAGES, type ErrorCode } from '@utt/contracts';

/**
 * The only exception type the application throws deliberately.
 *
 * Carries a machine-readable `code` from the shared contract so clients can
 * branch on it, plus a message that is safe to display. Internal detail goes to
 * `context`, which is logged and never serialised to the client — that split is
 * what keeps stack traces, SQL, and hostnames out of responses (OWASP A10).
 */
export class AppError extends HttpException {
  readonly code: ErrorCode;
  readonly context: Record<string, unknown>;
  readonly retryAfterSeconds?: number;

  constructor(
    code: ErrorCode,
    options: {
      message?: string;
      status?: HttpStatus;
      context?: Record<string, unknown>;
      retryAfterSeconds?: number;
    } = {},
  ) {
    const message = options.message ?? ERROR_MESSAGES[code];
    super(message, options.status ?? STATUS_BY_CODE[code]);
    this.code = code;
    this.context = options.context ?? {};
    if (options.retryAfterSeconds !== undefined) {
      this.retryAfterSeconds = options.retryAfterSeconds;
    }
  }

  static unauthenticated(context?: Record<string, unknown>): AppError {
    return new AppError('UNAUTHENTICATED', { ...(context ? { context } : {}) });
  }

  static forbidden(context?: Record<string, unknown>): AppError {
    return new AppError('FORBIDDEN', { ...(context ? { context } : {}) });
  }

  static notFound(code: ErrorCode = 'NOT_FOUND', context?: Record<string, unknown>): AppError {
    return new AppError(code, { ...(context ? { context } : {}) });
  }
}

/**
 * HTTP status per error code.
 *
 * Centralised so a status cannot drift between two endpoints returning the same
 * logical error — clients retry on 5xx and not on 4xx, so this mapping is
 * behaviour, not cosmetics.
 */
const STATUS_BY_CODE: Record<ErrorCode, HttpStatus> = {
  UNAUTHENTICATED: HttpStatus.UNAUTHORIZED,
  FORBIDDEN: HttpStatus.FORBIDDEN,
  SESSION_EXPIRED: HttpStatus.UNAUTHORIZED,
  ACCOUNT_SUSPENDED: HttpStatus.FORBIDDEN,

  VALIDATION_FAILED: HttpStatus.BAD_REQUEST,
  NOT_FOUND: HttpStatus.NOT_FOUND,
  CONFLICT: HttpStatus.CONFLICT,

  GAME_NOT_FOUND: HttpStatus.NOT_FOUND,
  GAME_ALREADY_ENDED: HttpStatus.CONFLICT,
  ILLEGAL_MOVE: HttpStatus.UNPROCESSABLE_ENTITY,
  NOT_YOUR_TURN: HttpStatus.CONFLICT,
  NOT_A_PARTICIPANT: HttpStatus.FORBIDDEN,
  STALE_MOVE: HttpStatus.CONFLICT,
  DUPLICATE_MOVE: HttpStatus.CONFLICT,

  ALREADY_IN_QUEUE: HttpStatus.CONFLICT,
  NOT_IN_QUEUE: HttpStatus.CONFLICT,
  QUEUE_TIMEOUT: HttpStatus.REQUEST_TIMEOUT,

  RATE_LIMITED: HttpStatus.TOO_MANY_REQUESTS,
  BLOCKED_BY_USER: HttpStatus.FORBIDDEN,

  INTERNAL_ERROR: HttpStatus.INTERNAL_SERVER_ERROR,
  SERVICE_UNAVAILABLE: HttpStatus.SERVICE_UNAVAILABLE,
};
