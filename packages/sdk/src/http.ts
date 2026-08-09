import { ApiErrorSchema, ERROR_MESSAGES, type ApiError } from '@utt/contracts';
import type { ZodType } from 'zod';

/**
 * A typed error thrown by the HTTP client.
 *
 * Carries the parsed contract error so callers branch on `code` rather than on
 * a status number or a message string — messages change, codes do not.
 */
export class ApiRequestError extends Error {
  constructor(
    readonly error: ApiError,
    readonly status: number,
  ) {
    super(error.message);
    this.name = 'ApiRequestError';
  }

  get code(): ApiError['code'] {
    return this.error.code;
  }

  /** Whether retrying the identical request could plausibly succeed. */
  get retryable(): boolean {
    return (
      this.status >= 500 || this.code === 'RATE_LIMITED' || this.code === 'SERVICE_UNAVAILABLE'
    );
  }
}

export interface HttpClientOptions {
  baseUrl: string;
  /**
   * Supplies an auth header for platforms without cookies.
   *
   * The web app leaves this undefined and relies on httpOnly cookies, which
   * JavaScript cannot read and therefore cannot leak through XSS. React Native
   * has no cookie jar, so it supplies a token here instead.
   */
  getAuthToken?: () => string | null | Promise<string | null>;
  /** Overridable for tests and for React Native's fetch polyfill. */
  fetchImpl?: typeof fetch;
}

/**
 * The REST client.
 *
 * Every response is parsed against its contract schema before being returned.
 * That is not paranoia about our own server — it is what makes a deployment
 * skew (new client, old API) surface as a clear validation failure at the
 * boundary instead of `undefined is not a function` three components deep.
 */
export class HttpClient {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly options: HttpClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
  }

  get<T>(path: string, schema: ZodType<T>, query?: Record<string, string | number | undefined>) {
    return this.request('GET', path, schema, undefined, query);
  }

  post<T>(path: string, schema: ZodType<T>, body?: unknown) {
    return this.request('POST', path, schema, body);
  }

  patch<T>(path: string, schema: ZodType<T>, body?: unknown) {
    return this.request('PATCH', path, schema, body);
  }

  delete<T>(path: string, schema: ZodType<T>) {
    return this.request('DELETE', path, schema);
  }

  private async request<T>(
    method: string,
    path: string,
    schema: ZodType<T>,
    body?: unknown,
    query?: Record<string, string | number | undefined>,
  ): Promise<T> {
    const url = new URL(`${this.baseUrl}${path}`);
    for (const [key, value] of Object.entries(query ?? {})) {
      if (value !== undefined) url.searchParams.set(key, String(value));
    }

    const headers: Record<string, string> = { Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';

    const token = await this.options.getAuthToken?.();
    if (token !== null && token !== undefined && token !== '') {
      headers['Authorization'] = `Bearer ${token}`;
    }

    let response: Response;
    try {
      response = await this.fetchImpl(url.toString(), {
        method,
        headers,
        // Sends the session cookie on web. Harmless on React Native.
        credentials: 'include',
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    } catch (cause) {
      // A network failure is not an API error and has no contract shape; give
      // it one so callers have exactly one error type to handle.
      throw new ApiRequestError(
        {
          code: 'SERVICE_UNAVAILABLE',
          message: ERROR_MESSAGES.SERVICE_UNAVAILABLE,
          requestId: 'local',
        },
        0,
      );
    }

    const payload: unknown =
      response.status === 204 ? null : await response.json().catch(() => null);

    if (!response.ok) {
      const parsed = ApiErrorSchema.safeParse(payload);
      throw new ApiRequestError(
        parsed.success
          ? parsed.data
          : {
              code: 'INTERNAL_ERROR',
              message: ERROR_MESSAGES.INTERNAL_ERROR,
              requestId: response.headers.get('X-Request-Id') ?? 'unknown',
            },
        response.status,
      );
    }

    const parsed = schema.safeParse(payload);
    if (!parsed.success) {
      throw new ApiRequestError(
        {
          code: 'INTERNAL_ERROR',
          message: ERROR_MESSAGES.INTERNAL_ERROR,
          requestId: response.headers.get('X-Request-Id') ?? 'unknown',
        },
        response.status,
      );
    }
    return parsed.data;
  }
}
