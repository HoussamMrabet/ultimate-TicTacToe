import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { ApiRequestError, HttpClient } from './http.js';

const OkSchema = z.object({ value: z.string() });

function respondWith(body: unknown, init: ResponseInit = {}): typeof fetch {
  return vi.fn(async () =>
    Promise.resolve(
      new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
        ...init,
      }),
    ),
  ) as unknown as typeof fetch;
}

describe('successful requests', () => {
  it('returns the parsed body', async () => {
    const client = new HttpClient({
      baseUrl: 'https://api.test',
      fetchImpl: respondWith({ value: 'hello' }),
    });
    await expect(client.get('/thing', OkSchema)).resolves.toEqual({ value: 'hello' });
  });

  it('builds query strings and skips undefined parameters', async () => {
    const fetchImpl = respondWith({ value: 'ok' });
    const client = new HttpClient({ baseUrl: 'https://api.test', fetchImpl });

    await client.get('/search', OkSchema, { limit: 10, cursor: undefined, scope: 'GLOBAL' });

    const [url] = vi.mocked(fetchImpl).mock.calls[0] ?? [];
    expect(String(url)).toBe('https://api.test/search?limit=10&scope=GLOBAL');
  });

  it('strips trailing slashes from the base URL', async () => {
    const fetchImpl = respondWith({ value: 'ok' });
    const client = new HttpClient({ baseUrl: 'https://api.test///', fetchImpl });
    await client.get('/thing', OkSchema);
    const [url] = vi.mocked(fetchImpl).mock.calls[0] ?? [];
    expect(String(url)).toBe('https://api.test/thing');
  });
});

describe('authentication transport', () => {
  it('sends credentials so the web session cookie travels', async () => {
    const fetchImpl = respondWith({ value: 'ok' });
    const client = new HttpClient({ baseUrl: 'https://api.test', fetchImpl });
    await client.get('/me', OkSchema);

    const [, init] = vi.mocked(fetchImpl).mock.calls[0] ?? [];
    expect(init?.credentials).toBe('include');
  });

  it('attaches a bearer token when one is supplied, for platforms without cookies', async () => {
    const fetchImpl = respondWith({ value: 'ok' });
    const client = new HttpClient({
      baseUrl: 'https://api.test',
      fetchImpl,
      getAuthToken: () => Promise.resolve('secret-token'),
    });
    await client.get('/me', OkSchema);

    const [, init] = vi.mocked(fetchImpl).mock.calls[0] ?? [];
    const headers = init?.headers as Record<string, string>;
    expect(headers['Authorization']).toBe('Bearer secret-token');
  });

  it('omits the header entirely when there is no token', async () => {
    const fetchImpl = respondWith({ value: 'ok' });
    const client = new HttpClient({
      baseUrl: 'https://api.test',
      fetchImpl,
      getAuthToken: () => Promise.resolve(null),
    });
    await client.get('/me', OkSchema);

    const [, init] = vi.mocked(fetchImpl).mock.calls[0] ?? [];
    expect(init?.headers).not.toHaveProperty('Authorization');
  });
});

describe('errors are always the contract shape', () => {
  it('surfaces a structured API error', async () => {
    const client = new HttpClient({
      baseUrl: 'https://api.test',
      fetchImpl: respondWith(
        { code: 'NOT_YOUR_TURN', message: 'Wait for your opponent to move.', requestId: 'abc' },
        { status: 409 },
      ),
    });

    await expect(client.get('/thing', OkSchema)).rejects.toBeInstanceOf(ApiRequestError);
    await client.get('/thing', OkSchema).catch((error: unknown) => {
      expect(error).toBeInstanceOf(ApiRequestError);
      if (!(error instanceof ApiRequestError)) return;
      expect(error.code).toBe('NOT_YOUR_TURN');
      expect(error.status).toBe(409);
      expect(error.retryable).toBe(false);
    });
  });

  it('gives a network failure the same shape, so callers have one error path', async () => {
    const client = new HttpClient({
      baseUrl: 'https://api.test',
      fetchImpl: vi.fn(() => Promise.reject(new Error('ECONNREFUSED'))) as unknown as typeof fetch,
    });

    await client.get('/thing', OkSchema).catch((error: unknown) => {
      expect(error).toBeInstanceOf(ApiRequestError);
      if (!(error instanceof ApiRequestError)) return;
      expect(error.code).toBe('SERVICE_UNAVAILABLE');
      expect(error.retryable).toBe(true);
    });
  });

  it('marks 5xx and rate limits retryable, and other 4xx not', async () => {
    const cases: [number, string, boolean][] = [
      [500, 'INTERNAL_ERROR', true],
      [503, 'SERVICE_UNAVAILABLE', true],
      [429, 'RATE_LIMITED', true],
      [403, 'FORBIDDEN', false],
      [422, 'ILLEGAL_MOVE', false],
    ];

    for (const [status, code, retryable] of cases) {
      const client = new HttpClient({
        baseUrl: 'https://api.test',
        fetchImpl: respondWith({ code, message: 'x', requestId: 'r' }, { status }),
      });
      await client.get('/thing', OkSchema).catch((error: unknown) => {
        expect(error instanceof ApiRequestError && error.retryable).toBe(retryable);
      });
    }
  });

  it('rejects a response that does not match its schema', async () => {
    // Guards deployment skew: a new client against an old API must fail at the
    // boundary, not three components deep with an undefined property.
    const client = new HttpClient({
      baseUrl: 'https://api.test',
      fetchImpl: respondWith({ unexpected: true }),
    });

    await client.get('/thing', OkSchema).catch((error: unknown) => {
      expect(error).toBeInstanceOf(ApiRequestError);
      if (!(error instanceof ApiRequestError)) return;
      expect(error.code).toBe('INTERNAL_ERROR');
    });
  });

  it('falls back to a safe error when the body is not a valid error either', async () => {
    const client = new HttpClient({
      baseUrl: 'https://api.test',
      fetchImpl: respondWith('<html>gateway timeout</html>', { status: 504 }),
    });

    await client.get('/thing', OkSchema).catch((error: unknown) => {
      expect(error).toBeInstanceOf(ApiRequestError);
      if (!(error instanceof ApiRequestError)) return;
      // No internals leak through even when an intermediary mangles the body.
      expect(error.code).toBe('INTERNAL_ERROR');
      expect(error.message).not.toContain('html');
    });
  });
});
