/**
 * Brings jest-dom's matcher types into the TypeScript program.
 *
 * Importing the matchers in `vitest.setup.ts` registers them at runtime, but
 * that file is outside `tsconfig.json`'s `include`, so `tsc` never sees the
 * module augmentation and reports `toBeInTheDocument` as missing. This
 * reference lives under `src/` specifically so it is picked up.
 */
/// <reference types="@testing-library/jest-dom" />
