import { test } from "node:test";
import assert from "node:assert/strict";
import type { AppConfig } from "../src/config.js";
import { redactedConfig, logRequest } from "../src/logger.js";

function fakeConfig(hrEmails: string[]): AppConfig {
  return { port: 3000, databaseFile: "data/leaveflow.db", hrEmails };
}

test("start-up config line redacts HR_EMAILS to a count, never the raw list", () => {
  const line = JSON.stringify(redactedConfig(fakeConfig(["hr@company.example"])));
  assert.ok(!line.includes("hr@company.example"), "raw HR email leaked into log line");
  assert.ok(line.includes('"hrEmailsConfigured":1'), "redacted count not present");
});

test("empty HR list redacts to zero without listing anything", () => {
  const line = JSON.stringify(redactedConfig(fakeConfig([])));
  assert.ok(line.includes('"hrEmailsConfigured":0'));
  assert.ok(!line.includes("@"));
});

test("request log line carries no user identity", () => {
  const line = logRequest({ method: "GET", path: "/healthz", status: 200, durationMs: 3 });
  // No email-shaped value and no name field ever appears in a request log.
  assert.ok(!line.includes("@"), "request log contains an email-like value");
  assert.ok(!/"(user|email|name)"/.test(line), "request log carries an identity field");
});
