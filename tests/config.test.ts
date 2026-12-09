import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { loadConfig, getConfig, ConfigError } from "../src/config.js";

test("developer defaults when the three variables are unset", () => {
  const config = loadConfig({});
  assert.equal(config.port, 3000);
  assert.equal(config.databaseFile, resolve("data", "leaveflow.db"));
  assert.deepEqual(config.hrEmails, []);
  // The default DATABASE_FILE parent directory is created at start-up.
  assert.ok(existsSync(resolve("data")));
});

test("explicit configuration is honoured", () => {
  const dir = mkdtempSync(join(tmpdir(), "leaveflow-test-"));
  try {
    const dbPath = join(dir, "lf.db");
    const config = loadConfig({
      PORT: "8123",
      DATABASE_FILE: dbPath,
      HR_EMAILS: "hr@company.example",
    });
    assert.equal(config.port, 8123);
    assert.equal(config.databaseFile, dbPath);
    assert.deepEqual(config.hrEmails, ["hr@company.example"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("HR_EMAILS is parsed into a trimmed, exact-match list", () => {
  const dir = mkdtempSync(join(tmpdir(), "leaveflow-test-"));
  try {
    const config = loadConfig({
      DATABASE_FILE: join(dir, "lf.db"),
      HR_EMAILS: "  alice@company.example , bob@company.example ,,  ",
    });
    // Whitespace trimmed per entry; empty entries dropped; values exact (case-sensitive).
    assert.deepEqual(config.hrEmails, ["alice@company.example", "bob@company.example"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("missing parent directory of DATABASE_FILE is created", () => {
  const dir = mkdtempSync(join(tmpdir(), "leaveflow-test-"));
  try {
    const dbPath = join(dir, "nested", "deeper", "lf.db");
    assert.ok(!existsSync(join(dir, "nested")));
    const config = loadConfig({ DATABASE_FILE: dbPath });
    assert.equal(config.databaseFile, dbPath);
    assert.ok(existsSync(join(dir, "nested", "deeper")));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("invalid PORT is rejected", () => {
  const dir = mkdtempSync(join(tmpdir(), "leaveflow-test-"));
  try {
    assert.throws(
      () => loadConfig({ DATABASE_FILE: join(dir, "lf.db"), PORT: "not-a-port" }),
      ConfigError,
    );
    assert.throws(
      () => loadConfig({ DATABASE_FILE: join(dir, "lf.db"), PORT: "70000" }),
      ConfigError,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("getConfig returns one cached validated object", () => {
  const first = getConfig();
  const second = getConfig();
  assert.equal(first, second);
  assert.equal(typeof first.port, "number");
  assert.equal(typeof first.databaseFile, "string");
  assert.ok(Array.isArray(first.hrEmails));
});
