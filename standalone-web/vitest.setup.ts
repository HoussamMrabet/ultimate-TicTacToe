import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, vi } from 'vitest';

/**
 * Unmount between tests.
 *
 * Testing Library only registers this automatically when Vitest runs with
 * `globals: true`. Without it every render stacks in the same document and
 * queries start matching elements from previous tests.
 */
afterEach(cleanup);

/**
 * GSAP touches layout APIs that jsdom does not implement, so the motion layer
 * is stubbed. These tests cover the rules and accessibility; motion is verified
 * in a real browser.
 */
vi.mock('@/hooks/useBoardMotion', () => ({
  useBoardMotion: () => ({
    playMoveEvents: vi.fn(),
    animatePlacement: vi.fn(),
    animateSpotlight: vi.fn(),
    animateCapture: vi.fn(),
    animateVictory: vi.fn(),
  }),
}));

Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }),
});
