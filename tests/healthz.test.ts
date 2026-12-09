import { test } from "node:test";
import assert from "node:assert/strict";
import { serve } from "@hono/node-server";
import { createApp } from "../src/app.js";

async function withServer(run: (base: string) => Promise<void>): Promise<void> {
  const server = serve({ fetch: createApp().fetch, port: 0 });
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

test("GET /healthz answers 200 {status:ok} without any identity header", async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/healthz`);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { status: "ok" });
  });
});
