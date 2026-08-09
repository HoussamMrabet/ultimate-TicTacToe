import { RealtimeClient, createApi } from '@utt/sdk';
import { readSessionToken } from './session';

/**
 * The platform clients, wired for React Native.
 *
 * Everything below is configuration — the actual REST and realtime logic,
 * including optimistic moves, hash reconciliation, idempotent retry, and
 * reconnection, comes from `@utt/sdk` unchanged. Mobile and web run the same
 * code down to the byte; only the two injected transport details differ:
 *
 *  - **Auth transport.** The web relies on an httpOnly cookie it cannot read.
 *    Native has no cookie jar, so a bearer token is read from the Keychain.
 *  - **Base URL.** Supplied by Expo config rather than the browser's origin.
 */
const API_URL = process.env['EXPO_PUBLIC_API_URL'] ?? 'http://localhost:4000';

export const api = createApi({
  baseUrl: API_URL,
  getAuthToken: readSessionToken,
});

/**
 * The realtime client.
 *
 * `getToken` mints a fresh short-lived realtime token on every connect and
 * reconnect. On mobile this matters more than on web: an app resumed from the
 * background after hours will always have a stale token, and reconnection must
 * re-mint rather than retry with it.
 */
export const realtime = new RealtimeClient({
  url: API_URL,
  getToken: async () => {
    const { token } = await api.auth.realtimeToken();
    return token;
  },
});
