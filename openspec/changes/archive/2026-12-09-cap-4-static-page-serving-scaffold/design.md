# Design

## Context

The app is a single Hono process (`src/app.ts` `createApp`) whose middleware order is already fixed: request logger → identity middleware (`app.use("*")`, exempts exactly `GET /healthz`) → `/healthz` → API routes (`/api/me` + unknown-API 404 catch-all). `src/index.ts` has a marked CAP-4 slot. `public/` does not exist yet; it must ship empty (DEP-005). Tests run with `tsx --test` against the Node test runner, exercising the app via `createApp().fetch` with a real in-memory SQLite database where needed. See proposal.md for motivation and specs/ for the requirements.

## Goals / Non-Goals

**Goals:**

- Two page routes served from files in `public/`, as-is, with `text/html` content type.
- `public/` ships empty; absent files yield the designed 404 (not an error, not a listing).
- Static routes sit behind the identity middleware — 401 `no_user` without headers.
- The mapping is a single table so F-002/F-003 extend it without touching middleware.
- Serving-path latency measured (p95 < 500 ms) against a 5,000-row seeded database.

**Non-Goals:**

- Page content, styling, client JS, caching headers beyond defaults, SPA routing, asset fingerprinting (F-002/F-003 own content; none needed for two pages).
- Any API route change (CAP-3 owns `/api/*`).
- A general-purpose static server — exactly two page routes, no wildcard file serving.

## Decisions

- **Direct file reads over a fixed map, not Hono's `serveStatic` middleware.** The `@hono/node-server`/Hono `serveStatic` helper is geared to mounting a directory tree; here two exact routes map to two exact files, the routes must stay behind the identity middleware by registration order, and the shipped state must 404 cleanly when a file is absent. A small module (`src/static.ts`) that reads the mapped file with `fs/promises`, answers `200` + `text/html` on success, and returns `404 not_found` (HTML-agnostic, envelope-style JSON like the API's catch-all, since the page itself does not exist) covers every spec scenario with no dependency and no wildcard traversal surface. Alternative rejected: `serveStatic` for the whole `public/` tree — it would serve arbitrary files under `/` and its root option interacts with the identity middleware's catch-all ordering; the two-file map is narrower and matches the spec.
- **`c.body()` with an explicit `Content-Type: text/html; charset=utf-8`** rather than a generic MIME lookup: the spec scopes MIME handling to `text/html` this run; a two-entry map needs no mime-db dependency.
- **Path safety by construction**: the route→file map is static code; request paths never reach the filesystem, so traversal (`GET /../package.json`) cannot read anything — asserted in tests as a route-level 404 (unmatched path), not by sanitizing user input.
- **Registration order unchanged**: `registerStaticRoutes(app)` is called in `createApp` after `registerApiRoutes`, so identity middleware still gates `/` and `/hr` and the API catch-all still wins for `/api/*`.
- **Perf test in-process**: the NFR-PERF-001 serving-path test samples `app.fetch` (server-side share, as the decomposition scopes it) after seeding 5,000 rows into the in-memory database, computing p95 over the samples. Full end-to-end 2 s budget is deferred to F-002/F-003 content, per the design document's own note.

## Risks / Trade-offs

- [Only two exact routes are served; a future static asset (CSS/JS) needs a map entry] → accepted; the map is one table in one module, and F-002/F-003 own any extension.
- [File read errors (permissions, disk) surface as 500] → a failed read is not "absent": it is logged via the structured logger and answered 500; only a missing file (ENOENT) maps to the designed 404, so a real fault is not masked as the shipped-state behaviour.
- [p95 measured in-process lacks network time] → intentional: the design document scopes this run's measurable share to the serving path; the end-to-end budget is re-measured at acceptance with real content.

## Migration Plan

None required — additive routes in the same process; rollback is reverting the change. `public/.gitkeep` ships so the directory persists in git.

## Open Questions

None.
