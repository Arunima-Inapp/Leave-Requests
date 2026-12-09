import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Hono } from "hono";
import type { AppEnv } from "./identity.js";
import { apiError } from "./routes.js";
import { logError } from "./logger.js";

/**
 * Static page serving scaffold (CAP-4, FR-002, ADR-001).
 *
 * Two exact page routes map to two exact files under `public/`, served as-is
 * with no bundling, transpiling or asset pipeline (architecture driver: no
 * page build step). The same single process serves the pages — no reverse
 * proxy, no second container.
 *
 * Design decisions (change design.md):
 * - Direct file reads over a fixed map instead of Hono's `serveStatic`: the
 *   two routes must stay behind the identity middleware by registration
 *   order, and a wildcard directory mount would serve arbitrary files under
 *   `/`. The map is static code, so request paths never reach the filesystem
 *   and traversal (`GET /../package.json`) has nothing to reach.
 * - The route→file map is one table so F-002/F-003 can extend it without
 *   touching middleware: they add `public/index.html` / `public/hr.html` and
 *   the routes serve them with zero code changes.
 * - `public/` ships empty this run: a missing page file (ENOENT) answers the
 *   designed `404 not_found` (DEP-005) — a feature, not a gap. Any other
 *   read fault is a real error: one structured error log line, then 500, so
 *   a genuine fault is never masked as the shipped-state behaviour.
 */

export interface StaticRoute {
  /** The URL path the page is served at. */
  route: string;
  /** The file name under `public/` that backs the route. */
  file: string;
}

/**
 * The page routes (TDD-001 §6). `/` is My leave; `/hr` is Pending requests —
 * the URL contract F-002/F-003's pages target.
 */
export const STATIC_ROUTES: readonly StaticRoute[] = [
  { route: "/", file: "index.html" },
  { route: "/hr", file: "hr.html" },
];

/**
 * Directory the page files are served from, relative to the process working
 * directory — the deployment root in every environment this run documents
 * (`npm run dev`, tests, container WORKDIR).
 */
const PUBLIC_DIR = "public";

/**
 * Registers the static page routes on the app. Called in `createApp` after
 * the identity middleware and the API routes, so the pages sit behind the
 * identity middleware and the `/api/*` catch-all still wins for API paths.
 */
export function registerStaticRoutes(app: Hono<AppEnv>): void {
  for (const { route, file } of STATIC_ROUTES) {
    app.get(route, async (c) => {
      let content: Buffer;
      try {
        content = await readFile(join(PUBLIC_DIR, file));
      } catch (err) {
        if ((err as NodeJS.ErrnoException)?.code === "ENOENT") {
          // The designed shipped-state 404 (DEP-005): the file does not
          // exist yet. Not a server error, not a directory listing.
          return c.json(apiError("not_found", "This page does not exist yet."), 404);
        }
        // A file that exists but cannot be read is a real fault.
        logError("static_read_failed", {
          route,
          error: err instanceof Error ? err.message : String(err),
        });
        return c.json(apiError("internal_error", "The page file could not be read."), 500);
      }
      // Served as-is; MIME handling is scoped to text/html this run.
      return c.body(new Uint8Array(content), 200, {
        "Content-Type": "text/html; charset=utf-8",
      });
    });
  }
}
