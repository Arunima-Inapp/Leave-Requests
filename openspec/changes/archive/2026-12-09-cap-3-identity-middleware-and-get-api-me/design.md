# Design

## Context

CAP-1's `createApp()` currently registers the request logger and `GET /healthz` only; CAP-2 added the data layer (`src/db.ts`) with no endpoint consuming it. Configuration (`PORT`, `DATABASE_FILE`, `HR_EMAILS` as a pre-trimmed list) is parsed once at start-up in `src/config.ts`. ADR-001 fixes the trust model: the gateway is the sole ingress and injects `X-User-Email`/`X-User-Name`; the service performs no authentication of its own and computes `isHr` server-side from `HR_EMAILS`. See proposal.md for the motivation.

## Goals / Non-Goals

**Goals:**
- One middleware that refuses every non-`/healthz` request without `X-User-Email` (blanket coverage, so NFR-SEC-001 holds for routes added later, including CAP-4's static routes).
- A reusable `UserContext { email, name, isHr }` attached to the request context, exported for F-002/F-003.
- `GET /api/me`, the unknown-API 404 catch-all, and the shared `{code, message}` error envelope.
- `isHr` added to the per-request log line as the only identity-derived field.

**Non-Goals:**
- Endpoint-level authorization enforcement (HR-only visibility, decision permissions — F-002/F-003).
- Any leave-request endpoint beyond `/api/me`; page routes (CAP-4).
- Sessions/JWT, rate limiting, gateway configuration (explicitly out of scope per ADR-001 and the decomposition).

## Decisions

1. **Middleware self-exempts exactly `/healthz` by path.** The middleware is registered globally (`app.use("*", ...)`) after the health route, and returns `next()` immediately only when the pathname is `/healthz` — the documented single exception. Alternatives: registering per-path under `/api/*` only (rejected — NFR-SEC-001 demands every non-health route, including CAP-4's static `/` and `/hr`, be covered without each future route remembering to opt in); relying on registration order so the health handler short-circuits the middleware (rejected — subtle framework-order dependency; the exemption must be explicit and testable).
2. **`isHr` recomputed per request from the start-up-cached `HR_EMAILS` list.** Comparison is exact-string, case-sensitive; trimming happened once in `config.ts`. Alternatives: trusting a client role header (rejected by ADR-001 — spoofable by the same path as identity); re-reading the environment per request (rejected — `config.ts` is the single owner of environment reads).
3. **401 short-circuit by returning the response from the middleware.** In Hono, a middleware that returns a response stops the chain, so no downstream handler runs and nothing about the request is processed further (SEC-001).
4. **Identity and routes stay in separate modules.** `src/identity.ts` exports the middleware and the `UserContext` type so F-002/F-003 can import the context shape without touching resolution logic; `src/routes.ts` owns `/api/me`, the catch-all and the `apiError(code, message)` envelope helper that later API capabilities reuse.
5. **Request log gains `isHr` via the context vars.** The identity middleware sets the resolved flag (or nothing for refused requests); `app.ts`'s existing `logRequest` call adds `isHr` only when the user context exists. Email and name are never log fields (SEC-007).
6. **HTTP header lookup via Hono's case-insensitive `c.req.header()`.** Gateway/HTTP header names are case-insensitive; empty-string and absent both resolve to the refusal path.

## Risks / Trade-offs

- [Header spoofing by a client that bypasses the gateway] → mitigated outside this code by ADR-001's single-ingress rule and the runbook's deployment-time gateway verification; the service deliberately treats headers as trusted only because of that placement.
- [`HR_EMAILS` changes require a restart] → accepted and documented (ASM-002, runbook); no hot reload by design.
- [Middleware order mistakes could silently open a route] → the middleware is mounted globally before any other route registration in `createApp`, and the test suite asserts 401-without-header on every mounted route, which fails loudly when a later capability adds a route but bypasses the middleware.

## Migration Plan

None — greenfield capability mounted onto the existing app; no deployment in this run (deploy mode: manual, CAP-5 ships the artifacts).

## Open Questions

None.
