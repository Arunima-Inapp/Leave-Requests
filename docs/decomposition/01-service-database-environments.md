# Feature Decomposition: LeaveFlow F-001 — Service, Database and Environments

**Format version:** 1
**Requirement:** docs/requirement/service-database-environments.md

## Summary

This increment decomposes F-001, the LeaveFlow infrastructure foundation: a single Node.js 22 + Hono + TypeScript process that serves two static-page routes and `GET /api/me`, creates the SQLite `leave_request` table at start-up (both column-level CHECKs, the `end_date >= start_date` check, two indexes, no migration tool), resolves gateway-injected identity (`X-User-Email` / `X-User-Name`, `401 no_user` fallback, `isHr` from `HR_EMAILS`), and runs in development (`npm run dev`, identity headers set by hand) and production (Docker Compose on a single server, deployed manually by the team per ADR-003 and `docs/design/deployment-runbook.md`). Leave-request endpoint behaviour and page content are deferred to F-002/F-003; the API test suite is formalized in F-004.

## Source Documents

- `docs/requirement/service-database-environments.md` — clarified requirement baseline (v1.0, 2026-12-02): FR-001..FR-013, BR-001..BR-005, RS-001..RS-004, SEC-001..SEC-007, NFR-INTEG-001/NFR-SEC-001/NFR-PERF-001/NFR-AVAIL-001, DEC-001..DEC-005.
- `docs/design/service-database-environments.md` — approved TDD for this run (2026-12-03): module layout, start-up sequence, DDL, conditional-UPDATE pattern, configuration table, observability minimum, testing strategy.
- `docs/adrs/001-single-process-service-gateway-identity.md` — single-process Hono service, gateway-injected identity, STRIDE threat model.
- `docs/adrs/002-sqlite-better-sqlite3-persistence.md` — SQLite/better-sqlite3, start-up schema creation, no migration tool, conditional UPDATE.
- `docs/adrs/003-deployment-topology-compose-single-server.md` — Docker Compose single server, recreate rollout, manual deployment, OS-level encryption, 99.9% target.
- `docs/design/deployment-runbook.md` — the manual deployment procedure the build artifacts must support.

## Brainstorm Notes

- **Greenfield, no prior code or OpenSpec baseline.** Codebase survey (TDD "Codebase Discovery Findings", re-verified 2026-12-09): no `package.json`, no `src/`, no `Dockerfile`, no `compose.yaml`, no `public/`, no `docs/decomposition/`, no `openspec/changes/`, no `openspec/specs/`. Every artifact is new work; the service must create its own scaffold. No overlapping OpenSpec spec scenarios exist to cross-check; no `docs/design/contracts/*.md`; no `docs/design/ui-inventory.md` (UI Design intake answer: not-applicable — scaffold only, no mockup). No prior increments exist, so identifiers start at CAP-1.
- **Scaffolding is its own capability.** Per greenfield guidance, project scaffolding (package manifest, TypeScript config, test runner, npm scripts) is kept separate from feature capabilities: downstream agents cannot run tests or start the service until it exists, and the mandated stack must be pinned exactly (Node 22, Hono, TypeScript, better-sqlite3 — no substitutes).
- **Configuration lives in the foundation capability.** `config.ts` reads all three variables; `DATABASE_FILE` is consumed by the data layer, `HR_EMAILS` by identity, `PORT` by the listener. Putting config in CAP-1 lets CAP-2 and CAP-3 depend on a validated config contract instead of each re-reading `process.env`.
- **`/healthz` belongs to the foundation, its identity exemption to CAP-3.** The endpoint itself (unauthenticated health JSON) is part of the service process/observability minimum; CAP-3 owns the rule that every *other* route requires the header and pins the exemption with a scenario.
- **Edge cases were resolved in the approved documents, not asked cold**: empty/absent `HR_EMAILS` → nobody is HR; missing `X-User-Name` → `name: null` plus a warning that must not contain the name (SEC-007, no PII in logs); exact-string case-sensitive HR comparison with trimmed entries; idempotent schema creation (restart is a no-op); static files absent this run → 404 is the *designed* behaviour (DEP-005); conditional UPDATE with `changes === 0` for both non-pending and nonexistent ids; `reason` max-length is endpoint validation in F-002, deliberately not a schema constraint.
- **Static serving is testable without page content.** The route mapping, MIME handling and identity posture exist now; the 404-on-absent-file case is asserted as expected behaviour. F-002/F-003 only add files into `public/`.
- **Deployment artifacts are a capability; deploying is not.** The build ships Dockerfile, `compose.yaml`, `.env.example` and runbook-conformant behavior; the team executes the deployment by hand (ADR-003, runbook). No CI, no IRIS-driven deploy, no staging environment (QA validates against a production-like local Compose configuration).
- **Testing follows TDD-001 §7**: API tests against in-memory SQLite (`:memory:`), no end-to-end tests. F-004 formalizes the full endpoint suite later; this run's capabilities each ship the tests for their own share.
- **Governing ADRs recorded per capability** — ADR-001 (process shape + gateway identity), ADR-002 (persistence), ADR-003 (deployment topology), all human-approved and Accepted.

---

## CAP-1 — Project Scaffold, Configuration and Service Process

**Depends on:** none (foundation capability)
**Owning service:** —
**Satisfies:** FR-001, FR-010, FR-011 (partial FR-012: single process at code level)
**Governed by:** ADR-001
**Domain:** `service-scaffold-config`

### Summary

Establishes the greenfield project scaffold (package.json, tsconfig, npm scripts, test runner) and the running service process: the Node.js 22 + Hono + TypeScript entry point that loads and validates configuration (`DATABASE_FILE`, `HR_EMAILS`, `PORT`), emits structured JSON logs, serves `GET /healthz`, and starts/stops cleanly. Stops at the process boundary: no database work (CAP-2), no identity middleware (CAP-3), no static routes (CAP-4), no container artifacts (CAP-5).

### Requirements (ADDED)

- **Requirement: Service starts and answers HTTP**
  - The service SHALL run as a single Node.js 22 process using the Hono framework with TypeScript, and SHALL respond to HTTP on the configured `PORT`.
  - Scenario: Service starts and serves health
    - **WHEN** the service is started with `npm run dev` (or `npm start`)
    - **THEN** it listens on the configured `PORT` and `GET /healthz` returns `200` with body `{"status":"ok"}`
  - Scenario: Single process
    - **WHEN** the service is started
    - **THEN** exactly one Node.js process serves the API, static routes and health endpoint — no background jobs, no worker processes
- **Requirement: Environment-variable configuration**
  - The service SHALL read `DATABASE_FILE`, `HR_EMAILS` and `PORT` from the environment at start-up, and SHALL honour all three.
  - Scenario: Explicit configuration honoured
    - **WHEN** the service starts with `PORT=8123`, `DATABASE_FILE=/tmp/x/lf.db` and `HR_EMAILS=hr@company.example`
    - **THEN** it listens on 8123, uses `/tmp/x/lf.db` as the SQLite path, and resolves the HR list from `HR_EMAILS` (observable via CAP-2/CAP-3 behaviour)
  - Scenario: Developer defaults when unset
    - **WHEN** the service starts with none of the three variables set
    - **THEN** it uses `PORT=3000`, `DATABASE_FILE=data/leaveflow.db` (relative to the working directory) and `HR_EMAILS=""` (nobody is HR)
  - Scenario: Missing parent directory created
    - **WHEN** `DATABASE_FILE` names a path whose parent directory does not exist
    - **THEN** the service creates the parent directory at start-up instead of failing
- **Requirement: Development environment with hand-set headers**
  - The development environment SHALL start the service with `npm run dev`, and identity headers SHALL be injectable by hand for manual testing.
  - Scenario: npm run dev works for a developer
    - **WHEN** a developer runs `npm run dev` locally and curls the service with `-H "X-User-Email: dev@company.example"`
    - **THEN** the request reaches the service with the hand-set header available to later middleware (no infrastructure prevents header injection)
- **Requirement: Structured JSON logging with redacted config**
  - The service SHALL log structured JSON to stdout, including a start-up line with the effective configuration values redacted where sensitive, and SHALL log failure paths; employee emails and names SHALL never appear in logs (SEC-007).
  - Scenario: Start-up log line
    - **WHEN** the service starts successfully
    - **THEN** a single structured JSON line is written to stdout describing the start-up, with `HR_EMAILS` redacted (count or presence only, never the raw list)
  - Scenario: Start-up failure exits non-zero
    - **WHEN** configuration is unusable or a hard start-up failure occurs (e.g. the database cannot be opened once CAP-2 lands)
    - **THEN** the process logs a structured JSON error and exits with a non-zero exit code
- **Requirement: Unauthenticated health endpoint**
  - `GET /healthz` SHALL answer `200 {"status":"ok"}` without any identity header — the single documented exception to NFR-SEC-001 (container healthcheck and uptime probes cannot supply user headers).
  - Scenario: Health is reachable unauthenticated
    - **WHEN** `GET /healthz` is requested with no `X-User-Email` header
    - **THEN** the response is `200 {"status":"ok"}`, not `401`

### Requirement Coverage

- FR-001 (requirement §FR table; TDD-001 §2): "The API service runs on Node.js 22 with Hono framework and TypeScript… Service starts and responds to HTTP on configured PORT" — covered by the process + start requirements.
- FR-010 (TDD-001 §8): "Configuration is provided via environment variables: DATABASE_FILE, HR_EMAILS, PORT… Service reads and uses all three variables at start" — covered by the configuration requirement, including the TDD's dev defaults.
- FR-011 (TDD-001 §8): "Development environment: npm run dev, identity headers set by hand" — covered by the dev-environment requirement.
- SEC-007 / observability minimum (TDD "Observability minimum"): structured JSON logs, no PII — covered by the logging requirement; `/healthz` unauthenticated by design.

### Evidence

- `npm run dev` starts a single process; `curl localhost:3000/healthz` returns `200 {"status":"ok"}` without headers.
- Start-up stdout shows one structured JSON line with redacted config; setting the three variables changes observed behaviour (port, DB path, HR list).
- Killing the config (e.g. unwritable `DATABASE_FILE` parent once CAP-2 lands) exits non-zero with a structured error line.

### Demonstrates Reference Scenarios

Not applicable — this capability produces no user-inspected output or decision surface; it is process infrastructure. RS-001..RS-004 become demonstrable through CAP-2 and CAP-3.

### NFRs

- Structured JSON logging to stdout is the project's log format (baseline `observability-minimum-for-new-services`); every later capability logs through it.
- Start-up failure paths exit non-zero (operability precondition for the runbook's troubleshooting).

### Constraints

- Stack is mandated by TDD-001 §2 / ADR-001: Node.js 22, Hono, TypeScript, better-sqlite3 — no framework or runtime substitutions.
- All runtime configuration from environment variables only — no config files.
- Single process — no background jobs, no worker threads for request handling.
- TypeScript throughout; test runner is the project's choice but must run API tests against in-memory SQLite (TDD-001 §7) and be established here so CAP-2..CAP-4 can add tests.

### Assumptions

- Port 3000 and `data/leaveflow.db` defaults are developer conveniences only; production sets all three variables explicitly (runbook).
- `HR_EMAILS` redaction means presence/count in logs, never the raw value (SEC-006: the variable is sensitive configuration).

### Contracts / Interfaces

- Defines the config contract consumed by CAP-2 (`DATABASE_FILE` path) and CAP-3 (`HR_EMAILS` parsed list, `PORT` listener): validated, defaulted, exported once from `config.ts` — later modules never re-read `process.env`.
- Defines the logging helper every capability uses.
- Defines the Hono application instance that CAP-3 (middleware) and CAP-4 (routes) mount onto.

### API Surface (indicative)

- `GET /healthz` → `200 {"status":"ok"}` (unauthenticated).

### Data owned

- None (the SQLite file is owned by CAP-2).

### Events published

- None.

### Events consumed

- None.

### Tasks

- [ ] Create `package.json` with name, Node 22 `engines` pin, dependencies `hono` and `better-sqlite3`, dev tooling (TypeScript, test runner), and scripts: `dev` (watch/dev start), `start` (production start), `build`, `test`.
- [ ] Create `tsconfig.json` compiling `src/` with strict TypeScript.
- [ ] Implement `src/config.ts`: read `DATABASE_FILE`, `HR_EMAILS`, `PORT`; apply dev defaults (`PORT=3000`, `DATABASE_FILE=data/leaveflow.db`, `HR_EMAILS=""`); parse `HR_EMAILS` into a trimmed, exact-match list; export one validated config object.
- [ ] Implement the structured JSON logger (start-up, per-request, failure lines; helper other modules import; no employee emails/names ever logged; `HR_EMAILS` redacted).
- [ ] Implement `src/index.ts` entry point: load config → (DB open lands with CAP-2) → register middleware/routes → listen on `PORT`; log the redacted start-up line; exit non-zero with a structured error on start-up failure.
- [ ] Serve `GET /healthz` → `200 {"status":"ok"}` unauthenticated.
- [ ] Write tests: defaults when unset; explicit values honoured; parent-directory creation for `DATABASE_FILE`; healthz 200 without headers; start-up log emitted with redacted `HR_EMAILS`.
- [ ] Verify manually: `npm run dev` + `curl -H "X-User-Email: dev@company.example" localhost:3000/healthz`.

### Implementation Notes

- Keep `index.ts` written so CAP-2's "open DB → create schema" step slots into the documented start-up sequence (TDD: config → DB → schema → middleware → serve) without restructuring.
- better-sqlite3 is a native module — pin its version early; it is needed at CAP-2 but declaring the dependency here avoids two manifest passes.
- Do not add a `.env` loader to application code: compose interpolates `.env` into the container environment (runbook); developers export variables by hand or via their shell. `.env.example` ships in CAP-5.
- No request logging of user identity beyond the `isHr` boolean (TDD observability minimum); wire the per-request log line here so CAP-3 can add the field.

### Out of scope for this capability

- SQLite opening, pragmas, schema and query helpers (CAP-2).
- Identity middleware, `GET /api/me`, 401 handling (CAP-3).
- Static routes `/` and `/hr`, error envelope, unknown-API 404 (CAP-4).
- Dockerfile, `compose.yaml`, `.env.example` (CAP-5).
- Any leave-request endpoint, page content, or deployment execution.

---

## CAP-2 — SQLite Data Layer and Schema

**Depends on:** CAP-1
**Owning service:** —
**Satisfies:** FR-003, FR-004, FR-005, FR-006, FR-013, BR-001, BR-002, BR-003, BR-004, NFR-INTEG-001
**Governed by:** ADR-002
**Domain:** `leave-request-data-layer`

### Summary

Implements `src/db.ts`: opens the SQLite file at `DATABASE_FILE` via better-sqlite3 with WAL and busy_timeout pragmas, creates the `leave_request` table idempotently at start-up with the exact TDD-001 §4 DDL (both column-level CHECKs, the `end_date >= start_date` table check, both indexes), and provides the parameterized query helpers including the conditional-UPDATE status transition. Stops at the data layer: no endpoints call it yet (F-002/F-003), no migration tooling, no backup tooling.

### Requirements (ADDED)

- **Requirement: Table created at start-up**
  - The `leave_request` table SHALL be created at start-up if it does not exist, with the exact TDD-001 §4 columns, check constraints and indexes; creation SHALL be idempotent.
  - Scenario: First start on an empty database (RS-004)
    - **WHEN** the service starts against a database file with no existing schema
    - **THEN** `sqlite_master` shows the `leave_request` table with all twelve columns (`id`, `employee_email`, `employee_name`, `type`, `start_date`, `end_date`, `reason`, `status`, `created_at`, `decided_by`, `decided_at`, `decision_comment`), the `CHECK (end_date >= start_date)` table constraint, and both indexes
  - Scenario: Restart is a no-op
    - **WHEN** the service starts against a database that already has the table (with or without rows)
    - **THEN** start-up succeeds without error, existing rows are untouched, and the schema is unchanged
- **Requirement: Date-order check constraint**
  - The table SHALL enforce `end_date >= start_date` at the schema level (FR-004, BR-002).
  - Scenario: Inverted dates rejected
    - **WHEN** an INSERT supplies `end_date` earlier than `start_date`
    - **THEN** SQLite rejects the row with a constraint violation
  - Scenario: Same-day range accepted
    - **WHEN** an INSERT supplies `end_date` equal to `start_date`
    - **THEN** the row is accepted
- **Requirement: Enumeration check constraints**
  - The table SHALL enforce `type IN ('annual','sick','unpaid')` and `status IN ('pending','approved','rejected','cancelled')` at the schema level (BR-003, BR-004).
  - Scenario: Invalid leave type rejected
    - **WHEN** an INSERT supplies `type` outside the enumeration
    - **THEN** SQLite rejects the row with a constraint violation
  - Scenario: Invalid status rejected
    - **WHEN** an INSERT supplies `status` outside the enumeration
    - **THEN** SQLite rejects the row with a constraint violation
  - Scenario: Default status is pending
    - **WHEN** an INSERT omits `status`
    - **THEN** the row is stored with `status = 'pending'`
- **Requirement: Both indexes exist**
  - The indexes `(employee_email, created_at DESC)` and `(status, created_at)` SHALL exist after start-up (FR-005, FR-006).
  - Scenario: Indexes present after first start
    - **WHEN** the service has started against an empty database
    - **THEN** `idx_leave_request_employee` on `(employee_email, created_at DESC)` and `idx_leave_request_status` on `(status, created_at)` are listed in `sqlite_master`
- **Requirement: Decided requests are immutable via conditional UPDATE**
  - Every status transition SHALL be the single conditional statement `UPDATE leave_request SET status = ?, decided_by = ?, decided_at = ?, decision_comment = ? WHERE id = ? AND status = 'pending'`, so a decided (approved/rejected/cancelled) request can never be changed again (FR-013, BR-001, NFR-INTEG-001).
  - Scenario: Update on decided row affects zero rows
    - **WHEN** the conditional UPDATE runs against a row whose `status` is `approved` (and likewise `rejected` or `cancelled`)
    - **THEN** `changes === 0` and the row is unmodified
  - Scenario: Update on nonexistent id affects zero rows
    - **WHEN** the conditional UPDATE runs with an id that does not exist
    - **THEN** `changes === 0`
  - Scenario: Update on pending row succeeds
    - **WHEN** the conditional UPDATE runs against a row whose `status` is `pending`
    - **THEN** `changes === 1` and the row carries the new status, `decided_by`, `decided_at` and `decision_comment`
- **Requirement: Parameterized statements only**
  - Every SQL statement SHALL be parameterized/prepared; no user-controlled string SHALL ever be concatenated into SQL.
  - Scenario: Values travel as parameters
    - **WHEN** any helper is called with values containing SQL metacharacters (quotes, semicolons)
    - **THEN** the values are stored/treated as literal data and no statement error or injection results

### Requirement Coverage

- FR-003..FR-006 (requirement §FR table; TDD-001 §4): table creation at start-up, date check, both indexes — covered verbatim by the DDL requirements and RS-004 scenario.
- FR-013 (TDD-001 §4): "conditional UPDATE … WHERE status = 'pending'" — covered by the immutability requirement with all three decided statuses and the not-found case distinguished.
- BR-001 (decided requests immutable), BR-002 (date order), BR-003/BR-004 (enumerations) — encoded at the schema level and pinned by tests.
- NFR-INTEG-001: "0 rows affected on second UPDATE" on a decided row — covered by the decided-row scenario.
- SEC/parameterization (TDD "Data model", ADR-002): all statements parameterized — covered by its own requirement.

### Evidence

- Boot against a fresh file, then `sqlite3 <file> ".schema leave_request"` shows the exact DDL and both indexes (runbook verification step 6 uses exactly this).
- Test suite: constraint-violation cases for dates and both enumerations; conditional-UPDATE cases for pending (1 change), decided (0), nonexistent (0).
- Restart test: second boot against a populated file exits cleanly with rows intact.

### Demonstrates Reference Scenarios

RS-004 — System at start-up, no existing database file: this capability makes the created schema (table, check constraint, both indexes) concretely observable. Seed/fixture data needed to show it (an empty `DATABASE_FILE`) is part of this capability's test deliverable.

### NFRs

- NFR-INTEG-001: conditional UPDATE on a decided row affects exactly 0 rows — unit-tested against in-memory SQLite.
- WAL journal mode + `busy_timeout = 5000` at open (ADR-002): readers do not block the single writer; brief lock waits before errors.

### Constraints

- better-sqlite3 synchronous API only (mandated); no async driver, no connection pooling.
- No migration tool: `CREATE ... IF NOT EXISTS` is the entire schema mechanism (RSK-005 tracked; ADR-002 records the trigger to adopt one before any future schema change).
- `reason` max-length (BR-005, 200 chars) is deliberately NOT a schema constraint — endpoint validation in F-002; do not add a CHECK for it.
- Overlap detection is endpoint logic (F-002, `409 overlap`) — not in this layer (RSK-007).
- Schema evolution: F-002/F-003 must not alter this table's shape without invoking ADR-002's migration trigger.
- The service owns the file exclusively — no other process reads or writes it (backup tooling uses SQLite's backup API or a stopped service, runbook).

### Assumptions

- SQLite single-file storage and synchronous I/O suffice at the stated scale (one company, ≤ 5,000 requests — ASM-004/005); validated later via NFR-PERF-001's workload.
- ISO-8601 UTC strings for `created_at`/`decided_at` (TDD §4 column comment).

### Contracts / Interfaces

- Consumes CAP-1's config (`DATABASE_FILE` path, validated, parent directory created there or here — one of the two, implemented once).
- Provides `db.ts` exports consumed by F-002/F-003 endpoint capabilities (not built in this run): typed insert helper, the conditional-UPDATE decision helper returning `changes`, and read helpers.
- Owns the `leave_request` table — the only business entity in this run.

### API Surface (indicative)

- None — this capability exposes no HTTP surface; it is consumed by later endpoint capabilities.

### Data owned

- The SQLite database file at `DATABASE_FILE`, its WAL sidecars, the `leave_request` table, both indexes.

### Events published

- None.

### Events consumed

- None.

### Tasks

- [ ] Implement `src/db.ts`: open better-sqlite3 at `DATABASE_FILE`, set `journal_mode = WAL` and `busy_timeout = 5000`.
- [ ] Create parent directory for `DATABASE_FILE` if missing (or consume CAP-1's creation — exactly one place does it; document which).
- [ ] Write the start-up schema step: `CREATE TABLE IF NOT EXISTS leave_request (...)` with the exact TDD-001 §4 DDL (both column CHECKs, table CHECK `end_date >= start_date`, `status DEFAULT 'pending'`, ISO-8601 UTC timestamps), then both `CREATE INDEX IF NOT EXISTS` statements; make it idempotent and call it in `index.ts`'s start-up sequence.
- [ ] Implement parameterized query helpers: insert, the conditional decision UPDATE (`WHERE id = ? AND status = 'pending'`, returns `changes`), and basic read helpers for later features.
- [ ] Wire start-up failure paths: DB open or schema-creation failure logs a structured JSON error and exits non-zero (via CAP-1's failure path).
- [ ] Write tests against in-memory SQLite (`:memory:`): exact schema shape via `sqlite_master` (columns, both CHECKs, both indexes); date-order violations and equal-dates accepted; invalid `type`/`status` rejected; omitted `status` defaults to `pending`; restart idempotence; conditional UPDATE → pending 1 change, approved/rejected/cancelled 0 changes, nonexistent id 0; parameterized values with SQL metacharacters.
- [ ] Verify manually against a file DB: `sqlite3 <file> ".schema leave_request"` matches the DDL; second start is a clean no-op.

### Implementation Notes

- The conditional-UPDATE pattern is established here and reused verbatim by F-003 — pin it with tests so a later feature cannot regress it (ADR-002 consequence).
- Whether "0 changes" means not-pending or not-found is distinguished by a preceding SELECT at the endpoint layer (F-002/F-003); the helper only returns `changes`.
- WAL creates `-wal`/`-shm` sidecar files; nothing in this run copies the file while live — that is runbook territory (CAP-5 references it, CAP-2 just uses WAL).

### Out of scope for this capability

- Any HTTP endpoint that calls these helpers (F-002/F-003).
- Overlap detection, reason-length validation, request cancellation semantics (F-002 endpoint logic).
- Migration tooling (deliberately absent — ADR-002).
- Backup tooling and scheduling (runbook procedure, team-executed).

---

## CAP-3 — Identity Middleware and GET /api/me

**Depends on:** CAP-1, CAP-2 (middleware mounts onto CAP-1's app; the run's start-up sequence opens the DB before serving, so CAP-2's step is in place)
**Owning service:** —
**Satisfies:** FR-007, FR-008, FR-009, SEC-001, SEC-002 (flag resolution), NFR-SEC-001
**Governed by:** ADR-001
**Domain:** `identity-middleware`

### Summary

Implements `src/identity.ts` and `src/routes.ts`: a Hono middleware applied to every route except `GET /healthz` that resolves `{ email, name, isHr }` from the gateway-injected headers — `401 {"code":"no_user"}` when `X-User-Email` is absent or empty, `isHr` by exact case-sensitive comparison against the trimmed `HR_EMAILS` list — and the minimal in-scope endpoint `GET /api/me` returning that context, with every other `/api` path returning `404 not_found`. Stops before authorization enforcement at endpoints (F-002/F-003) and before any page route (CAP-4).

### Requirements (ADDED)

- **Requirement: No anonymous access**
  - Every route except `GET /healthz` SHALL return `401 {"code":"no_user","message":...}` when `X-User-Email` is absent or empty, and SHALL process nothing else about the request (SEC-001, NFR-SEC-001: 0 requests served without the header).
  - Scenario: Missing header refused (RS-001)
    - **WHEN** a request arrives without an `X-User-Email` header on any non-health route
    - **THEN** the response is `401` with body `{"code":"no_user","message":...}` and no downstream handler runs
  - Scenario: Empty header refused
    - **WHEN** a request arrives with `X-User-Email: ""` (present but empty)
    - **THEN** the response is `401 {"code":"no_user"}`, identical to the absent case
  - Scenario: Health endpoint exemption holds
    - **WHEN** `GET /healthz` is requested without any identity header after the middleware is installed
    - **THEN** the response remains `200 {"status":"ok"}` — the documented single exception
- **Requirement: Identity resolved from gateway headers**
  - The middleware SHALL populate a user context `{ email, name, isHr }` from `X-User-Email` and `X-User-Name` on every authenticated request (FR-008).
  - Scenario: Both headers present (RS-002/RS-003 happy path)
    - **WHEN** a request arrives with `X-User-Email: employee@company.example` and `X-User-Name: Employee Name`
    - **THEN** the context is `{ email: "employee@company.example", name: "Employee Name", isHr: false }` and the downstream handler sees it
  - Scenario: Missing name header
    - **WHEN** a request arrives with `X-User-Email` present but no `X-User-Name`
    - **THEN** the context carries `name: null` and a warning is logged that contains no personal data (the name itself is never logged, SEC-007)
- **Requirement: HR flag resolved server-side**
  - `isHr` SHALL be true exactly when the resolved email matches an entry of the comma-separated `HR_EMAILS` environment variable — entries trimmed of surrounding whitespace, comparison exact-string and case-sensitive; an empty or absent `HR_EMAILS` SHALL mean nobody is HR (FR-009). The role SHALL never come from a client-supplied header.
  - Scenario: HR email flagged (RS-002)
    - **WHEN** a request arrives with `X-User-Email` set to an address listed in `HR_EMAILS`
    - **THEN** the context carries `isHr: true`
  - Scenario: Non-HR email not flagged (RS-003)
    - **WHEN** a request arrives with `X-User-Email` set to an address not listed in `HR_EMAILS`
    - **THEN** the context carries `isHr: false`
  - Scenario: Empty HR list means nobody is HR
    - **WHEN** `HR_EMAILS` is unset or `""` and any authenticated request arrives
    - **THEN** every context carries `isHr: false`
  - Scenario: Matching is trimmed, exact and case-sensitive
    - **WHEN** `HR_EMAILS` contains `alice@company.example, bob@company.example` and requests arrive as `alice@company.example`, ` alice@company.example ` (trimmed to a listed value), `Bob@company.example` and `alice@company.exampleX`
    - **THEN** the first two resolve `isHr: true` and the last two resolve `isHr: false`
- **Requirement: GET /api/me returns the resolved identity**
  - `GET /api/me` SHALL return `200` with `{ email, name, isHr }` — the minimal observable surface of identity resolution.
  - Scenario: Identity endpoint
    - **WHEN** an authenticated request hits `GET /api/me`
    - **THEN** the response is `200` with exactly `{ email, name, isHr }` matching the resolved context
  - Scenario: Identity endpoint without header
    - **WHEN** `GET /api/me` is requested without `X-User-Email`
    - **THEN** the response is `401 {"code":"no_user"}` — the endpoint is not reachable anonymously
- **Requirement: Error envelope on API errors**
  - Every API error response SHALL use the envelope `{"code": string, "message": string}` (TDD-001 §5).
  - Scenario: Envelope shape on 401
    - **WHEN** any request is refused with 401
    - **THEN** the body has exactly the `code` and `message` fields, with `code = "no_user"`

### Requirement Coverage

- FR-007 (TDD-001 §3): "identity middleware checks for X-User-Email … returns 401 with code no_user when absent" — covered by the no-anonymous-access requirement (absent and empty cases).
- FR-008: email/name resolution into user context — covered, including the TDD's missing-name → `null` + warning behaviour.
- FR-009: HR flag from `HR_EMAILS` membership — covered with all four documented edge cases (listed, unlisted, empty list, whitespace/case).
- SEC-001: no anonymous access — the requirement and NFR-SEC-001 scenario cover every non-health route.
- SEC-002 (flag resolution share): `isHr` resolution is what later endpoint authorization consumes; enforcement itself is F-002/F-003 (noted, not omitted).
- NFR-SEC-001: 0 requests served without `X-User-Email` except `/healthz` — covered by the exemption scenario.
- RS-001..RS-003: each maps to a scenario above.

### Evidence

- Automated tests: every mounted route without the header → 401 `no_user`; with headers → `GET /api/me` echoes the context; HR-list membership matrix; `/healthz` unaffected.
- Runbook verification step 6 exercises exactly this through the gateway (401 without headers; HR officer shows `isHr: true`, non-HR `false` via `/api/me`).
- Unknown `/api` path returns `404 not_found` — proving routing beyond the one endpoint exists.

### Demonstrates Reference Scenarios

RS-001 (missing header → 401 no_user), RS-002 (HR email → isHr true), RS-003 (employee email → isHr false) — all three are made concretely demonstrable by `GET /api/me`, which this capability delivers. The header fixtures each scenario needs are part of this capability's test deliverable. (RS-004 is CAP-2's.)

### NFRs

- NFR-SEC-001: 0 requests served without `X-User-Email`; every non-health route returns 401 — automated test hitting every mounted route without the header.
- No PII in logs: the missing-name warning must not contain the name; per-request log lines carry only `method`, `path`, `status`, `duration_ms`, `isHr` (boolean, the only identity-derived field).

### Constraints

- The service performs no authentication of its own — headers are trusted only because the gateway strips/overwrites client-supplied `X-User-*` and is the sole ingress (ADR-001 threat model; gateway verification is a runbook deployment gate, not code).
- `isHr` computed server-side from server-side configuration on every request — never from a client-supplied role header.
- Middleware order: installed on every route except `/healthz`, including the static routes CAP-4 adds.
- Comparison semantics fixed by the TDD: trimmed entries, exact string, case-sensitive.

### Assumptions

- The gateway consistently provides `X-User-Email`/`X-User-Name` on every request (ASM-001) — a gateway outage surfaces as 401s for everyone, which is the designed failure mode.
- `HR_EMAILS` is small and changes rarely (ASM-002); changes take effect on restart (runbook), no hot reload.

### Contracts / Interfaces

- Consumes CAP-1's config (parsed `HR_EMAILS` list) and Hono app; mounts middleware before all routes except `/healthz`.
- Provides the `c.var.user` context shape `{ email: string, name: string | null, isHr: boolean }` — the contract F-002/F-003 endpoints and pages consume for authorization (SEC-002/003 enforcement is theirs).
- Defines the error envelope `{code, message}` used by CAP-4 and later API capabilities.

### API Surface (indicative)

- `GET /api/me` → `200 {"email": string, "name": string|null, "isHr": boolean}`.
- Any other `/api/*` path → `404 {"code":"not_found"}` until F-002/F-003.
- Error envelope on all API errors.

### Data owned

- None (reads configuration only; persists nothing).

### Events published

- None.

### Events consumed

- None.

### Tasks

- [ ] Implement `src/identity.ts`: Hono middleware skipping `/healthz`; absent/empty `X-User-Email` → `401 {"code":"no_user","message":...}` with no downstream handler run; otherwise attach `{ email, name, isHr }` to the request context; missing `X-User-Name` → `name: null` + a PII-free warning log.
- [ ] Implement the `isHr` resolver: split `HR_EMAILS` on commas, trim entries, exact case-sensitive comparison against the resolved email; empty/absent list → false for all.
- [ ] Implement `src/routes.ts`: `GET /api/me` → `200 {email, name, isHr}`; catch-all for other `/api/*` → `404 {"code":"not_found","message":...}`.
- [ ] Standardize the error envelope `{code, message}` for all API error responses (shared helper later capabilities reuse).
- [ ] Register the middleware in `index.ts` on every route except `/healthz`, before CAP-4's static routes.
- [ ] Write tests: 401 on every mounted route without the header (asserting the exemption list is exactly `/healthz`); empty-header case; context population with both headers; missing-name → null + warning; HR matrix (listed / unlisted / empty list / whitespace-trimmed / case-different / near-match); `/api/me` authenticated 200 and unauthenticated 401; unknown `/api` path 404 with envelope; no employee email/name ever appears in captured logs.
- [ ] Verify manually: `curl -H "X-User-Email: hr@company.example" localhost:3000/api/me` with `HR_EMAILS=hr@company.example` → `isHr: true`; without headers → 401 `no_user`; `/healthz` still 200.

### Implementation Notes

- Keep the middleware a separate module so F-002/F-003 can import the context type and add authorization checks without touching resolution logic.
- The per-request log line gains `isHr` here (CAP-1's logger owns the format); email/name are never fields in it.
- Route registration order matters: `/healthz` exemption, then middleware, then `/api/me`, then unknown-API catch-all, then static routes (CAP-4).

### Out of scope for this capability

- Endpoint-level authorization enforcement — HR-only visibility, decision permissions (F-002/F-003, SEC-003).
- Any leave-request endpoint beyond `/api/me` (F-002/F-003).
- Session/JWT sign-in of any kind (explicitly rejected by ADR-001).
- Rate limiting (noted out of scope in ADR-001's DoS row).
- Gateway configuration itself (network team's side of the contract).

---

## CAP-4 — Static Page Serving Scaffold

**Depends on:** CAP-1, CAP-3 (static routes sit behind the identity middleware)
**Owning service:** —
**Satisfies:** FR-002, NFR-PERF-001 (serving-path share)
**Governed by:** ADR-001
**Domain:** `static-page-serving`

### Summary

Implements `src/static.ts`: the Hono static-serving scaffold mapping `GET /` → `public/index.html` and `GET /hr` → `public/hr.html`, served as-is by the same process with correct MIME handling and no build step. `public/` ships empty this run, so the designed observable behaviour is 404 until F-002/F-003 create the files (DEP-005). Stops at serving: no page content, no styling, no client JS.

### Requirements (ADDED)

- **Requirement: Static route mapping**
  - The service SHALL serve static files for the two page routes from `public/`: `GET /` serves `public/index.html` and `GET /hr` serves `public/hr.html`, as-is, with no bundling, transpiling or asset pipeline (FR-002).
  - Scenario: Index route serves the file
    - **WHEN** `public/index.html` exists and `GET /` is requested with valid identity headers
    - **THEN** the response is `200` with the file's content and `text/html` content type
  - Scenario: HR route serves the file
    - **WHEN** `public/hr.html` exists and `GET /hr` is requested with valid identity headers
    - **THEN** the response is `200` with the file's content and `text/html` content type
- **Requirement: Absent page files return 404**
  - Until F-002/F-003 create the page files, the page routes SHALL return `404` — this run ships `public/` empty, and that 404 is the designed behaviour this run (DEP-005).
  - Scenario: Empty scaffold 404s
    - **WHEN** `GET /` (or `GET /hr`) is requested with valid identity headers and the corresponding file does not exist (the shipped state of this run)
    - **THEN** the response is `404`, not a server error and not a directory listing
- **Requirement: Static routes require identity**
  - The static routes SHALL sit behind the identity middleware like every other non-health route — the pages have the same no-anonymous-access posture as the API.
  - Scenario: Anonymous page request refused
    - **WHEN** `GET /` is requested without `X-User-Email`
    - **THEN** the response is `401 {"code":"no_user"}`, and no page content is served even when the file exists

### Requirement Coverage

- FR-002 (TDD-001 §2, §6): "The service serves static web pages… GET / and GET /hr return the respective static HTML files" — covered by the mapping requirement; the TDD's explicit statement that `GET /` and `GET /hr` return 404 until F-002/F-003 (DEP-005) is covered as its own scenario.
- Architecture driver "no build step for pages" (requirement §Architecture-Driving; TDD non-goal) — encoded in the requirement statement and constraints.
- Identity posture on page requests (TDD "Static page scaffold": "Static routes sit behind the identity middleware") — covered by the third requirement.

### Evidence

- Test with fixture files present: both routes return the file with `text/html`; with `public/` empty (shipped state): both routes 404; without headers: 401 even with files present.
- A fixture file placed in `public/` during tests (then removed) proves the mapping; the shipped tree stays empty.

### Demonstrates Reference Scenarios

Not applicable — no page content exists this run (the pages are empty scaffolds; F-002/F-003 own the content). The serving behaviour is observable only as HTTP status/content-type, not as a user-facing artifact; the requirement document's RS-001..004 do not cover page rendering.

### NFRs

- NFR-PERF-001 (serving-path share, per the TDD's NFR table): `GET /` and `GET /hr` return in p95 < 500 ms server-side, measured against a 5,000-row seeded database; full 2 s end-to-end page load is measurable only once F-002/F-003 deliver content.

### Constraints

- Same process serves the pages — no nginx, no second container, no separate frontend deployment (ADR-001).
- No page build step: files are served exactly as stored; `public/` ships empty.
- Desktop browser channel (BRD-001 §3) — relevant to F-002/F-003 content, not to this scaffold.
- Static routes behind identity middleware (registration order per CAP-3's note).

### Assumptions

- Hono's static-serving capability is adequate for two HTML files (TDD "Alternatives Considered" rejected a reverse proxy).
- MIME handling needs only `text/html` for these two files this run.

### Contracts / Interfaces

- Consumes CAP-1's Hono app and CAP-3's middleware (mounted before static routes).
- Provides the `public/` directory contract for F-002/F-003: they add `public/index.html` and `public/hr.html` and the routes serve them with zero code changes — the scaffold must not need editing when files arrive.
- Page routes are `/` (My leave) and `/hr` (Pending requests), per TDD-001 §6 — the URL contract later features' pages target.

### API Surface (indicative)

- `GET /` → `public/index.html` (200 with file, 404 while absent, 401 without identity).
- `GET /hr` → `public/hr.html` (same three cases).

### Data owned

- None (serves files; persists nothing).

### Events published

- None.

### Events consumed

- None.

### Tasks

- [ ] Implement `src/static.ts`: map `GET /` → `public/index.html` and `GET /hr` → `public/hr.html` via Hono static serving; correct `text/html` content type; 404 when the file is absent.
- [ ] Create the empty `public/` directory in the shipped tree (with a `.gitkeep` or equivalent so the scaffold persists in git).
- [ ] Register static routes in `index.ts` after the identity middleware and after the unknown-API catch-all.
- [ ] Write tests: with fixture files — 200 + `text/html` on both routes; with `public/` empty — 404 on both routes (the shipped-state assertion); without identity headers — 401 `no_user` even with files present; no directory listing or traversal (e.g. `GET /../package.json` is not served).
- [ ] Add the serving-path performance test: p95 < 500 ms for `GET /` and `GET /hr` against a 5,000-row seeded database (NFR-PERF-001 measurable share).
- [ ] Verify manually: with a temporary file in `public/`, `curl -H "X-User-Email: dev@company.example" localhost:3000/` returns it; remove it → 404.

### Implementation Notes

- The 404-on-absent case is a feature, not a gap — assert it so a later agent doesn't "fix" it by shipping placeholder pages (DEP-005 is explicit).
- Keep the mapping table (route → file) in one place so F-002/F-003 extend it, if ever needed, without touching middleware.

### Out of scope for this capability

- Page content, styling, client JavaScript, accessibility target, browser support (F-002/F-003).
- Any API route (CAP-3 owns `/api/me` and the catch-all).
- SPA routing, caching headers beyond defaults, asset fingerprinting (no build step, none needed for two pages).

---

## CAP-5 — Containerization and Manual-Deployment Artifacts

**Depends on:** CAP-1, CAP-2, CAP-3, CAP-4
**Owning service:** —
**Satisfies:** FR-012, NFR-AVAIL-001 (resilience primitives)
**Governed by:** ADR-003, ADR-001
**Domain:** `container-deployment-artifacts`

### Summary

Produces the deployment artifacts the team deploys by hand: a `Dockerfile` (Node 22 base, single process, native-module-aware build for better-sqlite3), a `compose.yaml` (one service, `restart: unless-stopped`, `/healthz` healthcheck, environment from `.env`, bind-mounted data volume), and `.env.example`. The artifacts must support every command in `docs/design/deployment-runbook.md` verbatim — build/pull paths, `.env` interpolation, the `sqlite3 .schema` verification. Deploying is the team's manual act; nothing here deploys.

### Requirements (ADDED)

- **Requirement: Single-process production container**
  - The service SHALL run in production as exactly one process in one container built from a Node.js 22 base image, with no background jobs and no page build step (FR-012).
  - Scenario: Image builds and runs
    - **WHEN** `docker build` runs from the repository root
    - **THEN** it produces a working image; when the container starts, the service answers HTTP on the configured `PORT`
  - Scenario: One process per container
    - **WHEN** the container is inspected while running
    - **THEN** it runs exactly one Node.js process — no sidecars, no init daemons serving traffic, no background workers
- **Requirement: Compose service with resilience primitives**
  - `compose.yaml` SHALL define a single service with `restart: unless-stopped`, a healthcheck against `GET /healthz`, configuration injected from a server-side `.env` (`DATABASE_FILE`, `HR_EMAILS`, `PORT`), and the SQLite file on a bind-mounted host directory (per ADR-003).
  - Scenario: Compose starts a healthy service
    - **WHEN** `docker compose up -d` runs with a `.env` defining the three variables
    - **THEN** one container starts, reports healthy once `/healthz` answers `200`, and restarts automatically if it exits
  - Scenario: Data outlives the container
    - **WHEN** the container is stopped and removed, then started again with the same `DATABASE_FILE` on the bind-mounted volume
    - **THEN** the previously created database file and its rows persist (CAP-2's idempotent start-up runs against them)
- **Requirement: Configuration template provided**
  - A `.env.example` SHALL ship with the three variable names, placeholder values and comments stating that `HR_EMAILS` is sensitive (SEC-006), that the real `.env` is never committed and gets `600` permissions (runbook).
  - Scenario: Template matches the runbook
    - **WHEN** an operator copies `.env.example` to `.env`, fills the three values and runs the runbook's commands
    - **THEN** every command works without editing compose or code — the template's names match exactly what the service reads
- **Requirement: Runbook conformance**
  - The shipped artifacts SHALL support the runbook's procedures verbatim: build in place (`docker compose build`) or pull from a registry (`image:` override), the recreate sequence, and the verification steps (`docker compose ps` healthy, `/healthz` 200, 401 without headers through the gateway, schema check via `sqlite3`).
  - Scenario: Verification steps pass against the artifacts
    - **WHEN** the runbook's first-deployment verification (step 6) is executed against a local Compose deployment of this build
    - **THEN** each check passes: container healthy, `/healthz` `{"status":"ok"}`, `401 no_user` without headers, `sqlite3 "$DATABASE_FILE" ".schema leave_request"` shows the CAP-2 DDL
  - Scenario: Recreate sequence works
    - **WHEN** the runbook's update sequence (backup → stop → recreate → verify) is executed locally
    - **THEN** the new container starts against the same database file with the schema intact and no mixed-version window

### Requirement Coverage

- FR-012 (TDD-001 §2): "Production environment: one process, one container, no background jobs, no page build step… Service runs as single process in container" — covered by the container and compose requirements.
- FR-010 production share: all three variables injected via compose environment / `.env` (runbook §Environment configuration) — covered by the compose and template requirements.
- ADR-003 decisions: single container on Compose, recreate rollout, `restart: unless-stopped`, healthcheck, bind-mounted data volume, no CI/IRIS deploy — covered; the ADR's "production-only ladder" means no staging compose file is shipped.
- NFR-AVAIL-001 primitives: `restart: unless-stopped` + `/healthz` healthcheck (the auto-restart gap is seconds to the healthcheck interval) — covered by the compose requirement; the 99.9% measurement itself is the team's probe practice (runbook), out of build scope.

### Evidence

- `docker compose up -d` locally with a test `.env` → healthy container; stop/remove/start → data persists; kill the process → restarts.
- The runbook's verification list executed end-to-end against the local deployment.
- `docker inspect` shows one process; image contains prebuilt TS output or a runtime TS path, no bundler step for pages.

### Demonstrates Reference Scenarios

Not applicable — deployment artifacts produce no user-inspected decision surface; RS-004's production-side satisfaction is the runbook's verification step (the team executes it), which this capability makes possible but does not perform.

### NFRs

- NFR-AVAIL-001 (primitives): restart policy + healthcheck give automatic recovery in seconds; the 99.9% monthly target is tracked by the team per the runbook, not by code.
- Recreate windows stay short because the artifacts support pulling/building before the stop (ordering lives in the runbook, enabled by these artifacts).

### Constraints

- Node.js 22 base image (mandated stack; better-sqlite3 must compile or ship prebuilt for the container's platform).
- One process per container — no supervisor serving traffic, no second service in compose (ADR-001/003).
- `.env` never committed; only `.env.example` is in the repository; `HR_EMAILS` is sensitive (SEC-006, RSK-003).
- No CI pipeline; no IRIS-driven deployment; no staging environment (QA validates against a production-like local Compose configuration).
- The container port is bound to the internal interface / gateway network in production — never published directly to user networks (ADR-001 single-ingress rule; a compose ports comment documents this).
- OS-level disk encryption is a precondition the team enables before first start (runbook) — nothing here can enforce it, but the data volume path must sit on the mounted encrypted directory.

### Assumptions

- The team builds on the server or pulls from a registry they control; both paths stay open (`image:` overridable, `build:` present).
- The gateway-assigned user-facing address needs no DNS/TLS work in scope (ADR-003).

### Contracts / Interfaces

- Consumes everything CAP-1..CAP-4 produce (the image contains the whole service); this capability is the packaging of the run, with no behavioural surface of its own.
- Provides the deployment interface the runbook documents: `compose.yaml` (service name, env interpolation, volume mount path `/data` by default matching the runbook's `DATABASE_FILE=/data/leaveflow.db` example), `Dockerfile` (build context = repository root), `.env.example` (the three variable names).
- Provides the `public/` inclusion in the image — F-002/F-003 add page files that must reach the container without image-structure changes.

### API Surface (indicative)

- None — no HTTP surface of its own; it packages the service.

### Data owned

- The `Dockerfile`, `compose.yaml`, `.env.example`, and any `.dockerignore` — deployment artifacts, not runtime data.

### Events published

- None.

### Events consumed

- None.

### Tasks

- [ ] Write `Dockerfile`: Node.js 22 base image; install dependencies including better-sqlite3 native build for the container platform; compile TypeScript (or an equivalent non-bundler runtime path); copy `public/` into the image; single `CMD`/entrypoint starting the service; no page build step.
- [ ] Write `.dockerignore` (node_modules, `data/`, `.env`, `.git`, test artifacts) so secrets and the dev database never enter an image.
- [ ] Write `compose.yaml`: one service; `build:` from the repo root with an overridable `image:`; `restart: unless-stopped`; healthcheck hitting `GET /healthz` on `PORT`; environment interpolated from `.env`; bind-mounted volume for the data directory (default `/data`, matching the runbook's example); ports bound for local QA with a comment that production binds to the internal interface only (ADR-001).
- [ ] Write `.env.example`: `DATABASE_FILE`, `HR_EMAILS`, `PORT` with placeholder values and comments on sensitivity (SEC-006), never committing `.env`, `600` permissions.
- [ ] Add `compose.yaml`/`Dockerfile` verification locally: `docker compose up -d` with a test `.env` → healthy; restart-after-removal preserves data; process inspection shows a single Node process.
- [ ] Execute the runbook's first-deployment verification steps (step 6) against the local deployment and record the results; execute the recreate sequence (update steps 2–5, minus the gateway checks that need the real gateway) and confirm schema integrity.
- [ ] Write tests/CI-script-free checks as applicable: the verification checklist as a documented, repeatable local script or test the build loop can run.

### Implementation Notes

- Healthcheck must use the unauthenticated `/healthz` — it cannot supply identity headers (that is why the exemption exists).
- The volume mount default (`/data`) must match the runbook's `DATABASE_FILE=/data/leaveflow.db` example so the runbook's `sqlite3 /data/leaveflow.db ...` command works verbatim.
- Keep `image:` overridable so the team's pull path (runbook first-deployment step 3, either branch) works without editing compose.
- Multi-stage build keeps the image small and keeps build tooling out of the runtime layer — but must still produce a working better-sqlite3 native binding in the final stage.

### Out of scope for this capability

- Executing any deployment — the team does that by hand (ADR-003); IRIS never deploys.
- Gateway configuration, TLS termination, header stripping (network team; runbook preconditions).
- OS-level disk encryption setup (runbook precondition, team-executed).
- Backup scheduling and monitoring/alerting tooling (runbook guidance; open operations questions).
- CI pipelines (explicitly none planned).

---

## Cross-Cutting Concerns

- **Structured JSON logging** (CAP-1's logger, used by every capability): start-up line with redacted config, per-request line (`method`, `path`, `status`, `duration_ms`, `isHr`), failure paths. **Employee emails and names are never logged** (SEC-007); `HR_EMAILS` is redacted (SEC-006). Every capability references this instead of inventing a format.
- **Error envelope** `{code: string, message: string}` on every error response (TDD-001 §5) — established in CAP-3, reused by CAP-4 and later features.
- **Parameterized SQL only** (baseline `parameterized-queries-only`, ADR-002) — CAP-2's requirement; any future data-layer helper follows it.
- **No-PII / secret-handling posture**: `.env` uncommitted with 600 permissions (CAP-5's `.dockerignore` keeps it out of images); no hardcoded secrets anywhere.
- **Identity posture**: the service trusts the gateway entirely; every non-health route requires `X-User-Email` (NFR-SEC-001); `isHr` is always computed server-side (ADR-001). F-002/F-003 inherit the middleware and context contract.
- **In-memory SQLite testing** (TDD-001 §7): API tests run against `:memory:` databases; no end-to-end tests anywhere in this run. F-004 formalizes the full suite later.
- **Stack pinning**: Node.js 22, Hono, TypeScript, better-sqlite3 throughout; any substitution is a new ADR, not a task-level decision.

## Dependency Order (Suggested Implementation Sequence)

```
CAP-1 scaffold/config/process   ◀─── no deps
      │
      ├──────────────▶ CAP-2 SQLite data layer   (needs config + app skeleton)
      │
      └──────────────▶ CAP-3 identity + /api/me  (needs config + app; start-up sequence includes CAP-2's DB step)
                           │
                           ▼
                      CAP-4 static scaffold       (static routes behind CAP-3's middleware)
                           
CAP-5 containerization          ◀─── depends on CAP-1..CAP-4 (packages the whole service)
```

Wave 1 (no prerequisites): CAP-1
Wave 2 (depends on Wave 1): CAP-2, CAP-3
Wave 3 (depends on Waves 1–2): CAP-4, CAP-5

## Summary Table

| ID | Capability | Depends on | Service | FRs |
|---|---|---|---|---|
| CAP-1 | Project Scaffold, Configuration and Service Process | — | — | FR-001, FR-010, FR-011 |
| CAP-2 | SQLite Data Layer and Schema | CAP-1 | — | FR-003, FR-004, FR-005, FR-006, FR-013 |
| CAP-3 | Identity Middleware and GET /api/me | CAP-1, CAP-2 | — | FR-007, FR-008, FR-009 |
| CAP-4 | Static Page Serving Scaffold | CAP-1, CAP-3 | — | FR-002 |
| CAP-5 | Containerization and Manual-Deployment Artifacts | CAP-1, CAP-2, CAP-3, CAP-4 | — | FR-012 |
