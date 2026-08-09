import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts', 'test/**/*.test.ts'],
    environment: 'node',
    // Decorators in the Nest sources need no special handling for these tests:
    // everything under test is a plain function or class with no DI container.
    testTimeout: 20_000,
  },
});
