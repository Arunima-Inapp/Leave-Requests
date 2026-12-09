# Tasks

## 1. Container image

- [x] 1.1 Write `Dockerfile`: Node.js 22 base image; install dependencies including better-sqlite3 native build for the container platform; compile TypeScript (`npm run build`); copy `public/` into the image; single `CMD` starting the service (`node dist/index.js`); no page build step. Verify: `docker build` from the repository root succeeds and the image's `node --version` is v22.
- [x] 1.2 Write `.dockerignore` (node_modules, `data/`, `.env`, `.git`, test artifacts) so secrets and the dev database never enter an image. Verify: `docker build` output shows no `node_modules`/`.env` transfer; the built image contains no `.env` file.

## 2. Compose service and configuration template

- [x] 2.1 Write `compose.yaml`: one service; `build:` from the repo root with an overridable `image:`; `restart: unless-stopped`; healthcheck hitting `GET /healthz` on `PORT`; environment interpolated from `.env`; bind-mounted volume for the data directory (default `/data`, matching the runbook's example); ports bound for local QA with a comment that production binds to the internal interface only (ADR-001). Verify: `docker compose config` parses and interpolates a test `.env`.
- [x] 2.2 Write `.env.example`: `DATABASE_FILE`, `HR_EMAILS`, `PORT` with placeholder values and comments on sensitivity (SEC-006), never committing `.env`, `600` permissions. Verify: names match exactly what `src/config.ts` reads and the runbook's §Environment configuration table.
- [x] 2.3 Write `scripts/compose-verify.sh`: a documented, repeatable local script executing the runbook's first-deployment verification (step 6, minus gateway-dependent checks) plus the single-process, persistence and restart checks against a scratch Compose deployment, cleaning up all scratch state afterwards. Verify: script exists and is executable; its checklist covers every spec scenario.

## 3. Local verification (approved scratch containers, removed afterwards)

- [x] 3.1 Build the image via `docker compose build` and start a scratch deployment (`docker compose up -d`) with a test `.env`; verify the container reports healthy and `/healthz` answers `{"status":"ok"}` on the configured `PORT`.
- [x] 3.2 Run `scripts/compose-verify.sh` and record its results: healthy container, 401 `no_user` without headers, single Node process via `docker inspect`, data persistence across stop/remove/start with the same bind-mounted `DATABASE_FILE`, restart after a process kill, and `sqlite3 "$DATABASE_FILE" ".schema leave_request"` showing the CAP-2 DDL.
- [x] 3.3 Execute the recreate sequence locally (update steps 2–5, minus the gateway checks): backup → stop → recreate → verify, confirming schema integrity and no mixed-version window; remove all scratch containers, networks and files afterwards. Verify: recreate succeeds against the same database file; no leftover containers or scratch `.env`.

## Workflow follow-up

- Run the project's test suite via IRIS for the official receipt before the observer gate.
- Archive the change after the observer verdict is COMPLETE.
