import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, vi } from 'vitest';

/**
 * Unmount between tests.
 *
 * Testing Library only registers this automatically when Vitest runs with
 * `globals: true`. Without it every render stacks in the same document, and
 * queries start matching elements from previous tests — which shows up as
 * baffling "found multiple elements" and off-by-a-multiple count failures.
 */
afterEach(cleanup);

/**
 * GSAP touches layout APIs that jsdom does not implement.
 *
 * The motion layer is stubbed rather than exercised here: these are rules and
 * accessibility tests, and asserting on tween internals would couple them to
 * animation details that are meant to change freely. Motion is verified by eye
 * and by the reduced-motion path, not by unit test.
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

// jsdom has no layout engine, so anything reading geometry gets zeros.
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
