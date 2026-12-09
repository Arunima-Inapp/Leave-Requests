import { Hono } from "hono";
import { logRequest } from "./logger.js";

/**
 * The Hono application instance. Identity middleware (CAP-3) and routes/static
 * serving (CAP-3/4) mount onto this. `GET /healthz` is the unauthenticated
 * health endpoint — the single documented exception to the authenticated-route
 * policy, because container healthcheck and uptime probes cannot supply user
 * headers.
 */
export function createApp(): Hono {
  const app = new Hono();

  // Per-request structured log line. No user identity is logged; the identity
  // capability adds its `isHr` boolean field here later.
  app.use(async (c, next) => {
    const start = Date.now();
    await next();
    logRequest({
      method: c.req.method,
      path: new URL(c.req.url).pathname,
      status: c.res.status,
      durationMs: Date.now() - start,
    });
  });

  app.get("/healthz", (c) => c.json({ status: "ok" }));

  return app;
}
