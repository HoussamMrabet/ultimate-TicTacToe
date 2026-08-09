import type { NextConfig } from 'next';

/**
 * Next.js configuration.
 *
 * Differs from the monorepo's copy in two ways, both required for Vercel:
 *
 *  - **No `output: 'standalone'`.** That mode exists to produce a minimal
 *    Docker image. Vercel does its own dependency tracing, and setting it here
 *    produces a broken or needlessly bloated deployment.
 *  - **No `transpilePackages` or `outputFileTracingRoot`.** There is no
 *    workspace to reach into — the engine, the AI, and the design tokens are
 *    vendored under `src/game/`.
 *
 * The Content-Security-Policy is not set here. It needs a fresh nonce per
 * request, which a static header cannot provide; see `src/middleware.ts`.
 */
const config: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,

  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'X-Frame-Options', value: 'DENY' },
          // This app needs no hardware access at all, so deny it outright.
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=(), interest-cohort=()',
          },
        ],
      },
    ];
  },
};

export default config;
