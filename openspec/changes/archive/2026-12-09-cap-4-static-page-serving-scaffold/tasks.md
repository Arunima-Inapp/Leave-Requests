# Tasks

## 1. Static serving scaffold

- [x] 1.1 Implement `src/static.ts` with the route→file map (`/` → `public/index.html`, `/hr` → `public/hr.html`): serve the file with `Content-Type: text/html; charset=utf-8`, return the designed 404 when the file is absent (ENOENT), and a structured 500 for other read errors; verify with `tsc --noEmit`.
- [x] 1.2 Create `public/.gitkeep` so the shipped-empty directory persists in git; verify the directory exists in the tree.

## 2. Registration

- [x] 2.1 Register the static routes in `src/app.ts` after `registerApiRoutes` so they sit behind the identity middleware; verify by booting `createApp()` and checking route order (`/healthz` exempt, `/api/*` catch-all wins, then `/`, `/hr`).

## 3. Tests

- [x] 3.1 Write `tests/static.test.ts`: with fixture files present — 200 + `text/html` on both routes; shipped state (`public/` empty) — 404 on both routes; without identity headers — 401 `no_user` even with files present; `GET /../package.json` and similar traversal paths are not served; verify the full suite passes.
- [x] 3.2 Add the NFR-PERF-001 serving-path test: seed 5,000 `leave_request` rows in the in-memory database, sample `GET /` and `GET /hr` server-side, assert p95 < 500 ms; verify the test passes.
- [x] 3.3 Verify manually per FR-011: start `npm run dev`, place a temporary file in `public/index.html`, `curl -H "X-User-Email: dev@company.example" localhost:3000/` returns it, remove it → 404; record the result.

> 3.3 result (2026-12-09, dev server on port 3199, temp `DATABASE_FILE` in $TEMP): temp file present + valid identity → `HTTP 200`, exact file content, `content-type: text/html; charset=utf-8`; file removed → `HTTP 404 {"code":"not_found"}`; anonymous → `HTTP 401 {"code":"no_user"}`. Temp file removed and server stopped afterwards; the shipped `public/` tree is unchanged.

## Workflow follow-up

- Archive the change after the observer verdict and passing test receipt.
- Integrate: commit on `change/cap-4-static-page-serving-scaffold`, merge `--no-ff` into `plan-v1`.
