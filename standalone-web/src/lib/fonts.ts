import { Archivo, Inter, JetBrains_Mono } from 'next/font/google';

/**
 * The three faces of the design system.
 *
 * Loaded through `next/font`, which downloads and **self-hosts** them at build
 * time. That matters for three separate reasons here:
 *
 *  - **CSP.** The policy has no external font host, and adding one would widen
 *    it for every page. Self-hosted fonts need no exception.
 *  - **Privacy.** No request to a third party on page load, so no visitor IP is
 *    handed to a font CDN.
 *  - **Layout stability.** `next/font` emits a size-adjusted fallback matched
 *    to each face, so the swap does not reflow the page — which on the play
 *    screen would shift the board under a player's cursor mid-move.
 *
 * `Archivo` is loaded as a variable font and the expanded width is selected in
 * CSS via `font-stretch`, which is how the display face gets its character
 * without shipping a second family.
 */

export const displayFont = Archivo({
  subsets: ['latin'],
  // Loaded as a fully variable font: `next/font` only permits extra axes when
  // the weight is variable rather than pinned to a list. That is what makes
  // `font-stretch` in the stylesheet actually do something — with static
  // weights the width axis would not ship, and the display face would render
  // at normal width and lose its whole character.
  axes: ['wdth'],
  variable: '--font-display-loaded',
  display: 'swap',
  fallback: ['system-ui', 'sans-serif'],
});

export const bodyFont = Inter({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-body-loaded',
  display: 'swap',
  fallback: ['system-ui', 'sans-serif'],
});

/** Clocks, ratings, move lists — anything where digits must not shift width. */
export const dataFont = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500'],
  variable: '--font-data-loaded',
  display: 'swap',
  fallback: ['ui-monospace', 'monospace'],
});

export const fontVariables = `${displayFont.variable} ${bodyFont.variable} ${dataFont.variable}`;
