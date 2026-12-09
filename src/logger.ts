import type { AppConfig } from "./config.js";

/**
 * Structured JSON logging to stdout — the project's log format. Every module
 * logs through this helper; nothing else writes to stdout directly.
 *
 * Redaction rules (SEC-006, SEC-007):
 * - `HR_EMAILS` is sensitive configuration: logged as presence/count only, never the raw list.
 * - Employee emails and names are never logged, not even in request logs.
 */

export type LogFields = Record<string, unknown>;

function emit(
  level: "info" | "warn" | "error",
  event: string,
  fields: LogFields,
): string {
  const line = JSON.stringify({ ts: new Date().toISOString(), level, event, ...fields });
  console.log(line);
  return line;
}

export function logEvent(event: string, fields: LogFields = {}): string {
  return emit("info", event, fields);
}

export function logError(event: string, fields: LogFields = {}): string {
  return emit("error", event, fields);
}

/** Warning-level event (e.g. an anomalous gateway header — always PII-free). */
export function logWarn(event: string, fields: LogFields = {}): string {
  return emit("warn", event, fields);
}

/** The effective configuration as safe-to-log fields. Never includes the raw HR list. */
export function redactedConfig(config: AppConfig): LogFields {
  return {
    port: config.port,
    databaseFile: config.databaseFile,
    hrEmailsConfigured: config.hrEmails.length,
  };
}

/**
 * One structured line per request. Carries no user identity — later capability
 * (identity middleware) may add the `isHr` boolean, nothing more.
 */
export function logRequest(fields: LogFields): string {
  return emit("info", "request", fields);
}
