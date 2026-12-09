# Design

## Context

The service (CAP-1–CAP-4) is an ESM Node 22 + Hono + better-sqlite3 process: `npm run build` (`tsc`) emits `dist/`, `npm start` runs `node dist/index.js`, static pages come from `public/`. Configuration is exactly `DATABASE_FILE`, `HR_EMAILS`, `PORT` (FR-010). `/healthz` is unauthenticated. Deployment is manual by decision (ADR-003): this change ships only the artifacts `docs/design/deployment-runbook.md` describes; nothing deploys.

## Goals / Non-Goals

**Goals:**

- A `Dockerfile` producing a working single-process image on a Node.js 22 base, including the better-sqlite3 native binding for the container platform, with `public/` inside the image.
- A `compose.yaml` with one service, `restart: unless-stopped`, an unauthenticated `/healthz` healthcheck, `.env` interpolation of the three variables, and a bind-mounted data volume whose default path matches the runbook's `DATABASE_FILE=/data/leaveflow.db` example.
- `.env.example` with the three names, placeholders, and the SEC-006 / never-commit / `chmod 600` guidance.
- A repeatable local verification script covering the runbook's first-deployment verification (step 6, minus the gateway-dependent checks) and the recreate sequence.
- `image:` stays overridable so the runbook's pull path works without editing compose.

**Non-Goals:**

- Executing any deployment; CI pipelines; gateway/TLS/header-stripping configuration; OS disk encryption setup; backup scheduling or monitoring tooling (all per ADR-003 / the runbook, out of scope for this capability).

## Decisions

1. **Base image: `node:22-slim` (Debian bookworm-slim), multi-stage.** Debian slim keeps better-sqlite3's prebuilt binaries working (glibc); Alpine/musl would force a source compile and a different native toolchain for no benefit at this scale. The builder stage installs `python3 make g++` so `npm ci` can fall back to source compilation if no prebuild matches the platform — the native binding is guaranteed either way. The runtime stage copies only production `node_modules`, `dist/` and `public/`, keeping build tooling out of the runtime layer. *Alternatives:* single-stage (larger image, toolchain in production — rejected); `node:22-alpine` (musl native-binding risk — rejected).
2. **Build & run: `npm ci --omit=dev` → `npm run build` → `CMD ["node","dist/index.js"]`.** Exactly one process per the container — no supervisor, no init serving traffic, no background jobs (FR-012, ADR-001). The container runs the compiled output; `tsx` is a dev dependency and never enters the image.
3. **Healthcheck: Node's own `fetch` inside the container** (`node -e "...fetch('http://127.0.0.1:' + process.env.PORT + '/healthz')..."` with a non-200 exit 1). The slim image ships no `curl`/`wget` guaranteed, but Node 22 is always present and the check honours `PORT` from the environment. `/healthz` is used precisely because it is the unauthenticated exemption (implementation note).
4. **Port mapping: `127.0.0.1:${PORT}:${PORT}`** — loopback on the host, so the runbook's `curl -f http://localhost:8080/healthz` works verbatim on the server while the container is not reachable from user networks. A comment in `compose.yaml` states the ADR-001 single-ingress rule (production binds internal interface / gateway network only; the gateway is the sole ingress).
5. **Data volume: host `${DATA_DIR:-./data}` bind-mounted at `/data`.** The container path is fixed at `/data`, matching the runbook's `DATABASE_FILE=/data/leaveflow.db` example so its `sqlite3 /data/leaveflow.db ".schema leave_request"` command works verbatim; the host side stays configurable (the operator points it at the encrypted-disk directory, runbook first-deployment step 2). The SQLite file's WAL sidecars land in the same bind mount automatically.
6. **Environment: compose `${VAR:-default}` interpolation from the server-side `.env`** (compose reads `.env` next to `compose.yaml` automatically, as the runbook describes). Defaults are safe no-ops (empty `HR_EMAILS` refuses HR to everyone — the designed behaviour per the runbook's precondition 4), never secret material.
7. **Verification as a script, not unit tests:** container behaviour is not unit-testable; the runbook's checks are already scripted procedures. `scripts/compose-verify.sh` executes them end-to-end against a local scratch Compose deployment (own `.env`, own data directory), asserting: healthy container, `/healthz` body, `401 no_user` without headers, one process per container, data persistence across stop/remove/start, restart after a kill, and the `leave_request` schema. All scratch state is removed afterwards. The vitest suite is unchanged by this capability (no HTTP/runtime behaviour change).

## Risks / Trade-offs

- [better-sqlite3 prebuild missing for some platform/arch] → build tools (`python3 make g++`) are installed in the builder stage so source compilation succeeds; the image build is the verification.
- [`node -e` healthcheck is heavier than curl] → runs on the healthcheck interval only; a single fetch against a local endpoint is negligible at this scale.
- [Windows host development of the bind mount] → the verification script uses a scratch directory under the repository, removed after each run; production data always lives on the operator's encrypted-disk path, not in the repository.
- [Recreate trade-off] → writes between backup and stop are lost per the runbook's own statement; artifacts only support the ordering, the runbook owns the procedure.

## Migration Plan

Not applicable — no deployed environment exists yet; this change introduces the artifacts the first deployment will use. Rollback for an operator is the runbook's own restore procedure (previous image tag + backup), untouched by this change.

## Open Questions

None — all deployment decisions are settled in ADR-003 and operationalized in the runbook.
