# LeaveFlow Employee Leave Requests (F-002) — End-to-End Discovery and Requirements Baseline

## Document Control
| Field | Value |
|---|---|
| Title | LeaveFlow Employee Leave Requests (F-002) — End-to-End Discovery and Requirements Baseline |
| Version | 1.0 (final — incorporates the human's answers to Analyser question batch 1) |
| Status | Draft for analysis gate |
| Date | 2026-12-14 |
| Prepared from | FRD F-002 (docs/planning/features/F-002-employee-leave-requests/frd.md); BRD-001 (docs/sources/BRD-001-leaveflow-business-requirements-document/extracted.md); TDD-001 (docs/sources/TDD-001-leaveflow-technical-design-document/extracted.md); human answers to the Analyser question batch of 2026-12-14; the delivered F-001 codebase (src/, tests/, ADRs 001–003); F-001 build report (docs/ralph/report.md); ADR-003 (docs/adrs/003-deployment-topology-compose-single-server.md) |
| Owners | Product Owner, Human Resources |
| Approver | The project's Architect, in the IRIS Console |
| Requirement-level source anchors | FRD §Source requirements: BRD-001-R002..R011 and TDD-001-R007..R016. This baseline cites the BRD/TDD sections those IDs name; the FRD is the authoritative FRD→Rxxx mapping. |

## Run Configuration Answers
| Answer | Value | Status | Source |
|---|---|---|---|
| — | No run-configuration answers found in the F-002 source. The FRD states nothing about UI Design, Deep Review, Target or deployment intake. | — | — |

Project-level notes for the Orchestrator (not restated as answers of this run): TDD-001 §6 provides a complete textual specification of the My leave page (layout, controls, table columns, HR link), which is directly relevant to the `UI Design` question — `provided` is the natural reading, but the source does not state it. Deployment intake was answered at project level on 2026-12-03 and is recorded in ADR-003 (manual deployment, Compose on a single server, recreate rollout, production-only ladder); F-002 adds no schema change and no new infrastructure, so nothing in this run re-opens it.

## Executive Summary

Employees currently request leave by email and HR tracks it in a shared spreadsheet; employees cannot see whether a request was decided. F-002 delivers the employee-facing half of the replacement: the My leave page at `/` where an employee submits a leave request (annual, sick or unpaid; start and end dates; optional reason up to 200 characters), sees all of their own requests newest first with status and any decision comment, and cancels a request while it is still pending. Validation (dates, type, reason length, overlap with the employee's pending or approved requests) is refused with the TDD's `{ code, message }` error codes. Four endpoints (`GET /api/me`, `GET /api/requests/mine`, `POST /api/requests`, `POST /api/requests/{id}/cancel`) sit on the F-001 service, which already provides the process, the `leave_request` table, identity resolution and the `/api` error envelope.

Confirmed by the human on 2026-12-14: leave data is **internal personal data** governed by a simple retention rule (records kept while employed + 12 months, then deleted); accessibility target is **WCAG 2.1 AA** (validated by markup/contrast checks in the API-level test environment plus a manual check — not an end-to-end test); supported clients are **evergreen desktop browsers only** (current Chrome, Edge, Firefox, Safari).

**Readiness:** Ready for Architecture — TDD-001 specifies the design, F-001's foundation is built and tested, every open item has a named owner, and none blocks design or build.

## Business Context and Success Measures

The current process — email to HR, tracking in a shared spreadsheet — is error-prone: requests are missed and employees have no visibility into decision status (BRD-001 §1). F-002 gives employees "one place to request leave and see its status" (BRD-001 §2, first objective). The HR half (the queue and decisions) is F-003; until it lands, submitted requests stay pending with no one to decide them — an expected intermediate state of the wave plan, not a defect.

**Success measures** (BRD-001 §7, project-level, not validatable by this run alone):
- All leave requests are made through the application within one month of launch.
- Leave is no longer tracked in the HR spreadsheet.

**Run-level success:** an employee can submit, see and cancel leave requests end-to-end on the My leave page, with every refusal case returning the specified error code, and the page loads in under 2 seconds against 5,000 seeded requests.

## Stakeholders, Users, Roles and Personas

| Role | Interest | Source |
|---|---|---|
| Employee | Requests leave, sees its status and decision comment, cancels pending requests | BRD-001 §4; FRD |
| HR officer | Sees the link to the HR page (their queue is F-003); is also an employee with their own leave | BRD-001 §4; TDD-001 §6 |
| Product Owner, Human Resources | Acceptance authority; owns business rules and the retention decision | BRD-001 document control |
| Tech Lead, Human Resources | Owns the technical design being implemented | TDD-001 document control |

## Scope

### In Scope
- `POST /api/requests` — create a pending leave request, with validation: leave type, date order, reason length, overlap (BRD-001 §5; TDD-001 §5)
- `GET /api/requests/mine` — the user's own requests, newest first
- `POST /api/requests/{id}/cancel` — owner cancels a pending request; `409 not_pending` / `404` error cases
- `GET /api/me` — already delivered by F-001 (CAP-3); this run verifies it and preserves it against regression
- The `/api` JSON error convention `{ code, message }` — extended to every new endpoint (established in F-001, `src/routes.ts:13-15`)
- The My leave page at `/` — form above the request table, status, decision comment, Cancel button on pending rows, HR-page link for HR officers (TDD-001 §6)
- Performance validation of the page against up to 5,000 requests (BRD-001 §6)
- Accessibility conformance (WCAG 2.1 AA) and evergreen-browser compatibility of the page

### Out of Scope
- The HR queue and decisions — `GET /requests/pending`, approve, reject (F-003; this FRD does not change how decisions are recorded)
- Sign-in (the gateway identifies users), leave balances and accruals, public holidays, payroll integration, email notifications, line-manager approval (BRD-001 §3)
- Schema changes to `leave_request` — the F-001 table supports every field F-002 needs; no DDL and no migration in this run
- End-to-end browser tests (TDD-001 §7 explicitly excludes them; the WCAG manual check is a manual check, not an E2E test)

### Future Scope
- F-003: HR review and decisions (the queue, approve/reject with mandatory rejection comment, decision audit).
- F-004: the API test suite consolidating coverage.
- Retention deletion mechanics (see DEC-002/SEC-005) — the rule is confirmed here; its execution procedure is an operations deliverable.

## Current State

The project is greenfield but not empty: F-001 is built, observed COMPLETE and merged to `plan-v1` (docs/ralph/report.md). What exists today, with evidence:

- **Service and pages scaffold** — Node.js 22 + Hono + TypeScript, one process, serves static pages; `GET /healthz` healthcheck; 45 tests pass across `tests/` (docs/ralph/report.md; package.json).
- **`GET /api/me` already implemented** — returns `{ email, name, isHr }` from the identity context (`src/routes.ts:18-21`). TDD-001 §5 lists it as an F-002 endpoint; it is therefore a **preserve-and-verify** requirement here, not a new build.
- **`/api` error envelope already established** — `apiError(code, message)` and a catch-all `404 not_found` for every unimplemented `/api` path (`src/routes.ts:13-15, 25-27`). F-002 extends the convention; it does not create it.
- **Data layer complete, unused by endpoints** — `leave_request` created idempotently at start-up with the TDD-001 §4 DDL, both indexes, WAL mode, parameterized statements, `insertLeaveRequest` helper ready (`src/db.ts:74-139`). The DDL has a CHECK on `end_date >= start_date` (`src/db.ts:89`) and on the type/status enums (`src/db.ts:79, 83-84`), but **no length CHECK on `reason`** (`src/db.ts:82`) — the 200-character rule is application-level validation (BR-003).
- **Identity middleware live** — `401 no_user` on missing/empty `X-User-Email`, `isHr` computed server-side from start-up-cached `HR_EMAILS`, employee email/name never logged (`src/identity.ts:53-89`).
- **Deployment decided at project level** — ADR-003: manual deployment by the team, Docker Compose on a single company server, recreate rollout, production-only environment ladder, OS-level disk encryption, 99.9% availability target. F-001's requirement-baseline blockers DEC-001/DEC-002/DEC-004 were resolved by this ADR and the 2026-12-03 deployment intake.

**Documented vs implemented disagreement (worth recording, not a defect):** TDD-001 §5 documents seven API endpoints; only `GET /api/me` exists — the other six return the structured `404 not_found` by explicit design until F-002/F-003 add them (`src/routes.ts:4-7`). F-002 implements three of the remaining six; F-003 the last three.

## User Journeys and Business Workflows

### Journey 1 — Employee submits and tracks leave (this run)
1. Employee opens `/` in a desktop browser; the gateway has identified them (`X-User-Email`, `X-User-Name`).
2. The My leave page shows a form (type, start date, end date, reason) above their request table.
3. Employee submits a request; it is validated (type, date order, reason length, overlap) and created pending, appearing at the top of the table.
4. Later visits show the request's status (pending / approved / rejected / cancelled) and, once decided by HR (F-003), the decision comment.
5. While a request is pending, the employee can cancel it; after a decision, cancel is refused.

### Journey 2 — HR officer decides requests (F-003; this run contributes the entry point)
1. An HR officer opens `/`; because their email is in `HR_EMAILS`, `isHr` is true and the page shows a link to the HR page.
2. The queue, approve and reject behaviour are F-003 scope. This run only guarantees the link is visible to HR officers and absent for employees.

## Functional Requirements

| ID | Requirement | Source | Stakeholder | Journey | Acceptance Criterion | Status |
|---|---|---|---|---|---|---|
| FR-001 | An employee can submit a leave request with a leave type (annual, sick or unpaid), a start date, an end date and an optional reason of up to 200 characters; the request is created with status pending | BRD-001 §5.1; TDD-001 §5 (POST /requests); FRD §Requirements covered, AC-1 | Employee | 1 | A valid submission appears as pending at the top of the employee's own list (AC-1) | Confirmed |
| FR-002 | A request whose end date is before its start date is refused with `422 invalid_request` | BRD-001 §5.2; TDD-001 §5; FRD AC-2 | Employee | 1 | end < start → `422 {code: invalid_request}` (AC-2) | Confirmed |
| FR-003 | A request that overlaps the employee's pending or approved requests is refused with `409 overlap` | BRD-001 §5.2; TDD-001 §5; FRD AC-3 | Employee | 1 | Overlapping submission → `409 {code: overlap}` (AC-3) | Confirmed |
| FR-004 | A request with an invalid leave type or a reason over 200 characters is refused with `422 invalid_request` | BRD-001 §5.1; TDD-001 §5; FRD AC-2 | Employee | 1 | Bad type or long reason → `422 invalid_request` (AC-2) | Confirmed |
| FR-005 | `GET /requests/mine` returns the user's own requests, newest first, with status and decision comment; an employee never sees another employee's requests | BRD-001 §5.3, §6; TDD-001 §5; FRD AC-4 | Employee | 1 | Own list is newest-first with status and decision comment (AC-4) | Confirmed |
| FR-006 | `POST /requests/{id}/cancel` cancels the owner's pending request; `409 not_pending` if it is no longer pending; `404` if it is not the user's request | BRD-001 §5.4; TDD-001 §5; FRD AC-5 | Employee | 1 | Cancel works on own pending request; `409 not_pending` once decided; `404` for another user's (AC-5) | Confirmed |
| FR-007 | `GET /api/me` returns the user's email, name and HR-officer flag — delivered by F-001 (CAP-3, `src/routes.ts:18-21`); this run must preserve its behaviour and keep it covered by tests | TDD-001 §5; FRD AC-6 | Any user | 1, 2 | Response fields correct; unchanged by this run's work (AC-6) | Confirmed |
| FR-008 | All endpoints live under `/api`, JSON in and out; every error uses `{ code, message }` — the convention established in F-001 is extended to every new endpoint, never changed | TDD-001 §5; FRD AC-7 | Tech Lead | 1, 2 | Every error response from a new endpoint carries `code` and `message` (AC-7) | Confirmed |
| FR-009 | The My leave page at `/` renders the form (type, start date, end date, reason) above a table of the user's requests showing status, decision comment and a Cancel button on pending rows | TDD-001 §6; FRD line 21; FRD AC-1, AC-4, AC-5 | Employee | 1 | Submit, list and cancel are all demonstrable on the page (AC-1, AC-4, AC-5) | Confirmed |
| FR-010 | HR officers see a link to the HR page on the My leave page; employees do not | TDD-001 §6; FRD AC-6 | HR officer | 2 | `isHr` user sees the link; non-HR user does not (AC-6) | Confirmed |
| FR-011 | Pages load in under 2 seconds with up to 5,000 requests in the database | BRD-001 §6; FRD §Applicable NFRs; FRD line 15 | Product Owner | 1 | NFR-PERF-001 validation passes with 5,000 seeded requests | Confirmed |

## Reference Scenarios

| ID | Actors | Trigger / Input | Expected Observable Outcome | Source |
|---|---|---|---|---|
| RS-001 | Employee | Valid submission: type annual (or sick/unpaid), start date ≤ end date, reason ≤ 200 chars or absent, no overlapping pending/approved request of their own | Request created with status `pending` and appears at the top of `GET /requests/mine` and of the page table | FRD AC-1; BRD-001 §5.1 |
| RS-002 | Employee | Submission with end date before start date | `422` with `{code: "invalid_request", message: ...}`; nothing persisted | FRD AC-2; BRD-001 §5.2 |
| RS-003 | Employee | Submission with a type outside annual/sick/unpaid, or a reason longer than 200 characters | `422` `{code: "invalid_request"}`; nothing persisted | FRD AC-2; BRD-001 §5.1; TDD-001 §5 |
| RS-004 | Employee | Submission overlapping any of the employee's own pending or approved requests | `409` `{code: "overlap"}`; nothing persisted | FRD AC-3; BRD-001 §5.2; TDD-001 §5 |
| RS-005 | Employee (owner) | Cancel on own request with status `pending` | Status becomes `cancelled`; the row shows Cancel no longer / reflects the new state in the list | FRD AC-5; BRD-001 §5.4 |
| RS-006 | Employee | (a) Cancel on own request already approved/rejected/cancelled; (b) cancel on a request owned by a different employee | (a) `409` `{code: "not_pending"}`; (b) `404` — in both cases the request is unchanged | FRD AC-5; TDD-001 §5 |
| RS-007 | Any identified user | `GET /api/me` | `200` with the caller's email, name and `isHr` flag | FRD AC-6; TDD-001 §5 (delivered F-001, CAP-3) |
| RS-008 | HR officer vs employee | Load `/` as a user whose email is in `HR_EMAILS`, then as one who is not | HR officer sees a link to the HR page; employee sees none | FRD AC-6; TDD-001 §6 |
| RS-009 | Unidentified caller | Any `/api` request with `X-User-Email` missing or empty | `401` `{code: "no_user"}`; no downstream handler runs (applies to all new endpoints via the F-001 middleware) | TDD-001 §3; F-001 SEC-001 |

## Business Rules

| ID | Rule | Source | Status |
|---|---|---|---|
| BR-001 | A request's end date must be on or after its start date; otherwise the submission is refused (`422 invalid_request`) | BRD-001 §5.2; TDD-001 §4 (DDL check, `src/db.ts:89`) | Confirmed |
| BR-002 | Leave type is one of: annual, sick, unpaid | BRD-001 §5.1; TDD-001 §4 (`src/db.ts:79`) | Confirmed |
| BR-003 | Reason is optional and at most 200 characters. Enforced at the application layer only — the DDL has no length check (`src/db.ts:82`), so a missing server-side check would silently corrupt the rule | BRD-001 §5.1; TDD-001 §4, §5 | Confirmed |
| BR-004 | A new request must not overlap any of the employee's **pending or approved** requests; cancelled and rejected requests never block a new one | BRD-001 §5.2; FRD line 12 | Confirmed |
| BR-005 | Request status is one of: pending, approved, rejected, cancelled | TDD-001 §4 (`src/db.ts:83-84`) | Confirmed |
| BR-006 | Decided requests (status ≠ pending) cannot be edited, deleted or re-cancelled; cancel on a decided request returns `409 not_pending` — enforced by the conditional `UPDATE ... WHERE status = 'pending'` | BRD-001 §6; TDD-001 §4 | Confirmed |
| BR-007 | Only the owner of a request can cancel it, and only while it is pending | BRD-001 §5.4; TDD-001 §5 | Confirmed |
| BR-008 | An employee sees only their own requests; only HR officers can see other employees' requests or make decisions (the HR side arrives with F-003) | BRD-001 §6 | Confirmed |
| BR-009 | "Newest first" means `created_at` descending; ties break by descending `id` (ASM-001) | TDD-001 §5 (GET /requests/mine); TDD-001 §4 index (employee_email, created_at desc) | Assumed |

## Data Requirements

- **Entity: leave_request** — the only business entity this run touches. System of record: the SQLite file at `DATABASE_FILE`. F-002 reads and writes it through the existing F-001 data layer; **no schema change and no migration** — the table already carries every field, both enum CHECKs and the date-order CHECK (`src/db.ts:74-95`). Status: Confirmed.
- **Data classification — internal personal data** — employee name, email, leave type (including sick and unpaid), dates and optional reason are internal personal data, held behind the company gateway with access restricted to the record's owner and (in F-003) HR officers. Confirmed by the human on 2026-12-14 (Analyser question batch 1, answer 1). Status: Confirmed.
- **Retention rule** — leave records are kept **while the person is employed, plus 12 months, then deleted**. Confirmed by the human on 2026-12-14 (batch 1, answer 1); recorded as SEC-005. The execution mechanics are open (DEC-002): the mandated design has no background jobs (TDD-001 §2), so deletion is a manual/operational procedure, not code. Status: Confirmed (rule) / Open – Non-blocking (mechanics).
- **Volume and growth** — up to 5,000 requests is the stated performance condition (BRD-001 §6); no growth rate stated. One company, one database file; SQLite capacity is not a concern at this scale. Status: Confirmed (condition) / Assumed (growth).
- **Access patterns** — own-list query filtered by `employee_email`, newest first, served by the existing index `(employee_email, created_at DESC)` (`src/db.ts:93`); the HR queue (F-003) will use `(status, created_at)`. Status: Confirmed.
- **Consistency and integrity** — overlapping-refusal and pending-only-cancel are check-then-write operations on the same connection; `better-sqlite3` is synchronous and the process is single, so a check-then-insert in one synchronous block cannot interleave with another request's write. Validation and the conditional cancel UPDATE must remain in one synchronous block. Status: Confirmed (constraint).
- **Encryption at rest** — the SQLite file lives on the OS-encrypted disk (LUKS/BitLocker) per ADR-003 (DEC-002 resolved). Status: Confirmed.
- **Backup and restore** — the runbook backs up the SQLite file before every update plus a schedule; backup retention/loss-window remains an open team decision carried from F-001 (ADR-003 Consequences). Status: Open – Non-blocking.
- **No new data stores, no multi-tenancy** — one company, one database file; nothing in F-002 changes that. Status: Confirmed.

## Integration Requirements

- **Network gateway** — sole ingress; supplies `X-User-Email`/`X-User-Name` on every request and strips client-supplied `X-User-*` headers (ADR-001; gateway verification is a runbook deployment gate). All four F-002 endpoints depend on it. Status: Carried (Confirmed by design; the gateway's own configuration is ASM-001/DEP-002 of the F-001 baseline).
- **No new integrations** — F-002 adds no external systems, queues, webhooks or batch interfaces. Status: Confirmed.
- **Upstream feature dependency (F-001)** — the running Hono service, the `leave_request` table, the identity middleware and the environment configuration are this run's platform (FRD §Depends on). Status: Available — merged to `plan-v1`, 45 tests passing.

## UI/UX and Accessibility Requirements

- **Channel and browsers — evergreen desktop only** — current Chrome, Edge, Firefox and Safari; no legacy-browser or mobile support. Confirmed by the human on 2026-12-14 (batch 1, answer 3); recorded as NFR-COMPAT-001. Status: Confirmed.
- **Accessibility target — WCAG 2.1 level AA** for the My leave page. Confirmed by the human on 2026-12-14 (batch 1, answer 2); recorded as NFR-A11Y-001. Validation is markup/contrast checks in the API-level test environment plus one manual check — explicitly not an end-to-end test. Status: Confirmed.
- **Page layout (specified, not designed here)** — TDD-001 §6 fully describes the My leave page: a form (type, start date, end date, reason) above a table of the user's requests with status, decision comment and a Cancel button on pending rows; HR officers additionally see a link to the HR page. This is a build specification, not a visual design; no wireframes or design system exist or are required. Status: Confirmed.
- **Form behaviour** — date and type inputs, optional reason limited to 200 characters (client `maxlength` plus server-side check, BR-003); refusal outcomes (`invalid_request`, `overlap`) must be visible to the employee on the page. Exact error-display and affordance details (e.g. character counter, inline vs banner errors) are not specified — micro-UX decisions for the design/build stage within the WCAG AA constraint (Open Questions, non-blocking).
- **Empty, loading and confirmation states** — not specified in the source (e.g. an employee with no requests yet). Design/build-stage decisions under the TDD §6 layout. Status: Open – Non-blocking.
- **Localisation** — single language, single company; dates are ISO `YYYY-MM-DD` (TDD-001 §4). No i18n requirement. Status: Confirmed (absent by design).
- **Offline / responsive** — not required; desktop browsers on the company network. Status: Not Applicable.

## Security, Privacy and Compliance Requirements

| ID | Requirement | Driver (regulation / policy / risk) | Evidence Needed | Status |
|---|---|---|---|---|
| SEC-001 | No anonymous access: every `/api` request (all four new endpoints) without `X-User-Email` returns `401 no_user` and no handler runs | TDD-001 §3; F-001 identity middleware (`src/identity.ts:68-75`); risk: unauthenticated access to personal leave data | Tests on each new endpoint with the header missing | Confirmed |
| SEC-002 | Employees access only their own data: `GET /requests/mine` filters by the identity email; `POST /requests/{id}/cancel` returns `404` for another user's request and must not leak its existence or state | BRD-001 §6; risk: personal-data exposure between employees | Authorisation tests: cross-employee read attempt returns only own rows; cross-employee cancel returns `404` | Confirmed |
| SEC-003 | Only HR officers can see other employees' requests or make decisions — the queue and decisions are F-003; this run contributes the server-side `isHr` flag and the HR-link visibility rule (FR-010) | BRD-001 §6; TDD-001 §3; risk: privilege escalation | `isHr` resolution tests (F-001, retained); F-003 enforces at the HR endpoints | Confirmed (policy; enforcement partly F-003) |
| SEC-004 | Data classification: leave data is **internal personal data**, held internal-only behind the gateway; no public exposure | Human decision 2026-12-14 (batch 1, answer 1) | Classification recorded here and in the security review; gateway ingress per ADR-001/ADR-003 | Confirmed |
| SEC-005 | Retention rule: records kept **while employed + 12 months, then deleted**. The mandated design has no background jobs, so execution is an operational procedure (DEC-002), not application code | Human decision 2026-12-14 (batch 1, answer 1) | Deletion procedure in the ops runbook; a dated record of each deletion cycle | Confirmed (rule); mechanics Open – Non-blocking |
| SEC-006 | Encryption at rest: the database file lives on the OS-encrypted server disk | ADR-003 (DEC-002 resolved: option a) | Runbook encryption-verification step | Confirmed |
| SEC-007 | Transport security: TLS terminates at the gateway, which is the sole ingress; the container is not published directly | ADR-001, ADR-003 (SEC-005 of F-001) | Runbook gateway smoke test | Confirmed |
| SEC-008 | Employee email and name are never written to logs; the only identity-derived log field is the `isHr` boolean | F-001 design (`src/identity.ts:23-25`); minimisation of personal data in logs | Log-line inspection in tests/code review | Confirmed (carried) |

## Non-Functional Requirements

| ID | Metric | Target | Measurement Point | Workload / Condition | Validation Method | Environment | Owner | Status |
|---|---|---|---|---|---|---|---|---|
| NFR-PERF-001 | Pages load in under 2 seconds with up to 5,000 requests (BRD-001 §6) | Under 2 seconds | Page load of `/` including its request-table data | Database seeded with 5,000 leave requests (mixed statuses, single employee or realistic distribution) | Automated performance test: seed 5,000 rows in a scratch/in-memory SQLite, time the list query and page response; recorded as the FRD's "performance, with its own test" | API-level test environment (development) | QA / Tech Lead | Confirmed |
| NFR-A11Y-001 | Accessibility conformance of the My leave page | WCAG 2.1 level AA | Rendered `/` page markup | Any employee session | Automated markup/contrast checks in the API-level test environment plus one manual check; explicitly not an end-to-end test | API-level test environment (development) + manual | QA (checks) / Product Owner (sign-off) | Confirmed (human decision 2026-12-14) |
| NFR-COMPAT-001 | Browser compatibility of the My leave page | Current Chrome, Edge, Firefox and Safari (evergreen desktop only) | Rendered `/` page behaviour (form, list, cancel) | Any employee session | Manual check of the page in each of the four browsers during build/QA | API-level test environment (development) | QA | Confirmed (human decision 2026-12-14) |
| NFR-INTEG-001 | Decided requests cannot be edited, deleted or re-cancelled | 0 rows affected by a status change on any request with status ≠ pending; cancel on a decided request returns `409 not_pending` | Cancel endpoint and data layer | Any decided request | Automated test: cancel after decision → `409 not_pending`; conditional UPDATE returns 0 rows (carried from F-001 BR-001/NFR) | Development | Tech Lead | Confirmed |
| NFR-AVAIL-001 | Service availability | 99.9% monthly (ADR-003) | `/healthz` via gateway uptime probes | Normal production operation | Team's probe-and-alert pattern (runbook); unchanged by F-002 | Production | Operations (team) | Confirmed (carried, project-level) |

## Architecture-Driving Requirements and Constraints

What the architecture/build must satisfy (no proposed architecture):

- **Build on the F-001 process, add no infrastructure** — same single Node.js 22 + Hono + TypeScript process, same container; F-002 adds routes, validation logic and page content only. No background jobs, no new services, no new data stores (TDD-001 §2; ADR-003).
- **No schema change** — the existing `leave_request` DDL, its CHECKs and its two indexes are the storage contract (`src/db.ts:74-95`). Any temptation to add a column (e.g. for retention bookkeeping) is a schema evolution requiring ADR-002's migration trigger — not in this run's scope.
- **Atomic check-then-write** — the overlap check (FR-003) and the cancel (FR-006) must be executed as one synchronous block on the single `better-sqlite3` connection: check overlapping pending/approved rows, then insert; or a conditional `UPDATE ... WHERE id = ? AND employee_email = ? AND status = 'pending'` with a row-count check. The synchronous, single-writer design is what makes this safe; splitting check and write across async boundaries would reopen a race.
- **Validation belongs at the application layer** — reason length (BR-003) and the full refusal matrix (`422 invalid_request`, `409 overlap`, `409 not_pending`, `404`) have no database enforcement; the DDL CHECKs alone are not the rule set.
- **Reuse the established error envelope and route pattern** — extend `src/routes.ts` ahead of the `/api/*` catch-all; every new error uses `apiError(code, message)` (FR-008). `GET /api/me` must remain first in registration order and behave identically (FR-007).
- **The list query must use the existing index** `(employee_email, created_at DESC)` — "all of their own requests, newest first" with no pagination is acceptable at the 5,000-row scale only if the query stays index-backed (see DEC-001 on pagination).
- **Static page, no build step** — vanilla HTML + JS served from the existing static scaffold; WCAG 2.1 AA (NFR-A11Y-001) applies to hand-written markup, and Cancel actions issue authenticated `POST`s to the API (same-origin, gateway-authenticated).
- **No CI pipeline; manual deployment** — per ADR-003 the team deploys by runbook; F-002 ships no schema change, so the recreate rollout needs no migration step, only the standard backup-before-update.

## Technology Constraints, Preferences and Open Selections

| Area | Item | Tech Status | Driver / Rationale | Decision Owner |
|---|---|---|---|---|
| Backend | Node.js 22, Hono, TypeScript (existing) | Mandated | TDD-001 §2; F-001 built on it | Tech Lead |
| Backend | better-sqlite3 data layer, reused as-is | Mandated | TDD-001 §2; ADR-002 | Tech Lead |
| Data stores | SQLite single file — no new store, no schema change | Mandated | TDD-001 §2/§4; ADR-002 | Tech Lead |
| Frontend | Plain HTML + vanilla JavaScript, no build step | Mandated | TDD-001 §2 | Tech Lead |
| Frontend | Styling approach for the My leave page (plain CSS, no framework specified) | Open for architecture decision | Sources name no CSS approach; WCAG AA is the constraint | Architect / Developer |
| Integration | Network gateway identity headers | Existing constraint | BRD-001 §8; TDD-001 §3; ADR-001 | Network team |
| Infrastructure | Docker Compose, single server, recreate rollout, manual deployment | Mandated | ADR-003 (team decision 2026-12-03) | Team (manual execution) |
| Third-party products | None in scope | Not Applicable | No external products introduced by F-002 | — |

## Environment and Infrastructure Requirements

- **Development** — `npm run dev` on a developer machine with identity headers set by hand; the environment in which API tests, the performance test and the a11y markup/contrast checks run (the "API-level test environment"). Status: Confirmed.
- **Production** — Docker Compose on a single company server, recreate rollout, manual execution per `docs/design/deployment-runbook.md`; production-only ladder — there is no staging, so QA validates against a production-like local Compose configuration (ADR-003). Status: Confirmed.
- **Configuration** — `DATABASE_FILE`, `HR_EMAILS`, `PORT` via the compose environment from a server-side `.env` (ADR-003); F-002 introduces no new variables. Status: Confirmed.
- **No new infrastructure** — F-002 changes nothing about compute, storage, networking or DNS. Status: Confirmed.

## Engineering and Quality Requirements

- **Language and runtime** — TypeScript on Node 22 (`.nvmrc` pins 22; developer machines default to other versions). Status: Confirmed (carried).
- **Test runner** — the existing `tsx --test` suite (`package.json:14`), 45 tests at F-001 close; F-002 extends it, never shrinks it (F-001 run rule: suite grows monotonically). Status: Confirmed.
- **Test database** — in-memory/scratch SQLite per TDD-001 §7; no test writes to a real database file. Status: Confirmed.
- **Parameterized SQL only** — every statement prepared; no user-controlled string concatenated (F-001 baseline rule, `src/db.ts:14-15`). Status: Confirmed.
- **No end-to-end tests** — TDD-001 §7 excludes them; page behaviour is covered by API tests plus the NFR-A11Y-001/NFR-COMPAT-001 manual checks. Status: Confirmed.
- **Static analysis / linting** — not specified in source; carried as an open engineering choice from F-001. Status: Open – Non-blocking.

## Testing and Acceptance Strategy

- **Required levels** — API tests against in-memory SQLite (the only automated level), one automated performance test (NFR-PERF-001), automated a11y markup/contrast checks plus one manual check (NFR-A11Y-001), and a four-browser manual compatibility check (NFR-COMPAT-001). Status: Confirmed.
- **API test scope from TDD-001 §7, all F-002-relevant cases**: create; invalid dates; overlap; cancel; cancel refused once decided; missing header (`401 no_user`). TDD-001's approve/reject/HR-refusal cases belong to F-003. Status: Confirmed.
- **Coverage of the FRD acceptance criteria AC-1..AC-7** — every criterion maps to at least one reference scenario (RS-001..RS-009) and to FR-001..FR-011 (Traceability Matrix). Status: Confirmed.
- **Regression guard** — the existing 45-test suite (identity, schema, static serving, config, health) must keep passing untouched; `GET /api/me` behaviour is pinned by existing tests. Status: Confirmed.
- **Acceptance authority** — Product Owner, Human Resources (BRD-001 document control). Status: Confirmed.
- **Evidence for release approval** — passing test receipts for the extended suite, the performance-test record against 5,000 rows, and the a11y/browsers manual-check record (per NFR-A11Y-001/NFR-COMPAT-001). Status: Confirmed.

## Delivery, Release and Deployment Requirements

- **Deployment mode** — manual, by the team, following `docs/design/deployment-runbook.md`; IRIS produces design, code and runbook updates but does not deploy (ADR-003, team decision 2026-12-03). Status: Confirmed.
- **Rollout** — recreate (stop old container, start new); F-002 introduces no schema change and no new configuration, so the standard backup → stop → build/pull → start → `/healthz` + gateway smoke test sequence applies unchanged. Status: Confirmed.
- **Compatibility** — the old version (pre-F-002) and the new one differ only in added endpoints and page content; the `/api` catch-all and `GET /api/me` are unchanged in contract. No forward/backward-compatibility risk beyond the recreate window. Status: Confirmed.
- **Rollback** — container rollback is the runbook's restore path; no data rollback concern because no DDL and no destructive data operation ships in F-002. Status: Confirmed.
- **Release approval** — each production update is preceded by a recorded human approval (code review + Product Owner sign-off), per ADR-003's implementation of the approval policy. Status: Confirmed.
- **CI/CD** — none planned (F-001 decision, unchanged). Status: Confirmed.

## Migration and Rollout Requirements

Not Applicable — no existing system to migrate and no data migration: the `leave_request` schema already exists with F-001's shape, and F-002 ships no DDL. Employee adoption (people moving from email/spreadsheet to the app) is the BRD-001 §7 success measure, a post-launch business activity owned by HR, not a technical migration.

## Operations and Support Requirements

- **Service owner** — Product Owner, HR (business); the team runs deployments per the runbook (ADR-003). Status: Confirmed (carried).
- **Retention execution (new from this baseline)** — the SEC-005 rule (while employed + 12 months, then deleted) needs a dated operational procedure: identify leavers, wait 12 months, delete their rows, record the deletion. Owner: Operations/HR with Tech Lead support; mechanics open as DEC-002. Status: Open – Non-blocking.
- **Backup** — runbook backup before every update plus a schedule; restore is a documented procedure (ADR-003). Retention/loss-window for backups remains an open team decision carried from F-001. Status: Open – Non-blocking (carried).
- **Monitoring** — `/healthz` compose healthcheck, restart policy, and the runbook's minimal probe-and-alert pattern; fuller monitoring remains an open operations question carried from F-001. Status: Open – Non-blocking (carried).
- **Logging** — structured logs with no personal data in identity-derived fields (SEC-008). Status: Confirmed (carried).
- **Support model and hours** — not specified; internal app, team-supported. Status: Open – Non-blocking (carried).

## Traceability Matrix

| Requirement ID | Source | Stakeholder / Owner | Acceptance Criterion | Validation Method | Status |
|---|---|---|---|---|---|
| FR-001 | BRD-001 §5.1; TDD-001 §5; FRD §Requirements covered (BRD-001-R002) | Employee / Product Owner | AC-1: valid submission appears pending at the top of the list | API test RS-001 (create); demonstrated on the page | Confirmed |
| FR-002 | BRD-001 §5.2; TDD-001 §5 (BRD-001-R003) | Employee / Product Owner | AC-2: end < start → `422 invalid_request` | API test RS-002 | Confirmed |
| FR-003 | BRD-001 §5.2; TDD-001 §5 (BRD-001-R003) | Employee / Product Owner | AC-3: overlap → `409 overlap` | API test RS-004 (including cancelled/rejected non-blocking) | Confirmed |
| FR-004 | BRD-001 §5.1; TDD-001 §5 (BRD-001-R002) | Employee / Product Owner | AC-2: bad type or reason > 200 → `422 invalid_request` | API test RS-003 | Confirmed |
| FR-005 | BRD-001 §5.3, §6; TDD-001 §5 (BRD-001-R004) | Employee / Product Owner | AC-4: own list newest-first with status and decision comment | API test RS-005 (ordering + fields) | Confirmed |
| FR-006 | BRD-001 §5.4; TDD-001 §5 (BRD-001-R005) | Employee / Product Owner | AC-5: cancel own pending; `409 not_pending` decided; `404` non-owner | API tests RS-005/RS-006 | Confirmed |
| FR-007 | TDD-001 §5 (TDD-001-R007); F-001 CAP-3 | Any user / Tech Lead | AC-6: `/api/me` returns email, name, isHr | Existing F-001 tests retained (RS-007); regression-checked this run | Confirmed |
| FR-008 | TDD-001 §5 (error convention); FRD AC-7 | Tech Lead | AC-7: `/api` JSON, errors `{code, message}` | API tests assert the envelope on every error case | Confirmed |
| FR-009 | TDD-001 §6; FRD line 21 | Employee / Tech Lead | AC-1, AC-4, AC-5 demonstrable on `/` | Page markup per NFR-A11Y-001 checks + manual browser check (NFR-COMPAT-001) | Confirmed |
| FR-010 | TDD-001 §6 | HR officer / Tech Lead | AC-6: HR link visible to isHr users only | API-level check of isHr flag + manual page check (RS-008) | Confirmed |
| FR-011 | BRD-001 §6; FRD §Applicable NFRs | Product Owner | NFR-PERF-001 passes with 5,000 seeded requests | Automated performance test in the API-level test environment | Confirmed |
| SEC-001..SEC-008 | See Security table | Security / Tech Lead | See Security table | Per-row Evidence Needed column | Confirmed (SEC-005 mechanics open) |
| NFR-PERF-001 | BRD-001 §6; FRD §Applicable NFRs | Product Owner | Page load < 2 s with 5,000 requests | Automated performance test | Confirmed |
| NFR-A11Y-001 | Human decision 2026-12-14 (WCAG 2.1 AA) | QA / Product Owner | WCAG 2.1 AA on `/` | Markup/contrast checks + manual check | Confirmed |
| NFR-COMPAT-001 | Human decision 2026-12-14 (evergreen browsers) | QA | Page works in current Chrome/Edge/Firefox/Safari | Manual four-browser check | Confirmed |

## Decision Register

Resolved upstream and not re-opened here: F-001's DEC-001 (production hosting), DEC-002 (encryption at rest) and DEC-004 (availability) were settled by the 2026-12-03 deployment intake and ADR-003 — manual deployment, Compose on a single server, recreate rollout, OS-level disk encryption, 99.9%.

| ID | Decision Required | Context and Constraints | Options | Recommendation | Owner | Decision Deadline | Status | Downstream Impact |
|---|---|---|---|---|---|---|---|---|
| DEC-001 | Pagination of the My leave request table | BRD-001 §5.3 says "all of their own requests" with no pagination; BRD-001 §6 sets the 5,000-request performance condition; the existing index supports a newest-first query at that scale | (a) Render all rows (no pagination); (b) paginate; (c) show latest N with a total count | (a) at the stated scale — simplest, meets NFR-PERF-001 if index-backed; revisit only if growth assumption breaks | Architect | Before detailed design | Open – Non-blocking | Page implementation, NFR-PERF-001 test design |
| DEC-002 | Retention deletion mechanics for SEC-005 | Rule confirmed (while employed + 12 months, then deleted) but the mandated design has no background jobs (TDD-001 §2) and no schema field marks "employed until" | (a) Manual runbook procedure: ops runs a parameterized delete for leavers + 12 months, records each cycle; (b) a start-up-time cleanup statement (no job, runs on boot); (c) defer until the first leaver occurs | (a) — most auditable and least code; (b) viable if HR supplies a leaver list file, but "employed until" data is not in the schema, so (a) is the only mechanical option without a schema change | Operations / HR (with Tech Lead) | Before the first deletion is due (post-launch); procedure drafted before production release | Open – Non-blocking | Ops runbook section; HR process for leaver notification |
| DEC-003 | Styling approach for the My leave page | TDD-001 mandates vanilla HTML/JS but names no CSS approach; WCAG 2.1 AA (NFR-A11Y-001) is the binding constraint | (a) Minimal hand-written CSS; (b) small classless-CSS baseline; (c) leave unstyled | (a) hand-written CSS sized to one page | Architect / Developer | Before detailed design | Open – Non-blocking | Frontend implementation, a11y check execution |

## Assumption Register

| ID | Assumption | Reason | Validation Owner | Validation Deadline | Impact if Incorrect |
|---|---|---|---|---|---|
| ASM-001 | "Newest first" orders by `created_at` descending, ties broken by descending `id` | TDD-001 §5 says "newest first" without defining tie order; the F-001 index `(employee_email, created_at DESC)` matches | Tech Lead (implementation) / Product Owner (acceptance) | During build review | Wrong row order for same-timestamp submissions — cosmetic; a one-line ORDER BY change |
| ASM-002 | Two requests "overlap" when their inclusive date intervals share at least one calendar day: `aStart <= bEnd AND bStart <= aEnd` | TDD-001 §4 says dates are inclusive; the acceptance criteria do not state boundary behaviour (e.g. adjacent-day requests, same-day start/end) | Product Owner | At acceptance of RS-004 | Off-by-one acceptance behaviour: requests either wrongly refused or wrongly accepted at shared boundary days |
| ASM-003 | The gateway consistently supplies both identity headers to every browser request for `/`, and the gateway strips client-supplied `X-User-*` headers | BRD-001 §8; TDD-001 §3; ADR-001 threat model — carried from F-001 ASM-001, unchanged by F-002 | Network team / DevOps | Before production deploy | Identity fails (`401 no_user`) or, if stripping is missing, identity can be spoofed |
| ASM-004 | Employee email is stable over time and is the correct ownership key for requests and the retention rule's "while employed" identity | TDD-001 §4 keys rows by `employee_email`; gateway identity is by email | Product Owner / HR | Before production deploy | Requests orphaned on email change; retention deletes the wrong person's records |
| ASM-005 | Up to 5,000 total requests is representative of realistic per-employee list sizes; an individual employee's own list is far smaller | BRD-001 §6 states the scale condition, not a per-employee bound | Tech Lead | During NFR-PERF-001 test design | If one employee accumulates thousands of rows, DEC-001's no-pagination reading may miss the 2-second target |

## Dependency Register

| ID | Dependency | Type | Owner | Needed By | Status | Impact if Unavailable |
|---|---|---|---|---|---|---|
| DEP-001 | F-001 deliverables: Hono service, `leave_request` table + data layer, identity middleware, `/api` error envelope, static scaffold | Internal (prior run, merged to `plan-v1`) | F-001 run (delivered) | Build start | Available — built, 45 tests passing | F-002 cannot start; FRD §Depends on names it as the platform |
| DEP-002 | Gateway supplying `X-User-Email`/`X-User-Name` and stripping client-supplied `X-User-*` | Infrastructure | Network team | Production (and any page-level manual check through the gateway) | Assumed (ASM-003) | All requests `401`; page unusable |
| DEP-003 | `HR_EMAILS` configured with the HR-officer list | Configuration | HR / DevOps | HR-link behaviour (RS-008); production start | Mechanism available; production value outstanding (carried from F-001) | Nobody is HR; no HR link shown (employee flow unaffected) |
| DEP-004 | npm dependencies: hono 5.0.0, better-sqlite3 13.2.0, @hono/node-server 2.1.11 | Library | Development team | Build | Available (package-lock) | Build fails |

## Risk Register

| ID | Risk | Likelihood | Impact | Mitigation | Owner | Status |
|---|---|---|---|---|---|---|
| RSK-001 | Overlap check and insert are separated across an async boundary, allowing a duplicate/overlapping pair under concurrent submissions | Low | Medium | Architecture-driving constraint: check + insert in one synchronous block on the single better-sqlite3 connection; API test asserts both orders (overlapping request refused, then accepted after the blocker is cancelled) | Tech Lead | Open |
| RSK-002 | Retention rule (SEC-005) is confirmed but never operationalised — deletions silently never happen | Medium | Medium (compliance/privacy) | DEC-002 with a named owner and a pre-release deadline for drafting the runbook procedure; dated deletion records | Operations / HR | Open |
| RSK-003 | Reason length enforced only client-side (`maxlength`), server accepts >200 — BR-003 silently weakened | Low | Medium | Architecture-driving constraint: server-side check is mandatory; API test for RS-003 | Tech Lead | Open |
| RSK-004 | Regression of `GET /api/me` or the error envelope while extending routes (catch-all ordering, envelope drift) | Low | Medium | Existing 45-test suite plus this run's suite must grow monotonically; FR-007/FR-008 pinned by tests | Tech Lead | Open |
| RSK-005 | Date handling edge cases (invalid date strings, whitespace, boundary days) produce wrong `422`/`409` outcomes | Medium | Low | Validation tests cover malformed and boundary dates (RS-002/RS-004); ASM-002 boundary semantics confirmed at acceptance | Tech Lead / Product Owner | Open |
| RSK-006 | Accessibility gaps in hand-written vanilla markup (labels, contrast, keyboard operability of Cancel) found late | Low | Medium | NFR-A11Y-001 markup/contrast checks run in the build's test environment, not deferred to launch; Cancel is a real button issuing a POST | QA | Open |
| RSK-007 | Page feels unusable without feedback on refusal (silent 422/409) — employee cannot tell why a submission failed | Medium | Low | UI requirement: refusal outcomes must be visible on the page (UI/UX section); covered in design review under WCAG AA status-message expectations | Developer / Product Owner | Open |

## Open Questions

### Blocking

None. Every item that only a human could supply is settled (requirement sources, data classification, retention rule, accessibility target, browser support, acceptance authority), the design is specified by TDD-001, and the platform it builds on is delivered and tested. F-002 has no unanswered mandatory-elicitation item.

### Non-blocking

1. **Pagination of the request table (DEC-001)** — Architect, before detailed design.
2. **Retention deletion mechanics (DEC-002)** — Operations/HR; procedure drafted before production release, executed post-launch.
3. **Page styling approach (DEC-003)** — Architect/Developer, before detailed design.
4. **Form micro-UX and empty/loading/confirmation states** — bounded by TDD-001 §6 and WCAG AA; design/build stage.
5. **Overlap boundary semantics (ASM-002)** — Product Owner confirms at acceptance of RS-004.
6. **Backup retention/loss-window** — carried from F-001/ADR-003; team, operations planning.
7. **Production `HR_EMAILS` value** — carried from F-001; HR/DevOps before production deploy.
8. **Monitoring detail, support model and hours** — carried from F-001; operations planning.

## Readiness Assessment

**Overall rating: Ready for Architecture.** The architecture-driving information is clear: TDD-001 specifies the endpoints, validation, error codes and page; the storage and identity layers it builds on are delivered and tested (F-001); the deployment topology is decided (ADR-003); the data classification, retention rule, accessibility target and browser support were confirmed by the human on 2026-12-14. No open item blocks design or build; each carries an owner and, where relevant, a deadline. No unanswered mandatory-elicitation item caps this rating.

### Per-workstream Readiness

| Workstream | Ready / Conditional / Blocked | Evidence | Remaining gap | Owner |
|---|---|---|---|---|
| Product and business | Ready | BRD-001 context, users, rules and success measures; FRD scope and 7 acceptance criteria; retention decision confirmed | Success measures are post-launch business activities (not run-level) | Product Owner |
| UX | Ready | TDD-001 §6 page specification; WCAG 2.1 AA target confirmed; evergreen-browser constraint confirmed | Micro-UX details (error display, empty states) and styling approach (DEC-003) — bounded, design-stage decisions | Architect / Developer |
| Architecture | Ready | TDD-001 complete design; F-001 platform delivered; ADR-003 topology; no schema change needed | DEC-001 (pagination), DEC-003 (styling) — both non-blocking | Architect |
| Data | Ready | Schema unchanged and sufficient (`src/db.ts`); access patterns served by existing indexes; classification and retention rule confirmed | Retention execution mechanics (DEC-002) — operational, owned | Operations / HR |
| Security | Ready | Identity + ownership rules confirmed (SEC-001/002/008); classification and retention confirmed (SEC-004/005); encryption and transport settled by ADR-003 (SEC-006/007) | SEC-005 execution mechanics; nothing blocks design/build | Security reviewer |
| Development | Ready | Mandated stack in place; data layer and error envelope ready to extend; patterns documented (atomic check-then-write, server-side validation) | None blocking | Tech Lead |
| QA | Ready | 7 acceptance criteria mapped to RS-001..RS-009; test levels and environments defined (API tests, performance test, a11y checks, browser check); no E2E | None blocking | QA |
| Infrastructure and DevOps | Ready | Deployment decided (ADR-003); F-002 ships no schema change, no new configuration | None for this run; runbook steps carried | Team (manual execution) |
| Migration | Not Applicable | Greenfield, no DDL, no data migration in this run | N/A | N/A |
| Operations | Conditional | Runbook, backups, healthcheck, restart policy carried from ADR-003 | Retention procedure (DEC-002), backup retention window, monitoring detail, support model — all owned, none blocking build | Operations / HR |

## Delivery Workstreams and Todo List

- **Business analysis** — baseline complete: 11 FRs, 9 reference scenarios, 9 business rules, registers below. Retention decision recorded with its source.
- **UX** — page specified by TDD-001 §6; WCAG 2.1 AA and evergreen-browser constraints confirmed; micro-UX details and styling decided at design stage (DEC-003).
- **Architecture** — validate the build plan against the architecture-driving constraints (atomic check-then-write, application-layer validation, index-backed list, no schema change); close DEC-001 and DEC-003.
- **Security** — review SEC-001..SEC-008; confirm the SEC-005 retention procedure design; carry the gateway trust model into the security review.
- **Data** — no schema work; confirm the data-layer reuse (insert helper, conditional UPDATE pattern) and the in-memory test database approach.
- **Development** — implement the three new endpoints plus page content; extend the route table ahead of the catch-all; server-side validation and the `{code, message}` envelope on every error; preserve `GET /api/me`.
- **Testing** — extend the `tsx --test` suite per TDD-001 §7 (create, invalid dates, overlap, cancel, cancel refused once decided, missing header); add the 5,000-row performance test; add a11y markup/contrast checks; run the four-browser manual check.
- **DevOps** — no new infrastructure or configuration; verify the runbook sequence still holds for a no-DDL release.
- **Migration** — Not Applicable.
- **Operations** — draft the SEC-005 retention procedure (DEC-002); carry backup-window and monitoring questions to operations planning.

## Handoff Contract

- **Product / BA** — 11 confirmed functional requirements with acceptance criteria, 9 business rules, 9 reference scenarios, scope boundaries (F-003 excluded), confirmed retention and classification decisions.
- **UX** — the My leave page specification (TDD-001 §6), WCAG 2.1 AA target, evergreen-desktop constraint, open micro-UX items with owners.
- **Architect** — architecture-driving constraints (atomic check-then-write, application-layer validation, index-backed list, no schema change, static page), open non-blocking decisions DEC-001/DEC-002/DEC-003, and the resolved deployment context (ADR-003).
- **Security** — the confirmed data classification and retention rule (SEC-004/SEC-005), the authorisation rules to verify (SEC-001/002/003/008), and the evidence each control needs.
- **Developer** — confirmed endpoint contracts and error codes (FR-001..FR-008), the page layout (FR-009/FR-010), the F-001 code to extend (`src/routes.ts`, data layer helpers), and the constraints that keep the design race-free and index-backed.
- **QA** — 7 acceptance criteria traceable to RS-001..RS-009, the TDD-001 §7 API test scope, the measurable NFRs (NFR-PERF-001, NFR-A11Y-001, NFR-COMPAT-001, NFR-INTEG-001) with validation methods and environments, and the regression baseline (45 passing tests).
- **DevOps** — no new infrastructure; a no-DDL release under the ADR-003 recreate procedure; the runbook as the deployment control.
- **Operations** — the retention rule to operationalise (SEC-005/DEC-002), and the carried backup/monitoring/support questions with their owners.
