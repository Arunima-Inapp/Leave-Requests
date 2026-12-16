# Employee Leave Requests (F-002) — Technical Design

## Overview

F-002 delivers the employee-facing half of LeaveFlow's replacement for email-and-spreadsheet leave tracking. It adds three endpoints to the existing F-001 single-process service — `POST /api/requests` (create), `GET /api/requests/mine` (list own requests), and `POST /api/requests/{id}/cancel` (cancel a pending request) — and the My leave page at `/` (form above a table of the user's own requests, with a Cancel button on pending rows and an HR-page link visible only to HR officers). It preserves `GET /api/me` and the `/api` `{ code, message }` error envelope already delivered by F-001.

The design builds entirely on the F-001 platform: the same Node.js 22 + Hono + TypeScript process, the existing `leave_request` table and data layer, the identity middleware, and the established error convention. **No new service, no new data store, no schema change, no new integration, and no deployment-topology change.** Deployment is manual (ADR-003); this run ships no DDL and no new configuration.

## Background / Context

F-001 (merged to `plan-v1`, 45 tests passing) delivered the platform this feature runs on:

- **One process, one container** (ADR-001) serving both `/api` and static pages, no build step, no background jobs, no reverse proxy.
- **SQLite via better-sqlite3** (ADR-002) with WAL mode and `busy_timeout=5000` (`src/db.ts:102-107`); the `leave_request` table is created idempotently at start-up with enum and date-order CHECKs and two indexes (`src/db.ts:74-95`). No migration tool.
- **Gateway-injected identity** (ADR-001): the middleware reads `X-User-Email`/`X-User-Name`, enforces `401 no_user` when email is missing/empty, and computes `isHr` server-side from the cached `HR_EMAILS` list — never from a client header (`src/identity.ts:68-75, 87`).
- **The `/api` error envelope** `{ code, message }` via `apiError()` (`src/routes.ts:13-15`) and a catch-all `404 not_found` for every unimplemented `/api` path (`src/routes.ts:25-27`).
- **`GET /api/me`** returning `{ email, name, isHr }` (`src/routes.ts:18-21`) — a preserve-and-verify requirement here, not a new build.

The authoritative design source is TDD-001 (docs/sources/TDD-001-leaveflow-technical-design-document/extracted.md), whose §5 specifies the seven-endpoint API surface and §6 the two pages. F-002 implements three of the six endpoints not yet delivered (the other three — pending queue, approve, reject — are F-003) and the `/` page.

The existing ADRs remain the architectural authority; F-002 does not supersede any of them. The three open decisions in the requirement baseline resolve as follows: **DEC-001 (pagination)** is decided in ADR-004 (unpaginated, as a deliberate bounded-result exception); **DEC-003 (styling)** is resolved here as minimal hand-written CSS (see Proposed Design); **DEC-002 (retention deletion mechanics)** is an operational deliverable, not application code, and remains open (see Open Questions).

## Codebase Discovery Findings

A read-only trace of the F-001 implementation (file:line evidence) establishes how the platform actually works today, and surfaces four facts the F-002 design must act on:

1. **The data helpers exist but are not wired to any endpoint** — `src/db.ts:19` documents "Stopped at the data layer: no endpoint calls these helpers yet." `insertLeaveRequest` (`src/db.ts:137-157`), `getLeaveRequestById` (`src/db.ts:196-204`), `listLeaveRequestsByEmployee` (`src/db.ts:210-220`), `listLeaveRequestsByStatus` (`src/db.ts:226-234`) and `decideLeaveRequest` (`src/db.ts:180-194`) are all present and unused.
2. **There is no cancel helper, and `decideLeaveRequest` is not one.** `decideLeaveRequest` always sets `decided_by`, `decided_at` and `decision_comment` (`src/db.ts:170-172`), and its `DecisionInput.decidedBy` is a required non-null `string` (`src/db.ts:163`). An employee self-cancel is a *different* transition: it must not write a decision-maker, a decision timestamp or a decision comment, and it must scope the update to the owner. F-002 must add a dedicated `cancelLeaveRequest` helper (conditional `UPDATE ... SET status='cancelled' WHERE id=? AND employee_email=? AND status='pending'`).
3. **`decideLeaveRequest` returns only a row count** (`src/db.ts:174-178`), so the cancel endpoint cannot distinguish `404` (not yours / not found) from `409 not_pending` by the count alone — it must `getLeaveRequestById` first, then act.
4. **`employeeEmail` on insert is caller-supplied** (`src/db.ts:122, 145`) and `listLeaveRequestsByEmployee` takes the email as a parameter with no ownership enforcement. F-002's handlers must pass `c.get("user").email` — the server-resolved identity — never a client-supplied value, so one employee can neither write nor read another's rows (BOLA defence, `auth-check-required`).

Additional findings that shape the implementation: the DDL has **no length CHECK on `reason`** (`src/db.ts:82`), so the 200-character rule (BR-003) is application-layer only; **date validation is the raw `CHECK (end_date >= start_date)`** (`src/db.ts:89`) with no format/calendar check, so the endpoint must validate ISO `YYYY-MM-DD` calendar dates; `listLeaveRequestsByEmployee` orders by `created_at DESC` only (`src/db.ts:216`), so the ASM-001 tiebreak (`id DESC`) must be added for a deterministic order; `public/` ships empty (only `.gitkeep`), so `GET /` currently returns the designed `404 not_found` (`src/static.ts:66-69`) and F-002 must add `public/index.html` — the route-to-file map (`src/static.ts:42-45`) needs no code change; and the new routes must be registered inside `registerApiRoutes` **before** the `/api/*` catch-all (`src/routes.ts:25-27`). `@types/better-sqlite3` is `^9.6.0` against a `13.2.0` runtime (`package.json:18,22`) — a minor type-skew to watch if new DB typings are touched.

## Goals

- Let an employee submit a leave request (type, start date, end date, optional reason ≤ 200 chars) and have it appear as `pending` at the top of their own list.
- Refuse invalid submissions with the specified codes: `422 invalid_request` (bad type, dates, reason length), `409 overlap` (overlaps own pending/approved).
- Let an employee list their own requests newest-first with status and decision comment, and cancel a pending request — `409 not_pending` once decided, `404` if it is not their request (without leaking another request's existence).
- Preserve `GET /api/me` and the `/api` `{ code, message }` envelope against regression.
- Render the My leave page at `/` per TDD-001 §6, meeting WCAG 2.1 AA and evergreen-desktop-browser compatibility.
- Meet NFR-PERF-001: page loads in under 2 seconds with 5,000 requests in the database.

## Non-Goals

- The HR queue and decisions (`GET /requests/pending`, `POST /requests/{id}/approve`, `POST /requests/{id}/reject`) — F-003 scope.
- Sign-in (the gateway identifies users), leave balances/accruals, public holidays, payroll, email notifications, line-manager approval.
- Any schema change or migration to `leave_request`.
- End-to-end browser tests (TDD-001 §7 excludes them; accessibility and browser checks are automated-markup plus manual checks).
- Any change to deployment topology, rollout, or configuration variables.

## Proposed Design

### Extend the existing service, add nothing structural

The F-002 endpoints are added inside `registerApiRoutes` (`src/routes.ts`), ahead of the `/api/*` catch-all, and derive identity from `c.get("user")` — the context the identity middleware already resolves and sets before any route runs (`src/app.ts:37`). Because the middleware is mounted on `*` before route registration, the three new endpoints inherit `401 no_user` on a missing/empty `X-User-Email` with no new code (SEC-001, RS-009).

The My leave page is a hand-written `public/index.html` with vanilla JavaScript and **minimal hand-written CSS sized to one page** (DEC-003, option (a)) — no framework, no build step, no CSS baseline dependency. The page is served as-is by the existing `STATIC_ROUTES` map (`src/static.ts:42-45`), which already points `/` at `index.html`; adding the file is the only change. Because the page route is registered after the identity middleware, `/` requires identity like every other route (no anonymous page access).

### Endpoint behaviours

**`POST /api/requests`** — body `{ type, startDate, endDate, reason? }`. Validation runs in this order, all at the application layer, before any write:

1. Body must parse as a JSON object — else `422 invalid_request`.
2. `type` must be `annual` | `sick` | `unpaid` — else `422 invalid_request` (BR-002).
3. `startDate` and `endDate` must be present, well-formed `YYYY-MM-DD` ISO calendar dates, and `endDate >= startDate` — else `422 invalid_request` (BR-001; also guards against the raw-text CHECK accepting non-ISO or impossible strings, RSK-005).
4. `reason`, if present, must be a string of at most 200 characters — else `422 invalid_request` (BR-003; the DDL has no length CHECK, so this is the only enforcement).
5. Overlap check (BR-004): a parameterized query for any of the caller's own `pending` or `approved` requests whose inclusive interval intersects the new one —
   `SELECT 1 FROM leave_request WHERE employee_email = ? AND status IN ('pending','approved') AND start_date <= ? AND end_date >= ? LIMIT 1`
   (with `?` = new `endDate`, new `startDate`). A matching row → `409 overlap`.
6. Otherwise insert via the existing `insertLeaveRequest` (`src/db.ts:137-157`) with `employeeEmail = c.get("user").email` and `employeeName = c.get("user").name ?? ""`, then return `201` with the created request.

The overlap check and the insert are executed **as one synchronous block on the single better-sqlite3 connection** (RSK-001 / architecture-driving constraint). better-sqlite3 is synchronous and the process is single-writer, so no other request can interleave between the check and the insert.

`employee_name` is `NOT NULL` (`src/db.ts:78`) while the identity middleware may resolve `name` to `null` when `X-User-Name` is absent (`src/identity.ts:78-85`). The create coalesces `null` to `""` rather than failing: introducing a new error code is out of scope, ASM-003 guarantees the gateway supplies both headers in production, and the anomaly is already logged by the middleware. The page renders the employee's name from `GET /api/me`, not from the request row.

**`GET /api/requests/mine`** — returns `200` with `{ requests: LeaveRequest[] }` for the authenticated employee only, ordered newest-first with the ASM-001 deterministic tiebreak `created_at DESC, id DESC`. It reuses `listLeaveRequestsByEmployee` (`src/db.ts:210-220`), which F-002 extends by one clause (the `id DESC` tiebreak) and which the handler calls with `c.get("user").email`. Each element is the camelCase `LeaveRequest` shape (`src/db.ts:25-40`): `id, employeeEmail, employeeName, type, startDate, endDate, reason, status, createdAt, decidedBy, decidedAt, decisionComment`. A wrapper object (rather than a bare array) keeps the response extensible when pagination is revisited (ADR-004). The list is returned unpaginated as a deliberate bounded-result exception — see ADR-004.

**`POST /api/requests/{id}/cancel`** — owner cancels a pending request. The handler:

1. Parses `{id}` as a positive integer — a non-integer or non-existent id → `404 not_found`.
2. `getLeaveRequestById(db, id)` (`src/db.ts:196-204`):
   - no row → `404 not_found`;
   - `row.employeeEmail !== c.get("user").email` → `404 not_found` (SEC-002: the endpoint must not reveal that another employee's request exists);
   - `row.status !== 'pending'` → `409 not_pending` (BR-006, NFR-INTEG-001);
   - otherwise → conditional update and return `200` with the updated request (`status` now `cancelled`).
3. The update is the new `cancelLeaveRequest` helper: `UPDATE leave_request SET status='cancelled' WHERE id = ? AND employee_email = ? AND status = 'pending'`, returning the changed-row count. The `employee_email = ?` predicate enforces ownership at the data layer (defence in depth), and the `status = 'pending'` predicate is the integrity guard that makes a decided request immutable regardless of the preceding read.

The `getLeaveRequestById` read and the conditional `UPDATE` run in one synchronous block; the `status='pending'` predicate — not the read — is what guarantees no decided request can be re-cancelled.

### The My leave page (`/`)

Hand-written `public/index.html` + inline/`.css`/`.js` (no framework). On load the page fetches `GET /api/me` (to know `isHr`) and `GET /api/requests/mine` (to render the table), both same-origin and gateway-authenticated. It renders: a form (type select, start-date and end-date inputs, an optional reason textarea with client `maxlength="200"`), above a table of the user's own requests (dates, type, reason, status, decision comment) with a **Cancel button on pending rows only**. Submitting issues an authenticated `POST /api/requests`; cancelling issues `POST /api/requests/{id}/cancel`. The HR-page link is rendered only when `isHr` is true (FR-010); the server-side `isHr` flag from `/api/me` is the only authority — the page does not decide HR-ness itself (SEC-003).

Refusal outcomes (`422 invalid_request`, `409 overlap`) must be visible to the employee on the page as a status message (RSK-007), meeting the WCAG status-message expectation — the exact affordance (inline vs banner) is a build-stage micro-UX detail bounded by the WCAG AA constraint. Empty and loading states are likewise build-stage details within the TDD-001 §6 layout.

## Alternatives Considered

| Alternative | Why not chosen |
|---|---|
| Paginate `GET /api/requests/mine` (limit/offset or cursor) | The result set is the employee's *own* history, bounded by one person's leave usage — far smaller than the 5,000-row *database* scale (ASM-005). Pagination adds server and page complexity the stated scale does not justify; TDD-001 §6 specifies no pagination UI. Recorded as a deliberate exception with a revisit trigger in ADR-004. |
| Reuse `decideLeaveRequest` with `status: 'cancelled'` for self-cancel | It writes `decided_by`, `decided_at` and `decision_comment`, which a self-cancel is not (those are HR decision fields), and its WHERE clause does not scope to the owner. A dedicated `cancelLeaveRequest` keeps the two transitions distinct and ownership-enforced. |
| Add a `reason` length CHECK to the schema | Out of scope: the requirement forbids schema change (ADR-002's migration trigger would apply). The 200-char rule is enforced at the application layer, exactly as BR-003 specifies. |
| A CSS framework or classless-CSS baseline for the page | TDD-001 §2 mandates plain vanilla frontend with no build step; a dependency adds a supply-chain and build surface for one page. Minimal hand-written CSS sized to one page (DEC-003, option (a)) meets the WCAG AA constraint with the least machinery. |
| Server-side rendering / template engine for the page | The static-serving scaffold serves files as-is (`src/static.ts`); introducing a template engine is a new dependency and build step that contradicts the "static page, no build step" driver. The page is static HTML + JS that calls the API. |

## Data Model / API Changes

**Data model: none.** The `leave_request` table (`src/db.ts:74-90`) already carries every field F-002 needs, including `decision_comment` for FR-005, both enum CHECKs and the `end_date >= start_date` CHECK, and the two indexes. No DDL, no migration.

**Data-layer changes (additive, no schema change):**
- New `cancelLeaveRequest(db, { id, employeeEmail })` helper — conditional `UPDATE ... SET status='cancelled' WHERE id=? AND employee_email=? AND status='pending'`, returns changed-row count.
- `listLeaveRequestsByEmployee` ordering extended from `created_at DESC` to `created_at DESC, id DESC` (ASM-001 deterministic tiebreak).

**New API endpoints** (all under `/api`, JSON in/out, errors `{ code, message }` per FR-008):

| Method & path | Body / params | Success | Errors |
|---|---|---|---|
| `POST /api/requests` | `{ type, startDate, endDate, reason? }` | `201` created request (camelCase `LeaveRequest`) | `401 no_user`; `422 invalid_request` (bad type / dates / reason length / malformed body); `409 overlap` |
| `GET /api/requests/mine` | — | `200 { requests: LeaveRequest[] }` newest-first (`created_at DESC, id DESC`) | `401 no_user` |
| `POST /api/requests/{id}/cancel` | path `{id}` | `200` updated request (`status: cancelled`) | `401 no_user`; `404 not_found` (non-integer / non-existent / not the caller's); `409 not_pending` |

`401 no_user` is produced by the shared identity middleware on every endpoint when `X-User-Email` is missing/empty, and is therefore not repeated per-handler. The response shapes use camelCase to match the existing `LeaveRequest` interface and `GET /api/me`.

## Non-Functional Requirements

Every row is carried forward from the requirement document's NFR table and expressed as a target a test can pass or fail. This is the authority QA resolves SLOs against.

| Category | Target | Measured how | Source |
|---|---|---|---|
| Performance (NFR-PERF-001) | `/` page load and `GET /api/requests/mine` complete in **under 2 seconds** with 5,000 `leave_request` rows in the database | Automated performance test: seed 5,000 rows in a scratch/in-memory SQLite, time the index-backed list query and the page response | stated (BRD-001 §6) |
| Accessibility (NFR-A11Y-001) | **WCAG 2.1 level AA** conformance of the My leave page | Automated markup/contrast checks (text contrast ≥ 4.5:1, large text/UI ≥ 3:1; programmatic labels on every form control; keyboard-operable Cancel; status messages exposed to assistive tech) plus one manual check — not an E2E test | clarified (human 2026-12-14) |
| Compatibility (NFR-COMPAT-001) | Page form, list and cancel work in **current Chrome, Edge, Firefox and Safari** (evergreen desktop only) | Manual check of the page in each of the four browsers | clarified (human 2026-12-14) |
| Integrity (NFR-INTEG-001) | **0 rows affected** by any status change on a request with `status ≠ pending`; cancel on a decided request returns `409 not_pending` | Automated test: conditional UPDATE returns 0 rows; cancel after decision → `409` | stated (carried from F-001) |
| Availability (NFR-AVAIL-001) | **99.9% monthly** uptime | `/healthz` probe pattern per the runbook; unchanged by F-002 | stated (carried ADR-003) |
| Security / compliance (SEC-002, SEC-008, baseline) | Employees see only their own rows; cross-employee cancel returns `404` without leaking existence; no PII in logs; parameterized SQL only | Authorization tests (cross-employee read/cancel); log-line inspection; prepared-statement review | stated (carried F-001 + baseline policy) |

No NFR in the source was too vague to make measurable, so none is deferred to Open Questions.

## Testing Strategy

Test levels follow TDD-001 §7 and the F-001 "suite grows monotonically" rule. All automated tests run against in-memory/scratch SQLite (`:memory:` / `mkdtemp` as in `tests/db.test.ts`); no test writes a real database file.

- **New API test file (e.g. `tests/requests.test.ts`)** covering the F-002-relevant cases from TDD-001 §7: create valid (`pending`, appears newest-first); invalid dates (`end < start`, malformed/non-ISO); bad type; reason > 200 chars; overlap against own `pending` and `approved` requests; **cancelled and rejected requests do not block** (BR-004); cancel own pending; cancel after decision → `409 not_pending`; cancel another employee's → `404` (and does not reveal existence); cancel non-existent id → `404`; missing/empty `X-User-Email` → `401 no_user` on each new endpoint; ordering tiebreak (`created_at DESC, id DESC`).
- **Regression guard:** the existing 45 tests (config, db, healthz, identity, logger, static) must keep passing untouched; `GET /api/me` and the `/api` catch-all envelope are pinned by existing tests (`tests/identity.test.ts`).
- **Performance test (NFR-PERF-001):** seed 5,000 rows and time the list query and page response against the 2-second budget.
- **Accessibility (NFR-A11Y-001):** automated markup/contrast checks in the API-level test environment plus one manual check.
- **Compatibility (NFR-COMPAT-001):** manual four-browser check of the page.
- **No end-to-end tests** (TDD-001 §7).

## Rollout Plan

F-002 ships as a single change set extending the existing service: three routes, two additive data-layer helpers, one new page file, and the extended test suite. There is no feature flag and no phased rollout — the new endpoints are additive and the page replaces the currently-404 `/` (`src/static.ts:66-69`). `GET /api/me` and the `/api` catch-all are unchanged in contract, so the only compatibility consideration is the recreate rollout window described below. Rollback is container rollback per ADR-003; no data rollback is needed because no DDL or destructive data operation ships.

## Deployment (manual)

Deployment mode is **manual** (ADR-003): the team deploys by runbook; IRIS produces design, code and runbook updates but does not deploy.

- **How this is deployed today** — Docker Compose on a single company server, recreate rollout (stop old container, start new), production-only ladder, OS-level disk encryption, `restart: unless-stopped` and a `/healthz` compose healthcheck. Documented in `docs/design/deployment-runbook.md` and ADR-003; configuration flows from a server-side `.env` (`DATABASE_FILE`, `HR_EMAILS`, `PORT`).
- **What this change asks of whoever deploys it** —
  - **No schema migration** (F-002 ships no DDL) and **no new configuration or secret names** — the existing `DATABASE_FILE`, `HR_EMAILS`, `PORT` are unchanged.
  - Follow the standard recreate sequence from the runbook: backup the SQLite file → stop the old container → build/pull the new image → start the new container → `/healthz` plus the gateway smoke test.
  - The deployer must verify the new `public/index.html` is present in the built image (the page only exists once this change ships; before that, `/` returns the designed `404`).
  - No ordering between components — there is a single component; the recreate window is the only downtime, and it is the accepted ADR-003 tradeoff.

## Risks & Mitigations

| Risk | Mitigation |
|---|---|
| Overlap check and insert separated across an async boundary → duplicate/overlapping pair under concurrency (RSK-001) | Check + insert in one synchronous block on the single better-sqlite3 connection; API test asserts both orders (blocked, then accepted after the blocker is cancelled) |
| Reason length enforced only client-side, server accepts >200 (RSK-003) | Server-side ≤ 200 validation is mandatory (BR-003); API test for the over-length case |
| Cross-employee read/cancel leaks another's data or existence (SEC-002) | Handlers pass `c.get("user").email`; cancel's `employee_email = ?` predicate enforces ownership at the data layer; `404` on another's id; authorization tests |
| Regression of `GET /api/me` or the error envelope while extending routes (RSK-004) | New routes registered before the `/api/*` catch-all; `GET /api/me` untouched; existing suite pinned and grows monotonically |
| Date-handling edge cases produce wrong `422`/`409` (RSK-005) | Application-layer ISO `YYYY-MM-DD` + calendar validity check before the DB; boundary-day semantics recorded as ASM-002 and confirmed at acceptance |
| Accessibility gaps in hand-written markup found late (RSK-006) | NFR-A11Y-001 markup/contrast checks run in the build's test environment, not deferred; Cancel is a real button issuing a POST |
| Silent `422`/`409` makes the page feel broken (RSK-007) | Refusal outcomes rendered as visible status messages on the page |
| Retention rule never operationalised (RSK-002) | Out of code scope; tracked as DEC-002 with a pre-release deadline for the runbook procedure (Open Questions) |

## Requirement Traceability

| Requirement ID | Covered by |
|---|---|
| FR-001 | Proposed Design → `POST /api/requests` |
| FR-002 | Data Model / API Changes → `422 invalid_request` date-order |
| FR-003 | Data Model / API Changes → `409 overlap` |
| FR-004 | Data Model / API Changes → `422 invalid_request` type/reason |
| FR-005 | Data Model / API Changes → `GET /api/requests/mine` |
| FR-006 | Data Model / API Changes → `POST /api/requests/{id}/cancel` |
| FR-007 | Proposed Design (preserve `GET /api/me`) + Testing Strategy (regression guard) |
| FR-008 | Data Model / API Changes (every error `{ code, message }`) |
| FR-009 | Proposed Design → My leave page |
| FR-010 | Proposed Design → HR-link visibility (server-side `isHr`) |
| FR-011 | Non-Functional Requirements → NFR-PERF-001 |
| SEC-001 | Proposed Design (inherited `401 no_user` middleware) |
| SEC-002 | Proposed Design + Data Model / API Changes (ownership filter, `404`, no leak) |
| SEC-003 | Proposed Design (server-side `isHr`, HR link) |
| SEC-004 | Non-Functional Requirements (security row) + Deployment (manual) |
| SEC-005 | Open Questions (DEC-002, operational) |
| SEC-006, SEC-007 | Deployment (manual) + carried from ADR-001/ADR-003 |
| SEC-008 | Non-Functional Requirements (security row; no PII in logs) |
| NFR-PERF-001, NFR-A11Y-001, NFR-COMPAT-001, NFR-INTEG-001, NFR-AVAIL-001 | Non-Functional Requirements table (measurable targets) |
| DEC-001 (pagination) | ADR-004 |
| DEC-003 (styling) | Proposed Design (minimal hand-written CSS) |

No functional or non-functional requirement is left unmapped; every NFR has a measurable target in the NFR table.

## Open Questions

**Blocking: none.**

Non-blocking, none of which blocks this design gate:

1. **Retention deletion mechanics (DEC-002)** — the SEC-005 rule is confirmed (while employed + 12 months, then deleted) but execution is an operational runbook procedure (no background jobs, no "employed until" field). Owned by Operations/HR with Tech Lead; procedure drafted before production release.
2. **Overlap boundary semantics (ASM-002)** — inclusive-interval overlap assumed; Product Owner confirms at acceptance of RS-004.
3. **Form micro-UX and empty/loading/confirmation states** — bounded by TDD-001 §6 and WCAG AA; build-stage decisions.
4. **Backup retention / loss-window** — carried from F-001/ADR-003.
5. **Production `HR_EMAILS` value** — carried from F-001; HR/DevOps before production deploy.
6. **Monitoring detail, support model and hours** — carried from F-001; operations planning.
