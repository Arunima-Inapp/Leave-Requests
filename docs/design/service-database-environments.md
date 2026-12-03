# LeaveFlow Service, Database and Environments (F-001) — Technical Design

| Field | Value |
|---|---|
| Feature | F-001 — LeaveFlow service, database and environments |
| Status | Proposed (for Design gate approval) |
| Date | 2026-12-03 |
| Requirement baseline | `docs/requirement/service-database-environments.md` (v1.0) |
| Source designs | TDD-001 (`docs/sources/TDD-001-leaveflow-technical-design-document/extracted.md`), BRD-001 (`docs/sources/BRD-001-leaveflow-business-requirements-document/extracted.md`) |
| Related FRDs | F-001 (`docs/planning/features/F-001-service-database-environments/frd.md`); F-002/F-003/F-004 are consumers, not inputs |

## Overview

This design stands up the LeaveFlow application foundation: a single Node.js 22 + Hono + TypeScript process that serves two static pages, resolves gateway-injected user identity (X-User-Email / X-User-Name with a `401 no_user` fallback), flags HR officers from the `HR_EMAILS` environment variable, and creates the SQLite `leave_request` table — with its check constraint, two indexes and the conditional-UPDATE integrity guarantee — at start-up. Configuration comes from `DATABASE_FILE`, `HR_EMAILS` and `PORT`. Leave-request endpoint behaviour and page content are deferred to F-002 and F-003.

Deployment is **manual by the team's own decision** (intake, 2026-12-03): Docker Compose on a single server, recreate rollout, production-only ladder, OS-level disk encryption, 99.9% availability target. IRIS produces the code and `docs/design/deployment-runbook.md`; the team runs the container start/updates by hand. These settled decisions are recorded in ADR-003.

## Background / Context

- **Greenfield, no prior baseline.** No openspec changes, no ADR directory, no prior IRIS runs existed when this design was drafted. The clarified requirement document and its sources (TDD-001, BRD-001) are the sole design authority; TDD-001 already specifies the complete architecture and is treated here as the mandated baseline.
- **Governance policy applied** (`baseline-policy.json`): ADRs are mandatory for (a) the new service boundary, (b) the persistence choice, (c) the deployment topology — written as ADR-001/002/003 under `docs/adrs/`. The policy's threat-model rule for new externally-reachable boundaries is satisfied by the STRIDE threat model inside ADR-001, covering the gateway→service identity-header trust path and risk RSK-004 (header spoofing). No customer overlay is active (`customers/active.json` has no customer).
- **The service trusts the network gateway entirely.** The gateway (existing constraint, BRD-001 §8) terminates TLS and injects `X-User-Email` and `X-User-Name` on every request. The service performs no authentication of its own; its job is to resolve identity and role from those headers and to enforce authorization server-side (HR-only endpoints, in later features) independently of the gateway.

## Codebase Discovery Findings

Greenfield — discovery was performed by direct survey of the repository (no codebase-discovery dispatch was required for a greenfield run). Full inventory of what exists today:

| Path | What it is |
|---|---|
| `README.md` | Single heading stub: `# Leave-Requests` |
| `openspec/config.yaml` | OpenSpec config, `schema: spec-driven`, no `context`, no per-artifact rules, **no changes/ directory** — no OpenSpec baseline exists |
| `docs/requirement/service-database-environments.md` | The clarified requirement baseline for this run (v1.0, 2026-12-02) |
| `docs/planning/features/F-001-service-database-environments/frd.md` | This run's FRD (verdict: ready) |
| `docs/planning/features/F-002-employee-leave-requests/frd.md`, `F-003-hr-review-decisions/frd.md`, `F-004-api-test-suite/frd.md` | Future features' FRDs (consumers of this run's outputs) |
| `docs/planning/plan.md`, `docs/planning/plan.json` | Delivery plan |
| `docs/sources/TDD-001-leaveflow-technical-design-document/` | Source technical design (original, extracted, structured) — the design authority for stack, data model, identity, API, deployment |
| `docs/sources/BRD-001-leaveflow-business-requirements-document/` | Source business requirements (original, extracted, structured) |

**There is no application code**: no `package.json`, no `src/`, no `Dockerfile`, no `docker-compose.yml`, no CI configuration, no `docs/adrs/`, no static `public/` assets. Every artifact described below is new work. Two structural implications for later stages:

1. `docs/adrs/` did not exist; ADR-001..003 start the numbering at 001.
2. The service must create its own project scaffold (package.json, tsconfig, `src/`, `public/`, Dockerfile, compose file) — nothing can be assumed to exist.

## Goals

- A service that starts, creates the `leave_request` table with the exact TDD-001 §4 schema, and answers HTTP on the configured `PORT` (FR-001, FR-003, FR-010).
- Identity and role resolved on every request: email and name from gateway headers, `401 {code: "no_user"}` when the email header is absent, `is_hr` from `HR_EMAILS` membership (FR-007, FR-008, FR-009).
- A data layer where a decided request cannot be changed again (FR-013, BR-001), enforced by a single conditional `UPDATE ... WHERE status = 'pending'`.
- A development environment (`npm run dev`, headers set by hand) and a production configuration (one process, one container, no background jobs, no page build step) (FR-011, FR-012).
- Static page serving scaffold only — `GET /` and `GET /hr` mapped to static files that F-002/F-003 will create (FR-002).
- A deployment the team executes by hand from `docs/design/deployment-runbook.md`, per their 2026-12-03 decisions.

## Non-Goals

- Leave-request endpoint behaviour: `POST /requests`, `GET /requests/mine`, cancel, approve, reject (F-002, F-003). Only `GET /me` is in scope, as the observable surface of identity resolution (see Proposed Design).
- Web page content and experience — only the static file serving scaffold (F-002/F-003).
- Sign-in, leave balances, public holidays, payroll integration, email notifications, line-manager approval (BRD-001 §3).
- CI pipeline — none is planned (FRD line 63); deployment is manual.
- IRIS-driven deployment — the team deploys themselves (intake answer, 2026-12-03); the runbook replaces an IRIS deployment plan.
- End-to-end tests (TDD-001 §7 explicitly excludes them).
- Any migration tooling (deliberately absent per TDD-001 §4; risk tracked as RSK-005).

## Proposed Design

### Process and module layout

One Node.js 22 process in one container, per TDD-001 §2. TypeScript throughout. Proposed module layout (all new):

```
src/
  index.ts        entry point: load config → open DB → create schema → register middleware → serve
  config.ts       reads DATABASE_FILE, HR_EMAILS, PORT; validates and logs the effective (redacted) values
  db.ts           better-sqlite3 open, pragmas, schema creation (CREATE ... IF NOT EXISTS), query helpers
  identity.ts     Hono middleware: header resolution, 401 no_user, is_hr flag; exposes c.var.user
  routes.ts       GET /api/me (this run); error envelope {code, message}; 404 for other /api paths
  static.ts       static file serving for / (index.html) and /hr (hr.html) from public/
public/           empty scaffold — files arrive with F-002/F-003 (DEP-005)
Dockerfile        Node 22 base image, single process
compose.yaml      production: single service, restart policy, healthcheck, env + bind-mounted data volume
```

### Start-up sequence (FR-010, FR-003, RS-004)

1. `config.ts` reads the three environment variables. Defaults for developer convenience: `PORT=3000`, `DATABASE_FILE=data/leaveflow.db` (relative to the working directory; the parent directory is created if missing), `HR_EMAILS=""` (no HR officers). Production sets all three explicitly via the compose environment (runbook).
2. `db.ts` opens the SQLite file with better-sqlite3 and sets pragmas: `journal_mode = WAL` (readers do not block the single writer), `busy_timeout = 5000`.
3. Schema creation, idempotent: `CREATE TABLE IF NOT EXISTS leave_request (...)`, then `CREATE INDEX IF NOT EXISTS` for both indexes. A first start on an empty `DATABASE_FILE` therefore produces the full schema (RS-004); later starts are no-ops.
4. `index.ts` registers the identity middleware on every route except the health endpoint, mounts routes and static serving, and listens on `PORT`.
5. The service logs a start-up line in structured JSON to stdout, then serves.

### Identity middleware (FR-007, FR-008, FR-009; RS-001..003; SEC-001, SEC-002)

- Applied to **every route except `GET /healthz`**. `GET /healthz` is unauthenticated by design: the container healthcheck and the team's uptime probes (runbook) cannot supply user headers. This is the documented single exception to NFR-SEC-001.
- Missing or empty `X-User-Email` → `401 {"code": "no_user", "message": ...}`. Nothing else about the request is processed (SEC-001: no anonymous access).
- Present email → user context `{ email, name, isHr }` attached to the request context. `name` comes from `X-User-Name` when present, otherwise `null` — the gateway is specified to set both headers (ASM-001), so a missing name is logged as a warning; how the UI displays a nameless user is a decision for F-002's page work.
- `isHr` is true when the resolved email exactly matches an entry in the comma-separated `HR_EMAILS` value (entries trimmed of surrounding whitespace; comparison is exact-string, case-sensitive). The empty/absent `HR_EMAILS` means nobody is HR.
- `GET /api/me` returns `{ email, name, isHr }` — the minimal, in-scope endpoint that makes identity resolution observable and testable (RS-002, RS-003). All other `/api` paths return `404 {"code": "not_found"}` until F-002/F-003.

### Static page scaffold (FR-002)

- `GET /` serves `public/index.html`, `GET /hr` serves `public/hr.html`, served as-is by the same process (Hono static serving). No bundling, no transpiling, no asset pipeline (architecture driver: no page build step).
- `public/` ships empty in this run: `GET /` and `GET /hr` return `404` until F-002/F-003 create the files (DEP-005 records exactly this). The serving scaffold, MIME handling and route mapping exist and are testable now.
- Static routes sit behind the identity middleware like every other route — the gateway sets user headers on page requests too, so the pages have the same no-anonymous-access posture as the API.

### Data model (FR-003..FR-006, BR-002..BR-005; RS-004)

Concrete DDL created at start-up (translating the logical schema in TDD-001 §4):

```sql
CREATE TABLE IF NOT EXISTS leave_request (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_email   TEXT NOT NULL,
  employee_name    TEXT NOT NULL,
  type             TEXT NOT NULL CHECK (type IN ('annual','sick','unpaid')),
  start_date       TEXT NOT NULL,
  end_date         TEXT NOT NULL,
  reason           TEXT,
  status           TEXT NOT NULL DEFAULT 'pending'
                   CHECK (status IN ('pending','approved','rejected','cancelled')),
  created_at       TEXT NOT NULL,            -- ISO-8601 UTC
  decided_by       TEXT,
  decided_at       TEXT,
  decision_comment TEXT,
  CHECK (end_date >= start_date)
);
CREATE INDEX IF NOT EXISTS idx_leave_request_employee ON leave_request (employee_email, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_leave_request_status   ON leave_request (status, created_at);
```

- The `type` and `status` enumerations encode BR-003 and BR-004 at the schema level, so an out-of-range value cannot be inserted regardless of endpoint logic. BR-002 is the `end_date >= start_date` check (FR-004).
- `reason` length (max 200 chars, BR-005) is **not** a schema constraint: TDD-001 §5 places that validation in the endpoint layer (`422 invalid_request`, F-002), and the only schema check the sources define is the date check. Schema and endpoint therefore match the sources exactly.
- All statements are parameterized/prepared — no user-controlled string concatenation into SQL (baseline policy `parameterized-queries-only`).

### Data integrity: the conditional UPDATE (FR-013; BR-001; NFR-INTEG-001)

Status transitions are a single conditional statement, established in this run and reused verbatim by F-003:

```sql
UPDATE leave_request
   SET status = ?, decided_by = ?, decided_at = ?, decision_comment = ?
 WHERE id = ? AND status = 'pending';
```

`db.changes === 0` means the row was not pending (or does not exist). A decided request — approved, rejected or cancelled — can never be modified by a second status update (BR-001: decided requests cannot be edited or deleted). Whether `0 changes` means *not pending* or *not found* is distinguished by a preceding `SELECT` at the endpoint layer; that is F-002/F-003 logic, noted here so the pattern is unambiguous.

### Configuration (FR-010, FR-011, FR-012)

| Variable | Meaning | Dev default | Production |
|---|---|---|---|
| `DATABASE_FILE` | Path of the SQLite file | `data/leaveflow.db` | bind-mounted volume path, e.g. `/data/leaveflow.db` |
| `HR_EMAILS` | Comma-separated HR officer emails; sensitive (SEC-006) | `""` | set in the compose environment / `.env` file, never committed |
| `PORT` | HTTP listen port | `3000` | set explicitly (e.g. `8080`), mapped through the gateway |

Environment parity: same codebase, only these three variables differ between development and production (requirement: Recommended). `HR_EMAILS` is treated as a secret: stored in the server-side `.env` with restricted file permissions, never in the repository, never logged (RSK-003; baseline `no-hardcoded-secrets`).

### Observability minimum (baseline `observability-minimum-for-new-services`)

- `GET /healthz` → `200 {"status":"ok"}` unauthenticated; the compose healthcheck and the runbook's availability probes use it.
- Structured JSON logs to stdout (baseline default log format): start-up with redacted config, per-request line (`method`, `path`, `status`, `duration_ms`, `isHr`), and failure paths (schema creation failure, DB open failure → non-zero exit). **Employee emails and names are never logged** — employee leave data is internally sensitive (SEC-007) and the baseline forbids sensitive personal data in logs; `isHr` (a boolean) is the only identity-derived field logged.

## Alternatives Considered

| Option | Why not chosen |
|---|---|
| Separate frontend and API deployments (SPA + API service) | Contradicts the mandated single-process/one-container model (TDD-001 §2); the pages are static files with no build step, so a second service buys nothing |
| nginx or another reverse proxy inside the container for static files | A second process in the container violates "one process"; Hono serves static files adequately for two pages |
| Migration tool from day one | Explicitly absent per TDD-001 §4; tracked as RSK-005 with a stated trigger (implement one before the first schema change) |
| PaaS or container-orchestrator hosting (DEC-001 options b/c) | The team decided (2026-12-03 intake): Docker Compose on a single server, deployed manually — recorded in ADR-003 |
| Blue-green or canary rollout | Requires either two live instances against one SQLite file or a traffic-splitting router; with a single instance and a single data file, recreate (stop old, start new) is the safe, simple fit — the team's decision, in ADR-003 |
| SQLite built-in encryption (SEE/SQLCipher) | better-sqlite3 does not ship either; a custom build would diverge from the mandated stack. OS-level disk encryption was chosen instead (DEC-002, ADR-003) |
| Service-level authentication (sessions/JWT) | Duplicates what the corporate gateway already provides; the sources mandate gateway-injected identity (TDD-001 §3, BRD-001 §8) |

## Data Model / API Changes

- **New table** `leave_request` — DDL above. The only business entity in this run.
- **New API surface (this run)**: `GET /api/me` → `{ email, name, isHr }`; error envelope `{"code": string, "message": string}` on all error responses (TDD-001 §5). Everything else under `/api` returns `404 not_found` until F-002/F-003.
- **New routes**: `GET /` and `GET /hr` static mapping; `GET /healthz` health endpoint.
- No changes to any existing system — greenfield.

## Non-Functional Requirements

Carried forward from the requirement document's NFR table (`docs/requirement/service-database-environments.md` §Non-Functional Requirements). These are the targets QA resolves its SLOs against.

| Category | Target | Measured how | Source |
| --- | --- | --- | --- |
| Latency (NFR-PERF-001) | `GET /` and `GET /hr` (static serving path) return in **p95 < 500 ms server-side**, and under **2 s end-to-end from a browser on the company network**, with 5,000 `leave_request` rows present. Note: full page-load time is fully measurable only once F-002/F-003 deliver page content; this run validates the serving path and the DB-scale condition | Automated test against a 5,000-row seeded database (serving path, p95); manual browser check at acceptance | stated (2 s, 5,000 rows); 500 ms serving-path budget inferred as this run's measurable share |
| Data integrity (NFR-INTEG-001) | `UPDATE ... WHERE status = 'pending'` on a decided row (approved/rejected/cancelled) affects **exactly 0 rows**, in every case | Unit test against in-memory SQLite: seed a decided row, attempt the conditional update, assert `changes === 0` | stated |
| Availability (NFR-AVAIL-001) | **99.9% monthly uptime** (≈ ≤ 43 min downtime/month) | Uptime tracking by the team against the service's `GET /healthz` probe, per the runbook's monitoring guidance; deployment topology and restart policy per ADR-003 | clarified (team intake, 2026-12-03; was "Recommended – Open" in the requirement document) |
| Security (NFR-SEC-001) | **0 requests served without `X-User-Email`** — every route except the documented `/healthz` exception returns `401 {"code":"no_user"}` when the header is absent | Automated test hitting every mounted route without the header, asserting 401 + code | stated (`/healthz` exception inferred — a healthcheck cannot authenticate; documented in Proposed Design) |

Scale context carried from the requirement document: up to 5,000 requests (BRD-001 §6), one company, no multi-tenancy — the design assumes no concurrent-writer contention (ASM-004/005) and QA's load run validates that assumption at the stated volume.

## Testing Strategy

Per TDD-001 §7 — API tests against an **in-memory SQLite database** (`:memory:`), no end-to-end tests:

- **Start-up / schema (FR-003..FR-006, RS-004)**: boot the service against a fresh in-memory DB; assert the table exists with the exact columns, both check constraints and both indexes (inspect `sqlite_master`).
- **Check constraint (FR-004, BR-002)**: insert with `end_date < start_date` → constraint violation; invalid `type`/`status` → constraint violation.
- **Identity (FR-007..FR-009, RS-001..003, SEC-001)**: no `X-User-Email` → 401 `no_user` on every non-health route; with headers → context populated; `isHr` true/false per `HR_EMAILS` membership, including empty-list and surrounding-whitespace cases.
- **Integrity (FR-013, NFR-INTEG-001, BR-001)**: the conditional UPDATE on a decided row affects 0 rows.
- **Static scaffold (FR-002)**: route mapping returns the file when present and 404 when absent (files do not exist yet — that 404 is itself the expected behaviour this run).
- **Configuration (FR-010)**: all three variables read and honoured at start; missing/invalid values produce the designed defaults or a logged failure.
- **Manual verification in development (FR-011)**: `npm run dev`, then curl with hand-set `-H "X-User-Email: ..."` headers.

F-004 (API test suite) formalizes the endpoint-level suite later; this run's tests cover its infrastructure share.

## Rollout Plan

1. **Build** (IRIS, this run): scaffold the project, implement everything above, ship `Dockerfile`, `compose.yaml`, `.env.example`, and the empty `public/` scaffold; write the tests.
2. **Design gate**: this package (TDD + ADR-001..003 + runbook) approved by the human.
3. **Deployment** (manual, team): follow `docs/design/deployment-runbook.md` — Docker Compose on the single server, recreate strategy. No CI, no IRIS-driven deploy.
4. **First production start**: creates the `leave_request` table on the server's encrypted disk (RS-004 satisfied in production by the runbook's verification step).
5. **Later features** build on this foundation: F-002/F-003 add the endpoints and page content into the scaffold; F-004 adds the full API test suite. No migration of any existing system (greenfield).

## Risks & Mitigations

| Risk | Mitigation in this design |
|---|---|
| RSK-001 SQLite file corruption — no backup | Runbook step: back up the file (via `sqlite3 .backup` or stopped-container copy) before every update, and on a schedule; backup policy value remains an open question below |
| RSK-002 synchronous better-sqlite3 I/O blocks the event loop | Accepted at the stated scale (one company, ≤ 5,000 requests, NFR-PERF-001 workload); WAL mode reduces reader/writer contention; NFR-PERF-001 measurement will surface any blocking |
| RSK-003 HR_EMAILS leak enables role escalation | Treated as a secret: `.env` with restricted permissions, never committed, never logged; runbook security checklist |
| RSK-004 Gateway header spoofing | Threat model in ADR-001: gateway must strip/overwrite client-supplied `X-User-*` headers; service reachable only through the gateway (port bound to the internal interface); runbook preconditions make this a deployment gate |
| RSK-005 Schema evolution unsupported | Deliberate (no migration tool, TDD-001 §4); ADR-002 records the trigger: build a migration path before the first schema change |
| RSK-006 Single-file SQLite cannot scale horizontally | Accepted for one company; ADR-002 records the migration-away path (Postgres) should growth require it |
| RSK-007 Overlap detection not in this run's table layer | Correct per scope — overlap is endpoint logic (F-002, `409 overlap`); the schema and conditional-UPDATE pattern here are compatible with it |
| Recreate rollout = downtime per update | Accepted by the team within the 99.9% budget (≤ 43 min/month); runbook makes updates short and scripted by hand |

## Open Questions

Non-blocking for this design gate; each names its owner and what it blocks.

1. **Backup policy** (owner: DevOps/Operations) — runbook prescribes a default (backup before every update + scheduled copy); the acceptable data-loss window (requirement open question 9) is still unset. Blocks nothing in this run; finalizes the runbook's schedule.
2. **Monitoring/alerting specifics** (owner: Operations) — requirement open questions 6/8. The runbook provides minimal uptime probing for the 99.9% target; full observability expectations remain open.
3. **Production `HR_EMAILS` value** (owner: HR) — DEC-005: set at deployment time as an environment variable (decision made); the actual list is supplied by HR before the first production start (runbook precondition).
4. **Data classification** (owner: Security/Product Owner) — DEC-003 remains open; this design treats employee leave data as internally sensitive throughout (no PII in logs, encryption at rest, gateway-only access).
5. **Supported browsers / accessibility target** (owner: Product Owner) — irrelevant to this run's scaffold; must be settled before F-002's page work.
6. **Operational ownership** (owner: Product Owner) — who responds to incidents on the single server; the runbook is written for "the team" pending a named owner.

## Requirement Traceability

| Requirement ID | Covered by |
|---|---|
| FR-001 (Node 22 + Hono + TS) | Proposed Design — Process and module layout; ADR-001 |
| FR-002 (static pages served) | Proposed Design — Static page scaffold; Testing Strategy |
| FR-003 (table at start-up) | Proposed Design — Data model; Start-up sequence; Testing Strategy |
| FR-004 (check end ≥ start) | Data model DDL; Testing Strategy |
| FR-005 (index employee, created_at desc) | Data model DDL; Testing Strategy |
| FR-006 (index status, created_at) | Data model DDL; Testing Strategy |
| FR-007 (401 no_user) | Identity middleware; NFR-SEC-001 row; ADR-001 threat model |
| FR-008 (email/name resolution) | Identity middleware |
| FR-009 (HR flag from HR_EMAILS) | Identity middleware; ADR-001 (server-side authorization) |
| FR-010 (three env vars) | Configuration; runbook §Environment configuration |
| FR-011 (npm run dev, headers by hand) | Configuration (dev defaults); Testing Strategy (manual verification) |
| FR-012 (one process/container, no background jobs, no page build) | Process and module layout; ADR-001; ADR-003; runbook |
| FR-013 (conditional UPDATE) | Data integrity section; ADR-002; Testing Strategy |
| SEC-001 (no anonymous access) | Identity middleware; NFR-SEC-001; ADR-001 |
| SEC-002 (HR flag restricts HR endpoints) | Identity middleware (flag); enforcement at endpoints is F-002/F-003 (noted, not omitted) |
| SEC-003 (only HR sees/decides others' requests) | Endpoint-level in F-002/F-003; authorization posture recorded in ADR-001 |
| SEC-004 (encryption at rest) | Decided: OS-level disk encryption (DEC-002); ADR-003; runbook §Encryption at rest |
| SEC-005 (TLS at gateway) | ADR-001 (assumption ASM-003); runbook precondition |
| SEC-006 (HR_EMAILS sensitive) | Configuration; runbook security checklist |
| SEC-007 (leave data internally sensitive) | Observability (no PII in logs); ADR-001 threat model; Open Question 4 |
| NFR-PERF-001 / NFR-INTEG-001 / NFR-AVAIL-001 / NFR-SEC-001 | NFR table above (measurable targets) |
| BR-001 (decided requests immutable) | Data integrity section; ADR-002 |
| BR-002..BR-005 (dates, type, status, reason) | Data model DDL and validation notes |
| RS-001..RS-004 | Testing Strategy maps each to a test |
| DEC-001 (hosting) | Settled by intake 2026-12-03 → ADR-003 + runbook |
| DEC-002 (encryption) | Settled: OS-level disk encryption → ADR-003 + runbook |
| DEC-004 (availability) | Settled: 99.9% → ADR-003 + runbook §Availability |
| DEC-005 (HR_EMAILS mechanics) | Settled: environment variable at deployment → Configuration + runbook |
