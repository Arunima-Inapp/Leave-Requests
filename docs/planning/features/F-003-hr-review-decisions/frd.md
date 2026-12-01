# F-003: HR: review, approve and reject pending requests

An HR officer opens the HR page, sees every pending request from all employees oldest first, and approves it or rejects it — a rejection requires a comment, which the employee can see. Each decision records who made it and when. Non-HR users are redirected to the My leave page, and only HR officers can see other employees' requests or make decisions.

| Kind | Wave | Priority | Size / risk | Estimate |
|---|---|---|---|---|
| feature | 2 | must | M / Standard | 1 day of IRIS run time (excludes approvals and working hours) |

## Requirements covered

- BRD-001 §5: An HR officer can see all pending requests from all employees, oldest first.
- BRD-001 §5: An HR officer can approve or reject a pending request. A rejection must include a comment, which the employee can see.
- BRD-001 §5: Each decision records who made it and when.
- BRD-001 §6: Only HR officers can see other employees' requests or make decisions.
- TDD-001 §5: GET /requests/pending (HR) — all pending requests, oldest first; 403 forbidden for others.
- TDD-001 §5: POST /requests/{id}/approve (HR) — approves a pending request; 409 not_pending otherwise.
- TDD-001 §5: POST /requests/{id}/reject { comment } (HR) — rejects a pending request; 422 comment_required if the comment is empty.
- TDD-001 §6: Pending requests page at /hr — table of pending requests with employee, type, dates and reason, Approve and Reject buttons, Reject asks for a comment, non-HR users redirected to /.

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

- The HR page is one screen and one decision flow: seeing the queue, approving and rejecting (with the comment prompt) cannot be demonstrated with a piece missing.
- The pending, approve and reject endpoints all write the same `leave_request` decision fields (`status`, `decided_by`, `decided_at`, `decision_comment`) and are tested together.
- The authorization rules (`403 forbidden`, redirect for non-HR) cannot be tested without the HR endpoints they guard.

## Acceptance criteria

- An HR officer sees all pending requests from all employees, oldest first, with employee, type, dates and reason.
- Approve sets the request to approved and records who decided and when; the conditional update refuses a second decision on a decided request with `409 not_pending`.
- Reject requires a non-empty comment (`422 comment_required` when empty), sets the request to rejected, records the decider and time, and the employee sees the comment on their own list.
- A non-HR user calling the HR endpoints receives `403 forbidden` and is redirected from `/hr` to `/`.

## Applicable NFRs

- BRD-001 §6: Only HR officers can see other employees' requests or make decisions (authorization, with its own test).

## Out of scope

- Creating, viewing or cancelling requests as an employee (F-002).
- Email notifications to employees of decisions (BRD-001 §3, out of scope).
- Line-manager approval chains (BRD-001 §3, out of scope).

## Depends on

- F-001: uses the running service, the `leave_request` table with its decision columns, the HR-officer flag from `HR_EMAILS` and the environment configuration.

## Provides

- HR decision endpoints: `GET /api/requests/pending`, `POST /api/requests/{id}/approve`, `POST /api/requests/{id}/reject`.
- The HR page at `/hr`.

## Estimate evidence

- Signals: 7 requirements; 3 API endpoints or contracts; 1 screen; 1 authorization NFR with its own test; depends on F-001.
- Existing code: none — new project, no baseline.
- Assumptions: none outstanding beyond the source assumptions recorded in F-001.

## Verdict

ready
