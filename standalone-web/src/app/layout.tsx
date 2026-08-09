import type { Metadata, Viewport } from 'next';
import { headers } from 'next/headers';
import { ThemeProvider } from 'next-themes';
import type { ReactNode } from 'react';
import { fontVariables } from '@/lib/fonts';
import '@/styles/globals.css';

export const metadata: Metadata = {
  title: {
    default: 'Ultimate Tic-Tac-Toe',
    template: '%s · Ultimate Tic-Tac-Toe',
  },
  description:
    'Nine boards inside one. Your move decides where your opponent plays next. Ranked matches, friends, and analysis.',
  applicationName: 'Ultimate Tic-Tac-Toe',
  manifest: '/manifest.webmanifest',
  appleWebApp: { capable: true, statusBarStyle: 'black-translucent' },
  // Explicitly opt out of indexing preview deployments; production overrides.
  robots:
    process.env['NEXT_PUBLIC_ALLOW_INDEXING'] === 'true' ? 'index,follow' : 'noindex,nofollow',
};

/**
 * Rendered per request, not prerendered at build.
 *
 * Required by the nonce-based CSP: a nonce must be unique per response, and
 * statically generated HTML is written once at build time with no nonce to
 * stamp. Next cannot apply one to a prerendered page, so the choice is a real
 * CSP or static HTML — not both.
 *
 * The cost is small here and would have been paid anyway: almost every page in
 * this product is personalised (session, ratings, live games, presence), so it
 * was never a candidate for static generation. The marketing page is the only
 * exception, and one page's prerender is not worth weakening the policy that
 * protects every authenticated one.
 */
export const dynamic = 'force-dynamic';

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: dark)', color: '#070A12' },
    { media: '(prefers-color-scheme: light)', color: '#F5F7FB' },
  ],
  // The board is a fixed-aspect grid; letting it zoom is genuinely useful on
  // small screens, so pinch-zoom is left enabled rather than locked out.
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  // next-themes injects its own inline script to set the theme class before
  // first paint. Next stamps its own scripts with the nonce automatically but
  // knows nothing about this one, so it has to be handed over explicitly —
  // otherwise the CSP blocks it and every visitor gets a flash of the wrong
  // theme before hydration corrects it.
  const nonce = (await headers()).get('x-nonce');

  return (
    // `suppressHydrationWarning` is required by next-themes: the theme class is
    // written by an inline script before React hydrates, so the server and
    // client markup legitimately differ on this one attribute.
    <html lang="en" className={fontVariables} suppressHydrationWarning>
      <body className="min-h-dvh antialiased">
        <ThemeProvider
          attribute="class"
          defaultTheme="dark"
          enableSystem
          disableTransitionOnChange
          // Spread rather than `nonce={nonce ?? undefined}`: under
          // `exactOptionalPropertyTypes` an optional prop may be omitted but
          // not explicitly set to undefined.
          {...(nonce === null ? {} : { nonce })}
        >
          {/* Skip link: the board is a large focus trap for keyboard users if
              they have to tab through the whole header to reach it. */}
          <a
            href="#main"
            className="bg-steel text-chalk sr-only rounded-md px-4 py-2 focus:not-sr-only focus:absolute focus:top-4 focus:left-4 focus:z-50"
          >
            Skip to content
          </a>
          <div id="main">{children}</div>
        </ThemeProvider>
      </body>
    </html>
  );
}
