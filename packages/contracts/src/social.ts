import { z } from 'zod';
import { ChatMessageSchema, IdSchema, TimestampSchema, UsernameSchema } from './primitives.js';

export const FriendStatusSchema = z.enum(['PENDING', 'ACCEPTED', 'BLOCKED']);

export const FriendSchema = z.object({
  userId: IdSchema,
  username: UsernameSchema,
  avatarUrl: z.url().nullable(),
  status: z.enum(['ONLINE', 'IN_GAME', 'AWAY', 'OFFLINE']),
  /** Populated when the friend is mid-game, so the UI can offer "Watch". */
  currentGameId: IdSchema.nullable(),
  rating: z.number().int().nullable(),
  friendsSince: TimestampSchema,
});
export type Friend = z.infer<typeof FriendSchema>;

export const FriendRequestSchema = z.object({ username: UsernameSchema });

export const RespondToFriendRequestSchema = z.object({
  requestId: IdSchema,
  action: z.enum(['ACCEPT', 'DECLINE']),
});

export const DirectMessageSchema = z.object({
  id: IdSchema,
  conversationId: IdSchema,
  senderId: IdSchema,
  body: z.string(),
  sentAt: TimestampSchema,
  readAt: TimestampSchema.nullable(),
});

export const SendDirectMessageSchema = z.object({
  recipientId: IdSchema,
  body: ChatMessageSchema,
});

/**
 * Report categories.
 *
 * A closed list rather than free text as the primary signal: it makes reports
 * routable and countable, which is what turns moderation from reactive reading
 * into a queue with priorities. Free-text detail is optional and secondary.
 */
export const ReportReasonSchema = z.enum([
  'CHEATING',
  'STALLING',
  'ABUSIVE_CHAT',
  'OFFENSIVE_USERNAME',
  'SANDBAGGING',
  'WIN_TRADING',
  'OTHER',
]);
export type ReportReason = z.infer<typeof ReportReasonSchema>;

export const CreateReportSchema = z.object({
  reportedUserId: IdSchema,
  reason: ReportReasonSchema,
  /** Attaching the game lets a moderator replay the evidence directly. */
  gameId: IdSchema.optional(),
  detail: z.string().trim().max(1000).optional(),
});
export type CreateReportDto = z.infer<typeof CreateReportSchema>;

export const BlockUserSchema = z.object({ userId: IdSchema });

/* ── Moderation (admin) ──────────────────────────────────────────────────── */

export const ModerationActionSchema = z.enum([
  'WARN',
  'MUTE',
  'SUSPEND',
  'BAN',
  'UNBAN',
  'VOID_GAME',
  'RESET_RATING',
]);

export const ApplyModerationSchema = z.object({
  userId: IdSchema,
  action: ModerationActionSchema,
  /**
   * Required, and stored on the audit record. A moderation action without a
   * stated reason cannot be reviewed later or defended in an appeal, so the
   * schema refuses to let one exist.
   */
  reason: z.string().trim().min(10).max(500),
  durationHours: z.number().int().min(1).max(8760).optional(),
  relatedReportId: IdSchema.optional(),
});
export type ApplyModerationDto = z.infer<typeof ApplyModerationSchema>;
