import { z } from 'zod';

/**
 * Shared scalar schemas.
 *
 * Every one of these is an *allowlist*: it states the exact shape that is
 * acceptable and rejects everything else, rather than trying to enumerate what
 * is dangerous. That is the OWASP input-validation guidance, and it is the only
 * approach that stays correct as attacks evolve.
 */

/** Identifiers are CUIDv2 from Prisma — URL-safe, unguessable, no embedded time. */
export const IdSchema = z
  .string()
  .min(20)
  .max(40)
  .regex(/^[a-z0-9]+$/, 'invalid identifier');

/**
 * Usernames: 3-20 characters, letters/digits/underscore only.
 *
 * Deliberately excludes lookalike-heavy Unicode. A homoglyph username is an
 * impersonation vector in a social product — someone spelling "admin" with a
 * Cyrillic "а" reads as staff to every other player. ASCII-only removes the
 * entire class rather than trying to detect it.
 */
export const UsernameSchema = z
  .string()
  .trim()
  .min(3, 'Usernames need at least 3 characters')
  .max(20, 'Usernames can be at most 20 characters')
  .regex(/^[a-zA-Z0-9_]+$/, 'Use letters, numbers, and underscores only');

export const EmailSchema = z.email().max(254).toLowerCase();

/**
 * Passwords: 12 characters minimum, per ASVS 5.0 V2.1.1.
 *
 * No composition rules (no "must contain a symbol") — NIST 800-63B found those
 * push people toward predictable substitutions without adding real entropy.
 * Length plus a server-side breached-password check does the actual work; see
 * `PwnedPasswordService` in the API.
 */
export const PasswordSchema = z
  .string()
  .min(12, 'Passwords need at least 12 characters')
  .max(200, 'Passwords can be at most 200 characters');

/** ISO 3166-1 alpha-2, uppercase. */
export const CountrySchema = z
  .string()
  .length(2)
  .regex(/^[A-Z]{2}$/);

/**
 * Characters that render as nothing but change meaning: C0 controls (newline
 * and tab excepted), DEL and C1 controls, zero-width spaces and joiners, and
 * the bidirectional overrides behind "Trojan Source" style text spoofing.
 */
const INVISIBLE_CHARACTERS =
  /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]/g;

/**
 * Free text from users, for bios and chat.
 *
 * Strips the invisible characters above: they are the standard trick for
 * smuggling misleading text past moderation and for breaking log parsing.
 * Escaping happens at render time — React and React Native both escape by
 * default — so this layer's job is to reject what should never arrive at all.
 */
export function freeText(max: number) {
  return z
    .string()
    .max(max)
    .transform((value) => value.replace(INVISIBLE_CHARACTERS, '').trim());
}

export const BioSchema = freeText(280);
export const ChatMessageSchema = freeText(500).pipe(z.string().min(1, 'Message cannot be empty'));

/** Cursor pagination. Offset pagination is avoided: it drifts under writes. */
export const PaginationSchema = z.object({
  cursor: IdSchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export type Pagination = z.infer<typeof PaginationSchema>;

export function paginatedOf<T extends z.ZodType>(item: T) {
  return z.object({
    items: z.array(item),
    nextCursor: z.string().nullable(),
  });
}

/** A monotonic client sequence number, used for duplicate-frame rejection. */
export const SequenceSchema = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);

/**
 * An idempotency key minted by the client for each distinct intent.
 *
 * When a socket drops mid-move the client retries; without this the server
 * cannot tell a retry from a genuine second move.
 */
export const IdempotencyKeySchema = z.uuid();

export const TimestampSchema = z.iso.datetime();
