import { test } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import { serve } from "@hono/node-server";
import type { AppConfig } from "../src/config.js";
import { createApp } from "../src/app.js";

function config(hrEmails: string[]): AppConfig {
  return { port: 0, databaseFile: ":memory:", hrEmails };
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

/** Captures the logger's structured stdout lines for redaction assertions. */
function captureLogs(): { lines: string[]; restore: () => void } {
  const lines: string[] = [];
  const original = console.log;
  console.log = (...args: unknown[]) => {
    lines.push(args.map(String).join(" "));
  };
  return {
    lines,
    restore() {
      console.log = original;
    },
  };
}

test("GET /healthz stays 200 {status:ok} without any identity header after the middleware is installed", async () => {
  await withServer(createApp(config([])), async (base) => {
    const res = await fetch(`${base}/healthz`);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { status: "ok" });
  });
});

test("POST /healthz without the header is refused — the exemption is exactly GET /healthz", async () => {
  await withServer(createApp(config([])), async (base) => {
    const res = await fetch(`${base}/healthz`, { method: "POST" });
    assert.equal(res.status, 401);
    const body = await res.json();
    assert.equal(body.code, "no_user");
  });
});

test("Every non-health route refuses requests without X-User-Email with 401 {code:no_user} and the error envelope", async () => {
  await withServer(createApp(config([])), async (base) => {
    for (const path of ["/api/me", "/api/some-other-endpoint", "/api/leave-requests"]) {
      const res = await fetch(`${base}${path}`);
      assert.equal(res.status, 401, path);
      const body = await res.json();
      assert.deepEqual(Object.keys(body).sort(), ["code", "message"], path);
      assert.equal(body.code, "no_user", path);
      assert.equal(typeof body.message, "string", path);
      assert.notEqual(body.message, "", path);
    }
  });
});

test("Empty X-User-Email is refused identically to the absent case", async () => {
  await withServer(createApp(config([])), async (base) => {
    const absent = await fetch(`${base}/api/me`);
    const empty = await fetch(`${base}/api/me`, { headers: { "X-User-Email": "" } });
    assert.equal(absent.status, 401);
    assert.equal(empty.status, 401);
    assert.deepEqual(await empty.json(), await absent.json());
  });
});

test("Whitespace-only X-User-Email is refused like the absent case", async () => {
  await withServer(createApp(config([])), async (base) => {
    const res = await fetch(`${base}/api/me`, { headers: { "X-User-Email": "   " } });
    assert.equal(res.status, 401);
    assert.equal((await res.json()).code, "no_user");
  });
});

test("Both headers present: GET /api/me returns exactly {email, name, isHr}", async () => {
  await withServer(createApp(config([])), async (base) => {
    const res = await fetch(`${base}/api/me`, {
      headers: { "X-User-Email": "employee@company.example", "X-User-Name": "Employee Name" },
    });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), {
      email: "employee@company.example",
      name: "Employee Name",
      isHr: false,
    });
  });
});

test("Missing X-User-Name: name resolves to null and a PII-free warning is logged", async () => {
  const logs = captureLogs();
  try {
    await withServer(createApp(config([])), async (base) => {
      const res = await fetch(`${base}/api/me`, {
        headers: { "X-User-Email": "employee@company.example" },
      });
      assert.equal(res.status, 200);
      assert.deepEqual(await res.json(), {
        email: "employee@company.example",
        name: null,
        isHr: false,
      });
    });
    const warnings = logs.lines.filter((l) => l.includes("identity_name_missing"));
    assert.equal(warnings.length, 1);
    assert.ok(!logs.lines.some((l) => l.includes("employee@company.example")));
  } finally {
    logs.restore();
  }
});

test("HR membership matrix: listed and whitespace-trimmed values flag; case-different and near-matches do not", async () => {
  await withServer(
    createApp(config(["alice@company.example", "bob@company.example"])),
    async (base) => {
      const me = async (email: string): Promise<boolean> => {
        const res = await fetch(`${base}/api/me`, { headers: { "X-User-Email": email } });
        assert.equal(res.status, 200, email);
        return ((await res.json()) as { isHr: boolean }).isHr;
      };
      assert.equal(await me("alice@company.example"), true, "listed address");
      assert.equal(await me("bob@company.example"), true, "second listed address");
      assert.equal(await me("  alice@company.example  "), true, "surrounding whitespace");
      assert.equal(await me("Bob@company.example"), false, "case-different");
      assert.equal(await me("alice@company.exampleX"), false, "near-match");
      assert.equal(await me("carol@company.example"), false, "unlisted address");
    },
  );
});

test("Empty HR_EMAILS list means nobody is HR", async () => {
  await withServer(createApp(config([])), async (base) => {
    const res = await fetch(`${base}/api/me`, {
      headers: { "X-User-Email": "hr@company.example", "X-User-Name": "HR Person" },
    });
    assert.equal(res.status, 200);
    assert.equal((await res.json()).isHr, false);
  });
});

test("Unknown /api paths return 404 {code:not_found} in the error envelope for authenticated requests", async () => {
  await withServer(createApp(config([])), async (base) => {
    for (const [method, path] of [
      ["GET", "/api/leave-requests"],
      ["POST", "/api/leave-requests"],
      ["GET", "/api/nonsense"],
      ["POST", "/api/me"],
    ] as const) {
      const res = await fetch(`${base}${path}`, {
        method,
        headers: { "X-User-Email": "employee@company.example" },
      });
      assert.equal(res.status, 404, `${method} ${path}`);
      const body = await res.json();
      assert.deepEqual(Object.keys(body).sort(), ["code", "message"], `${method} ${path}`);
      assert.equal(body.code, "not_found", `${method} ${path}`);
    }
  });
});

test("No employee email or name ever appears in captured logs (SEC-007)", async () => {
  const logs = captureLogs();
  try {
    await withServer(
      createApp(config(["hr@company.example"])),
      async (base) => {
        await fetch(`${base}/api/me`, {
          headers: { "X-User-Email": "employee@company.example", "X-User-Name": "Employee Name" },
        });
        await fetch(`${base}/api/other`, {
          headers: { "X-User-Email": "secret-hr@company.example", "X-User-Name": "HR Name" },
        });
        await fetch(`${base}/api/me`);
        await fetch(`${base}/healthz`);
      },
    );
    assert.ok(logs.lines.length > 0);
    for (const secret of [
      "employee@company.example",
      "Employee Name",
      "secret-hr@company.example",
      "HR Name",
    ]) {
      assert.ok(
        !logs.lines.some((l) => l.includes(secret)),
        `log line leaked "${secret}": ${logs.lines.join("\n")}`,
      );
    }
  } finally {
    logs.restore();
  }
});

test("Request log lines carry only method/path/status/durationMs plus the isHr boolean", async () => {
  const logs = captureLogs();
  try {
    await withServer(createApp(config([])), async (base) => {
      await fetch(`${base}/api/me`, {
        headers: { "X-User-Email": "employee@company.example", "X-User-Name": "Employee Name" },
      });
      await fetch(`${base}/healthz`);
    });
    const requestLines = logs.lines
      .map((l) => JSON.parse(l) as Record<string, unknown>)
      .filter((j) => j.event === "request");
    assert.ok(requestLines.length >= 2);
    for (const line of requestLines) {
      const allowed = ["ts", "level", "event", "method", "path", "status", "durationMs", "isHr"];
      for (const key of Object.keys(line)) {
        assert.ok(allowed.includes(key), `unexpected request-log field "${key}": ${JSON.stringify(line)}`);
      }
      if (line.path !== "/healthz") {
        assert.equal(line.isHr, false, JSON.stringify(line));
      } else {
        assert.ok(!("isHr" in line), "healthz log must not carry an identity-derived field");
      }
    }
  } finally {
    logs.restore();
  }
});
