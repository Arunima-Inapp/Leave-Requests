# ADR-002. SQLite (better-sqlite3) as the persistence layer, table created at start-up, no migration tool

## Status
Proposed

## Context

LeaveFlow stores leave requests — the only business entity in this run — for one company, with no multi-tenancy (requirement baseline, Data Requirements). TDD-001 §2 mandates SQLite accessed through the `better-sqlite3` Node.js binding, and §4 specifies the schema (`leave_request` with a `CHECK (end_date >= start_date)`, two indexes) and the integrity mechanism (a single conditional `UPDATE ... WHERE status = 'pending'`), created at start-up with **no migration tool**. The deployment shape is one process in one container (ADR-001), so any persistence choice requiring a separate server process changes that mandate.

The baseline policy also requires an ADR for any persistence choice, and its `parameterized-queries-only` rule constrains how the data layer is written.

## Decision

LeaveFlow persists to a **single SQLite file** accessed via **better-sqlite3** (synchronous API). Specifically:

- The file path comes from `DATABASE_FILE`; the service creates the parent directory if missing and opens the file at start-up.
- Pragmas at open: `journal_mode = WAL` (concurrent reads do not block the single writer) and `busy_timeout = 5000` (a brief lock wait beats an immediate error for a single-writer workload).
- Schema creation is idempotent and runs at every start-up: `CREATE TABLE IF NOT EXISTS leave_request (...)` with both column-level CHECKs (`type IN ('annual','sick','unpaid')`, `status IN ('pending','approved','rejected','cancelled')`) and the table-level `CHECK (end_date >= start_date)`, then `CREATE INDEX IF NOT EXISTS` for `(employee_email, created_at DESC)` and `(status, created_at)`. First start on an empty file produces the full schema; every later start is a no-op.
- The `reason` max-length rule (200 chars, BR-005) is **not** a schema constraint — TDD-001 §5 places it in endpoint validation (`422 invalid_request`, F-002). Schema and endpoints match the sources exactly.
- Every statement is a parameterized/prepared statement; no user-controlled string is ever concatenated into SQL (baseline rule).
- All status transitions use the conditional `UPDATE ... SET ... WHERE id = ? AND status = 'pending'`; `changes === 0` proves the row was not pending, so a decided (approved/rejected/cancelled) request can never be changed again (BR-001, FR-013).
- No migration tool. Schema evolution is deferred by design (RSK-005) with a stated trigger below.
- The service owns the file exclusively. The baseline's shared-database rule (`shared-database-requires-explicit-adr`) is not triggered: no other service or process reads or writes this file. Backup tooling (runbook) reads it only while the service is stopped or via SQLite's own backup API.

## Alternatives Considered

| Option | Why not chosen |
|---|---|
| PostgreSQL / MySQL (server-based RDBMS) | Requires a second long-running process, contradicting the mandated one-process/one-container topology; disproportionate operational cost for one company and ≤ 5,000 requests; the sources mandate SQLite |
| SQLite with an async driver (libsql/node-sqlite3) | better-sqlite3 is mandated (TDD-001 §2); synchronous calls block the event loop, accepted at this scale (RSK-002, monitored via NFR-PERF-001) |
| Migration tool from day one | Explicitly absent in TDD-001 §4; adds machinery before any second schema version exists. Recorded as a deliberate deferral with a hard trigger (Consequences) |
| SQLite built-in encryption (SEE/SQLCipher) at this layer | Neither ships with better-sqlite3; a custom native build would fork the mandated stack. Encryption at rest is solved at the OS level instead (DEC-002, ADR-003) |
| JSON files / flat files | No constraint enforcement (the date check, enumerations and conditional-update integrity are the point of this run), no indexing, no transactional safety |

## Consequences

- **Simple, zero-admin persistence**: one file to back up, no server to run, transactions and constraints enforced by the engine. This matches the team's single-server, manually operated deployment (ADR-003).
- **Single-writer ceiling**: writes serialize; a long write delays all requests (RSK-002). Accepted at the stated scale and monitored via NFR-PERF-001; the migration-away path if growth demands it is PostgreSQL (RSK-006), which would be a new ADR.
- **No horizontal scaling**: one file, one writer, one process. Fine for one company; a scaling requirement would be a new ADR.
- **Schema evolution is manual and risky** (RSK-005): with no migration tool, a column change means an out-of-band SQL step or a rebuild. Trigger: before the first schema change is ever shipped, the team adopts a migration mechanism (even a numbered SQL script applied at start-up) — F-002/F-003 must not alter this table's shape without invoking that trigger.
- **WAL adds `-wal`/`-shm` sidecar files**: backups must use SQLite's backup API or copy while the service is stopped (runbook prescribes both correctly); a bare copy of only the main file while live can be inconsistent.
- **Decided-request immutability is a query pattern, not a schema rule**: the conditional UPDATE is the enforcement point; tests (FR-013, NFR-INTEG-001) pin it so later features cannot regress it.

## Related
- Requirement(s): FR-003, FR-004, FR-005, FR-006, FR-010, FR-013, BR-001, BR-002, BR-003, BR-004, BR-005, NFR-INTEG-001; risks RSK-001, RSK-002, RSK-005, RSK-006, RSK-007
- Depends on: ADR-001 (the process that owns the file), ADR-003 (the disk it lives on and its encryption/backup handling)
- Supersedes / Superseded by: none
