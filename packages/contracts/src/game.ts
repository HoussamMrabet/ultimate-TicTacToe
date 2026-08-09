import { z } from 'zod';
import { IdSchema, TimestampSchema, UsernameSchema } from './primitives.js';

/** A board/cell pair. Bounds are enforced here, at the trust boundary. */
export const MoveSchema = z.object({
  board: z.number().int().min(0).max(8),
  cell: z.number().int().min(0).max(8),
});
export type MoveDto = z.infer<typeof MoveSchema>;

export const PlayerSchema = z.enum(['X', 'O']);
export type PlayerDto = z.infer<typeof PlayerSchema>;

export const BoardStatusSchema = z.enum(['OPEN', 'WON_X', 'WON_O', 'DRAWN']);
export const GameStatusSchema = z.enum(['IN_PROGRESS', 'X_WON', 'O_WON', 'DRAW']);

/**
 * Why a game ended.
 *
 * Separate from `GameStatus` because the engine only knows over-the-board
 * outcomes; resignation, flag-fall, and abandonment are server concerns. Rating
 * and achievement rules differ per reason, so it has to be persisted.
 */
export const GameEndReasonSchema = z.enum([
  'LINE',
  'BOARD_FULL',
  'RESIGNATION',
  'TIMEOUT',
  'ABANDONMENT',
  'AGREEMENT',
  'ADMIN_VOID',
]);
export type GameEndReason = z.infer<typeof GameEndReasonSchema>;

/**
 * Time control.
 *
 * A discriminated union rather than nullable seconds, so "correspondence" and
 * "unlimited" cannot be accidentally treated as a zero-second clock. Adding a
 * future variant (e.g. Fischer vs Bronstein delay) means adding a member, and
 * every `switch` over it fails to compile until it is handled.
 */
export const TimeControlSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('REAL_TIME'),
    initialSeconds: z.number().int().min(10).max(10800),
    incrementSeconds: z.number().int().min(0).max(180),
  }),
  z.object({
    kind: z.literal('CORRESPONDENCE'),
    daysPerMove: z.number().int().min(1).max(14),
  }),
  z.object({ kind: z.literal('UNLIMITED') }),
]);
export type TimeControl = z.infer<typeof TimeControlSchema>;

/** Speed bucket, derived from the time control. Ratings are kept per bucket. */
export const GameSpeedSchema = z.enum(['BULLET', 'BLITZ', 'RAPID', 'CLASSICAL', 'CORRESPONDENCE']);
export type GameSpeed = z.infer<typeof GameSpeedSchema>;

/**
 * Classifies a time control into its rating bucket.
 *
 * Uses the standard "estimated duration" convention — initial time plus 40
 * moves of increment — so that 3+2 lands in blitz rather than bullet, matching
 * how the games actually play out.
 */
export function speedOf(control: TimeControl): GameSpeed {
  switch (control.kind) {
    case 'UNLIMITED':
      return 'CLASSICAL';
    case 'CORRESPONDENCE':
      return 'CORRESPONDENCE';
    case 'REAL_TIME': {
      const estimated = control.initialSeconds + 40 * control.incrementSeconds;
      if (estimated < 179) return 'BULLET';
      if (estimated < 479) return 'BLITZ';
      if (estimated < 1499) return 'RAPID';
      return 'CLASSICAL';
    }
  }
}

export const GameModeSchema = z.enum([
  'QUICK_MATCH',
  'RANKED',
  'PRIVATE',
  'AI',
  'LOCAL',
  'TOURNAMENT',
]);
export type GameMode = z.infer<typeof GameModeSchema>;

export const AiDifficultySchema = z.enum(['BEGINNER', 'CASUAL', 'SKILLED', 'EXPERT', 'MASTER']);
export type AiDifficulty = z.infer<typeof AiDifficultySchema>;

/** A player as they appear inside a game. */
export const GameParticipantSchema = z.object({
  userId: IdSchema.nullable(),
  username: UsernameSchema,
  avatarUrl: z.url().nullable(),
  countryCode: z.string().length(2).nullable(),
  rating: z.number().int().nullable(),
  /** Set when this seat is a bot rather than a person. Always disclosed. */
  aiDifficulty: AiDifficultySchema.nullable(),
  isGuest: z.boolean(),
});
export type GameParticipant = z.infer<typeof GameParticipantSchema>;

/**
 * Remaining clock time for both sides.
 *
 * The server is authoritative: it sends absolute remaining milliseconds plus
 * the timestamp it measured them at, and clients interpolate locally between
 * updates. Clients never accumulate their own elapsed time into an authoritative
 * value — that would let a modified client simply stop its own clock.
 */
export const ClockSchema = z.object({
  xMs: z.number().int().min(0),
  oMs: z.number().int().min(0),
  /** Server epoch milliseconds when these values were true. */
  measuredAt: z.number().int(),
  /** Which side's clock is currently running, or null before move one / at end. */
  running: PlayerSchema.nullable(),
});
export type Clock = z.infer<typeof ClockSchema>;

/** One move as stored and replayed. */
export const RecordedMoveSchema = z.object({
  ply: z.number().int().min(1),
  player: PlayerSchema,
  board: z.number().int().min(0).max(8),
  cell: z.number().int().min(0).max(8),
  /** Milliseconds the mover spent on this move. Drives time-usage analysis. */
  elapsedMs: z.number().int().min(0),
  /** Legal options the mover had. `1` means the move was forced. */
  options: z.number().int().min(1).max(81),
});
export type RecordedMove = z.infer<typeof RecordedMoveSchema>;

/**
 * A complete game snapshot.
 *
 * Carries the move list rather than a board array: the client reconstructs the
 * position with `@utt/engine`, which means the wire format cannot disagree with
 * the rules, and a snapshot is ~2 bytes per move instead of a full board.
 * `positionHash` lets the client confirm its reconstruction matches the server's.
 */
export const GameSnapshotSchema = z.object({
  id: IdSchema,
  mode: GameModeSchema,
  speed: GameSpeedSchema,
  timeControl: TimeControlSchema,
  rated: z.boolean(),
  players: z.object({ X: GameParticipantSchema, O: GameParticipantSchema }),
  moves: z.array(RecordedMoveSchema),
  status: GameStatusSchema,
  endReason: GameEndReasonSchema.nullable(),
  winner: PlayerSchema.nullable(),
  clock: ClockSchema.nullable(),
  /** Server's hash of the canonical position, for desync detection. */
  positionHash: z.string().regex(/^[0-9a-f]{8}$/),
  drawOfferedBy: PlayerSchema.nullable(),
  startedAt: TimestampSchema,
  endedAt: TimestampSchema.nullable(),
});
export type GameSnapshot = z.infer<typeof GameSnapshotSchema>;

/** Rating movement applied when a rated game finishes. */
export const RatingChangeSchema = z.object({
  before: z.number().int(),
  after: z.number().int(),
  delta: z.number().int(),
  /** Glicko-2 deviation after the game. Lower means more confident. */
  deviation: z.number(),
  /** True while the rating is still provisional (high deviation). */
  provisional: z.boolean(),
});
export type RatingChange = z.infer<typeof RatingChangeSchema>;

export const GameResultSchema = z.object({
  gameId: IdSchema,
  status: GameStatusSchema,
  winner: PlayerSchema.nullable(),
  reason: GameEndReasonSchema,
  ratingChanges: z.record(PlayerSchema, RatingChangeSchema).nullable(),
  unlockedAchievements: z.array(IdSchema),
});
export type GameResult = z.infer<typeof GameResultSchema>;

/* ── REST request bodies ─────────────────────────────────────────────────── */

export const CreatePrivateGameSchema = z.object({
  timeControl: TimeControlSchema,
  rated: z.boolean().default(false),
  /** Which colour the creator takes; `RANDOM` is resolved server-side. */
  color: z.enum(['X', 'O', 'RANDOM']).default('RANDOM'),
});
export type CreatePrivateGameDto = z.infer<typeof CreatePrivateGameSchema>;

/**
 * Join codes are 6 characters from an unambiguous alphabet.
 *
 * Excludes 0/O and 1/I/L so a code read aloud or copied from a screenshot
 * cannot resolve to two different rooms. Case-insensitive on input.
 */
export const JoinCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .length(6)
  .regex(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/, 'That join code is not valid');

export const JoinPrivateGameSchema = z.object({ code: JoinCodeSchema });

export const CreateAiGameSchema = z.object({
  difficulty: AiDifficultySchema,
  timeControl: TimeControlSchema.default({ kind: 'UNLIMITED' }),
  color: z.enum(['X', 'O', 'RANDOM']).default('RANDOM'),
});
export type CreateAiGameDto = z.infer<typeof CreateAiGameSchema>;
