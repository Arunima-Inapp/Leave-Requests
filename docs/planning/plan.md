# LeaveFlow — Feature Plan

**Mode: `new`** — the project has no `docs/planning/plan.json` and no baseline (`openspec/specs/` holds only `config.yaml`, no specs), and there is no source code, so this is a fresh project planned from its requirement documents.

**Sources:** BRD-001 (LeaveFlow Business Requirements Document v1.0), TDD-001 (LeaveFlow Technical Design Document v1.0). Both were registered, read in full and structured; the two documents are consistent with each other — no conflicts were found.

**Questions:** none needed. The documents settle scope, validation rules, error codes, identity and deployment; nothing was left to the PO's discretion, so no question was raised and none was waived.

## Setup

The sources state the project setup explicitly (TDD-001 §2 Architecture, §3 Identity, §4 Data model, §8 Deployment), so one setup FRD is planned:

- **F-001 LeaveFlow service, database and environments** (wave 1) — the Node.js 22 + Hono + TypeScript API service serving static pages, the SQLite `leave_request` table created at start-up (check `end_date >= start_date`, both indexes, no migration tool), gateway identity (X-User-Email / X-User-Name, `401 no_user`), the HR-officer flag from `HR_EMAILS`, configuration by `DATABASE_FILE` / `HR_EMAILS` / `PORT`, and development (`npm run dev`, identity headers set by hand) and production environments. No CI is stated in either source, so no CI work is planned.

## Features by wave

Days are **each feature's own duration once started, in IRIS run time only — they exclude approvals and working hours**, and do not include the days of the features they depend on.

| Wave | Feature | Depends on | Days |
|---|---|---|---|
| 1 | F-001 LeaveFlow service, database and environments *(setup)* | — | 1 |
| 2 | F-002 Employee: request, view and cancel leave | F-001 | 1 |
| 2 | F-003 HR: review, approve and reject pending requests | F-001 | 1 |
| 3 | F-004 API test suite (in-memory SQLite) | F-002, F-003 | 1 |

Earliest done (IRIS run time, along the dependency chain): F-001 day 1 · F-002 day 2 · F-003 day 2 · F-004 day 3.

Underlying expected hours (from validation): F-001 11.25 h · F-002 23.63 h · F-003 12.38 h · F-004 2.35 h.

## Dependencies

- F-002 and F-003 each use only what F-001 provides (running service, table, identity, environments); they use nothing from each other, so both sit in wave 2.
- F-004 tests the endpoints both features built, so it sits in wave 3 after both.

## Waived questions

- None — no question was raised.

## Verdict

`ready`
