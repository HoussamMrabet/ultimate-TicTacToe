/**
 * PWA manifest.
 *
 * Served from a route handler rather than a static file so the theme colours
 * stay derived from the token package — a manifest that drifts from the app's
 * palette shows up as a mismatched splash screen on install, which is exactly
 * the sort of detail that makes an installed app feel unfinished.
 */
import { colors } from '@/game/tokens';

export function GET(): Response {
  const manifest = {
    name: 'Ultimate Tic-Tac-Toe',
    short_name: 'UTTT',
    description: 'Nine boards inside one. Your move decides where your opponent plays next.',
    start_url: '/',
    display: 'standalone',
    orientation: 'any',
    background_color: colors.void,
    theme_color: colors.void,
    categories: ['games', 'strategy'],
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    shortcuts: [
      { name: 'Quick match', url: '/play/quick' },
      { name: 'Play on this device', url: '/play/local' },
    ],
  };

  return new Response(JSON.stringify(manifest), {
    headers: {
      'Content-Type': 'application/manifest+json',
      'Cache-Control': 'public, max-age=3600',
    },
  });
}
