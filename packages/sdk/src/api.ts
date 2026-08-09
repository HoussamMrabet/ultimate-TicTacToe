import {
  GameSnapshotSchema,
  LeaderboardEntrySchema,
  PublicProfileSchema,
  RealtimeTokenResponseSchema,
  SessionUserSchema,
  type CreateAiGameDto,
  type CreatePrivateGameDto,
  type LeaderboardQuery,
  type SignInDto,
  type SignUpDto,
  type UpdateProfileDto,
} from '@utt/contracts';
import { z } from 'zod';
import { HttpClient, type HttpClientOptions } from './http.js';

/**
 * The typed API surface.
 *
 * Deliberately a plain object of functions rather than a class hierarchy: every
 * method is one line of routing plus a schema, so there is nothing to inherit,
 * and TanStack Query on both platforms wants functions it can call directly.
 *
 * Endpoints are versioned in the path (`/api/v1/...`). Versioning in the URL
 * rather than a header means a breaking change can be rolled out alongside the
 * old version and observed in ordinary access logs.
 */
export interface UttApi {
  auth: {
    signUp(body: SignUpDto): Promise<z.infer<typeof SessionUserSchema>>;
    signIn(body: SignInDto): Promise<z.infer<typeof SessionUserSchema>>;
    signInAsGuest(): Promise<z.infer<typeof SessionUserSchema>>;
    signOut(): Promise<{ ok: boolean }>;
    me(): Promise<z.infer<typeof SessionUserSchema> | null>;
    realtimeToken(): Promise<z.infer<typeof RealtimeTokenResponseSchema>>;
  };
  games: {
    get(gameId: string): Promise<z.infer<typeof GameSnapshotSchema>>;
    createPrivate(body: CreatePrivateGameDto): Promise<z.infer<typeof GameSnapshotSchema>>;
    joinPrivate(code: string): Promise<z.infer<typeof GameSnapshotSchema>>;
    createAi(body: CreateAiGameDto): Promise<z.infer<typeof GameSnapshotSchema>>;
    history(
      userId: string,
      cursor?: string,
    ): Promise<{ items: unknown[]; nextCursor: string | null }>;
  };
  profiles: {
    get(username: string): Promise<z.infer<typeof PublicProfileSchema>>;
    update(body: UpdateProfileDto): Promise<z.infer<typeof PublicProfileSchema>>;
  };
  leaderboard: {
    list(query: LeaderboardQuery): Promise<z.infer<typeof LeaderboardEntrySchema>[]>;
  };
}

const OkSchema = z.object({ ok: z.boolean() });
const HistorySchema = z.object({ items: z.array(z.unknown()), nextCursor: z.string().nullable() });

export function createApi(options: HttpClientOptions): UttApi {
  const http = new HttpClient(options);

  return {
    auth: {
      signUp: (body) => http.post('/api/v1/auth/sign-up', SessionUserSchema, body),
      signIn: (body) => http.post('/api/v1/auth/sign-in', SessionUserSchema, body),
      signInAsGuest: () => http.post('/api/v1/auth/guest', SessionUserSchema, {}),
      signOut: () => http.post('/api/v1/auth/sign-out', OkSchema, {}),
      me: () => http.get('/api/v1/auth/me', SessionUserSchema.nullable()),
      realtimeToken: () =>
        http.post('/api/v1/auth/realtime-token', RealtimeTokenResponseSchema, {}),
    },
    games: {
      get: (gameId) => http.get(`/api/v1/games/${encodeURIComponent(gameId)}`, GameSnapshotSchema),
      createPrivate: (body) => http.post('/api/v1/games/private', GameSnapshotSchema, body),
      joinPrivate: (code) => http.post('/api/v1/games/join', GameSnapshotSchema, { code }),
      createAi: (body) => http.post('/api/v1/games/ai', GameSnapshotSchema, body),
      history: (userId, cursor) =>
        http.get(`/api/v1/users/${encodeURIComponent(userId)}/games`, HistorySchema, { cursor }),
    },
    profiles: {
      get: (username) =>
        http.get(`/api/v1/profiles/${encodeURIComponent(username)}`, PublicProfileSchema),
      update: (body) => http.patch('/api/v1/profiles/me', PublicProfileSchema, body),
    },
    leaderboard: {
      list: (query) =>
        http.get('/api/v1/leaderboard', z.array(LeaderboardEntrySchema), {
          period: query.period,
          scope: query.scope,
          speed: query.speed,
          limit: query.limit,
          ...(query.countryCode === undefined ? {} : { countryCode: query.countryCode }),
        }),
    },
  };
}
