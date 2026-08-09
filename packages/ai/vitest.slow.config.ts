import { defineConfig } from 'vitest/config';

/** The long-running bot-versus-bot strength suite. */
export default defineConfig({
  test: {
    include: ['src/**/*.slow.test.ts'],
    testTimeout: 300_000,
    hookTimeout: 300_000,
  },
});
