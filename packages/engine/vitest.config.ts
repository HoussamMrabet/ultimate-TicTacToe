import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts', 'src/index.ts'],
      // The engine is the authority on every rule in the product. It is the one
      // package where a coverage gap is a correctness risk, so the bar is high.
      thresholds: { lines: 90, functions: 90, branches: 85, statements: 90 },
    },
  },
});
