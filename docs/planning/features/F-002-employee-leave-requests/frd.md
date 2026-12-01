# F-002: Employee: request, view and cancel leave

An employee opens the My leave page, submits a leave request — leave type (annual, sick or unpaid), start date, end date and an optional reason of up to 200 characters — sees all of their own requests newest first with their status (pending, approved, rejected or cancelled) and any decision comment, and can cancel a request while it is still pending. Requests with an end date before the start date, an invalid type or reason length, or that overlap the employee's pending or approved requests are refused with the TDD's error codes.

| Kind | Wave | Priority | Size / risk | Estimate |
|---|---|---|---|---|
| feature | 2 | must | L / Standard | 1 day of IRIS run time (excludes approvals and working hours) |

## Requirements covered

- BRD-001 §5: An employee can submit a leave request with a leave type (annual, sick or unpaid), a start date, an end date and an optional reason of up to 200 characters.
- BRD-001 §5: A request is refused if its end date is before its start date, or if it overlaps another of the employee's pending or approved requests.
- BRD-001 §5: An employee can see all of their own requests, newest first, with their status: pending, approved, rejected or cancelled.
- BRD-001 §5: An employee can cancel their own request while it is still pending.
- BRD-001 §6: Pages load in under 2 seconds with up to 5,000 requests.
- TDD-001 §5: GET /me (any) — the user's email, name and whether they are an HR officer.
- TDD-001 §5: GET /requests/mine (any) — the user's own requests, newest first.
- TDD-001 §5: POST /requests — creates a pending request; 422 invalid_request for a bad type, dates or reason length; 409 overlap.
- TDD-001 §5: POST /requests/{id}/cancel (owner) — cancels a pending request; 409 not_pending otherwise; 404 if it is not the user's.
- TDD-001 §5: All endpoints under /api, JSON in and out; errors use { code, message }.
- TDD-001 §6: My leave page at / — form above the request table with status, decision comment and a Cancel button on pending rows; HR officers see a link to the HR page.

## Source requirements

- BRD-001-R002
- BRD-001-R003
- BRD-001-R004
- BRD-001-R005
- BRD-001-R006
- BRD-001-R007
- BRD-001-R008
- BRD-001-R009
- BRD-001-R010
- BRD-001-R011
- TDD-001-R007
- TDD-001-R008
- TDD-001-R009
- TDD-001-R010
- TDD-001-R011
- TDD-001-R012
- TDD-001-R013
- TDD-001-R014
- TDD-001-R015
- TDD-001-R016

## Why these belong together

- The My leave page is one screen and one user flow: the form, the request table, the Cancel button and the HR link cannot be shown working with a piece missing — submitting a request and seeing it appear in the table is the same demonstration.
- POST /requests, its validation (dates, type, reason length) and the overlap check all write the same `leave_request` table and are tested by the same API tests.
- GET /me, GET /requests/mine and the Cancel endpoint exist only to feed that page and cannot be tested without it.
- The /api JSON error convention is established here, by the first endpoints, and every later endpoint follows it.

## Acceptance criteria

- An employee can submit annual, sick or unpaid leave with start and end dates and an optional reason up to 200 characters, and the request appears as pending at the top of their list.
- A request with an end date before its start date, a bad type, or a reason over 200 characters is refused with `422 invalid_request`.
- A request overlapping the employee's pending or approved requests is refused with `409 overlap`.
- The employee's own requests are listed newest first with status and decision comment.
- Cancel works on the employee's own pending request (`409 not_pending` once decided, `404` if it is not the user's).
- `GET /api/me` returns the user's email, name and HR-officer flag; HR officers see a link to the HR page.
- All endpoints live under `/api` and errors are `{ code, message }`.

## Applicable NFRs

- BRD-001 §6: Pages load in under 2 seconds with up to 5,000 requests (performance, with its own test).

## Out of scope

- The HR queue and decisions (F-003): this FRD does not change how decisions are recorded.
- Sign-in (the gateway identifies users), balances, holidays, payroll, email and line-manager approval (BRD-001 §3).

## Depends on

- F-001: uses the running Hono service, the `leave_request` table, the identity middleware and the environment configuration it provides.

## Provides

- Employee leave endpoints: `GET /api/me`, `GET /api/requests/mine`, `POST /api/requests`, `POST /api/requests/{id}/cancel`.
- The `/api` JSON error convention `{ code, message }` used by every later endpoint.
- The My leave page at `/`.

## Estimate evidence

- Signals: 11 requirements; 4 API endpoints or contracts; 1 screen; 1 performance NFR with its own test; depends on F-001.
- Existing code: none — new project, no baseline.
- Assumptions: none outstanding beyond the source assumptions recorded in F-001.

## Verdict

ready
