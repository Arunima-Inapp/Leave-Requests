import { mkdirSync } from "node:fs";
import { dirname, isAbsolute, resolve } from "node:path";

/**
 * The service's configuration contract (FR-010). Read once at start-up from the
 * environment only — no config files. Every other module imports from here and
 * never reads `process.env` again.
 */

export interface AppConfig {
  /** HTTP listen port. Dev default: 3000. */
  port: number;
  /** Path of the SQLite file. Dev default: `data/leaveflow.db` (relative to the working directory). */
  databaseFile: string;
  /** HR officer emails, trimmed, exact string matching, case-sensitive. Empty list = nobody is HR. */
  hrEmails: string[];
}

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

function parsePort(raw: string | undefined): number {
  if (raw === undefined || raw === "") return 3000;
  const port = Number(raw);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new ConfigError(`PORT is not a valid port number: "${raw}"`);
  }
  return port;
}

function parseHrEmails(raw: string | undefined): string[] {
  if (raw === undefined || raw === "") return [];
  return raw
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

/**
 * Loads and validates configuration from the given environment-like record.
 * Throws `ConfigError` when a value is unusable; callers exit non-zero.
 */
export function loadConfig(env: Record<string, string | undefined>): AppConfig {
  const port = parsePort(env.PORT);

  let databaseFile: string;
  if (env.DATABASE_FILE === undefined || env.DATABASE_FILE === "") {
    databaseFile = resolve("data", "leaveflow.db");
  } else {
    databaseFile = isAbsolute(env.DATABASE_FILE)
      ? env.DATABASE_FILE
      : resolve(env.DATABASE_FILE);
  }

  const hrEmails = parseHrEmails(env.HR_EMAILS);

  // The parent directory of the SQLite file is created at start-up instead of failing (FR-010).
  try {
    mkdirSync(dirname(databaseFile), { recursive: true });
  } catch (err) {
    throw new ConfigError(
      `Cannot create parent directory for DATABASE_FILE (${databaseFile}): ${
        err instanceof Error ? err.message : String(err)
      }`,
    );
  }

  return { port, databaseFile, hrEmails };
}

let cached: AppConfig | null = null;

/**
 * The one validated configuration object. Cached so every module sees the same
 * values and nothing re-reads `process.env`.
 */
export function getConfig(): AppConfig {
  if (cached === null) {
    cached = loadConfig(process.env);
  }
  return cached;
}
