#!/usr/bin/env node
/**
 * Puts environment files where each tool expects them.
 *
 * The repository keeps one real `.env` at the root so shared secrets exist in
 * exactly one place. Two tools cannot be told to look there:
 *
 *  - **Prisma** searches beside the schema and in the working directory, and
 *    does not walk up to a monorepo root. `apps/api/.env` is therefore a
 *    symlink to the root file rather than a copy — a copy is the thing that
 *    drifts and then produces "works in the API, fails in migrate".
 *  - **Next.js** only exposes `NEXT_PUBLIC_*` from its own app directory, so
 *    `apps/web/.env.local` holds the handful of genuinely public values. No
 *    secret belongs in it: everything there is compiled into the browser bundle.
 *
 * Safe to re-run. Nothing already present is overwritten.
 */
import { copyFileSync, existsSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const created = [];

const rootEnv = resolve(root, '.env');
if (!existsSync(rootEnv)) {
  copyFileSync(resolve(root, '.env.example'), rootEnv);
  created.push('.env  (fill in AUTH_SECRET — see below)');
}

const apiEnv = resolve(root, 'apps/api/.env');
if (!existsSync(apiEnv)) {
  try {
    symlinkSync('../../.env', apiEnv);
    created.push('apps/api/.env  → symlink to root .env');
  } catch {
    // Windows without developer mode cannot symlink; fall back to a copy and
    // say so, because a copy is a file that can now drift.
    copyFileSync(rootEnv, apiEnv);
    created.push('apps/api/.env  (COPY — keep it in step with the root .env)');
  }
}

const webEnv = resolve(root, 'apps/web/.env.local');
if (!existsSync(webEnv)) {
  writeFileSync(
    webEnv,
    [
      '# Public values only. Everything here is compiled into the browser bundle.',
      'NEXT_PUBLIC_API_URL=http://localhost:4000',
      'NEXT_PUBLIC_ALLOW_INDEXING=false',
      '',
    ].join('\n'),
  );
  created.push('apps/web/.env.local');
}

if (created.length === 0) {
  console.info('environment files already in place');
} else {
  console.info('created:\n  ' + created.join('\n  '));
}

const secret = /^AUTH_SECRET=.{32,}$/m.test(
  (await import('node:fs')).readFileSync(rootEnv, 'utf8'),
);
if (!secret) {
  console.info('\nAUTH_SECRET is not set. Generate one with:\n  openssl rand -base64 48');
}
