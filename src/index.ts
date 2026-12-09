import { serve } from "@hono/node-server";
import type { AppConfig } from "./config.js";
import { createApp } from "./app.js";
import { logEvent, logError, redactedConfig } from "./logger.js";
import { ensureSchema, openDatabase } from "./db.js";

/**
 * Entry point of the single LeaveFlow process (FR-001, FR-012).
 *
 * Start-up sequence (technical design): config → (DB open lands with CAP-2) →
 * schema (CAP-2) → middleware (CAP-3) → routes/static (CAP-3/4) → serve.
 */

async function main(): Promise<void> {
  let config: AppConfig;
  try {
    // Dynamic import so an invalid configuration is caught below and becomes
    // one structured JSON error line plus a non-zero exit.
    config = (await import("./config.js")).getConfig();
  } catch (err) {
    // Unusable configuration: one structured JSON error, then non-zero exit.
    logError("startup_failed", {
      reason: "config",
      error: err instanceof Error ? err.message : String(err),
    });
    process.exit(1);
  }

  // CAP-2: open the SQLite database (pragmas) and create the schema here.
  // A failure to open the file or create the schema is a hard start-up
  // failure: one structured JSON error, then a non-zero exit.
  let db: import("better-sqlite3").Database;
  try {
    db = openDatabase(config);
    ensureSchema(db);
  } catch (err) {
    logError("startup_failed", {
      reason: "database",
      error: err instanceof Error ? err.message : String(err),
    });
    process.exit(1);
  }

  // CAP-3 slot: register the identity middleware on every route except /healthz.
  // CAP-4 slot: mount the static page routes / and /hr.

  const app = createApp();

  const server = serve({ fetch: app.fetch, port: config.port }, () => {
    logEvent("service_started", redactedConfig(config));
  });

  const shutdown = (signal: string) => {
    logEvent("service_stopping", { signal });
    server.close(() => process.exit(0));
    // Hard stop if connections refuse to drain.
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

main().catch((err) => {
  logError("startup_failed", {
    reason: "unexpected",
    error: err instanceof Error ? err.message : String(err),
  });
  process.exit(1);
});
