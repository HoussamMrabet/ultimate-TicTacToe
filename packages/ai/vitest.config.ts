import { defineConfig } from 'vitest/config';

/**
 * `*.slow.test.ts` is excluded from the default run.
 *
 * Those are bot-versus-bot match series that take minutes. Keeping them out of
 * the inner loop is what stops developers from reaching for `--skip`; they run
 * under `pnpm test:strength` and on a CI schedule instead.
 */
export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    exclude: ['src/**/*.slow.test.ts', 'node_modules/**'],
    testTimeout: 30_000,
  },
});
