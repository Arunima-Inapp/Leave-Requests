import type { Hono } from "hono";
import type { AppEnv } from "./identity.js";

/**
 * API routes (CAP-3). `GET /api/me` is the minimal observable surface of
 * identity resolution; every other `/api` path returns a structured
 * `404 not_found` until F-002/F-003 add the leave-request endpoints.
 *
 * `apiError` is the shared error envelope `{"code","message"}` (TDD-001 §5)
 * that later API capabilities reuse for every API error response.
 */

export function apiError(code: string, message: string): { code: string; message: string } {
  return { code, message };
}

export function registerApiRoutes(app: Hono<AppEnv>): void {
  app.get("/api/me", (c) => {
    const user = c.get("user");
    return c.json({ email: user.email, name: user.name, isHr: user.isHr });
  });

  // Catch-all for every other /api path and method. Registered after /api/me,
  // which answers first for `GET /api/me`; everything else lands here.
  app.all("/api/*", (c) =>
    c.json(apiError("not_found", "No such API endpoint."), 404),
  );
}
