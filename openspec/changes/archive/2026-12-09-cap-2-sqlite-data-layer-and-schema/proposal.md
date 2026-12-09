# Proposal

## Why

LeaveFlow must persist leave requests — the run's only business entity — before any endpoint can exist. The sources mandate SQLite via better-sqlite3 with the exact TDD-001 §4 schema and the conditional-UPDATE integrity mechanism, created idempotently at start-up with no migration tool (ADR-002). CAP-1's scaffold already runs and serves `/healthz`; it has no data layer, so CAP-2 provides it.

## What Changes

- Implement `src/db.ts`: open the SQLite file at `DATABASE_FILE` with better-sqlite3, set `journal_mode = WAL` and `busy_timeout = 5000` at open.
- Create the `leave_request` table idempotently at start-up with the exact TDD-001 §4 DDL: twelve columns, both column-level CHECKs (`type`, `status` enumerations), the table-level `CHECK (end_date >= start_date)`, `status DEFAULT 'pending'`, ISO-8601 UTC timestamps, and both indexes (`idx_leave_request_employee`, `idx_leave_request_status`).
- Provide parameterized query helpers: typed insert, the conditional decision UPDATE (`WHERE id = ? AND status = 'pending'`, returns `changes`), and read helpers for later endpoint capabilities.
- Wire the data layer into `src/index.ts`'s start-up sequence: DB open and schema creation run at start; DB open or schema-creation failure logs a structured JSON error and exits non-zero via CAP-1's failure path.
- Add the test suite for the layer against in-memory SQLite (`:memory:`): schema shape, both check constraints, default status, conditional UPDATE outcomes, parameterization with SQL metacharacters, restart idempotence.

## Capabilities

### New Capabilities

- `leave-request-data-layer`: owns the SQLite persistence of `leave_request` — the start-up schema (table, check constraints, both indexes), the WAL/busy_timeout open pragmas, parameterized query helpers, and the single conditional-UPDATE status transition that makes decided requests immutable.

### Modified Capabilities

(none — no existing capability's requirements change)

## Impact

- New code: `src/db.ts`, `src/db.test.ts`-style tests under `tests/`; edit `src/index.ts` to run the schema step in the start-up sequence.
- No new dependencies: `better-sqlite3@13.2.0` is already installed (CAP-1).
- No HTTP surface: nothing calls the helpers yet (F-002/F-003 are later features). No migration tooling, no backup tooling (deliberately absent per ADR-002 and the runbook).
