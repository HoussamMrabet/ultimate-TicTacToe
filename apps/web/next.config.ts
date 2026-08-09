import type { NextConfig } from 'next';

/**
 * Next.js configuration.
 *
 * The security headers here are the browser-side half of the defence; the API
 * sets its own. Both are needed — a strict CSP on the API does nothing for the
 * page that actually renders user-generated content.
 */
const config: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,

  // Traces the real module graph so the Docker image ships only what the app
  // imports, instead of the whole workspace node_modules.
  output: 'standalone',
  outputFileTracingRoot: new URL('../../', import.meta.url).pathname,

  // Workspace packages ship TypeScript source for the app to compile, which
  // keeps source maps meaningful across package boundaries during debugging.
  transpilePackages: ['@utt/engine', '@utt/contracts', '@utt/sdk', '@utt/tokens', '@utt/ai'],

  experimental: {
    // Pull only the icons and components actually imported into the bundle.
    optimizePackageImports: ['@utt/engine', '@utt/contracts'],
  },

  images: {
    // Avatars are the only remote images, and they come from our own bucket.
    // An open remote-image allowlist turns the optimizer into a public proxy.
    remotePatterns: [
      { protocol: 'https', hostname: '*.r2.cloudflarestorage.com' },
      { protocol: 'https', hostname: 'avatars.githubusercontent.com' },
      { protocol: 'https', hostname: 'lh3.googleusercontent.com' },
    ],
    formats: ['image/avif', 'image/webp'],
  },

  async headers() {
    // The Content-Security-Policy is NOT set here. It needs a fresh nonce per
    // request so Next's inline bootstrap scripts can run without opening the
    // policy to `'unsafe-inline'`, and static headers cannot vary per request.
    // See `src/middleware.ts`.
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'X-Frame-Options', value: 'DENY' },
          // Deny hardware access outright: this app needs none of it.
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
