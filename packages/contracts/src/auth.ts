import { z } from 'zod';
import {
  EmailSchema,
  IdSchema,
  PasswordSchema,
  TimestampSchema,
  UsernameSchema,
} from './primitives.js';

export const SignUpSchema = z.object({
  email: EmailSchema,
  password: PasswordSchema,
  username: UsernameSchema,
});
export type SignUpDto = z.infer<typeof SignUpSchema>;

export const SignInSchema = z.object({
  email: EmailSchema,
  password: z.string().min(1).max(200),
});
export type SignInDto = z.infer<typeof SignInSchema>;

/**
 * Guest sign-up.
 *
 * Takes no credentials by design: a guest is a real, rate-limited server-side
 * session, not a client-generated identity. Letting the client propose its own
 * guest id would make every guest impersonatable.
 */
export const GuestSignUpSchema = z.object({
  displayName: UsernameSchema.optional(),
});

export const OAuthProviderSchema = z.enum(['google', 'github']);

export const RoleSchema = z.enum(['USER', 'MODERATOR', 'ADMIN']);
export type Role = z.infer<typeof RoleSchema>;

/**
 * The signed-in user as the client sees it.
 *
 * Contains no tokens: sessions live in httpOnly cookies that JavaScript cannot
 * read, which is what keeps an XSS bug from becoming account takeover. The
 * client learns *who* it is, never *how* to prove it.
 */
export const SessionUserSchema = z.object({
  id: IdSchema,
  username: UsernameSchema,
  email: EmailSchema.nullable(),
  role: RoleSchema,
  avatarUrl: z.url().nullable(),
  isGuest: z.boolean(),
  emailVerified: z.boolean(),
  createdAt: TimestampSchema,
});
export type SessionUser = z.infer<typeof SessionUserSchema>;

/** One authenticated device, for the "where am I signed in" screen. */
export const DeviceSessionSchema = z.object({
  id: IdSchema,
  /** Derived from the user agent — never the raw string, which fingerprints. */
  deviceLabel: z.string(),
  /** Coarse location from IP. Precise addresses are not exposed to the client. */
  approximateLocation: z.string().nullable(),
  lastActiveAt: TimestampSchema,
  createdAt: TimestampSchema,
  isCurrent: z.boolean(),
});
export type DeviceSession = z.infer<typeof DeviceSessionSchema>;

export const RevokeSessionSchema = z.object({ sessionId: IdSchema });

export const ChangePasswordSchema = z
  .object({
    currentPassword: z.string().min(1).max(200),
    newPassword: PasswordSchema,
  })
  .refine((value) => value.currentPassword !== value.newPassword, {
    message: 'Choose a password you have not used here before',
    path: ['newPassword'],
  });

export const RequestPasswordResetSchema = z.object({ email: EmailSchema });

export const ResetPasswordSchema = z.object({
  token: z.string().min(20).max(200),
  newPassword: PasswordSchema,
});

/**
 * Claims carried on the short-lived token used to authenticate a WebSocket
 * handshake.
 *
 * Separate from the session cookie because a socket handshake in React Native
 * cannot rely on cookies, and because a token scoped to `realtime` alone limits
 * the blast radius if one leaks: it cannot be replayed against the REST API.
 */
export const RealtimeTokenClaimsSchema = z.object({
  sub: IdSchema,
  role: RoleSchema,
  scope: z.literal('realtime'),
  sessionId: IdSchema,
  /** Seconds since epoch. Deliberately short — minutes, not days. */
  exp: z.number().int(),
  iat: z.number().int(),
});
export type RealtimeTokenClaims = z.infer<typeof RealtimeTokenClaimsSchema>;

export const RealtimeTokenResponseSchema = z.object({
  token: z.string(),
  expiresInSeconds: z.number().int().positive(),
});
