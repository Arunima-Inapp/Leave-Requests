# 004. Unpaginated `GET /api/requests/mine` — a deliberate bounded-result exception

## Status
Proposed

## Context

The baseline policy's `collection-endpoints-must-paginate` rule (coding, nonOverridable) requires every API endpoint that returns a list to define a pagination mechanism, *or* to record explicitly — in the API design or an ADR — why it is a "small, bounded, effectively-static result set" returned unpaginated as a deliberate exception.

`GET /api/requests/mine` returns the authenticated employee's own leave requests, newest first. The F-002 requirement baseline leaves pagination open as DEC-001, recommending option (a) "render all rows (no pagination)" with the reasoning "simplest, meets NFR-PERF-001 if index-backed; revisit only if growth assumption breaks," and records the decision owner as the Architect. The page specification (TDD-001 §6) defines no pagination UI — a table of the user's requests with no paging controls.

Two facts bound the result set:

- The query is scoped to the caller's own rows (`WHERE employee_email = ?`, `src/db.ts:216`), **not** to the whole table. The 5,000-row figure in NFR-PERF-001 is the *database* scale (BRD-001 §6), not a per-employee bound. ASM-005 records that an individual employee's own list is far smaller — a person requests leave a bounded number of times per year, so even a decades-long employment history is on the order of hundreds of rows, not thousands.
- The query is served by the existing index `(employee_email, created_at DESC)` (`src/db.ts:93`), so a newest-first scan over one employee's rows is index-backed and well inside the 2-second budget at the stated scale.

## Decision

`GET /api/requests/mine` returns the employee's own requests **unpaginated**, newest first with the deterministic tiebreak `created_at DESC, id DESC`, wrapped as `{ requests: LeaveRequest[] }`.

This is recorded as a deliberate exception to `collection-endpoints-must-paginate`, justified by a bounded per-employee result set (one person's own leave history, not the table total) and an index-backed query. The response envelope is an object (`{ requests: [...] }`) rather than a bare array so that adding pagination metadata later is backward-compatible.

The exception carries a **revisit trigger**: if ASM-005 is ever invalidated — a real employee accumulating thousands of rows, or a requirement to expose a broader list — pagination must be added before the endpoint is relied on at that scale. The trigger is recorded here so the exception is not silently inherited by a future change of scope.

## Alternatives Considered

| Option | Why not chosen |
|---|---|
| Paginate now (limit/offset or cursor) | The result set is a single employee's own history — human-scale, well below the 5,000-row database condition. Pagination adds server and page complexity (paging state, count or cursor, UI affordances) that the stated scale does not justify and that TDD-001 §6 does not specify. Premature; kept as the recorded revisit trigger. |
| Return only the latest N with a total count | Adds a count query and a page affordance not specified; contradicts the BRD-001 §5.3 reading "all of their own requests" and the page's plain table. |
| Silent unbounded array with no recorded exception | Non-compliant with `collection-endpoints-must-paginate`, which requires the reasoning to be recorded explicitly — this ADR is that record. |

## Consequences

**Easier:**
- The endpoint is a thin wrapper over the existing `listLeaveRequestsByEmployee` helper; the page needs no paging state, controls, or count query.
- Performance stays governed by the single existing index; no new query shape or index is introduced.

**Harder / accepted tradeoffs:**
- The endpoint knowingly returns an unbounded-in-principle list. It is bounded in practice only by each employee's own usage, which is an assumption (ASM-005), not a schema guarantee. If a single employee's history ever grows to thousands of rows, the response and page render will degrade toward the 2-second budget and the revisit trigger fires.
- Any future requirement that broadens the list scope (e.g. an HR view across employees) cannot inherit this exception — such an endpoint must paginate under the same rule (the HR queue is F-003 scope and is not covered by this ADR).

## Related
- Requirement(s): DEC-001, ASM-005, FR-005, NFR-PERF-001, BRD-001 §5.3/§6
- Baseline policy: `collection-endpoints-must-paginate` (coding, nonOverridable)
- Supersedes / Superseded by: none — ADRs 001–003 remain the authority for process, persistence and deployment topology.
