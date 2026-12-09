import type { MiddlewareHandler } from "hono";
import type { AppConfig } from "./config.js";
import { logWarn } from "./logger.js";
import { apiError } from "./routes.js";

/**
 * Identity middleware (CAP-3, ADR-001).
 *
 * The service performs no authentication of its own: identity is resolved from
 * the gateway-injected `X-User-Email` / `X-User-Name` headers on every request.
 * The headers are trusted only because the gateway is the sole ingress and
 * strips/overwrites any client-supplied `X-User-*` header (ADR-001 threat
 * model; gateway verification is a runbook deployment gate, not code).
 *
 * - `GET /healthz` is the single documented exemption: container healthcheck
 *   and uptime probes cannot supply user headers (NFR-SEC-001).
 * - Absent or empty `X-User-Email` → `401 {"code":"no_user","message":...}`
 *   and no downstream handler runs (SEC-001: no anonymous access).
 * - `isHr` is computed server-side on every request from the start-up-cached
 *   `HR_EMAILS` list — never from a client-supplied role header (FR-009,
 *   RSK-003). Comparison is exact-string and case-sensitive; entries were
 *   trimmed once by `config.ts`. An empty list means nobody is HR.
 * - Employee email and name are never logged (SEC-007): the only
 *   identity-derived log field is the `isHr` boolean, added by `app.ts`'s
 *   request-log middleware once the user context exists.
 */

export interface UserContext {
  email: string;
  name: string | null;
  isHr: boolean;
}

/** Hono environment carrying the resolved user context for downstream handlers. */
export type AppEnv = {
  Variables: { user: UserContext };
};

const HEALTH_PATH = "/healthz";

/**
 * Exact, case-sensitive membership check over the trimmed `HR_EMAILS` entries.
 * An empty list (unset/blank `HR_EMAILS`) matches nothing.
 */
export function isHrEmail(hrEmails: readonly string[], email: string): boolean {
  return hrEmails.includes(email);
}

/**
 * The middleware applied to every route except `GET /healthz`. Registered
 * before all other routes in `createApp` so nothing mounts ahead of it.
 */
export function identityMiddleware(config: AppConfig): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const path = new URL(c.req.url).pathname;

    // The single documented exemption: the unauthenticated health endpoint.
    // Exactly `GET /healthz` — any other method on the path is refused like
    // every other route, so the exemption list stays exactly what the design
    // documents.
    if (path === HEALTH_PATH && c.req.method === "GET") {
      return next();
    }

    // HTTP header values arrive whitespace-trimmed by the transport; trimming
    // again here makes the whitespace case explicit and treats a blank value
    // exactly like an absent one.
    const email = c.req.header("X-User-Email")?.trim() ?? "";
    if (email === "") {
      // No anonymous access: the chain stops here — no downstream handler runs.
      return c.json(
        apiError("no_user", "Authentication required: X-User-Email header is missing or empty."),
        401,
      );
    }

    const nameHeader = c.req.header("X-User-Name");
    let name: string | null = null;
    if (nameHeader === undefined || nameHeader === "") {
      // The gateway is specified to set both headers (ASM-001); a missing name
      // is anomalous and logged — with no personal data in the line (SEC-007).
      logWarn("identity_name_missing", { path });
    } else {
      name = nameHeader;
    }

    c.set("user", { email, name, isHr: isHrEmail(config.hrEmails, email) });
    await next();
  };
}
