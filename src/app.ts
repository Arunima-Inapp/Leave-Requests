import { Hono } from "hono";
import { logRequest } from "./logger.js";
import { getConfig, type AppConfig } from "./config.js";
import { identityMiddleware, type AppEnv } from "./identity.js";
import { registerApiRoutes } from "./routes.js";
import { registerStaticRoutes } from "./static.js";

/**
 * The Hono application instance. Identity middleware (CAP-3) and the `/api`
 * routes mount here; static serving (CAP-4) mounts after them. `GET /healthz`
 * is the unauthenticated health endpoint — the single documented exception to
 * the authenticated-route policy, because container healthcheck and uptime
 * probes cannot supply user headers.
 */
export function createApp(config: AppConfig = getConfig()): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  // Per-request structured log line. No user identity is logged; when the
  // identity middleware resolved a user, the only identity-derived field is
  // the `isHr` boolean.
  app.use(async (c, next) => {
    const start = Date.now();
    await next();
    const user = c.get("user");
    logRequest({
      method: c.req.method,
      path: new URL(c.req.url).pathname,
      status: c.res.status,
      durationMs: Date.now() - start,
      ...(user ? { isHr: user.isHr } : {}),
    });
  });

  // Identity middleware on every route except `GET /healthz` (CAP-3). Mounted
  // before every other route registration so no later route can bypass it —
  // including the static routes CAP-4 adds after this.
  app.use("*", identityMiddleware(config));

  app.get("/healthz", (c) => c.json({ status: "ok" }));

  // API routes: `GET /api/me` plus the unknown-API 404 catch-all (CAP-3).
  registerApiRoutes(app);

  // Static page routes (CAP-4): `/` and `/hr`, registered after the API
  // routes so the `/api/*` catch-all still wins for API paths, and behind the
  // identity middleware mounted above — the pages share the API's
  // no-anonymous-access posture.
  registerStaticRoutes(app);

  return app;
}
