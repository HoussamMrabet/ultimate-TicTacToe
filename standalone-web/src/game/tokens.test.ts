import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { colors, fontSize, lightColors, tokens } from './tokens';

// Resolved from the project root rather than `import.meta.url`: under the jsdom
// test environment that is not a `file:` URL, so `fileURLToPath` would throw.
const themeCss = readFileSync(resolve(process.cwd(), 'src/styles/theme.css'), 'utf8');

/** Pulls `--name: value;` declarations out of a CSS block. */
function declarationsIn(css: string, blockPattern: RegExp): Map<string, string> {
  const block = blockPattern.exec(css)?.[0] ?? '';
  const found = new Map<string, string>();
  for (const match of block.matchAll(/(--[a-z0-9-]+):\s*([^;]+);/g)) {
    const [, name, value] = match;
    if (name !== undefined && value !== undefined) found.set(name, value.trim());
  }
  return found;
}

describe('the CSS theme mirrors the TypeScript tokens', () => {
  // The web app reads CSS variables and React Native reads the TS objects. If
  // they drift, the two platforms render different products. This test is the
  // only thing preventing that, so it checks values, not just presence.
  const themeBlock = declarationsIn(themeCss, /@theme\s*\{[\s\S]*?\n\}/);
  const lightBlock = declarationsIn(themeCss, /:root\.light\s*\{[\s\S]*?\n\}/);

  it('defines every dark colour with a matching value', () => {
    for (const [name, value] of Object.entries(colors)) {
      expect(themeBlock.get(`--color-${name}`)?.toLowerCase()).toBe(value.toLowerCase());
    }
  });

  it('defines every light colour with a matching value', () => {
    for (const [name, value] of Object.entries(lightColors)) {
      expect(lightBlock.get(`--color-${name}`)?.toLowerCase()).toBe(value.toLowerCase());
    }
  });

  it('defines every font size', () => {
    for (const [name, value] of Object.entries(fontSize)) {
      expect(themeBlock.get(`--text-${name}`)).toBe(value);
    }
  });

  it('covers the light theme for every dark colour, with no extras', () => {
    expect(Object.keys(lightColors).sort()).toEqual(Object.keys(colors).sort());
  });
});

describe('accessibility floors', () => {
  /** WCAG relative luminance. */
  function luminance(hex: string): number {
    const channels = [1, 3, 5].map((offset) => {
      const value = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
      return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    const [r = 0, g = 0, b = 0] = channels;
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }

  function contrast(a: string, b: string): number {
    const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return ((light ?? 0) + 0.05) / ((dark ?? 0) + 0.05);
  }

  it('holds AA for body text on both grounds', () => {
    expect(contrast(colors.chalk, colors.void)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(colors.chalk, colors.slate)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(lightColors.chalk, lightColors.void)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(lightColors.chalk, lightColors.slate)).toBeGreaterThanOrEqual(4.5);
  });

  it('holds AA-large for muted text, which is only used at 14px and up', () => {
    expect(contrast(colors.ash, colors.void)).toBeGreaterThanOrEqual(3);
    expect(contrast(lightColors.ash, lightColors.slate)).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps both player inks legible against the board', () => {
    expect(contrast(colors.ember, colors.slate)).toBeGreaterThanOrEqual(3);
    expect(contrast(colors.frost, colors.slate)).toBeGreaterThanOrEqual(3);
    expect(contrast(lightColors.ember, lightColors.slate)).toBeGreaterThanOrEqual(3);
    expect(contrast(lightColors.frost, lightColors.slate)).toBeGreaterThanOrEqual(3);
  });

  it('separates the two players by lightness, not hue alone', () => {
    // Guards the colour-vision case: if hue is lost the marks must still
    // differ. The board also distinguishes them by shape as a third channel.
    const separation = Math.abs(luminance(colors.ember) - luminance(colors.frost));
    expect(separation).toBeGreaterThan(0.1);
  });
});

describe('motion budget', () => {
  it('keeps every interactive duration under half a second', () => {
    // Animation in a timed game sits between the player and their clock.
    // Only the post-result celebration is allowed to take longer.
    const { celebrate: _celebrate, ...interactive } = tokens.duration;
    for (const value of Object.values(interactive)) {
      expect(value).toBeLessThanOrEqual(0.5);
    }
  });
});
