# F-004: API test suite (in-memory SQLite)

The API test suite the TDD specifies runs against an in-memory SQLite database, covering create, invalid dates, overlap, cancel, cancel refused once decided, approve, reject without comment refused, HR endpoints refused for employees and the missing identity header. There are no end-to-end tests.

| Kind | Wave | Priority | Size / risk | Estimate |
|---|---|---|---|---|
| feature | 3 | must | XS / Low | 1 day of IRIS run time (excludes approvals and working hours) |

## Requirements covered

- TDD-001 §7: API tests with an in-memory SQLite database covering create, invalid dates, overlap, cancel, cancel refused once decided, approve, reject without comment refused, HR endpoints refused for employees, missing header.
- TDD-001 §7: No end-to-end tests.

## Source requirements

- TDD-001-R017
- TDD-001-R018

## Why these belong together

- The whole suite exercises the same API surface with the same in-memory SQLite harness; the cases are not meaningfully separable — one suite, one constraint (no end-to-end tests) about its scope.
- The HR-endpoint and decided-request cases depend on both the employee and the HR features being built, so the suite can only be completed after both.

## Acceptance criteria

- The suite runs against an in-memory SQLite database with no file on disk.
- Every case in TDD-001 §7 is covered: create, invalid dates, overlap, cancel, cancel refused once decided, approve, reject without comment refused, HR endpoints refused for employees, missing header.
- No end-to-end tests exist.

## Applicable NFRs

- None specific to this FRD.

## Out of scope

- End-to-end or browser tests (TDD-001 §7 excludes them).
- Performance measurement of the 2-second page-load NFR beyond what F-002's own test covers.

## Depends on

- F-002: tests the employee endpoints (create, overlap, cancel, /me header handling).
- F-003: tests the HR endpoints and the decided-request refusals.

## Provides

- The API test suite over the full TDD-001 §7 test list, as the project's regression baseline.

## Estimate evidence

- Signals: 2 requirements; depends on F-002 and F-003.
- Existing code: none — new project, no baseline.
- Assumptions: none.

## Verdict

ready
