# Proposal

## Why

The service built by CAP-1–CAP-4 runs today only as a dev process (`npm run dev`). The team's recorded deployment decision (ADR-003, intake 2026-12-03) is Docker Compose on a single company server, deployed **manually** from `docs/design/deployment-runbook.md` — but no container or compose artifacts exist yet, so there is nothing to deploy and no way to satisfy FR-012 ("one process, one container") or NFR-AVAIL-001's resilience primitives.

## What Changes

- Add a `Dockerfile`: Node.js 22 base image, production dependencies installed with the better-sqlite3 native binding built for the container platform, TypeScript compiled inside the image, `public/` copied in, single-process `CMD`. No page build step, no supervisor, no background jobs.
- Add a `.dockerignore` so `node_modules`, the dev database (`data/`), `.env` (sensitive, SEC-006) and git/test artifacts never enter an image.
- Add `compose.yaml`: exactly one service; `build:` from the repository root with an overridable `image:`; `restart: unless-stopped`; a `healthcheck` against the unauthenticated `GET /healthz`; `DATABASE_FILE`, `HR_EMAILS`, `PORT` interpolated from the server-side `.env`; the SQLite data directory bind-mounted (default `/data`, matching the runbook's `DATABASE_FILE=/data/leaveflow.db` example). A comment documents that production binds the port to the internal interface/gateway network only (ADR-001 single-ingress rule).
- Add `.env.example` with the three variable names, placeholder values, and comments stating `HR_EMAILS` is sensitive (SEC-006), the real `.env` is never committed and gets `600` permissions.
- Add a repeatable local verification script/checklist covering: `docker compose up -d` → healthy, data persistence across container recreate, single-process inspection, and the runbook's first-deployment verification steps.
- **No deployment is executed.** IRIS and this build never deploy; the team runs every deployment by hand per the runbook (ADR-003).

## Capabilities

### New Capabilities

- `container-deployment-artifacts`: the deployment packaging surface of the service — Docker image build, Compose service with resilience primitives (restart policy + healthcheck), configuration template, and conformance of these artifacts to the deployment runbook's procedures.

### Modified Capabilities

- `service-runtime`: no requirement text changes — the runtime already reads `DATABASE_FILE`, `HR_EMAILS`, `PORT` from the environment and answers `/healthz`; this change only packages it. Listed for traceability only; no delta spec is written for it.

## Impact

- **New files (all in repository root):** `Dockerfile`, `.dockerignore`, `compose.yaml`, `.env.example`, `scripts/compose-verify.*` (local verification script).
- **No source code changes:** the image contains CAP-1–CAP-4's service as-is (`src/`, `public/`); future page files (F-002/F-003) reach the container through the existing `public/` copy with no image-structure change.
- **No runtime behaviour change:** the same process, same three environment variables, same `/healthz` contract the existing specs define.
- **Dependencies:** none added; `better-sqlite3` must compile for the container's platform inside the image build.
- **Governance:** implements ADR-003's decisions (single container on Compose, recreate rollout, `restart: unless-stopped`, healthcheck, bind-mounted encrypted-disk volume, no CI/no IRIS deploy); honours ADR-001's single-ingress rule.
