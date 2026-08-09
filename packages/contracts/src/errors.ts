import { z } from 'zod';

/**
 * The complete set of error codes the API may return.
 *
 * Closed enum on purpose: clients switch on these to decide whether to retry,
 * re-authenticate, or surface a message, and an open string would make that
 * logic silently incomplete. Adding a code is a deliberate, reviewable change.
 */
export const ErrorCodeSchema = z.enum([
  // Authentication and authorization
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'SESSION_EXPIRED',
  'ACCOUNT_SUSPENDED',

  // Validation
  'VALIDATION_FAILED',
  'NOT_FOUND',
  'CONFLICT',

  // Game
  'GAME_NOT_FOUND',
  'GAME_ALREADY_ENDED',
  'ILLEGAL_MOVE',
  'NOT_YOUR_TURN',
  'NOT_A_PARTICIPANT',
  'STALE_MOVE',
  'DUPLICATE_MOVE',

  // Matchmaking
  'ALREADY_IN_QUEUE',
  'NOT_IN_QUEUE',
  'QUEUE_TIMEOUT',

  // Abuse controls
  'RATE_LIMITED',
  'BLOCKED_BY_USER',

  // Server
  'INTERNAL_ERROR',
  'SERVICE_UNAVAILABLE',
]);
export type ErrorCode = z.infer<typeof ErrorCodeSchema>;

/**
 * The single error shape every endpoint and socket ack returns.
 *
 * `message` is safe to display: it never contains stack traces, SQL, internal
 * hostnames, or anything else that maps the server's insides (OWASP A10).
 * `requestId` correlates the user-visible failure with the full detail in the
 * server log, so support can diagnose without the payload ever leaking.
 */
export const ApiErrorSchema = z.object({
  code: ErrorCodeSchema,
  message: z.string(),
  requestId: z.string(),
  /** Field-level messages, present only for VALIDATION_FAILED. */
  fields: z.record(z.string(), z.array(z.string())).optional(),
  /** Seconds to wait, present only for RATE_LIMITED. */
  retryAfterSeconds: z.number().int().positive().optional(),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;

/**
 * Default user-facing text per code.
 *
 * Written per the interface-copy rules: say what happened and what to do next,
 * in the product's voice, without apologising or blaming. These are defaults —
 * a call site with more context should pass something more specific.
 */
export const ERROR_MESSAGES: Record<ErrorCode, string> = {
  UNAUTHENTICATED: 'Sign in to continue.',
  FORBIDDEN: 'You do not have access to this.',
  SESSION_EXPIRED: 'Your session expired. Sign in again.',
  ACCOUNT_SUSPENDED: 'This account is suspended. Contact support to appeal.',

  VALIDATION_FAILED: 'Check the highlighted fields and try again.',
  NOT_FOUND: 'That does not exist, or was removed.',
  CONFLICT: 'That name is taken. Pick another.',

  GAME_NOT_FOUND: 'That game does not exist.',
  GAME_ALREADY_ENDED: 'This game has finished.',
  ILLEGAL_MOVE: 'That move is not legal here.',
  NOT_YOUR_TURN: 'Wait for your opponent to move.',
  NOT_A_PARTICIPANT: 'You are watching this game, not playing it.',
  STALE_MOVE: 'The board moved on. Your view has been refreshed.',
  DUPLICATE_MOVE: 'That move was already played.',

  ALREADY_IN_QUEUE: 'You are already searching for a game.',
  NOT_IN_QUEUE: 'You are not in the queue.',
  QUEUE_TIMEOUT: 'No opponent found. Try a different time control.',

  RATE_LIMITED: 'Too many requests. Wait a moment and try again.',
  BLOCKED_BY_USER: 'You cannot contact this player.',

  INTERNAL_ERROR: 'Something broke on our end. Try again shortly.',
  SERVICE_UNAVAILABLE: 'The service is temporarily unavailable. Try again shortly.',
};
