# Proposal

## Why

LeaveFlow (F-001) is a greenfield internal service with no project scaffold yet. This change establishes the mandated runtime foundation — Node.js 22 + Hono + TypeScript, validated environment-variable configuration, structured JSON logging, and a running single process that answers HTTP — so every later capability (data layer, identity, static pages, containerization) builds on it.

## What Changes

- Create the project scaffold: `package.json` (Node 22 engines pin, dependencies `hono` and `better-sqlite3`, dev tooling including TypeScript and a test runner that runs API tests against in-memory SQLite), npm scripts `dev`, `start`, `build`, `test`, and a strict `tsconfig.json` compiling `src/`.
- Implement `src/config.ts`: reads `DATABASE_FILE`, `HR_EMAILS`, `PORT` from the environment only (no config files); applies developer defaults (`PORT=3000`, `DATABASE_FILE=data/leaveflow.db`, `HR_EMAILS=""`); parses `HR_EMAILS` into a trimmed, exact-match list; creates the `DATABASE_FILE` parent directory if missing; exports one validated config object consumed by all later modules.
- Implement a structured JSON logger (start-up, per-request, failure lines) that redacts `HR_EMAILS` (count/presence only, never the raw list) and never logs employee emails or names (SEC-007).
- Implement `src/index.ts`: the single Node.js process entry point that loads config, mounts the Hono app (middleware/routes slots follow in later capabilities), serves `GET /healthz` → `200 {"status":"ok"}` unauthenticated, listens on `PORT`, logs one redacted structured start-up line, and exits non-zero with a structured error on start-up failure.
- Establish the test harness so CAP-2..CAP-4 can add tests: API tests run against in-memory SQLite per the testing strategy.

## Capabilities

### New Capabilities

- `service-runtime`: the running service process — single-process Node.js 22 + Hono + TypeScript entry point, environment-variable configuration contract, structured JSON logging with redacted sensitive configuration, and the unauthenticated `/healthz` endpoint.

### Modified Capabilities

(none — greenfield project, no existing specs)

## Impact

- New code: `package.json`, `tsconfig.json`, `src/config.ts`, `src/logger.ts`, `src/index.ts`, tests.
- New dependency installs in `node_modules` (`hono`, `better-sqlite3`, TypeScript, test runner) — project-local only.
- No existing code, APIs or systems are affected (greenfield). The config contract and logger helper defined here are consumed by later capabilities; no database, identity or static-route behaviour is introduced in this change.
