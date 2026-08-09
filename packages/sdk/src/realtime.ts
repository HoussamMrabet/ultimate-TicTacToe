import {
  CLIENT_EVENTS,
  HEARTBEAT,
  SERVER_EVENTS,
  type GameSnapshot,
  type MatchFound,
  type MoveAck,
  type MoveApplied,
  type Notification,
} from '@utt/contracts';
import { applyMove, hashPosition, type GameState, type Move } from '@utt/engine';
import { type Socket, io } from 'socket.io-client';

export type ConnectionState = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'failed';

export interface RealtimeEvents {
  connectionChanged: (state: ConnectionState) => void;
  moveApplied: (event: MoveApplied) => void;
  snapshot: (snapshot: GameSnapshot) => void;
  matched: (match: MatchFound) => void;
  notification: (notification: Notification) => void;
  /** Emitted when local state diverged and was replaced by the server's. */
  desync: (info: { localHash: string; serverHash: string; ply: number }) => void;
  latency: (roundTripMs: number) => void;
  forcedOut: (reason: string, message: string) => void;
}

export interface RealtimeOptions {
  url: string;
  /**
   * Fetches a fresh realtime token.
   *
   * Called on every connect *and* every reconnect, never cached by the client:
   * tokens are deliberately short-lived, so a reconnect after a laptop wakes
   * from sleep must mint a new one rather than present a stale one and fail.
   */
  getToken: () => Promise<string>;
}

/**
 * The realtime client.
 *
 * Its whole reason for existing is to make the network invisible to the UI
 * while never letting the UI believe something the server has not confirmed.
 * Three mechanisms do that:
 *
 *  1. **Optimistic application.** A move is applied locally through the same
 *     `@utt/engine` the server runs, so the mark appears instantly. This is
 *     safe *because* the engine is shared — the client is predicting the
 *     server's answer with the server's own code, not inventing one.
 *  2. **Hash reconciliation.** Every acknowledgement carries the server's
 *     position hash. If it disagrees with the local one, local state is
 *     discarded and replaced wholesale from a snapshot. Reconciliation always
 *     resolves toward the server; the client never attempts a repair.
 *  3. **Idempotent retry.** Each move carries a UUID minted once. If the socket
 *     drops mid-flight and the move is resent, the server recognises the key
 *     and the retry is a no-op rather than a second move.
 */
export class RealtimeClient {
  private socket: Socket | null = null;
  private state: ConnectionState = 'idle';
  private sequence = 0;
  private readonly listeners = new Map<keyof RealtimeEvents, Set<AnyListener>>();
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  /** Moves sent but not yet acknowledged, keyed by idempotency key. */
  private readonly inFlight = new Map<string, { request: PendingMove; sentAt: number }>();

  constructor(private readonly options: RealtimeOptions) {}

  async connect(): Promise<void> {
    if (this.socket !== null) return;
    this.setState('connecting');

    const token = await this.options.getToken();
    const socket = io(this.options.url, {
      auth: { token },
      transports: ['websocket'],
      // Socket.IO's own backoff. Capped so a long outage does not leave a
      // player waiting minutes between attempts once the server returns.
      reconnection: true,
      reconnectionDelay: 500,
      reconnectionDelayMax: 5000,
      reconnectionAttempts: Number.POSITIVE_INFINITY,
      timeout: HEARTBEAT.timeoutMs,
    });

    socket.on('connect', () => {
      this.setState('connected');
      this.startHeartbeat();
      // Anything in flight when the socket dropped is resent. The idempotency
      // key makes a duplicate harmless, so resending is strictly better than
      // dropping a move the player believes they made.
      for (const [, pending] of this.inFlight) this.transmit(pending.request);
    });

    socket.on('disconnect', (reason) => {
      this.stopHeartbeat();
      // A deliberate server-side disconnect must not be retried; anything else
      // is a transport problem and should reconnect.
      this.setState(reason === 'io server disconnect' ? 'failed' : 'reconnecting');
    });

    socket.io.on('reconnect_attempt', () => {
      this.setState('reconnecting');
      // Re-auth on every attempt: the previous token has very likely expired.
      void this.options.getToken().then((fresh) => {
        socket.auth = { token: fresh };
      });
    });

    socket.on(SERVER_EVENTS.gameMoveApplied, (event: MoveApplied) => {
      this.emit('moveApplied', event);
    });
    socket.on(SERVER_EVENTS.gameSnapshot, (snapshot: GameSnapshot) => {
      this.emit('snapshot', snapshot);
    });
    socket.on(SERVER_EVENTS.queueMatched, (match: MatchFound) => {
      this.emit('matched', match);
    });
    socket.on(SERVER_EVENTS.notification, (notification: Notification) => {
      this.emit('notification', notification);
    });
    socket.on(SERVER_EVENTS.pong, (payload: { clientTime: number; serverTime: number }) => {
      this.emit('latency', Date.now() - payload.clientTime);
    });
    socket.on(SERVER_EVENTS.forceDisconnect, (payload: { reason: string; message: string }) => {
      this.setState('failed');
      this.emit('forcedOut', payload.reason, payload.message);
    });

    this.socket = socket;
  }

  disconnect(): void {
    this.stopHeartbeat();
    this.socket?.disconnect();
    this.socket = null;
    this.inFlight.clear();
    this.setState('idle');
  }

  get connectionState(): ConnectionState {
    return this.state;
  }

  async joinGame(gameId: string): Promise<void> {
    await this.emitWithAck(CLIENT_EVENTS.gameJoin, { gameId });
  }

  async leaveGame(gameId: string): Promise<void> {
    await this.emitWithAck(CLIENT_EVENTS.gameLeave, { gameId });
  }

  /**
   * Plays a move optimistically and reconciles against the server's answer.
   *
   * Returns the state to render *now* plus a promise that settles when the
   * server has ruled. Callers render the optimistic state immediately and
   * handle the settled result to correct course if the server disagreed.
   */
  playMove(
    gameId: string,
    state: GameState,
    move: Move,
  ): { optimistic: GameState; confirmed: Promise<MoveAck> } {
    const result = applyMove(state, move);
    if (!result.ok) {
      // The local engine already rejected it, so nothing is sent. This is the
      // payoff of sharing the engine: an illegal move never reaches the wire.
      return {
        optimistic: state,
        confirmed: Promise.resolve({
          accepted: false,
          seq: this.sequence,
          error: {
            code: 'ILLEGAL_MOVE',
            message: 'That move is not legal here.',
            requestId: 'local',
          },
        }),
      };
    }

    const request: PendingMove = {
      gameId,
      move: { board: move.board, cell: move.cell },
      expectedPly: state.ply,
      seq: ++this.sequence,
      idempotencyKey: randomUuid(),
    };

    const localHash = hashPosition(result.state);
    this.inFlight.set(request.idempotencyKey, { request, sentAt: Date.now() });

    const confirmed = this.transmit(request).then((ack) => {
      this.inFlight.delete(request.idempotencyKey);
      if (ack.accepted && ack.positionHash !== localHash) {
        // Divergence. Report it and let the caller pull a snapshot; do not try
        // to reconcile field by field, which risks inventing a third state that
        // neither side holds.
        this.emit('desync', { localHash, serverHash: ack.positionHash, ply: ack.ply });
      }
      return ack;
    });

    return { optimistic: result.state, confirmed };
  }

  /** Requests the authoritative snapshot. The recovery path after any doubt. */
  async resync(gameId: string, knownPly: number, knownHash?: string): Promise<void> {
    await this.emitWithAck(CLIENT_EVENTS.gameResync, {
      gameId,
      knownPly,
      ...(knownHash === undefined ? {} : { knownHash }),
    });
  }

  async joinQueue(payload: unknown): Promise<unknown> {
    return this.emitWithAck(CLIENT_EVENTS.queueJoin, payload);
  }

  async leaveQueue(): Promise<unknown> {
    return this.emitWithAck(CLIENT_EVENTS.queueLeave, {});
  }

  on<E extends keyof RealtimeEvents>(event: E, listener: RealtimeEvents[E]): () => void {
    const set = this.listeners.get(event) ?? new Set<AnyListener>();
    set.add(listener as AnyListener);
    this.listeners.set(event, set);
    return () => {
      set.delete(listener as AnyListener);
    };
  }

  private transmit(request: PendingMove): Promise<MoveAck> {
    return this.emitWithAck(CLIENT_EVENTS.gameMove, request) as Promise<MoveAck>;
  }

  private emitWithAck(event: string, payload: unknown): Promise<unknown> {
    const socket = this.socket;
    if (socket === null) return Promise.reject(new Error('not connected'));

    return new Promise((resolve, reject) => {
      // A hung acknowledgement must not leave a caller waiting forever — the
      // move UI would stay locked with no way out.
      const timer = setTimeout(() => {
        reject(new Error(`no acknowledgement for ${event}`));
      }, HEARTBEAT.timeoutMs);

      socket.emit(event, payload, (response: unknown) => {
        clearTimeout(timer);
        resolve(response);
      });
    });
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.heartbeatTimer = setInterval(() => {
      this.socket?.emit(CLIENT_EVENTS.ping, { clientTime: Date.now() });
    }, HEARTBEAT.intervalMs);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer !== null) clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = null;
  }

  private setState(state: ConnectionState): void {
    if (this.state === state) return;
    this.state = state;
    this.emit('connectionChanged', state);
  }

  private emit<E extends keyof RealtimeEvents>(
    event: E,
    ...args: Parameters<RealtimeEvents[E]>
  ): void {
    for (const listener of this.listeners.get(event) ?? []) listener(...args);
  }
}

/**
 * Storage type for listeners.
 *
 * Accepting `unknown[]` is what lets one map hold handlers of different
 * signatures. The single cast in `on()` is safe in this direction — a handler
 * that accepts `unknown` can stand in for one that accepts a specific type —
 * and the public `on()` signature keeps callers fully typed regardless.
 */
type AnyListener = (...args: readonly unknown[]) => void;

interface PendingMove {
  gameId: string;
  move: { board: number; cell: number };
  expectedPly: number;
  seq: number;
  idempotencyKey: string;
}

/**
 * A UUID, using the platform CSPRNG where available.
 *
 * `crypto.randomUUID` is missing in some React Native runtimes, so a
 * `getRandomValues` path is provided. These are idempotency keys, not secrets,
 * but they must not collide — a collision would silently drop a real move.
 */
function randomUuid(): string {
  const cryptoApi = globalThis.crypto as Crypto | undefined;
  if (cryptoApi?.randomUUID !== undefined) return cryptoApi.randomUUID();

  const bytes = new Uint8Array(16);
  cryptoApi?.getRandomValues(bytes);
  // RFC 4122 version 4 and variant bits.
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;

  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
