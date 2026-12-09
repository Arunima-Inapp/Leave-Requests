# Proposal

## Why

F-001 must deliver the serving half of FR-002 now: the one-process service (ADR-001) has to map `GET /` and `GET /hr` to static files so that F-002/F-003 can drop page content into `public/` later with zero code changes. Until those features create the files, the designed observable behaviour is 404 (DEP-005) — the scaffold, MIME handling and identity posture are what this change delivers.

## What Changes

- Add `src/static.ts`: a small static-serving scaffold mapping `GET /` → `public/index.html` and `GET /hr` → `public/hr.html`, served as-is by the same process with `text/html` content type and no build step.
- Create the shipped-empty `public/` directory (`.gitkeep`) — page routes return 404 until F-002/F-003 create the files; that 404 is a designed feature, not a gap.
- Register the static routes in `src/index.ts` after the unknown-API catch-all, behind CAP-3's identity middleware (the pages have the same no-anonymous-access posture as the API).
- Add tests: mapping with fixture files (200 + `text/html`), shipped-state 404s, 401 without identity headers even with files present, no directory listing or path traversal, and the NFR-PERF-001 serving-path share (p95 < 500 ms against a 5,000-row seeded database).

## Capabilities

### New Capabilities
- `static-page-serving`: Serving the two page routes (`GET /` → `public/index.html`, `GET /hr` → `public/hr.html`) from `public/` as-is, behind the identity middleware, with absent files yielding the designed 404 and no build step.

### Modified Capabilities

## Impact

- Code: new `src/static.ts`; registration touch in `src/index.ts`; tests in `tests/static.test.ts` (and the perf test alongside). No changes to the identity middleware, data layer or configuration.
- Runtime: no new dependencies — Hono's built-in response primitives are sufficient for two HTML files; MIME handling needs only `text/html` this run.
- Contract for F-002/F-003: they add `public/index.html` / `public/hr.html` and the routes serve them with zero code changes.
- Deployment: none — the same container serves the pages; no nginx, no second container, no asset pipeline.
