import Database from "better-sqlite3";
import type { AppConfig } from "./config.js";

/**
 * The SQLite data layer (CAP-2, ADR-002).
 *
 * - Opens the file at `DATABASE_FILE` with `journal_mode = WAL` and
 *   `busy_timeout = 5000` at open (readers do not block the single writer;
 *   a brief lock wait beats an immediate error).
 * - Creates the `leave_request` table idempotently at start-up with the exact
 *   TDD-001 §4 DDL, plus both indexes. No migration tool: `CREATE ... IF NOT
 *   EXISTS` is the entire schema mechanism (RSK-005; ADR-002 records the
 *   trigger to adopt one before any future schema change).
 * - Every statement is parameterized/prepared — no user-controlled string is
 *   ever concatenated into SQL (baseline `parameterized-queries-only`).
 * - The parent directory of `DATABASE_FILE` is created by `config.ts`; this
 *   module deliberately does not duplicate that.
 *
 * Stopped at the data layer: no endpoint calls these helpers yet (F-002/F-003).
 */

export type LeaveType = "annual" | "sick" | "unpaid";
export type LeaveStatus = "pending" | "approved" | "rejected" | "cancelled";

export interface LeaveRequest {
  id: number;
  employeeEmail: string;
  employeeName: string;
  type: LeaveType;
  startDate: string;
  endDate: string;
  reason: string | null;
  status: LeaveStatus;
  /** ISO-8601 UTC. */
  createdAt: string;
  decidedBy: string | null;
  /** ISO-8601 UTC, set when decided. */
  decidedAt: string | null;
  decisionComment: string | null;
}

interface LeaveRequestSqlRow {
  id: number;
  employee_email: string;
  employee_name: string;
  type: string;
  start_date: string;
  end_date: string;
  reason: string | null;
  status: string;
  created_at: string;
  decided_by: string | null;
  decided_at: string | null;
  decision_comment: string | null;
}

function toLeaveRequest(row: LeaveRequestSqlRow): LeaveRequest {
  return {
    id: row.id,
    employeeEmail: row.employee_email,
    employeeName: row.employee_name,
    type: row.type as LeaveType,
    startDate: row.start_date,
    endDate: row.end_date,
    reason: row.reason,
    status: row.status as LeaveStatus,
    createdAt: row.created_at,
    decidedBy: row.decided_by,
    decidedAt: row.decided_at,
    decisionComment: row.decision_comment,
  };
}

const CREATE_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS leave_request (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_email   TEXT NOT NULL,
  employee_name    TEXT NOT NULL,
  type             TEXT NOT NULL CHECK (type IN ('annual','sick','unpaid')),
  start_date       TEXT NOT NULL,
  end_date         TEXT NOT NULL,
  reason           TEXT,
  status           TEXT NOT NULL DEFAULT 'pending'
                   CHECK (status IN ('pending','approved','rejected','cancelled')),
  created_at       TEXT NOT NULL,
  decided_by       TEXT,
  decided_at       TEXT,
  decision_comment TEXT,
  CHECK (end_date >= start_date)
)`;

const CREATE_INDEXES_SQL = [
  "CREATE INDEX IF NOT EXISTS idx_leave_request_employee ON leave_request (employee_email, created_at DESC)",
  "CREATE INDEX IF NOT EXISTS idx_leave_request_status ON leave_request (status, created_at)",
];

/**
 * Opens the SQLite file at the configured path and sets the open pragmas.
 * Throws when the file cannot be opened — the caller logs a structured error
 * and exits non-zero.
 */
export function openDatabase(config: AppConfig): Database.Database {
  const db = new Database(config.databaseFile);
  db.pragma("journal_mode = WAL");
  db.pragma("busy_timeout = 5000");
  return db;
}

/**
 * Creates the `leave_request` table and both indexes if they do not exist.
 * Idempotent: a start against a database that already has the schema (with or
 * without rows) succeeds without error and touches nothing.
 */
export function ensureSchema(db: Database.Database): void {
  db.exec(CREATE_TABLE_SQL);
  for (const sql of CREATE_INDEXES_SQL) {
    db.exec(sql);
  }
}

export interface InsertLeaveRequestInput {
  employeeEmail: string;
  employeeName: string;
  type: LeaveType;
  startDate: string;
  endDate: string;
  reason?: string | null;
}

const INSERT_SQL = `
INSERT INTO leave_request
  (employee_email, employee_name, type, start_date, end_date, reason, created_at)
VALUES
  (?, ?, ?, ?, ?, ?, ?)`;

/** Inserts a new leave request; `status` defaults to 'pending' at the schema level. */
export function insertLeaveRequest(
  db: Database.Database,
  input: InsertLeaveRequestInput,
): LeaveRequest {
  const createdAt = new Date().toISOString();
  const result = db
    .prepare(INSERT_SQL)
    .run(
      input.employeeEmail,
      input.employeeName,
      input.type,
      input.startDate,
      input.endDate,
      input.reason ?? null,
      createdAt,
    );
  const row = db
    .prepare("SELECT * FROM leave_request WHERE id = ?")
    .get(result.lastInsertRowid) as LeaveRequestSqlRow;
  return toLeaveRequest(row);
}

export interface DecisionInput {
  id: number;
  /** The status to move a pending request to (approved / rejected / cancelled). */
  status: Exclude<LeaveStatus, "pending">;
  decidedBy: string;
  /** ISO-8601 UTC decision timestamp, supplied by the caller. */
  decidedAt: string;
  decisionComment?: string | null;
}

const DECISION_SQL = `
UPDATE leave_request
   SET status = ?, decided_by = ?, decided_at = ?, decision_comment = ?
 WHERE id = ? AND status = 'pending'`;

/**
 * The single conditional status transition (FR-013, BR-001, NFR-INTEG-001).
 * Returns the number of changed rows: `0` means the request was not pending
 * (decided already) or does not exist — a preceding SELECT at the endpoint
 * layer distinguishes the two; this helper only returns `changes`.
 */
export function decideLeaveRequest(
  db: Database.Database,
  input: DecisionInput,
): number {
  const result = db
    .prepare(DECISION_SQL)
    .run(
      input.status,
      input.decidedBy,
      input.decidedAt,
      input.decisionComment ?? null,
      input.id,
    );
  return Number(result.changes);
}

export function getLeaveRequestById(
  db: Database.Database,
  id: number,
): LeaveRequest | undefined {
  const row = db
    .prepare("SELECT * FROM leave_request WHERE id = ?")
    .get(id) as LeaveRequestSqlRow | undefined;
  return row === undefined ? undefined : toLeaveRequest(row);
}

/**
 * Read helper for later endpoint capabilities (F-002/F-003). Endpoint layers
 * own any bounding/pagination of results before these feed a response.
 */
export function listLeaveRequestsByEmployee(
  db: Database.Database,
  employeeEmail: string,
): LeaveRequest[] {
  const rows = db
    .prepare(
      "SELECT * FROM leave_request WHERE employee_email = ? ORDER BY created_at DESC",
    )
    .all(employeeEmail) as LeaveRequestSqlRow[];
  return rows.map(toLeaveRequest);
}

/**
 * Read helper for later endpoint capabilities (F-002/F-003). Endpoint layers
 * own any bounding/pagination of results before these feed a response.
 */
export function listLeaveRequestsByStatus(
  db: Database.Database,
  status: LeaveStatus,
): LeaveRequest[] {
  const rows = db
    .prepare("SELECT * FROM leave_request WHERE status = ? ORDER BY created_at DESC")
    .all(status) as LeaveRequestSqlRow[];
  return rows.map(toLeaveRequest);
}
