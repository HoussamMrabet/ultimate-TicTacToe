/**
 * `@utt/sdk` — the client both apps talk to the platform through.
 *
 * Web and mobile share this entirely: the same REST client, the same realtime
 * client, the same optimistic-move and reconciliation logic. Only the transport
 * details differ (cookies on web, a bearer token on native), and those are
 * injected rather than branched on.
 */

export { ApiRequestError, HttpClient } from './http.js';
export type { HttpClientOptions } from './http.js';

export { RealtimeClient } from './realtime.js';
export type { ConnectionState, RealtimeEvents, RealtimeOptions } from './realtime.js';

export { createApi } from './api.js';
export type { UttApi } from './api.js';
