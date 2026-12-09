import { test } from "node:test";
import assert from "node:assert/strict";
import { unlink, writeFile } from "node:fs/promises";
import { performance } from "node:perf_hooks";
import Database from "better-sqlite3";
import type { Server } from "node:http";
import { serve } from "@hono/node-server";
import type { AppConfig } from "../src/config.js";
import { createApp } from "../src/app.js";
import { ensureSchema } from "../src/db.js";

/**
 * Static page serving scaffold tests (CAP-4, FR-002; NFR-PERF-001 serving
 * path). The shipped tree keeps `public/` empty (DEP-005): fixture files are
 * created for the mapping tests and removed in `finally`, so nothing leaks
 * into the shipped state.
 */

const INDEX_FILE = "public/index.html";
const HR_FILE = "public/hr.html";
const INDEX_CONTENT = "<!doctype html><html><body>cap4-static-fixture-index</body></html>";
const HR_CONTENT = "<!doctype html><html><body>cap4-static-fixture-hr</body></html>";
const AUTH = { "X-User-Email": "dev@company.example", "X-User-Name": "Dev User" };

function config(): AppConfig {
  return { port: 0, databaseFile: ":memory:", hrEmails: [] };
}

async function withServer(
  app: ReturnType<typeof createApp>,
  run: (base: string) => Promise<void>,
): Promise<void> {
  const server: Server = serve({ fetch: app.fetch, port: 0 });
  const address = server.address();
  if (address === null || typeof address === "string") {
    server.close();
    throw new Error("server did not listen on an ephemeral port");
  }
  try {
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    server.close();
  }
}

test("Shipped state (public/ empty): GET / and GET /hr return the designed 404, not an error or a listing", async () => {
  await withServer(createApp(config()), async (base) => {
    for (const path of ["/", "/hr"]) {
      const res = await fetch(`${base}${path}`, { headers: AUTH });
      assert.equal(res.status, 404, path);
      const body = await res.json();
      assert.equal(body.code, "not_found", path);
      assert.equal(typeof body.message, "string", path);
    }
  });
});

test("With page files present: GET / serves public/index.html with 200 and text/html", async () => {
  await writeFile(INDEX_FILE, INDEX_CONTENT, "utf8");
  await writeFile(HR_FILE, HR_CONTENT, "utf8");
  try {
    await withServer(createApp(config()), async (base) => {
      const res = await fetch(`${base}/`, { headers: AUTH });
      assert.equal(res.status, 200);
      assert.ok(
        (res.headers.get("content-type") ?? "").startsWith("text/html"),
        `content-type was ${res.headers.get("content-type")}`,
      );
      assert.equal(await res.text(), INDEX_CONTENT);

      const hr = await fetch(`${base}/hr`, { headers: AUTH });
      assert.equal(hr.status, 200);
      assert.ok(
        (hr.headers.get("content-type") ?? "").startsWith("text/html"),
        `content-type was ${hr.headers.get("content-type")}`,
      );
      assert.equal(await hr.text(), HR_CONTENT);
    });
  } finally {
    await unlink(INDEX_FILE);
    await unlink(HR_FILE);
  }
});

test("Without identity headers: page routes answer 401 no_user even when the files exist", async () => {
  await writeFile(INDEX_FILE, INDEX_CONTENT, "utf8");
  await writeFile(HR_FILE, HR_CONTENT, "utf8");
  try {
    await withServer(createApp(config()), async (base) => {
      for (const path of ["/", "/hr"]) {
        const res = await fetch(`${base}${path}`);
        assert.equal(res.status, 401, path);
        const body = await res.json();
        assert.equal(body.code, "no_user", path);
      }
    });
  } finally {
    await unlink(INDEX_FILE);
    await unlink(HR_FILE);
  }
});

test("Path traversal is never served: /../package.json and encoded variants stay 404", async () => {
  await withServer(createApp(config()), async (base) => {
    // fetch/URL normalizes `/../package.json` to `/package.json` on the wire;
    // the encoded variants keep the dot segments. None matches a route, and
    // request paths never reach the filesystem (design: path safety by
    // construction) — so no project file can come back.
    for (const raw of [
      "/../package.json",
      "/%2e%2e/package.json",
      "/hr/../package.json",
      "/..%2fpackage.json",
    ]) {
      const res = await fetch(`${base}${raw}`, { headers: AUTH });
      assert.equal(res.status, 404, raw);
      const text = await res.text();
      assert.ok(!text.includes("leaveflow"), `traversal served package.json content for ${raw}`);
      assert.ok(!text.includes('"private"'), `traversal served package.json content for ${raw}`);
    }
  });
});

test("NFR-PERF-001 serving path: p95 < 500 ms for GET / and GET /hr against a 5,000-row seeded database", async () => {
  // The NFR's DB-scale condition: 5,000 leave_request rows present. Rows live
  // in an in-memory database that is discarded with the process; they are
  // tagged `perf-test-` so the convention holds even there.
  const db = new Database(":memory:");
  ensureSchema(db);
  const insert = db.prepare(
    "INSERT INTO leave_request (employee_email, employee_name, type, start_date, end_date, reason, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
  );
  const now = new Date().toISOString();
  db.transaction(() => {
    for (let i = 0; i < 5000; i++) {
      insert.run(`perf-test-${i}@company.example`, "Perf Test Seed", "annual", "2026-01-01", "2026-01-02", null, now);
    }
  })();

  const samples: number[] = [];
  const app = createApp(config());
  // Warm-up round, not measured.
  for (const path of ["/", "/hr"]) {
    await app.fetch(new Request(`http://localhost${path}`, { headers: AUTH }));
  }
  for (let i = 0; i < 250; i++) {
    const path = i % 2 === 0 ? "/" : "/hr";
    const start = performance.now();
    const res = await app.fetch(new Request(`http://localhost${path}`, { headers: AUTH }));
    const ms = performance.now() - start;
    assert.ok(res.status === 200 || res.status === 404);
    samples.push(ms);
  }
  db.close();

  samples.sort((a, b) => a - b);
  const p95 = samples[Math.ceil(samples.length * 0.95) - 1];
  assert.ok(
    p95 < 500,
    `serving path p95 was ${p95.toFixed(2)} ms, budget is 500 ms`,
  );
});
