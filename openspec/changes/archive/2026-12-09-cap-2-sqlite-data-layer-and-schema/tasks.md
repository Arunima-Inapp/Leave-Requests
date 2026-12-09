# Tasks

## 1. Data layer

- [x] 1.1 Implement `src/db.ts`: open better-sqlite3 at the configured `DATABASE_FILE` and set pragmas `journal_mode = WAL` and `busy_timeout = 5000` at open (verify: unit test asserts both pragma settings on an opened handle)
- [x] 1.2 Add the start-up schema step in `src/db.ts`: `CREATE TABLE IF NOT EXISTS leave_request (...)` with the exact TDD-001 §4 DDL (twelve columns, both column CHECKs, table CHECK `end_date >= start_date`, `status DEFAULT 'pending'`, ISO-8601 UTC timestamp columns) then both `CREATE INDEX IF NOT EXISTS` statements; expose it as an idempotent `ensureSchema` and call it in `src/index.ts`'s start-up sequence before the server listens (verify: `sqlite_master` inspection tests for columns, constraints and both indexes)
- [x] 1.3 Implement parameterized helpers in `src/db.ts`: typed insert, the conditional decision UPDATE (`WHERE id = ? AND status = 'pending'`, returns `changes`), and read helpers for later features (verify: conditional UPDATE tests below pass through the helper)

## 2. Tests (in-memory SQLite, `tests/db.test.ts`)

- [x] 2.1 Write schema-shape tests: `sqlite_master` shows all twelve columns, the `CHECK (end_date >= start_date)` table constraint, both column CHECKs, and both indexes with the exact defined names and columns; second `ensureSchema` run against the same populated DB is a clean no-op with rows intact (verify: `npm test` green)
- [x] 2.2 Write constraint tests: `end_date < start_date` rejected; equal dates accepted; invalid `type` and invalid `status` rejected with constraint violations; omitted `status` defaults to `pending` (verify: `npm test` green)
- [x] 2.3 Write conditional-UPDATE tests: pending row → `changes === 1` with new status/decided_by/decided_at/decision_comment persisted; approved, rejected and cancelled rows → `changes === 0` and row unmodified; nonexistent id → `changes === 0` (verify: `npm test` green, NFR-INTEG-001 pinned)
- [x] 2.4 Write parameterization test: insert and read values containing SQL metacharacters (quotes, semicolons) are stored and returned as literal data with no statement error (verify: `npm test` green)

## 3. Start-up wiring and failure paths

- [x] 3.1 Wire `src/index.ts`: open the DB and run `ensureSchema` in the start-up sequence; on DB open or schema-creation failure log a structured JSON error (no employee PII) and exit non-zero via CAP-1's failure path (verify: unit test boots against an unwritable/invalid `DATABASE_FILE` and asserts the failure path; healthz suite still green)
- [x] 3.2 Manual file-DB verification: boot against a fresh file DB, dump `.schema leave_request` (or equivalent `sqlite_master` query) and confirm it matches the TDD-001 §4 DDL with both indexes; boot a second time and confirm a clean no-op with rows intact (verify: recorded output in the change's implementation notes)

## Workflow follow-up

- Run the full test suite and archive the change after all tasks are complete.
