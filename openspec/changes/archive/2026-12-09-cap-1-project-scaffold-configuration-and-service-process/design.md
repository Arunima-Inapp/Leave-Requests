# Design

## Context

Greenfield scaffold, governed by ADR-001 (single-process Hono service behind the network gateway) and the technical design (`docs/design/service-database-environments.md`, TDD-001). The stack is mandated, not chosen: Node.js 22, Hono, TypeScript, better-sqlite3. Everything at runtime comes from three environment variables; no config files. The start-up sequence the later capabilities extend is: config → (DB open, CAP-2) → schema (CAP-2) → middleware (CAP-3) → routes/static (CAP-3/4) → serve.

## Goals / Non-Goals

**Goals:**

- One validated config object exported from a single module (`config.ts`); no other module ever reads `process.env`.
- A structured JSON logger every later capability logs through.
- A Hono application instance later capabilities mount middleware and routes onto.
- Start-up failure paths (unusable config) log a structured error and exit non-zero.
- A test harness API tests run against in-memory SQLite.

**Non-Goals:**

- SQLite opening, pragmas, schema, query helpers (CAP-2).
- Identity middleware, `GET /api/me`, 401 handling (CAP-3).
- Static routes `/` and `/hr`, error envelope, unknown-API 404 (CAP-4).
- Dockerfile, `compose.yaml`, `.env.example` (CAP-5).
- No `.env` loader in application code — compose interpolates `.env` into the container environment; developers export variables by hand.

## Decisions

- **Module layout**: `src/config.ts` (config contract), `src/logger.ts` (structured logging helper), `src/index.ts` (entry point). Kept minimal so the documented start-up sequence slots in without restructuring: `index.ts` calls config, then DB open (lands with CAP-2), then middleware/routes, then listens.
- **Configuration**: read the three variables once at start-up, apply dev defaults (`PORT=3000`, `DATABASE_FILE=data/leaveflow.db`, `HR_EMAILS=""`), parse `HR_EMAILS` into a trimmed, exact-match (case-sensitive) list, create the `DATABASE_FILE` parent directory if missing, then freeze the validated object. Alternative considered — a config library (dotenv/env-schema): rejected, three variables need no dependency and `.env` loading is explicitly excluded.
- **Logging**: plain `console.log(JSON.stringify(...))` to stdout — structured lines, no logger dependency. Sensitive redaction is a logger concern: `HR_EMAILS` is logged as presence/count only, never the raw list; employee emails and names are never logged fields. Per-request line is wired here so CAP-3 can add the `isHr` field.
- **Server**: Node's `http` via Hono's built-in adapter (`@hono/node-server`), started in-process; single process, no worker threads, no clustering.
- **Test runner**: Node.js built-in test runner (`node --test`) with `tsx` for TypeScript execution — zero extra test framework, native support for subtests and TAP/structured output, and in-memory SQLite (`:memory:`) works by passing the path via `DATABASE_FILE` when CAP-2 lands. Alternative considered — Vitest/Jest: heavier, and the project's tests are plain API-level assertions.
- **TypeScript execution**: `tsx` for both `dev` (with `--watch`) and `test`; `build` emits `dist/` with `tsc` so `start` can run compiled JS in production without a dev toolchain. No bundler — the one-process model with no page build step needs none.

## Risks / Trade-offs

- [better-sqlite3 is a native module; its ABI must match Node 22] → Declare it now (CAP-1) so the version is pinned and compiled once; CAP-2 verifies it loads.
- [`tsx`/dev tooling in production path] → `npm start` runs compiled `dist/` output; `tsx` is a devDependency only.
- [Structured logging without a library may drift as capabilities add fields] → All logging goes through the single `logger.ts` helper exported here; later capabilities never `console.log` directly.
- [Config parse failure handling] → Invalid `PORT` (non-numeric) or unusable `DATABASE_FILE` path logs a structured error and exits non-zero at start-up, per spec.

## Migration Plan

Greenfield — nothing to migrate. Rollback: delete the new files; no external system touched.

## Open Questions

None.
