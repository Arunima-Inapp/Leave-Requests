# Feature Decomposition: LeaveFlow F-002 — Employee Leave Requests

**Format version:** 3
**Requirement:** docs/requirement/employee-leave-requests.md

## Summary

This increment decomposes F-002, the employee-facing half of LeaveFlow's leave-tracking replacement. On the delivered F-001 platform (single Node.js 22 + Hono + TypeScript process, SQLite/better-sqlite3, gateway identity, the `/api` `{ code, message }` error envelope), F-002 adds three endpoints — `POST /api/requests` (create, with type/date/reason/overlap validation), `GET /api/requests/mine` (own requests, newest first), `POST /api/requests/{id}/cancel` (owner cancels a pending request) — two additive data-layer changes (a dedicated `cancelLeaveRequest` helper and the `created_at DESC, id DESC` list tiebreak), and the My leave page at `/` (a self-contained `public/index.html` with tokens inlined from `design-system/leaveflow/tokens.css`). `GET /api/me` and the `/api` error envelope are preserved against regression. No new service, no new data store, no schema change, no migration, no new configuration, and no deployment-topology change; deployment stays manual per ADR-003.

## Source Documents

- `docs/requirement/employee-leave-requests.md` — clarified requirement baseline (v1.0, 2026-12-14): FR-001..FR-011, BR-001..BR-009, RS-001..RS-009, SEC-001..SEC-008, NFR-PERF-001/NFR-A11Y-001/NFR-COMPAT-001/NFR-INTEG-001/NFR-AVAIL-001, DEC-001..DEC-003, ASM-001..ASM-005.
- `docs/design/employee-leave-requests.md` — approved TDD for this run: the three endpoints, validation order, the two data-layer changes, the page, testing strategy, rollout, and deployment.
- `docs/adrs/001-single-process-service-gateway-identity.md` — process shape, gateway-injected identity, server-side `isHr`, no anonymous access.
- `docs/adrs/002-sqlite-better-sqlite3-persistence.md` — persistence, parameterized SQL, conditional-UPDATE immutability, no migration tool.
- `docs/adrs/003-deployment-topology-compose-single-server.md` — manual Compose deployment, recreate rollout, no CI/IRIS deploy.
- `docs/adrs/004-unpaginated-employee-leave-list.md` — DEC-001 resolved: unpaginated `GET /api/requests/mine` as a deliberate bounded-result exception, with the `created_at DESC, id DESC` tiebreak and an object envelope.
- `docs/design/ui-inventory.md` — UI design contract (second authority): screen SCR-1 and components CMP-1..CMP-12.
- `docs/design/ui-contract.md` — design system (`clean`), token file `design-system/leaveflow/tokens.css`, theme wiring (inlined tokens, self-contained page), token overrides, craft bindings.
- `docs/design/mockup/my-leave.html` — the generated mockup for SCR-1.
- `docs/decomposition/01-service-database-environments.md` — the F-001 increment (CAP-1..CAP-5, built and merged to `plan-v1`).

## Brainstorm Notes

- **Brownfield on F-001, not greenfield.** F-001 is merged (`plan-v1`, 45 tests passing). This increment's capabilities extend the F-001 platform and continue the capability sequence from CAP-5: identifiers start at CAP-6, are append-only, and never re-decompose CAP-1..CAP-5.
- **Codebase-discovery findings that shape the work** (read from `docs/design/employee-leave-requests.md` §Codebase Discovery, file:line-evidenced): the data helpers exist but are unwired; there is **no cancel helper** and `decideLeaveRequest` is not one (it always writes `decided_by`/`decided_at`/`decision_comment` and does not scope to the owner); `decideLeaveRequest` returns only a row count, so the cancel endpoint must `getLeaveRequestById` first to distinguish `404` from `409 not_pending`; `employeeEmail` on insert is caller-supplied, so handlers must pass `c.get("user").email` (BOLA defence); the DDL has **no length CHECK on `reason`** (the 200-char rule is application-layer only); date validation is the raw `CHECK (end_date >= start_date)` with no calendar check, so the endpoint must validate ISO `YYYY-MM-DD`; `listLeaveRequestsByEmployee` orders by `created_at DESC` only (the `id DESC` tiebreak must be added); `public/` ships empty so `GET /` 404s until `public/index.html` exists; new routes register inside `registerApiRoutes` **before** the `/api/*` catch-all.
- **DEC-001 (pagination) is resolved by ADR-004** — unpaginated, deliberate bounded-result exception, object envelope `{ requests: [...] }`, revisit trigger recorded. **DEC-003 (styling) is resolved by the TDD** — minimal hand-written CSS sized to one page, no framework, no build step. **DEC-002 (retention deletion) stays open** — an operational runbook procedure, explicitly out of application code.
- **UI inventory present** — `docs/design/ui-inventory.md` names one screen (`SCR-1` — My leave) and twelve components (`CMP-1`..`CMP-12`). It carries no Figma node references; each screen/component's source reference is `docs/design/mockup/my-leave.html`. The page is a **self-contained** `public/index.html` because the F-001 static scaffold serves only the two named files (`/` → `index.html`, `/hr` → `hr.html`) and no other files — so the token block from `design-system/leaveflow/tokens.css` must be inlined into `<style>`, never linked.
- **Single repository** — no `.iris/workspace.json`, so the summary table carries no `Member` column (version 3, single-repo shape).
- **Overlapping-spec cross-check** — the F-001 `openspec/specs/` specs (`leave-request-data-layer`, `identity-middleware`, `static-page-serving`, `service-runtime`, `container-deployment-artifacts`) are all *additive* bases for F-002: none is retracted or contradicted. The new `cancel` transition is an **addition** to the conditional-UPDATE pattern (a second, ownership-scoped transition alongside `decideLeaveRequest`), not a change to it.
- **Edge cases are requirements, not footnotes** — the validation refusal matrix, ownership scoping, decided-request immutability, the `id` tiebreak, non-ISO calendar dates, and the cross-employee `404`-without-leak are all captured as explicit `WHEN`/`THEN` scenarios in CAP-6/CAP-7, taken from the TDD and requirement, not asserted speculatively.

---

## CAP-6 — Data-Layer Extensions: `cancelLeaveRequest` and List-Ordering Tiebreak

**Depends on:** CAP-2 (the F-001 `leave_request` data layer in `src/db.ts`, which this extends)
**Owning service:** —
**Satisfies:** FR-005 (ordering share), FR-006 (cancel-transition share), BR-009, NFR-INTEG-001
**Governed by:** ADR-002 (parameterized SQL, conditional-UPDATE integrity), ADR-004 (the `created_at DESC, id DESC` tiebreak)
**Domain:** `leave-request-data-layer`

### Summary

Adds the two additive data-layer changes the design requires, entirely within the existing `leave-request-data-layer` domain: a dedicated `cancelLeaveRequest(db, { id, employeeEmail })` helper (conditional `UPDATE ... SET status='cancelled' WHERE id = ? AND employee_email = ? AND status = 'pending'`, returning the changed-row count and writing no decision fields), and the extension of `listLeaveRequestsByEmployee` ordering from `created_at DESC` to `created_at DESC, id DESC`. Stops at the data layer: no HTTP surface, no endpoint calls it yet (CAP-7), and no schema change.

### Requirements (ADDED)

- **Requirement: Dedicated owner-scoped cancel helper**
  - The data layer SHALL provide `cancelLeaveRequest(db, { id, employeeEmail })` that executes the single conditional statement `UPDATE leave_request SET status = 'cancelled' WHERE id = ? AND employee_email = ? AND status = 'pending'` and returns the changed-row count.
  - Scenario: Own pending request is cancelled
    - **WHEN** `cancelLeaveRequest` runs with an id that exists, whose `employee_email` matches the supplied value and whose `status` is `pending`
    - **THEN** `changes === 1`, the row's `status` becomes `cancelled`, and `decided_by`, `decided_at` and `decision_comment` remain untouched
  - Scenario: Decided request is untouched
    - **WHEN** `cancelLeaveRequest` runs against a row whose `status` is `approved`, `rejected` or `cancelled`
    - **THEN** `changes === 0` and the row is unmodified
  - Scenario: Another employee's or a nonexistent id is untouched
    - **WHEN** `cancelLeaveRequest` runs with an id owned by a different `employee_email`, or an id that does not exist
    - **THEN** `changes === 0` and no row is modified
- **Requirement: Self-cancel writes no decision fields**
  - `cancelLeaveRequest` SHALL be distinct from `decideLeaveRequest`: it SHALL NOT write `decided_by`, `decided_at` or `decision_comment`, because a self-cancel is not an HR decision (BR-006; TDD "Codebase Discovery" finding 2).
  - Scenario: Cancelled row has no decision metadata
    - **WHEN** an own pending request is cancelled via the helper
    - **THEN** the stored row's `decided_by`, `decided_at` and `decision_comment` are all `null`
- **Requirement: Deterministic newest-first ordering**
  - `listLeaveRequestsByEmployee` SHALL order results by `created_at DESC`, then by `id DESC`, so "newest first" is deterministic when two rows share a `created_at` (BR-009, ASM-001, ADR-004).
  - Scenario: Same-timestamp rows order by id
    - **WHEN** two of the employee's rows have the same `created_at` value
    - **THEN** the higher `id` is returned first
- **Requirement: Parameterized statements only**
  - Every statement the helpers execute SHALL be parameterized/prepared; no user-controlled value SHALL be concatenated into SQL (carried F-001 rule, ADR-002).
  - Scenario: Values travel as parameters
    - **WHEN** a helper is called with values containing SQL metacharacters
    - **THEN** the values are treated as literal data and no injection or statement error results

### Requirement Coverage

- FR-005 / BR-009 (requirement §FR table, §Business Rules; TDD "Data-layer changes"): the `created_at DESC, id DESC` tiebreak — covered verbatim by the ordering requirement and its same-timestamp scenario (ASM-001).
- FR-006 / BR-006 / BR-007 (TDD "Data-layer changes"): the ownership-scoped, pending-only cancel transition — covered by the `cancelLeaveRequest` requirement and its decided/other/nonexistent scenarios.
- NFR-INTEG-001 (0 rows affected on any non-pending status change): covered by the decided-row scenario.
- ADR-002 (conditional `UPDATE ... WHERE status = 'pending'` immutability; parameterized SQL): covered by the helper shape and the parameterization requirement.

### Evidence

- Unit tests against in-memory SQLite (`:memory:`): `cancelLeaveRequest` → pending own row `changes === 1` with decision fields null; approved/rejected/cancelled rows `changes === 0`; other-employee and nonexistent ids `changes === 0`; ordering returns `created_at DESC, id DESC` for a seeded same-timestamp pair; parameterized values with SQL metacharacters are stored literally.

### Demonstrates Reference Scenarios

Not applicable — this capability produces no user-inspected or decision-inspected surface; it is an internal data-layer mechanism. RS-005/RS-006 (cancel own pending; cancel refused once decided or for another's request) become observable through CAP-7's endpoint and CAP-8's page, which this capability underpins.

### NFR Assignments

| NFR | Route | Role | Obligation |
|---|---|---|---|
| NFR-INTEG-001 | built_and_tested | owner | `cancelLeaveRequest`'s conditional UPDATE returns `changes === 0` for every `status ≠ pending` and for non-owner/nonexistent ids — unit-tested against in-memory SQLite |

### Constraints

- Extends `src/db.ts` in place; **no schema change, no DDL, no migration** — the `leave_request` table shape is untouched (ADR-002's migration trigger is not invoked).
- better-sqlite3 synchronous API, parameterized/prepared statements only (ADR-002).
- `decideLeaveRequest` is **not** modified or repurposed for self-cancel; the two transitions stay distinct (TDD "Alternatives Considered").
- The `id DESC` tiebreak is a query-ordering change only; it must not change the existing index usage — the `(employee_email, created_at DESC)` index still serves the query (ADR-004).

### Assumptions

- ASM-001 holds: `created_at` (ISO-8601 UTC, second granularity) may collide, so the `id DESC` tiebreak is the deterministic order; validated at build review.
- The helper returns only the changed-row count; distinguishing `404` from `409` is the endpoint's job (CAP-7 reads the row first, per the TDD finding 3).

### Contracts / Interfaces

- Consumes CAP-2's `src/db.ts` exports (`insertLeaveRequest`, `getLeaveRequestById`, `listLeaveRequestsByEmployee`) and the `LeaveRequest` camelCase shape (`id, employeeEmail, employeeName, type, startDate, endDate, reason, status, createdAt, decidedBy, decidedAt, decisionComment`).
- Provides `cancelLeaveRequest(db, { id, employeeEmail })` → `changes: number`, and the re-ordered `listLeaveRequestsByEmployee(db, employeeEmail)` → `LeaveRequest[]` (now `created_at DESC, id DESC`) — the contracts CAP-7's handlers consume.

### API Surface (indicative)

None — this capability exposes no HTTP surface; it is consumed by CAP-7's handlers.

### Data owned

None new — it adds queries/transitions over the existing `leave_request` table (owned by CAP-2). No new tables, columns, or indexes.

### Events published

None.

### Events consumed

None.

### Implementation Notes

- `cancelLeaveRequest` is the second conditional transition beside `decideLeaveRequest`; pin both with tests so F-003 cannot regress either (ADR-002 consequence).
- The `employee_email = ?` predicate is ownership enforcement at the data layer (defence in depth), and the `status = 'pending'` predicate is the integrity guard that makes a decided request immutable regardless of the preceding read (TDD "cancel" behaviour step 3).
- The `id DESC` tiebreak can be a second `ORDER BY` key or a tiebreak in the existing clause; either way the query must stay index-backed.

### Out of scope for this capability

- Any HTTP endpoint that calls these helpers (CAP-7).
- The HR decision transition (`decideLeaveRequest`) and any F-003 endpoint behaviour.
- Overlap detection (that is CAP-7's application-layer check), reason-length validation, and the page (CAP-8).
- Any schema change, migration tooling, or new index.

---

## CAP-7 — Employee Request API Endpoints (create, list mine, cancel)

**Depends on:** CAP-6 (the `cancelLeaveRequest` helper and ordered list), CAP-3 (the identity context `c.get("user")` and the `{ code, message }` envelope), CAP-2 (the `insertLeaveRequest`/`getLeaveRequestById` helpers)
**Owning service:** —
**Satisfies:** FR-001, FR-002, FR-003, FR-004, FR-005, FR-006, FR-007, FR-008, BR-001, BR-002, BR-003, BR-004, BR-006, BR-007, BR-008, SEC-001, SEC-002, SEC-008
**Governed by:** ADR-001 (gateway identity, ownership, no anonymous access), ADR-002 (conditional-UPDATE cancel), ADR-004 (unpaginated list)
**Domain:** `leave-request-api`

### Summary

Implements the three F-002 endpoints inside `registerApiRoutes` (`src/routes.ts`), ahead of the `/api/*` catch-all: `POST /api/requests` (application-layer validation — type, date order and ISO calendar form, reason length, overlap — then insert owned by the caller, `201`), `GET /api/requests/mine` (`200 { requests: LeaveRequest[] }`, own rows only, newest first via CAP-6's ordering), and `POST /api/requests/{id}/cancel` (owner cancels pending → `200`; `404 not_found` for non-integer/nonexistent/other's; `409 not_pending` for decided). Every handler derives ownership from `c.get("user").email`, never a client value; every error uses the existing `{ code, message }` envelope; `GET /api/me` and the catch-all are preserved. Stops at the API: the page (CAP-8) is the only consumer.

### Requirements (ADDED)

- **Requirement: Create a leave request**
  - `POST /api/requests` SHALL accept a JSON body `{ type, startDate, endDate, reason? }` and, when valid, insert a row owned by the authenticated user (`employeeEmail = c.get("user").email`, `employeeName = c.get("user").name ?? ""`) with `status` pending, returning `201` with the created camelCase `LeaveRequest`.
  - Scenario: Valid submission creates a pending request (RS-001)
    - **WHEN** an authenticated employee submits a body with `type` in `annual|sick|unpaid`, well-formed `startDate ≤ endDate`, an absent-or-≤200-character `reason`, and no overlapping own pending/approved request
    - **THEN** the response is `201` with the created request (`status: "pending"`) and it appears at the top of the employee's own newest-first list
  - Scenario: Malformed body refused
    - **WHEN** the request body is not a parseable JSON object
    - **THEN** the response is `422` with `{code:"invalid_request", message:...}` and nothing is persisted
- **Requirement: Date-order and calendar validation**
  - The endpoint SHALL refuse with `422 invalid_request` when `endDate < startDate`, or when either date is not a well-formed ISO `YYYY-MM-DD` calendar date (BR-001; RSK-005 — the DDL's raw text CHECK does not enforce calendar validity).
  - Scenario: End before start refused (RS-002)
    - **WHEN** an authenticated employee submits `startDate` later than `endDate`
    - **THEN** the response is `422 {code:"invalid_request"}` and nothing is persisted
  - Scenario: Malformed or non-ISO date refused
    - **WHEN** either date is missing, not `YYYY-MM-DD`, or names an impossible calendar day (e.g. `2026-02-31`)
    - **THEN** the response is `422 {code:"invalid_request"}` and nothing is persisted
- **Requirement: Type and reason-length validation**
  - The endpoint SHALL refuse with `422 invalid_request` when `type` is outside `annual|sick|unpaid` (BR-002), or when `reason` is present and longer than 200 characters (BR-003 — application-layer only; the DDL has no length CHECK).
  - Scenario: Invalid type refused (RS-003)
    - **WHEN** `type` is not one of `annual`, `sick`, `unpaid`
    - **THEN** the response is `422 {code:"invalid_request"}` and nothing is persisted
  - Scenario: Over-length reason refused (RS-003)
    - **WHEN** `reason` is present with more than 200 characters
    - **THEN** the response is `422 {code:"invalid_request"}` and nothing is persisted
- **Requirement: Overlap refusal**
  - The endpoint SHALL refuse with `409 overlap` when the new inclusive date interval intersects any of the caller's own `pending` or `approved` requests, and SHALL NOT refuse on the caller's `cancelled` or `rejected` requests (BR-004). The check and the insert SHALL run as one synchronous block on the single better-sqlite3 connection (RSK-001).
  - Scenario: Overlapping submission refused (RS-004)
    - **WHEN** the new interval overlaps a pending or approved request of the caller's own (`aStart <= bEnd AND bStart <= aEnd`, inclusive)
    - **THEN** the response is `409 {code:"overlap"}` and nothing is persisted
  - Scenario: Cancelled or rejected requests never block
    - **WHEN** the only intersecting rows are the caller's own `cancelled` or `rejected` requests
    - **THEN** the submission is accepted (`201`), not refused
- **Requirement: List the caller's own requests**
  - `GET /api/requests/mine` SHALL return `200` with `{ requests: LeaveRequest[] }` containing only the authenticated caller's own requests, ordered newest first (`created_at DESC, id DESC`), each carrying `status` and `decisionComment`, unpaginated per ADR-004.
  - Scenario: Own list is newest-first and complete (RS-005)
    - **WHEN** an authenticated employee requests their list
    - **THEN** the response is `200 { requests: [...] }` with exactly the caller's rows, `created_at DESC, id DESC`, including status and decision comment
  - Scenario: Cross-employee isolation (SEC-002)
    - **WHEN** an employee requests their list while other employees' rows exist
    - **THEN** no other employee's row appears — the list is filtered by the resolved identity email
- **Requirement: Cancel the caller's pending request**
  - `POST /api/requests/{id}/cancel` SHALL cancel the caller's pending request (returning `200` with the updated request, `status: "cancelled"`); return `409 not_pending` when the request is decided; and return `404 not_found` for a non-integer id, a nonexistent id, or another employee's id without revealing its existence (BR-006, BR-007, SEC-002).
  - Scenario: Own pending request cancelled (RS-005)
    - **WHEN** the caller cancels their own pending request
    - **THEN** the response is `200` with `status: "cancelled"` and no decision fields set
  - Scenario: Decided request refused (RS-006a)
    - **WHEN** the caller cancels their own request whose `status` is `approved`, `rejected` or `cancelled`
    - **THEN** the response is `409 {code:"not_pending"}` and the row is unchanged
  - Scenario: Another employee's or nonexistent id returns 404 (RS-006b)
    - **WHEN** the caller cancels an id owned by another employee, or an id that does not exist, or a non-integer id
    - **THEN** the response is `404 {code:"not_found"}` — identical for all three, so the existence/state of another's request is not leaked
- **Requirement: No anonymous access (inherited)**
  - Every new endpoint SHALL inherit the shared identity middleware's `401 {"code":"no_user"}` when `X-User-Email` is missing or empty, with no handler running (SEC-001, RS-009).
  - Scenario: 401 without identity on each endpoint
    - **WHEN** any of the three new endpoints is requested without an `X-User-Email` header (or with an empty one)
    - **THEN** the response is `401 {code:"no_user"}` and no downstream handler runs
- **Requirement: Error envelope on every API error**
  - Every error response from the new endpoints SHALL use the existing `{ code, message }` envelope via `apiError()` — extended, never changed (FR-008).
  - Scenario: Envelope shape on every error case
    - **WHEN** any refusal above (`422`, `409`, `404`, `401`) is produced
    - **THEN** the body has exactly `code` and `message` fields, with the specified `code`
- **Requirement: Preserve GET /api/me and the catch-all**
  - `GET /api/me` SHALL behave exactly as F-001 delivered it, and the new routes SHALL be registered before the `/api/*` catch-all so unknown `/api` paths still return `404 not_found` (FR-007, RS-007; RSK-004).
  - Scenario: `/api/me` unchanged (RS-007)
    - **WHEN** an authenticated request hits `GET /api/me`
    - **THEN** the response is `200` with `{ email, name, isHr }` — identical to F-001
  - Scenario: Unknown `/api` path still 404
    - **WHEN** an authenticated request hits an `/api` path this run did not add
    - **THEN** the response is `404 {code:"not_found"}`

### Requirement Coverage

- FR-001 (create pending, AC-1): create requirement + RS-001.
- FR-002 (date order, AC-2): date-order requirement + RS-002.
- FR-003 (overlap, AC-3): overlap requirement + RS-004, incl. the BR-004 non-blocking edge.
- FR-004 (type/reason, AC-2): type-and-reason requirement + RS-003.
- FR-005 (own list newest-first with status + decision comment, AC-4): list requirement + RS-005, incl. the SEC-002 isolation edge.
- FR-006 (cancel, AC-5): cancel requirement + RS-005/RS-006.
- FR-007 (preserve `/api/me`, AC-6): preserve requirement + RS-007.
- FR-008 (envelope, AC-7): envelope requirement.
- SEC-001 (no anonymous access): inherited-401 requirement + RS-009. SEC-002 (own data only, no leak): isolation + 404 scenarios. SEC-008 (no PII in logs): handlers log no email/name — a constraint, not new logging.
- BR-001..BR-004, BR-006..BR-008: each mapped to its scenario above. BR-005/BR-009 (enumerations, tiebreak) are the schema/ordering already in CAP-2/CAP-6.

### Evidence

- `tests/requests.test.ts` against in-memory SQLite covers the TDD-001 §7 F-002 cases: create valid → `201` pending newest-first; end<start and malformed/non-ISO → `422`; bad type and reason>200 → `422`; overlap against own pending and approved → `409`; cancelled/rejected non-blocking → `201`; list returns own rows only, `created_at DESC, id DESC`, with status and decision comment; cancel own pending → `200` cancelled; cancel decided → `409 not_pending`; cancel other's / nonexistent / non-integer → `404`; `401 no_user` with missing/empty header on each endpoint; ordering tiebreak; envelope shape on every error case.
- The existing 45-test suite (identity, schema, static, config, health) keeps passing untouched; `GET /api/me` and the catch-all envelope are pinned by `tests/identity.test.ts`.

### Demonstrates Reference Scenarios

RS-001 (create → pending at top of list), RS-002 (end<start → `422`), RS-003 (bad type / over-length reason → `422`), RS-004 (overlap → `409`), RS-005 (own list newest-first; own pending cancel → cancelled), RS-006 (decided → `409 not_pending`; other's/nonexistent → `404`), RS-007 (`GET /api/me` preserved), RS-009 (no header → `401 no_user`). RS-008 (HR link visibility) is CAP-8's page-level scenario. The header/row fixtures each scenario needs are part of this capability's test deliverable.

### NFR Assignments

| NFR | Route | Role | Obligation |
|---|---|---|---|
| NFR-INTEG-001 | built_and_tested | conform | Cancel endpoint returns `409 not_pending` once decided; API test asserts the conditional UPDATE returns 0 rows on any `status ≠ pending` |
| NFR-PERF-001 | built_and_tested | conform | The list query stays index-backed on `(employee_email, created_at DESC)`; API-level timing test against 5,000 seeded rows |

### Constraints

- Handlers derive identity solely from `c.get("user")` — never a client-supplied email/name/role (SEC-002, ADR-001).
- Check-then-write (overlap → insert; read → cancel) stays in one synchronous block on the single better-sqlite3 connection (RSK-001; the architecture-driving constraint).
- No new error codes beyond the specified set (`invalid_request`, `overlap`, `not_pending`, `not_found`, `no_user`); the envelope is reused, not redefined.
- New routes register inside `registerApiRoutes` **before** the `/api/*` catch-all; `GET /api/me` stays first in registration order (TDD "Proposed Design").
- No schema change, no new configuration, no new middleware — the shared middleware supplies `401` and the context unchanged.

### Assumptions

- ASM-002: "overlap" is the inclusive-interval rule `aStart <= bEnd AND bStart <= aEnd`; boundary semantics confirmed at acceptance of RS-004.
- ASM-003: the gateway supplies both headers in production; `employeeName` coalesces `null` → `""` without a new error code (TDD "create" note).
- ASM-004: employee email is the stable ownership key.

### Contracts / Interfaces

- Consumes CAP-6's `cancelLeaveRequest` and re-ordered `listLeaveRequestsByEmployee`, CAP-2's `insertLeaveRequest`/`getLeaveRequestById`, and CAP-3's `c.get("user")` context + `apiError()` envelope.
- Defines the three endpoints' request/response contracts (below); these are the only server-side contracts the page (CAP-8) consumes.

### API Surface (indicative)

- `POST /api/requests` → `201` created `LeaveRequest` | `422 invalid_request` | `409 overlap` | `401 no_user`.
- `GET /api/requests/mine` → `200 { requests: LeaveRequest[] }` | `401 no_user`.
- `POST /api/requests/{id}/cancel` → `200` updated `LeaveRequest` | `404 not_found` | `409 not_pending` | `401 no_user`.
- `GET /api/me` (unchanged) → `200 { email, name, isHr }`.
- Unknown `/api/*` → `404 not_found` (unchanged).

### Data owned

None new — reads and writes the existing `leave_request` table through CAP-2/CAP-6's helpers.

### Events published

None.

### Events consumed

None.

### Implementation Notes

- Validation order is fixed by the TDD (body → type → dates → reason → overlap → insert); preserve it so the refusal matrix is deterministic.
- The `201` created-response shape uses camelCase to match the existing `LeaveRequest` interface and `GET /api/me`.
- The cancel handler must `getLeaveRequestById` first (to distinguish `404` from `409`), then run the conditional update; the update's `status='pending'` predicate — not the read — is what guarantees immutability.

### Out of scope for this capability

- The HR queue and decisions (`GET /requests/pending`, approve, reject) — F-003; `decideLeaveRequest` is untouched here.
- The My leave page and any client behaviour (CAP-8).
- Pagination (deliberately absent — ADR-004), rate limiting, session/sign-in, and any schema change.

---

## CAP-8 — My Leave Page (`/`)

**Depends on:** CAP-7 (the endpoints the page calls), CAP-4 (the static scaffold mapping `/` → `public/index.html`), CAP-3 (identity middleware before the page route; `GET /api/me` for `isHr`)
**Owning service:** —
**Satisfies:** FR-009, FR-010, FR-011, SEC-003 (HR-link share), NFR-PERF-001, NFR-A11Y-001, NFR-COMPAT-001
**Governed by:** ADR-001 (identity posture, server-side `isHr`), ADR-004 (unpaginated list render)
**Domain:** `my-leave-page`

### Summary

Creates `public/index.html` — the My leave page served at `/` — as a single self-contained file with the token block from `design-system/leaveflow/tokens.css` inlined into `<style>`, vanilla JavaScript, and minimal hand-written CSS (DEC-003, option (a); no framework, no build step). On load it fetches `GET /api/me` and `GET /api/requests/mine`; renders the form (type, start/end date, optional reason with `maxlength="200"` + counter) above the table of the caller's own requests (status badge, decision comment) with a Cancel button on pending rows only; renders the HR-page link only when `isHr` is true; submits `POST /api/requests` and `POST /api/requests/{id}/cancel`; and surfaces refusal outcomes as live-region status messages. Meets WCAG 2.1 AA and evergreen-desktop compatibility. Stops at the page: no endpoint changes, no new files beyond `public/index.html`.

### Requirements (ADDED)

- **Requirement: Self-contained page at `/`**
  - The page SHALL be a single `public/index.html` served by the existing static scaffold, inlining the token block from `design-system/leaveflow/tokens.css` as its first `<style>` rules (prefixed with a source comment naming the token file), with **no external CSS/JS/asset references** — the F-001 route map serves no other files (ui-contract "Theme Wiring").
  - Scenario: Tokens inlined, no external references
    - **WHEN** the served `index.html` is inspected
    - **THEN** its first `<style>` rules are the token block with the source comment, and no `<link>`/external `<script>`/`url()` reference points at a file the route map cannot serve
  - Scenario: Page served behind identity
    - **WHEN** `GET /` is requested with valid identity headers
    - **THEN** the page HTML is served (`200`, `text/html`); without `X-User-Email` it is `401 no_user` (inherited from CAP-3/CAP-4)
- **Requirement: Render form and request table**
  - The page SHALL render a form (type select, start-date and end-date inputs, optional reason textarea with client `maxlength="200"` and a character counter) above a table of the caller's own requests showing start/end date, type, reason, a status badge (text label + colour, never colour alone) and decision comment, with a Cancel button on pending rows only (FR-009; SCR-1; CMP-1, CMP-4, CMP-5, CMP-7, CMP-8, CMP-9).
  - Scenario: Populated list renders with a Cancel button on pending rows only
    - **WHEN** `GET /api/requests/mine` returns rows and the page renders them
    - **THEN** each row shows dates, type, reason, status badge and decision comment; a Cancel button appears on `pending` rows and nowhere else
- **Requirement: HR-page link visibility**
  - The page SHALL render the HR-page link (`/hr`) only when `GET /api/me` returns `isHr: true`, using the server-side flag as the sole authority — the page never decides HR-ness itself (FR-010, SEC-003; CMP-1 variant, CMP-3).
  - Scenario: HR officer sees the link, employee does not (RS-008)
    - **WHEN** the page loads for a user whose email is in `HR_EMAILS`
    - **THEN** the HR-page link is visible; for a user not in `HR_EMAILS` it is absent
- **Requirement: Submission and cancellation actions**
  - The page SHALL submit new requests via `POST /api/requests` and cancel via `POST /api/requests/{id}/cancel` (same-origin, gateway-authenticated), refresh the list on success, and render refusal outcomes (`422 invalid_request`, `409 overlap`) as visible status messages in a live region (RSK-007; CMP-6).
  - Scenario: Successful submit appears at the top (RS-001)
    - **WHEN** a valid form submission succeeds (`201`)
    - **THEN** the table refreshes and the new pending request appears at the top
  - Scenario: Refusal is visible, not silent (RS-002/RS-004)
    - **WHEN** a submission is refused with `422` or `409`
    - **THEN** a status message in a `role="status"`/`aria-live` region announces the refusal outcome
- **Requirement: Empty, loading and error states**
  - The page SHALL render an empty state ("No requests yet" with a pointer to the form), a loading state (skeleton rows with reserved height, reduced-motion-safe), and a load-error state ("Couldn't load your requests" with a Try again button) (CMP-10, CMP-11, CMP-12).
  - Scenario: Empty list shows the empty state
    - **WHEN** `GET /api/requests/mine` returns an empty `requests` array
    - **THEN** the "No requests yet" empty state is shown
  - Scenario: List fetch fails shows the error state with retry
    - **WHEN** `GET /api/requests/mine` fails
    - **THEN** the "Couldn't load your requests" error state with a Try again button is shown
- **Requirement: Theme toggle (light/dark)**
  - The page SHALL provide a theme toggle defaulting to the OS `prefers-color-scheme` and persisting the explicit choice, applying the `[data-theme="dark"]` palette (CMP-2; ui-contract "Token Overrides").
  - Scenario: Toggle switches and persists
    - **WHEN** the user toggles the theme
    - **THEN** the `data-theme` attribute flips to the chosen palette and the choice is persisted for the next load
- **Requirement: WCAG 2.1 AA conformance**
  - The page SHALL meet WCAG 2.1 level AA (NFR-A11Y-001): a programmatic label on every form control, keyboard-operable Cancel (a real `<button>` issuing a POST), status messages exposed to assistive technology, status badges conveyed by text and colour (never colour alone), and text contrast ≥ 4.5:1 (≥ 3:1 for large text/UI) in both themes.
  - Scenario: Automated markup/contrast checks pass
    - **WHEN** the automated markup/contrast checks run against the rendered page
    - **THEN** labels, keyboard operability, live-region status messages, and both-theme contrast pass
- **Requirement: Page performance**
  - The page SHALL load `/` including its request-table data in under 2 seconds with 5,000 `leave_request` rows in the database (FR-011, NFR-PERF-001).
  - Scenario: Performance budget met at scale
    - **WHEN** the performance test seeds 5,000 rows and times the index-backed list query and the `/` page response
    - **THEN** the page load completes in under 2 seconds

### Requirement Coverage

- FR-009 (page renders form + table + cancel, AC-1/AC-4/AC-5): render requirement + RS-001/RS-005.
- FR-010 (HR link, AC-6): HR-link requirement + RS-008.
- FR-011 (2-second load): performance requirement + NFR-PERF-001.
- SEC-003 (server-side `isHr`, HR-link visibility): the HR-link requirement uses `isHr` from `/api/me` as sole authority.
- NFR-A11Y-001 (WCAG 2.1 AA), NFR-COMPAT-001 (evergreen browsers), NFR-PERF-001 (page load): assigned below.

### Evidence

- `public/index.html` exists and is served at `/` with `text/html`; the token block is inlined (source comment present), no external file references.
- Automated a11y markup/contrast checks pass (labels, keyboard-operable Cancel, live-region status messages, both-theme contrast); one manual check recorded at QA.
- The performance test record: 5,000 seeded rows, list query + page response under 2 seconds.
- Manual four-browser check (Chrome, Edge, Firefox, Safari) of form, list and cancel recorded at QA.
- The existing 45-test suite keeps passing; `GET /` without identity still returns `401` (no anonymous page).

### Demonstrates Reference Scenarios

RS-001 (valid submit appears at the top of the table), RS-005 (cancel reflects in the list as `cancelled`), RS-006 (Cancel button hidden once a request is no longer pending), RS-008 (HR link visible to `isHr` users only) — all four become concretely observable on this page. Implements **SCR-1** and **CMP-1, CMP-2, CMP-3, CMP-4, CMP-5, CMP-6, CMP-7, CMP-8, CMP-9, CMP-10, CMP-11, CMP-12**, per `docs/design/ui-inventory.md`; source reference `docs/design/mockup/my-leave.html` (no Figma node reference is recorded in the inventory). The seed/fixture data to show each scenario (identity via headers, request rows across all four statuses) is part of this capability's own deliverable — not a later demo capability.

### NFR Assignments

| NFR | Route | Role | Obligation |
|---|---|---|---|
| NFR-PERF-001 | built_and_tested | owner | Automated performance test: seed 5,000 rows, time the index-backed list query and the `/` page response, assert < 2 s |
| NFR-A11Y-001 | built_and_tested | owner | Automated markup/contrast checks (≥ 4.5:1 text, ≥ 3:1 large text/UI, labels on every form control, keyboard-operable Cancel, live-region status messages) in the API-level test environment; one manual check recorded at QA |
| NFR-COMPAT-001 | prepared_for_qa | owner | Page written with evergreen-only vanilla HTML/CSS/JS (no exotic or legacy APIs); QA runs the manual four-browser check (current Chrome, Edge, Firefox, Safari) |

### Constraints

- Plain HTML + vanilla JavaScript + minimal hand-written CSS; no framework, no build step, no CSS baseline dependency (TDD §2; DEC-003 option (a)).
- Self-contained: no external CSS/JS/asset file references — the static scaffold serves only `index.html` and `hr.html` (ui-contract finding 1).
- The page sits behind the identity middleware (no anonymous access); `isHr` comes only from `/api/me` (SEC-003).
- WCAG 2.1 AA is binding (NFR-A11Y-001); evergreen desktop browsers only (NFR-COMPAT-001).
- The HR-page link target `/hr` (→ `hr-queue.html`) is F-003 scope — the link is rendered, the page itself is not built this run (ui-inventory Gaps).

### Assumptions

- The gateway supplies both identity headers to the browser request for `/` (ASM-003); the page assumes an authenticated user on first paint (ui-contract finding 3).
- ASM-005: the caller's own list is far smaller than the 5,000-row database total, so the unpaginated table render is well within the 2-second budget (ADR-004).
- `name` may be `null` (missing `X-User-Name`), so the page renders a fallback for a missing name (ui-contract finding 4).

### Contracts / Interfaces

- Consumes CAP-7's endpoints (`GET /api/me`, `GET /api/requests/mine`, `POST /api/requests`, `POST /api/requests/{id}/cancel`) and the camelCase `LeaveRequest` shape.
- Consumes the CAP-4 static route `/` → `public/index.html` (the route map needs **no** code change; adding the file is the only change).
- Consumes the token file `design-system/leaveflow/tokens.css` (inlined, never linked).

### API Surface (indicative)

None — the page is a static HTML asset; it is served at `/` and calls CAP-7's API.

### Data owned

None — the page persists nothing server-side; it renders data fetched from CAP-7. (Theme preference is browser-local.)

### Events published

None.

### Events consumed

None.

### Implementation Notes

- The page must be written by hand against the mockup (`docs/design/mockup/my-leave.html`), not generated by a framework; keep the rendered identity/request rows driven by the API, not the mockup's illustrative sample data.
- Cancel is a real `<button>` issuing a same-origin authenticated `POST` — never a link or a GET (RSK-006; SEC-002).
- The theme toggle persists via `localStorage` and respects `prefers-reduced-motion` for the skeleton pulse (ui-contract "animation-discipline").
- The status-message region uses `role="status"` + `aria-live="polite"` so refusals are announced (RSK-007).

### Out of scope for this capability

- The HR queue page at `/hr` and all F-003 decision behaviour (the link target is recorded, not built).
- Any endpoint or data-layer change (CAP-6/CAP-7); any new server-side file beyond `public/index.html`.
- Pagination controls, search/filter, drill-down detail views (none specified; ADR-004).
- A logo/brand asset (none supplied — the text wordmark "LeaveFlow" stands; ui-inventory Gaps).
- Sign-in, leave balances, accruals, public holidays, payroll, email notifications, line-manager approval.

---

## Cross-Cutting Concerns

- **Identity posture (ADR-001)** — every route except `/healthz` requires `X-User-Email`; `isHr` is always computed server-side from `HR_EMAILS`. CAP-7's handlers and CAP-8's page both consume `c.get("user")` / `/api/me` and never a client-supplied role or email.
- **Error envelope** `{ code, message }` via `apiError()` (established CAP-3) — CAP-7 extends it to every new error; the envelope is never redefined.
- **Parameterized SQL only** (ADR-002) — CAP-6's new helpers follow it; no user-controlled string is concatenated into SQL.
- **No PII in logs (SEC-008)** — CAP-7's handlers add no email/name logging; the only identity-derived log field remains the `isHr` boolean.
- **Atomic check-then-write** (RSK-001) — CAP-7's overlap→insert and read→cancel run in one synchronous block on the single better-sqlite3 connection.
- **No schema change** — F-002 adds no DDL, no migration, no new index, no new configuration; ADR-002's migration trigger is not invoked.
- **In-memory SQLite testing** (TDD-001 §7) — all automated tests run against `:memory:`/scratch SQLite; no E2E tests; the suite grows monotonically from F-001's 45.
- **Manual deployment (ADR-003)** — F-002 ships no deployment change; the recreate rollout needs only the standard backup-before-update, plus verifying `public/index.html` is present in the image.

## Dependency Order (Suggested Implementation Sequence)

```
CAP-6 data-layer extensions   ◀─── depends on CAP-2 (archived)
      │
      ▼
CAP-7 API endpoints           ◀─── depends on CAP-6, CAP-3, CAP-2 (archived)
      │
      ▼
CAP-8 My leave page           ◀─── depends on CAP-7, CAP-4, CAP-3 (archived)
```

Wave 1 (no new prerequisites — depends only on archived F-001): CAP-6
Wave 2 (depends on Wave 1): CAP-7
Wave 3 (depends on Wave 2): CAP-8

## NFR Coverage

| NFR | Outcome | Capabilities | Provided by | Approver | Reason |
|---|---|---|---|---|---|
| NFR-PERF-001 | assigned | CAP-8 (owner), CAP-7 (conform) | — | — | — |
| NFR-A11Y-001 | assigned | CAP-8 | — | — | — |
| NFR-COMPAT-001 | assigned | CAP-8 | — | — | — |
| NFR-INTEG-001 | assigned | CAP-6 (owner), CAP-7 (conform) | — | — | — |
| NFR-AVAIL-001 | not_applicable | — | — | — | F-002 adds no infrastructure and changes nothing about availability; the 99.9% monthly target and its `/healthz` probe pattern are carried from ADR-003 (F-001 CAP-5) and unchanged by this run |

## Summary Table

| ID | Capability | Depends on | Service | FRs |
|---|---|---|---|---|
| CAP-6 | Data-Layer Extensions: `cancelLeaveRequest` and List-Ordering Tiebreak | CAP-2 | — | FR-005, FR-006 |
| CAP-7 | Employee Request API Endpoints (create, list mine, cancel) | CAP-6, CAP-3, CAP-2 | — | FR-001, FR-002, FR-003, FR-004, FR-005, FR-006, FR-007, FR-008 |
| CAP-8 | My Leave Page (`/`) | CAP-7, CAP-4, CAP-3 | — | FR-009, FR-010, FR-011 |
