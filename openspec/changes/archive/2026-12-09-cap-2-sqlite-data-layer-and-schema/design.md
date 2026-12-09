# Design

## Context

CAP-1's scaffold is in place: `src/config.ts` exports a validated config (including `DATABASE_FILE`, whose **parent directory it already creates if missing** — the data layer must not duplicate that), `src/logger.ts` provides structured JSON logging with redaction, `src/index.ts` runs the start-up sequence with a structured non-zero-exit failure path, and `better-sqlite3@13.2.0` is already a dependency. The design follows TDD-001 §2/§4 and ADR-002 (Accepted); see proposal.md for motivation and specs for the behaviour contract.

## Goals / Non-Goals

**Goals:**

- Open the SQLite file at `DATABASE_FILE` with `journal_mode = WAL` and `busy_timeout = 5000`.
- Idempotent start-up schema: `CREATE TABLE IF NOT EXISTS leave_request (...)` with the exact TDD-001 §4 DDL, then both `CREATE INDEX IF NOT EXISTS` statements.
- Parameterized helpers: insert, conditional decision UPDATE returning `changes`, read helpers.
- Start-up failure paths: DB open or schema-creation failure logs a structured JSON error and exits non-zero.

**Non-Goals:**

- No HTTP endpoint calls the helpers (F-002/F-003).
- No overlap detection, reason-length validation or cancellation semantics (F-002 endpoint logic; BR-005 is deliberately NOT a schema constraint).
- No migration tool (deliberately absent — ADR-002 records the trigger to adopt one before any future schema change).
- No backup tooling (runbook procedure; the service owns the file exclusively).

## Decisions

- **better-sqlite3, synchronous API** — mandated by TDD-001 §2/ADR-002; no async driver, no pooling. Alternative (Postgres/async drivers) rejected in ADR-002.
- **Schema lives in `src/db.ts` and runs in `index.ts`'s start-up sequence, immediately after config load and before the server listens.** A first start on an empty file produces the full schema (RS-004); every later start is a no-op.
- **Parent directory creation stays in `config.ts`** (exactly one place does it — CAP-1's config module); `db.ts` consumes the validated config object.
- **The conditional UPDATE is the only status-transition statement**: `UPDATE leave_request SET status = ?, decided_by = ?, decided_at = ?, decision_comment = ? WHERE id = ? AND status = 'pending'`. The helper returns `changes`; whether `0` means not-pending or not-found is distinguished by a preceding SELECT at the endpoint layer (noted so the pattern is unambiguous for F-002/F-003, which reuse it verbatim).
- **Helpers export typed, prepared statements** (better-sqlite3 `prepare(...)`); every value travels as a `?` parameter — baseline policy `parameterized-queries-only`.
- **In-memory SQLite (`:memory:`) for the test suite** per the testing strategy; file-database behaviour (restart idempotence, `.schema` verification) is covered by one file-based test using a temp path and a manual verification step.

## Implementation notes

Manual file-DB verification (2026-12-09, temp `DATABASE_FILE`, self-contained and removed afterwards):

- Run 1 (fresh file): `GET /healthz` → `200 {"status":"ok"}`; start-up line emitted as structured JSON with redacted config.
- Seeded one row directly, restarted (run 2): `GET /healthz` → `200`; no schema errors; the row survived (`rows after restart: 1`) and the schema was unchanged.
- `.schema`-equivalent dump matches the TDD-001 §4 DDL exactly (twelve columns, both column CHECKs, table CHECK `end_date >= start_date`, `status DEFAULT 'pending'`) and both indexes exist: `idx_leave_request_employee ON (employee_email, created_at DESC)`, `idx_leave_request_status ON (status, created_at)`.

## Risks / Trade-offs

- [Single-writer ceiling: synchronous writes block the event loop] → Accepted at ≤ 5,000 requests (RSK-002); monitored via NFR-PERF-001.
- [WAL creates `-wal`/`-shm` sidecar files] → Nothing copies the file while live; runbook territory (CAP-5 references it).
- [No migration tool: a future column change is out-of-band] → Deliberate deferral (RSK-005) with ADR-002's trigger; F-002/F-003 must not alter the table's shape.
- [better-sqlite3 is a native module] → Already installed and loading under Node 22 (CAP-1); if a rebuild were ever needed it is project-local only.
