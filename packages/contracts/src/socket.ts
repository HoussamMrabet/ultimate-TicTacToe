import { z } from 'zod';
import { ApiErrorSchema } from './errors.js';
import {
  ClockSchema,
  GameEndReasonSchema,
  GameModeSchema,
  GameParticipantSchema,
  GameResultSchema,
  GameSnapshotSchema,
  MoveSchema,
  PlayerSchema,
  TimeControlSchema,
} from './game.js';
import { ChatMessageSchema, IdSchema, IdempotencyKeySchema, SequenceSchema } from './primitives.js';

/**
 * The realtime protocol.
 *
 * Design constraints, in priority order:
 *
 *  1. **The server is the only authority.** Nothing a client sends is applied
 *     without being re-derived from server-held state. A move frame is a
 *     *request*, never a statement of fact.
 *  2. **Every mutating frame is idempotent.** Reconnects replay in-flight
 *     intents; `idempotencyKey` makes a replay a no-op instead of a second move.
 *  3. **Divergence is detected, not assumed away.** Every acknowledgement
 *     carries the resulting `positionHash` and `ply`; a client that disagrees
 *     resyncs rather than drifting.
 *  4. **Frames are cheap to reject.** Ordering and sequence checks run before
 *     any game logic, so flooding costs the attacker more than it costs us.
 */

/* ── Client → server ─────────────────────────────────────────────────────── */

/**
 * A move request.
 *
 * `expectedPly` is the anti-replay control: the client states which position it
 * believes it is moving from. A frame captured and re-sent later — or one that
 * raced a reconnect — names a ply the game has already passed, and is rejected
 * as STALE_MOVE rather than being applied to a position it was never meant for.
 */
export const MoveRequestSchema = z.object({
  gameId: IdSchema,
  move: MoveSchema,
  expectedPly: z.number().int().min(0).max(81),
  seq: SequenceSchema,
  idempotencyKey: IdempotencyKeySchema,
  /**
   * Client-measured round-trip estimate, used only to display the opponent's
   * connection quality. Never trusted for clock arithmetic.
   */
  reportedLatencyMs: z.number().int().min(0).max(60000).optional(),
});
export type MoveRequest = z.infer<typeof MoveRequestSchema>;

export const GameRoomSchema = z.object({ gameId: IdSchema });

/** Asks the server for a full snapshot; the recovery path after any doubt. */
export const ResyncRequestSchema = z.object({
  gameId: IdSchema,
  /** The ply the client currently holds, so the server can log divergence. */
  knownPly: z.number().int().min(0).max(81),
  /** The client's own hash, so a mismatch is diagnosable server-side. */
  knownHash: z
    .string()
    .regex(/^[0-9a-f]{8}$/)
    .optional(),
});

export const ResignRequestSchema = z.object({
  gameId: IdSchema,
  idempotencyKey: IdempotencyKeySchema,
});

export const DrawActionSchema = z.object({
  gameId: IdSchema,
  action: z.enum(['OFFER', 'ACCEPT', 'DECLINE']),
  idempotencyKey: IdempotencyKeySchema,
});

export const QueueJoinSchema = z.object({
  mode: GameModeSchema.extract(['QUICK_MATCH', 'RANKED']),
  timeControl: TimeControlSchema,
});

export const ChatSendSchema = z.object({
  gameId: IdSchema,
  body: ChatMessageSchema,
  idempotencyKey: IdempotencyKeySchema,
});

/** Heartbeat. The client's clock value is echoed back untouched. */
export const PingSchema = z.object({ clientTime: z.number().int() });

/* ── Server → client ─────────────────────────────────────────────────────── */

/**
 * A move that was accepted and applied.
 *
 * Sent to both players and every spectator. Includes the resulting hash so each
 * recipient can verify that applying this delta locally produced the same
 * position the server holds.
 */
export const MoveAppliedSchema = z.object({
  gameId: IdSchema,
  ply: z.number().int().min(1).max(81),
  player: PlayerSchema,
  move: MoveSchema,
  positionHash: z.string().regex(/^[0-9a-f]{8}$/),
  clock: ClockSchema.nullable(),
  /** Milliseconds the mover spent, measured server-side. */
  elapsedMs: z.number().int().min(0),
});
export type MoveApplied = z.infer<typeof MoveAppliedSchema>;

/**
 * The acknowledgement returned to the mover specifically.
 *
 * Separate from the broadcast because only the mover needs to reconcile an
 * optimistic update, and only the mover should learn *why* a move failed.
 */
export const MoveAckSchema = z.discriminatedUnion('accepted', [
  z.object({
    accepted: z.literal(true),
    seq: SequenceSchema,
    ply: z.number().int().min(1).max(81),
    positionHash: z.string().regex(/^[0-9a-f]{8}$/),
    clock: ClockSchema.nullable(),
  }),
  z.object({
    accepted: z.literal(false),
    seq: SequenceSchema,
    error: ApiErrorSchema,
    /**
     * The authoritative position, attached whenever the rejection implies the
     * client's view is wrong. The client replaces its state with this rather
     * than attempting a repair — reconciliation always resolves toward the
     * server.
     */
    snapshot: GameSnapshotSchema.optional(),
  }),
]);
export type MoveAck = z.infer<typeof MoveAckSchema>;

export const GameOverSchema = z.object({
  gameId: IdSchema,
  result: GameResultSchema,
  reason: GameEndReasonSchema,
  finalHash: z.string().regex(/^[0-9a-f]{8}$/),
});

export const ClockUpdateSchema = z.object({ gameId: IdSchema, clock: ClockSchema });

export const MatchFoundSchema = z.object({
  gameId: IdSchema,
  color: PlayerSchema,
  opponent: GameParticipantSchema,
  timeControl: TimeControlSchema,
  rated: z.boolean(),
});
export type MatchFound = z.infer<typeof MatchFoundSchema>;

export const QueueStatusSchema = z.object({
  inQueue: z.boolean(),
  waitedMs: z.number().int().min(0),
  estimatedWaitMs: z.number().int().min(0).nullable(),
  /** How wide the rating window has grown while searching. */
  ratingWindow: z.number().int().min(0),
});

export const PresenceSchema = z.object({
  userId: IdSchema,
  status: z.enum(['ONLINE', 'IN_GAME', 'AWAY', 'OFFLINE']),
});

export const ChatReceivedSchema = z.object({
  gameId: IdSchema,
  from: z.object({ userId: IdSchema.nullable(), username: z.string() }),
  body: z.string(),
  sentAt: z.number().int(),
});

export const NotificationSchema = z.object({
  id: IdSchema,
  kind: z.enum([
    'FRIEND_REQUEST',
    'GAME_INVITE',
    'ACHIEVEMENT_UNLOCKED',
    'RANK_CHANGED',
    'GAME_YOUR_TURN',
    'SYSTEM',
  ]),
  title: z.string(),
  body: z.string(),
  /** In-app route to open. Never an absolute URL — that would be an open redirect. */
  href: z.string().startsWith('/').nullable(),
  createdAt: z.number().int(),
});
export type Notification = z.infer<typeof NotificationSchema>;

export const PongSchema = z.object({
  clientTime: z.number().int(),
  serverTime: z.number().int(),
});

/**
 * Sent when the server drops a connection's authorization mid-session — a ban,
 * a revoked session, or a password change elsewhere. The client must tear down
 * local state rather than retrying, so this is distinct from a transport close.
 */
export const ForceDisconnectSchema = z.object({
  reason: z.enum(['SESSION_REVOKED', 'ACCOUNT_SUSPENDED', 'REPLACED_BY_NEWER_CONNECTION']),
  message: z.string(),
});

/* ── Event maps ──────────────────────────────────────────────────────────── */

/**
 * Event name constants.
 *
 * Namespaced with `:` so a wildcard rate-limit or audit rule can target a whole
 * family (`game:*`) without enumerating members.
 */
export const CLIENT_EVENTS = {
  gameJoin: 'game:join',
  gameLeave: 'game:leave',
  gameMove: 'game:move',
  gameResync: 'game:resync',
  gameResign: 'game:resign',
  gameDraw: 'game:draw',
  queueJoin: 'queue:join',
  queueLeave: 'queue:leave',
  chatSend: 'chat:send',
  ping: 'ping',
} as const;

export const SERVER_EVENTS = {
  gameSnapshot: 'game:snapshot',
  gameMoveApplied: 'game:move',
  gameOver: 'game:over',
  gameClock: 'game:clock',
  gameDrawOffered: 'game:draw:offered',
  queueStatus: 'queue:status',
  queueMatched: 'queue:matched',
  presence: 'presence',
  chatReceived: 'chat:received',
  notification: 'notification',
  forceDisconnect: 'force-disconnect',
  pong: 'pong',
} as const;

/**
 * The inbound schema registry.
 *
 * The gateway looks the schema up by event name and parses before a handler is
 * ever reached, so no handler can receive unvalidated input — validation cannot
 * be forgotten on a new event, only mis-specified on one.
 */
export const CLIENT_EVENT_SCHEMAS = {
  [CLIENT_EVENTS.gameJoin]: GameRoomSchema,
  [CLIENT_EVENTS.gameLeave]: GameRoomSchema,
  [CLIENT_EVENTS.gameMove]: MoveRequestSchema,
  [CLIENT_EVENTS.gameResync]: ResyncRequestSchema,
  [CLIENT_EVENTS.gameResign]: ResignRequestSchema,
  [CLIENT_EVENTS.gameDraw]: DrawActionSchema,
  [CLIENT_EVENTS.queueJoin]: QueueJoinSchema,
  [CLIENT_EVENTS.queueLeave]: z.object({}),
  [CLIENT_EVENTS.chatSend]: ChatSendSchema,
  [CLIENT_EVENTS.ping]: PingSchema,
} as const;

export type ClientEventName = keyof typeof CLIENT_EVENT_SCHEMAS;

/** Typed payload for a given inbound event. */
export type ClientEventPayload<E extends ClientEventName> = z.infer<
  (typeof CLIENT_EVENT_SCHEMAS)[E]
>;

/** Typed outbound event map, consumed by both the gateway and the SDK. */
export interface ServerEventMap {
  [SERVER_EVENTS.gameSnapshot]: z.infer<typeof GameSnapshotSchema>;
  [SERVER_EVENTS.gameMoveApplied]: MoveApplied;
  [SERVER_EVENTS.gameOver]: z.infer<typeof GameOverSchema>;
  [SERVER_EVENTS.gameClock]: z.infer<typeof ClockUpdateSchema>;
  [SERVER_EVENTS.gameDrawOffered]: { gameId: string; by: z.infer<typeof PlayerSchema> };
  [SERVER_EVENTS.queueStatus]: z.infer<typeof QueueStatusSchema>;
  [SERVER_EVENTS.queueMatched]: MatchFound;
  [SERVER_EVENTS.presence]: z.infer<typeof PresenceSchema>;
  [SERVER_EVENTS.chatReceived]: z.infer<typeof ChatReceivedSchema>;
  [SERVER_EVENTS.notification]: Notification;
  [SERVER_EVENTS.forceDisconnect]: z.infer<typeof ForceDisconnectSchema>;
  [SERVER_EVENTS.pong]: z.infer<typeof PongSchema>;
}

/**
 * Per-event rate limits, in frames per rolling window.
 *
 * Colocated with the protocol on purpose: a new event is not fully specified
 * until its budget is stated, which prevents the common failure of shipping an
 * unthrottled endpoint. Enforced server-side in Redis; the client uses the same
 * numbers to self-throttle and avoid tripping limits during normal play.
 */
export const EVENT_RATE_LIMITS: Record<ClientEventName, { limit: number; windowMs: number }> = {
  [CLIENT_EVENTS.gameJoin]: { limit: 30, windowMs: 60_000 },
  [CLIENT_EVENTS.gameLeave]: { limit: 30, windowMs: 60_000 },
  // Generous: bullet games are genuinely fast, and a legitimate flurry of moves
  // must never be throttled. Illegal moves are cheap to reject on their own.
  [CLIENT_EVENTS.gameMove]: { limit: 120, windowMs: 60_000 },
  [CLIENT_EVENTS.gameResync]: { limit: 10, windowMs: 60_000 },
  [CLIENT_EVENTS.gameResign]: { limit: 10, windowMs: 60_000 },
  [CLIENT_EVENTS.gameDraw]: { limit: 20, windowMs: 60_000 },
  [CLIENT_EVENTS.queueJoin]: { limit: 20, windowMs: 60_000 },
  [CLIENT_EVENTS.queueLeave]: { limit: 20, windowMs: 60_000 },
  [CLIENT_EVENTS.chatSend]: { limit: 15, windowMs: 60_000 },
  [CLIENT_EVENTS.ping]: { limit: 120, windowMs: 60_000 },
};

/** Heartbeat cadence, shared so client and server cannot disagree on liveness. */
export const HEARTBEAT = {
  /** How often the client pings. */
  intervalMs: 10_000,
  /** How long the server waits before considering a socket dead. */
  timeoutMs: 25_000,
  /** Grace period for a disconnected player to return before forfeiting. */
  reconnectGraceMs: 60_000,
} as const;
