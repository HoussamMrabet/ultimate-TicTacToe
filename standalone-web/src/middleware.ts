import { NextResponse, type NextRequest } from 'next/server';

/**
 * Per-request Content Security Policy, using a nonce.
 *
 * Next.js's App Router bootstraps with inline scripts — the RSC flight payload
 * and the theme script that must run before first paint. A CSP of
 * `script-src 'self'` blocks those and the app renders nothing, so the naive
 * fix is `'unsafe-inline'`. That would defeat the entire point: `'unsafe-inline'`
 * on scripts makes CSP useless as an XSS control, which is the one thing it is
 * there for.
 *
 * The correct answer is a fresh nonce per request. Next detects the nonce on
 * the CSP header and stamps it onto every script it emits, so its own inline
 * scripts run while an injected one — which cannot know the nonce — does not.
 *
 * `'strict-dynamic'` lets those trusted scripts load the chunks they need
 * without maintaining a host allowlist, which is both more secure and less
 * brittle than enumerating CDNs.
 */
export function middleware(request: NextRequest): NextResponse {
  // `btoa`, not `Buffer`. Middleware runs in the Edge runtime on Vercel, where
  // Node globals are not guaranteed. `btoa` behaves identically under Node,
  // Edge, and any other host, so the deploy target cannot break the policy.
  const nonce = btoa(crypto.randomUUID());
  const isDevelopment = process.env.NODE_ENV === 'development';

  const csp = [
    "default-src 'self'",
    // 'strict-dynamic' makes the host allowlist redundant, but older browsers
    // ignore it and fall back to 'self', so both are present.
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDevelopment ? " 'unsafe-eval'" : ''}`,
    // Styles keep 'unsafe-inline': Next injects critical CSS inline, and style
    // injection is a far lower-severity sink than script injection.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    // The AI runs in a worker. `worker-src` falls back to `script-src` when
    // absent, and `strict-dynamic` does not propagate into worker creation, so
    // without this line the bot silently never loads.
    "worker-src 'self' blob:",
    // This build talks to no backend at all — the game runs entirely in the
    // browser — so nothing beyond the app's own origin needs to be reachable.
    "connect-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
    ...(isDevelopment ? [] : ['upgrade-insecure-requests']),
  ].join('; ');

  // Next reads the nonce back off the request headers when rendering.
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('Content-Security-Policy', csp);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set('Content-Security-Policy', csp);
  return response;
}

export const config = {
  matcher: [
    /**
     * Everything except static assets and the image optimizer.
     *
     * Running the nonce generation on immutable static files would defeat their
     * caching for no security benefit — a hashed JS chunk has no inline script
     * to protect.
     */
    {
      source: '/((?!_next/static|_next/image|favicon.ico|icons/).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
};
