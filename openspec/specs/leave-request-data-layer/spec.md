# leave-request-data-layer Specification

## Purpose
Owns the SQLite persistence of the `leave_request` table: the idempotent start-up schema with its check constraints and indexes, the WAL/busy_timeout open pragmas, the parameterized query helpers, and the single conditional-UPDATE status transition that makes a decided leave request immutable. Endpoint capabilities consume these helpers; this layer exposes no HTTP surface.

## Requirements

### Requirement: Table created at start-up
The `leave_request` table SHALL be created at start-up if it does not exist, with the exact TDD-001 §4 columns, check constraints and indexes; creation SHALL be idempotent.

#### Scenario: First start on an empty database (RS-004)
- **WHEN** the service starts against a database file with no existing schema
- **THEN** `sqlite_master` shows the `leave_request` table with all twelve columns (`id`, `employee_email`, `employee_name`, `type`, `start_date`, `end_date`, `reason`, `status`, `created_at`, `decided_by`, `decided_at`, `decision_comment`), the `CHECK (end_date >= start_date)` table constraint, and both indexes

#### Scenario: Restart is a no-op
- **WHEN** the service starts against a database that already has the table (with or without rows)
- **THEN** start-up succeeds without error, existing rows are untouched, and the schema is unchanged

### Requirement: Date-order check constraint
The table SHALL enforce `end_date >= start_date` at the schema level (FR-004, BR-002).

#### Scenario: Inverted dates rejected
- **WHEN** an INSERT supplies `end_date` earlier than `start_date`
- **THEN** SQLite rejects the row with a constraint violation

#### Scenario: Same-day range accepted
- **WHEN** an INSERT supplies `end_date` equal to `start_date`
- **THEN** the row is accepted

### Requirement: Enumeration check constraints
The table SHALL enforce `type IN ('annual','sick','unpaid')` and `status IN ('pending','approved','rejected','cancelled')` at the schema level (BR-003, BR-004).

#### Scenario: Invalid leave type rejected
- **WHEN** an INSERT supplies `type` outside the enumeration
- **THEN** SQLite rejects the row with a constraint violation

#### Scenario: Invalid status rejected
- **WHEN** an INSERT supplies `status` outside the enumeration
- **THEN** SQLite rejects the row with a constraint violation

#### Scenario: Default status is pending
- **WHEN** an INSERT omits `status`
- **THEN** the row is stored with `status = 'pending'`

### Requirement: Both indexes exist
The indexes `(employee_email, created_at DESC)` and `(status, created_at)` SHALL exist after start-up (FR-005, FR-006).

#### Scenario: Indexes present after first start
- **WHEN** the service has started against an empty database
- **THEN** `idx_leave_request_employee` on `(employee_email, created_at DESC)` and `idx_leave_request_status` on `(status, created_at)` are listed in `sqlite_master`

### Requirement: Decided requests are immutable via conditional UPDATE
Every status transition SHALL be the single conditional statement `UPDATE leave_request SET status = ?, decided_by = ?, decided_at = ?, decision_comment = ? WHERE id = ? AND status = 'pending'`, so a decided (approved/rejected/cancelled) request can never be changed again (FR-013, BR-001, NFR-INTEG-001).

#### Scenario: Update on decided row affects zero rows
- **WHEN** the conditional UPDATE runs against a row whose `status` is `approved` (and likewise `rejected` or `cancelled`)
- **THEN** `changes === 0` and the row is unmodified

#### Scenario: Update on nonexistent id affects zero rows
- **WHEN** the conditional UPDATE runs with an id that does not exist
- **THEN** `changes === 0`

#### Scenario: Update on pending row succeeds
- **WHEN** the conditional UPDATE runs against a row whose `status` is `pending`
- **THEN** `changes === 1` and the row carries the new status, `decided_by`, `decided_at` and `decision_comment`

### Requirement: Parameterized statements only
Every SQL statement SHALL be parameterized/prepared; no user-controlled string SHALL ever be concatenated into SQL.

#### Scenario: Values travel as parameters
- **WHEN** any helper is called with values containing SQL metacharacters (quotes, semicolons)
- **THEN** the values are stored/treated as literal data and no statement error or injection results
