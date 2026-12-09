# syntax=docker/dockerfile:1
#
# LeaveFlow production image (FR-012, ADR-001/003): exactly one Node.js
# process in one container, no background jobs, no page build step.

# ---- Build stage: toolchain + dependencies + TypeScript compile ----
FROM node:22-slim AS build
WORKDIR /app
# Toolchain so better-sqlite3 can compile from source when no prebuilt binary
# matches this platform/arch; its install script uses a prebuild when available.
RUN apt-get update \
    && apt-get install -y --no-install-recommends python3 make g++ \
    && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json tsconfig.json ./
COPY src ./src
# Full install (native binding + dev deps needed for tsc), compile, then
# prune to production dependencies so the runtime layer carries no tooling.
RUN npm ci && npm run build && npm prune --omit=dev

# ---- Runtime stage: production dependencies + compiled output only ----
FROM node:22-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json package-lock.json ./
COPY public ./public
# Documentation only; the actual port comes from the PORT environment variable.
EXPOSE 8080
# Single process (no supervisor, no init daemon): the service handles
# SIGINT/SIGTERM itself and exits; the compose restart policy handles recovery.
CMD ["node", "dist/index.js"]
