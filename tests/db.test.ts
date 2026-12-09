import { test } from "node:test";
import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AppConfig } from "../src/config.js";
import {
  decideLeaveRequest,
  ensureSchema,
  getLeaveRequestById,
  insertLeaveRequest,
  listLeaveRequestsByEmployee,
  listLeaveRequestsByStatus,
  openDatabase,
} from "../src/db.js";

/**
 * CAP-2 tests (in-memory SQLite per the testing strategy).
 *
 * The two file-database tests (WAL pragmas, restart idempotence, unusable
 * path) use their own throwaway directory under the OS temp dir and remove it
 * in a finally block — the suite is self-contained and never touches the
 * shared `data/` datastore a human-facing view reads from.
 */

function memoryDb(): Database.Database {
  const db = new Database(":memory:");
  ensureSchema(db);
  return db;
}

function baseInput() {
  return {
    employeeEmail: "emp@company.example",
    employeeName: "Emp",
    type: "annual" as const,
    startDate: "2026-12-14",
    endDate: "2026-12-18",
    reason: "Family visit",
  };
}

function fileConfig(file: string): AppConfig {
  return { port: 3000, databaseFile: file, hrEmails: [] };
}

// --- Schema shape (task 2.1) ---

test("ensureSchema creates leave_request with the exact TDD-001 §4 columns", () => {
  const db = memoryDb();
  try {
    const cols = db.pragma("table_info(leave_request)") as { name: string }[];
    assert.deepEqual(cols.map((c) => c.name), [
      "id",
      "employee_email",
      "employee_name",
      "type",
      "start_date",
      "end_date",
      "reason",
      "status",
      "created_at",
      "decided_by",
      "decided_at",
      "decision_comment",
    ]);
  } finally {
    db.close();
  }
});

test("ensureSchema creates the exact check constraints and default status", () => {
  const db = memoryDb();
  try {
    const table = db
      .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'leave_request'")
      .get() as { sql: string };
    for (const fragment of [
      "CHECK (end_date >= start_date)",
      "CHECK (type IN ('annual','sick','unpaid'))",
      "CHECK (status IN ('pending','approved','rejected','cancelled'))",
      "DEFAULT 'pending'",
    ]) {
      assert.ok(table.sql.includes(fragment), `missing DDL fragment: ${fragment}`);
    }
  } finally {
    db.close();
  }
});

test("ensureSchema creates both indexes with the exact defined columns", () => {
  const db = memoryDb();
  try {
    const indexes = db
      .prepare(
        "SELECT name, sql FROM sqlite_master WHERE type = 'index' AND tbl_name = 'leave_request' AND name NOT LIKE 'sqlite_%'",
      )
      .all() as { name: string; sql: string | null }[];
    const byName = Object.fromEntries(indexes.map((i) => [i.name, i.sql]));
    assert.deepEqual(Object.keys(byName).sort(), [
      "idx_leave_request_employee",
      "idx_leave_request_status",
    ]);
    assert.ok(byName["idx_leave_request_employee"]?.includes("(employee_email, created_at DESC)"));
    assert.ok(byName["idx_leave_request_status"]?.includes("(status, created_at)"));
  } finally {
    db.close();
  }
});

test("ensureSchema is idempotent: second run against a populated database touches nothing", () => {
  const dir = mkdtempSync(join(tmpdir(), "lf-cap2-"));
  try {
    const file = join(dir, "restart.db");
    const db1 = openDatabase(fileConfig(file));
    ensureSchema(db1);
    const inserted = insertLeaveRequest(db1, baseInput());
    const before = db1.prepare("SELECT name, sql FROM sqlite_master ORDER BY name").all();
    db1.close();

    const db2 = openDatabase(fileConfig(file));
    ensureSchema(db2);
    const after = db2.prepare("SELECT name, sql FROM sqlite_master ORDER BY name").all();
    assert.deepEqual(after, before);
    const row = getLeaveRequestById(db2, inserted.id);
    assert.ok(row, "row must survive a restart");
    assert.equal(row.employeeEmail, "emp@company.example");
    assert.equal(row.status, "pending");
    db2.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// --- Check constraints (task 2.2) ---

test("insert with end_date earlier than start_date is rejected", () => {
  const db = memoryDb();
  try {
    assert.throws(
      () =>
        insertLeaveRequest(db, {
          ...baseInput(),
          startDate: "2026-12-18",
          endDate: "2026-12-14",
        }),
      /CHECK constraint failed/,
    );
  } finally {
    db.close();
  }
});

test("insert with end_date equal to start_date is accepted", () => {
  const db = memoryDb();
  try {
    const row = insertLeaveRequest(db, {
      ...baseInput(),
      startDate: "2026-12-14",
      endDate: "2026-12-14",
    });
    assert.equal(row.status, "pending");
  } finally {
    db.close();
  }
});

test("insert with invalid type is rejected", () => {
  const db = memoryDb();
  try {
    assert.throws(
      () => insertLeaveRequest(db, { ...baseInput(), type: "study" as "annual" }),
      /CHECK constraint failed/,
    );
  } finally {
    db.close();
  }
});

test("insert with invalid status is rejected", () => {
  const db = memoryDb();
  try {
    assert.throws(
      () =>
        db
          .prepare(
            "INSERT INTO leave_request (employee_email, employee_name, type, start_date, end_date, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
          )
          .run("emp@company.example", "Emp", "annual", "2026-12-14", "2026-12-18", "denied", new Date().toISOString()),
      /CHECK constraint failed/,
    );
  } finally {
    db.close();
  }
});

test("insert omitting status defaults to pending", () => {
  const db = memoryDb();
  try {
    const row = insertLeaveRequest(db, baseInput());
    assert.equal(row.status, "pending");
  } finally {
    db.close();
  }
});

// --- Conditional UPDATE (task 2.3, NFR-INTEG-001, FR-013, BR-001) ---

test("conditional UPDATE on a pending row succeeds with changes === 1", () => {
  const db = memoryDb();
  try {
    const inserted = insertLeaveRequest(db, baseInput());
    const decidedAt = new Date().toISOString();
    const changes = decideLeaveRequest(db, {
      id: inserted.id,
      status: "approved",
      decidedBy: "hr@company.example",
      decidedAt,
      decisionComment: "Approved",
    });
    assert.equal(changes, 1);
    const row = getLeaveRequestById(db, inserted.id);
    assert.ok(row);
    assert.equal(row.status, "approved");
    assert.equal(row.decidedBy, "hr@company.example");
    assert.equal(row.decidedAt, decidedAt);
    assert.equal(row.decisionComment, "Approved");
  } finally {
    db.close();
  }
});

test("conditional UPDATE on a decided row (approved) affects zero rows and modifies nothing", () => {
  const db = memoryDb();
  try {
    const inserted = insertLeaveRequest(db, baseInput());
    decideLeaveRequest(db, {
      id: inserted.id,
      status: "approved",
      decidedBy: "hr@company.example",
      decidedAt: new Date().toISOString(),
      decisionComment: null,
    });
    const before = getLeaveRequestById(db, inserted.id);

    const changes = decideLeaveRequest(db, {
      id: inserted.id,
      status: "rejected",
      decidedBy: "hr2@company.example",
      decidedAt: new Date().toISOString(),
      decisionComment: "Second decision",
    });
    assert.equal(changes, 0);
    assert.deepEqual(getLeaveRequestById(db, inserted.id), before);
  } finally {
    db.close();
  }
});

test("conditional UPDATE on rejected and cancelled rows affects zero rows", () => {
  const db = memoryDb();
  try {
    for (const decided of ["rejected", "cancelled"] as const) {
      const inserted = insertLeaveRequest(db, baseInput());
      decideLeaveRequest(db, {
        id: inserted.id,
        status: decided,
        decidedBy: "hr@company.example",
        decidedAt: new Date().toISOString(),
        decisionComment: null,
      });
      const before = getLeaveRequestById(db, inserted.id);
      const changes = decideLeaveRequest(db, {
        id: inserted.id,
        status: "approved",
        decidedBy: "hr2@company.example",
        decidedAt: new Date().toISOString(),
        decisionComment: null,
      });
      assert.equal(changes, 0, `status ${decided} must be immutable`);
      assert.deepEqual(getLeaveRequestById(db, inserted.id), before);
    }
  } finally {
    db.close();
  }
});

test("conditional UPDATE on a nonexistent id affects zero rows", () => {
  const db = memoryDb();
  try {
    const changes = decideLeaveRequest(db, {
      id: 4242,
      status: "approved",
      decidedBy: "hr@company.example",
      decidedAt: new Date().toISOString(),
      decisionComment: null,
    });
    assert.equal(changes, 0);
  } finally {
    db.close();
  }
});

// --- Parameterization (task 2.4) ---

test("values with SQL metacharacters are stored and returned as literal data", () => {
  const db = memoryDb();
  try {
    const evilName = "O'Brien; DROP TABLE leave_request;--";
    const evilReason = "quote ' semicolon ; comment -- \"double\"";
    const inserted = insertLeaveRequest(db, {
      ...baseInput(),
      employeeName: evilName,
      reason: evilReason,
    });
    const row = getLeaveRequestById(db, inserted.id);
    assert.ok(row);
    assert.equal(row.employeeName, evilName);
    assert.equal(row.reason, evilReason);
    // The table still exists and the injected statement never ran.
    const count = (db.prepare("SELECT COUNT(*) AS n FROM leave_request").get() as { n: number }).n;
    assert.equal(count, 1);
  } finally {
    db.close();
  }
});

test("read helpers return rows matching the given filter, ordered by created_at descending", () => {
  const db = memoryDb();
  try {
    insertLeaveRequest(db, baseInput());
    insertLeaveRequest(db, { ...baseInput(), employeeEmail: "other@company.example" });
    insertLeaveRequest(db, { ...baseInput(), reason: null });

    const forEmployee = listLeaveRequestsByEmployee(db, "emp@company.example");
    assert.equal(forEmployee.length, 2);
    assert.ok(forEmployee.every((r) => r.employeeEmail === "emp@company.example"));

    const pending = listLeaveRequestsByStatus(db, "pending");
    assert.equal(pending.length, 3);
    assert.ok(pending[0].createdAt >= pending[1].createdAt);
    assert.ok(pending[1].createdAt >= pending[2].createdAt);
  } finally {
    db.close();
  }
});

test("insertLeaveRequest stamps created_at as ISO-8601 UTC", () => {
  const db = memoryDb();
  try {
    const row = insertLeaveRequest(db, baseInput());
    assert.match(row.createdAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  } finally {
    db.close();
  }
});

// --- Open pragmas and failure paths (tasks 1.1, 3.1) ---

test("openDatabase sets journal_mode WAL and busy_timeout 5000 on a file database", () => {
  const dir = mkdtempSync(join(tmpdir(), "lf-cap2-"));
  try {
    const db = openDatabase(fileConfig(join(dir, "pragmas.db")));
    try {
      assert.equal(db.pragma("journal_mode", { simple: true }), "wal");
      assert.equal(db.pragma("busy_timeout", { simple: true }), 5000);
    } finally {
      db.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("openDatabase throws on an unusable DATABASE_FILE (parent path is a regular file)", () => {
  const dir = mkdtempSync(join(tmpdir(), "lf-cap2-"));
  try {
    const blocker = join(dir, "blocker");
    writeFileSync(blocker, "not a directory");
    assert.throws(() => openDatabase(fileConfig(join(blocker, "nested.db"))));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
