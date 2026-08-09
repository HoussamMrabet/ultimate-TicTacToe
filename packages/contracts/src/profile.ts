import { z } from 'zod';
import { GameSpeedSchema } from './game.js';
import {
  BioSchema,
  CountrySchema,
  IdSchema,
  TimestampSchema,
  UsernameSchema,
} from './primitives.js';

/**
 * A Glicko-2 rating for one speed bucket.
 *
 * Glicko-2 over plain ELO because it models *confidence*: a returning player
 * whose deviation has grown moves further per game, and matchmaking can widen
 * its search for someone it is unsure about. Plain ELO has no such notion, so a
 * strong new account grinds through many mismatched games before settling.
 */
export const RatingSchema = z.object({
  speed: GameSpeedSchema,
  /** Displayed rating. */
  rating: z.number().int(),
  /** Rating deviation. Above 110 the rating is shown as provisional. */
  deviation: z.number(),
  /** Expected fluctuation; rises for erratic results. */
  volatility: z.number(),
  gamesPlayed: z.number().int().min(0),
  provisional: z.boolean(),
  peak: z.number().int(),
});
export type Rating = z.infer<typeof RatingSchema>;

export const UserStatsSchema = z.object({
  gamesPlayed: z.number().int().min(0),
  wins: z.number().int().min(0),
  losses: z.number().int().min(0),
  draws: z.number().int().min(0),
  winRate: z.number().min(0).max(1),
  currentStreak: z.number().int(),
  longestStreak: z.number().int().min(0),
  /** Average moves per completed game, to one decimal. */
  averageGameLength: z.number().min(0),
  /**
   * The opening the player reaches for most, as a first-move square in the
   * engine's notation (`e5` is the centre of the centre board).
   */
  favoriteOpening: z.string().nullable(),
  totalPlayTimeSeconds: z.number().int().min(0),
});
export type UserStats = z.infer<typeof UserStatsSchema>;

export const AchievementTierSchema = z.enum(['BRONZE', 'SILVER', 'GOLD', 'PLATINUM']);

export const AchievementSchema = z.object({
  id: IdSchema,
  key: z.string(),
  name: z.string(),
  description: z.string(),
  tier: AchievementTierSchema,
  iconKey: z.string(),
  /** Hidden achievements stay unnamed until earned. */
  secret: z.boolean(),
  unlockedAt: TimestampSchema.nullable(),
  /** Progress toward the goal, for the ones that accumulate. */
  progress: z.object({ current: z.number().int(), target: z.number().int() }).nullable(),
});
export type Achievement = z.infer<typeof AchievementSchema>;

export const PublicProfileSchema = z.object({
  id: IdSchema,
  username: UsernameSchema,
  displayName: z.string().nullable(),
  bio: z.string().nullable(),
  avatarUrl: z.url().nullable(),
  countryCode: CountrySchema.nullable(),
  ratings: z.array(RatingSchema),
  stats: UserStatsSchema,
  achievements: z.array(AchievementSchema),
  createdAt: TimestampSchema,
  lastSeenAt: TimestampSchema.nullable(),
  isOnline: z.boolean(),
  /** Relationship of the *viewer* to this profile. Null when signed out. */
  viewerRelation: z
    .enum(['SELF', 'FRIEND', 'REQUEST_SENT', 'REQUEST_RECEIVED', 'BLOCKED', 'NONE'])
    .nullable(),
});
export type PublicProfile = z.infer<typeof PublicProfileSchema>;

export const UpdateProfileSchema = z.object({
  displayName: z.string().trim().max(40).nullable().optional(),
  bio: BioSchema.nullable().optional(),
  countryCode: CountrySchema.nullable().optional(),
});
export type UpdateProfileDto = z.infer<typeof UpdateProfileSchema>;

export const LeaderboardPeriodSchema = z.enum(['DAILY', 'WEEKLY', 'MONTHLY', 'ALL_TIME']);
export const LeaderboardScopeSchema = z.enum(['GLOBAL', 'COUNTRY', 'FRIENDS']);

export const LeaderboardQuerySchema = z.object({
  period: LeaderboardPeriodSchema.default('WEEKLY'),
  scope: LeaderboardScopeSchema.default('GLOBAL'),
  speed: GameSpeedSchema.default('BLITZ'),
  countryCode: CountrySchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export type LeaderboardQuery = z.infer<typeof LeaderboardQuerySchema>;

export const LeaderboardEntrySchema = z.object({
  rank: z.number().int().min(1),
  userId: IdSchema,
  username: UsernameSchema,
  avatarUrl: z.url().nullable(),
  countryCode: CountrySchema.nullable(),
  rating: z.number().int(),
  gamesPlayed: z.number().int().min(0),
  /** Rank movement since the previous period; null when newly ranked. */
  change: z.number().int().nullable(),
});
export type LeaderboardEntry = z.infer<typeof LeaderboardEntrySchema>;
