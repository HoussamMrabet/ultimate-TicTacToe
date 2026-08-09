/**
 * `@utt/tokens` — the design system's single source of truth.
 *
 * The visual direction is "tactical lattice": a drafting table at night. A deep
 * blue-black ground, a hairline grid, and two opposed inks — one warm, one
 * cool — standing in for the two players. The product is a game about nested
 * constraint, so the interface is built to make the constraint legible rather
 * than to decorate it.
 *
 * These values are consumed three ways and must never be re-typed by hand:
 *  - the web app, via the generated `css/theme.css` Tailwind v4 `@theme` block;
 *  - React Native, via the plain objects exported here;
 *  - motion code, via the duration and easing scales.
 */

/* ── Colour ──────────────────────────────────────────────────────────────── */

/**
 * The palette.
 *
 * Dark-first, because this is a game people play at night and a bright field
 * behind a high-contrast grid is fatiguing over a long session. The light theme
 * is a genuine remapping rather than an inversion — see `lightColors`.
 *
 * `ember` and `frost` are the two players. They were chosen to stay
 * distinguishable under the most common form of colour vision deficiency:
 * warm-orange against cool-cyan differs in both hue *and* lightness, so the
 * board still reads if hue alone is lost. The board additionally distinguishes
 * the marks by shape, so colour is never the only channel.
 */
export const colors = {
  /** Deepest ground. Behind everything. */
  void: '#070A12',
  /** Raised surfaces: cards, panels, sheets. */
  slate: '#0F1522',
  /** Surfaces one step above `slate`: popovers, hovered rows. */
  steel: '#151D2E',
  /** Grid lines, borders, dividers. Never text. */
  lattice: '#1E2839',
  /** Muted text, disabled controls, secondary labels. */
  ash: '#7A889F',
  /** Primary text. */
  chalk: '#E8ECF4',
  /** Player X — warm ink. */
  ember: '#FF8A3D',
  /** Player O — cool ink. */
  frost: '#4DD8E6',
  /** Success, confirmations, "your turn". */
  mint: '#3DDC97',
  /** Destructive actions, flag-fall, errors. */
  rust: '#FF5C5C',
  /** Achievements and rank-ups only. Scarcity is what makes it feel earned. */
  gold: '#F4C361',
} as const;

export type ColorToken = keyof typeof colors;

/**
 * Light theme.
 *
 * Not an inversion: the ink colours are darkened to hold contrast on a pale
 * ground (`ember` at its dark-theme value fails AA on white), and the greys are
 * re-derived rather than flipped. Light mode is optional in the brief, so it is
 * built to be correct rather than exhaustive.
 */
export const lightColors = {
  void: '#F5F7FB',
  slate: '#FFFFFF',
  steel: '#EDF1F7',
  lattice: '#D3DAE6',
  ash: '#5C6980',
  chalk: '#0B1020',
  ember: '#C2560B',
  frost: '#0E7C8C',
  mint: '#0F7A4E',
  rust: '#C22B2B',
  gold: '#8A6410',
} as const;

/* ── Type ────────────────────────────────────────────────────────────────── */

/**
 * Three faces, three jobs.
 *
 * `display` is a wide technical grotesk — the personality of the product, used
 * with restraint at large sizes. `body` is Inter, chosen because it is
 * unshowy and exceptional at interface sizes. `data` is a monospace, used for
 * clocks, ratings, and move lists: `tabular-nums` stops digits from shifting
 * width as a clock ticks, which is a correctness requirement, not a style.
 */
export const fonts = {
  display: "'Archivo Expanded', 'Archivo', system-ui, sans-serif",
  body: "'Inter', system-ui, -apple-system, 'Segoe UI', sans-serif",
  data: "'JetBrains Mono', ui-monospace, 'SF Mono', Menlo, monospace",
} as const;

/** Type scale, in rem, on a ~1.25 ratio with hand-tuned display sizes. */
export const fontSize = {
  xs: '0.75rem',
  sm: '0.875rem',
  base: '1rem',
  lg: '1.125rem',
  xl: '1.375rem',
  '2xl': '1.75rem',
  '3xl': '2.25rem',
  '4xl': '3rem',
  '5xl': '4rem',
} as const;

export const fontWeight = {
  regular: '400',
  medium: '500',
  semibold: '600',
  bold: '700',
  black: '800',
} as const;

export const lineHeight = {
  tight: '1.1',
  snug: '1.3',
  normal: '1.55',
  relaxed: '1.75',
} as const;

export const letterSpacing = {
  /** For large display type, which sets loose by default. */
  tight: '-0.02em',
  normal: '0',
  /** For small uppercase labels, which need air to stay legible. */
  wide: '0.08em',
} as const;

/* ── Space ───────────────────────────────────────────────────────────────── */

/**
 * A 4px base scale.
 *
 * 4 rather than 8 because the board's internal gaps — the hairlines between
 * cells and the wider gutters between sub-boards — need a step finer than 8 to
 * express the nesting without the grid looking uniform.
 */
export const space = {
  0: '0',
  px: '1px',
  0.5: '0.125rem',
  1: '0.25rem',
  2: '0.5rem',
  3: '0.75rem',
  4: '1rem',
  5: '1.25rem',
  6: '1.5rem',
  8: '2rem',
  10: '2.5rem',
  12: '3rem',
  16: '4rem',
  20: '5rem',
  24: '6rem',
} as const;

export const radius = {
  none: '0',
  sm: '0.25rem',
  md: '0.5rem',
  lg: '0.75rem',
  xl: '1rem',
  full: '9999px',
} as const;

/**
 * Elevation.
 *
 * On a near-black ground a conventional drop shadow is invisible, so depth is
 * carried by a light top hairline (a highlight, as if lit from above) plus a
 * diffuse dark shadow. The spotlight tokens are the board's own lighting.
 */
export const shadow = {
  sm: '0 1px 2px rgb(0 0 0 / 0.4)',
  md: '0 4px 12px rgb(0 0 0 / 0.45)',
  lg: '0 12px 32px rgb(0 0 0 / 0.5)',
  /** The active sub-board's warm halo. */
  spotlight: '0 0 0 1px rgb(255 138 61 / 0.45), 0 0 32px -4px rgb(255 138 61 / 0.35)',
  /** Focus ring. Always visible, never removed — keyboard users need it. */
  focus: '0 0 0 2px #070A12, 0 0 0 4px #4DD8E6',
} as const;

/* ── Motion ──────────────────────────────────────────────────────────────── */

/**
 * Durations, in seconds, sized for GSAP.
 *
 * Kept short deliberately. In a timed game every animation sits between the
 * player and their clock, so motion has to inform without ever delaying. The
 * one exception is `celebrate`, which only runs after the result is decided.
 */
export const duration = {
  instant: 0.12,
  fast: 0.2,
  base: 0.32,
  slow: 0.5,
  celebrate: 0.9,
} as const;

/**
 * Easing curves, as GSAP ease strings.
 *
 * `place` has a slight overshoot so a mark lands with weight — the single most
 * repeated interaction in the product deserves to feel physical. `travel` is
 * used for the spotlight moving between boards, and is symmetric so the
 * movement reads as a deliberate transfer rather than an arrival.
 */
export const ease = {
  place: 'back.out(2.2)',
  travel: 'power3.inOut',
  enter: 'power2.out',
  exit: 'power2.in',
  linear: 'none',
} as const;

/* ── Board geometry ──────────────────────────────────────────────────────── */

/**
 * How strongly non-playable sub-boards recede.
 *
 * This is the design's one real risk: most game interfaces refuse to dim any
 * information. Here the recession *is* the forced-board rule being rendered, so
 * it earns its place. The values are tuned so an inactive board stays readable
 * — a player must still be able to read the whole position — while being
 * unmistakably secondary at a glance.
 */
export const boardDepth = {
  activeOpacity: 1,
  inactiveOpacity: 0.42,
  inactiveScale: 0.965,
  inactiveSaturation: 0.55,
  closedOpacity: 0.3,
} as const;

/* ── Layout ──────────────────────────────────────────────────────────────── */

export const breakpoints = {
  sm: '40rem',
  md: '48rem',
  lg: '64rem',
  xl: '80rem',
  '2xl': '96rem',
} as const;

/**
 * Stacking order.
 *
 * Named rather than numeric at call sites so that "is the toast above the
 * modal?" is answered here, once, instead of by a magic number in a component.
 */
export const zIndex = {
  base: 0,
  board: 10,
  overlay: 100,
  dropdown: 200,
  modal: 300,
  toast: 400,
  tooltip: 500,
} as const;

export const tokens = {
  colors,
  lightColors,
  fonts,
  fontSize,
  fontWeight,
  lineHeight,
  letterSpacing,
  space,
  radius,
  shadow,
  duration,
  ease,
  boardDepth,
  breakpoints,
  zIndex,
} as const;

export type Tokens = typeof tokens;
