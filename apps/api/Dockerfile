# API production image.
#
# Multi-stage so the runtime image carries no compiler, no source, and no dev
# dependencies — a smaller image is a smaller attack surface as well as a faster
# deploy. Built from the repository root because pnpm workspace packages live
# outside this directory.

# ── Base ──────────────────────────────────────────────────────────────────────
FROM node:22-alpine AS base
# Prisma's engines need OpenSSL; alpine does not ship it by default.
RUN apk add --no-cache libc6-compat openssl
RUN corepack enable && corepack prepare pnpm@9.15.9 --activate
WORKDIR /app

# ── Dependencies ──────────────────────────────────────────────────────────────
# Manifests are copied before source so this layer is cached across code
# changes: editing a service should not re-run a full install.
FROM base AS deps
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY packages/config/package.json ./packages/config/
COPY packages/engine/package.json ./packages/engine/
COPY packages/contracts/package.json ./packages/contracts/
COPY packages/tokens/package.json ./packages/tokens/
COPY packages/ai/package.json ./packages/ai/
COPY packages/sdk/package.json ./packages/sdk/
COPY apps/api/package.json ./apps/api/
# `--frozen-lockfile` fails the build if the lockfile and manifests disagree,
# rather than silently resolving different versions than were tested.
RUN pnpm install --frozen-lockfile

# ── Build ─────────────────────────────────────────────────────────────────────
FROM deps AS build
COPY tsconfig.base.json turbo.json ./
COPY packages ./packages
COPY apps/api ./apps/api
RUN pnpm --filter @utt/engine build \
 && pnpm --filter @utt/contracts build \
 && pnpm --filter @utt/tokens build \
 && pnpm --filter @utt/ai build \
 && pnpm --filter @utt/api exec prisma generate \
 && pnpm --filter @utt/api build
# Drop dev dependencies from the tree that will be copied forward.
RUN pnpm install --frozen-lockfile --prod

# ── Runtime ───────────────────────────────────────────────────────────────────
FROM base AS runtime
ENV NODE_ENV=production

# Unprivileged user. A container process running as root is one path-traversal
# bug away from writing anywhere on a shared volume.
RUN addgroup -g 1001 -S nodejs && adduser -u 1001 -S api -G nodejs

COPY --from=build --chown=api:nodejs /app/node_modules ./node_modules
COPY --from=build --chown=api:nodejs /app/packages ./packages
COPY --from=build --chown=api:nodejs /app/apps/api/dist ./apps/api/dist
COPY --from=build --chown=api:nodejs /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=build --chown=api:nodejs /app/apps/api/prisma ./apps/api/prisma
COPY --from=build --chown=api:nodejs /app/apps/api/package.json ./apps/api/

USER api
WORKDIR /app/apps/api
EXPOSE 4000

# Liveness only — readiness is checked by the orchestrator against
# /health/ready, so a database blip does not restart every replica at once.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "require('node:http').get('http://127.0.0.1:4000/health',r=>process.exit(r.statusCode===200?0:1)).on('error',()=>process.exit(1))"

# `node` directly rather than through pnpm: PID 1 must be the process that
# receives SIGTERM, or graceful shutdown never runs and in-flight games are cut.
CMD ["node", "dist/main.js"]
