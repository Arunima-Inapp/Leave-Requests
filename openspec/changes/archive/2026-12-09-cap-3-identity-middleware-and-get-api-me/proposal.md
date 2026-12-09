# Proposal

## Why

CAP-1's scaffold serves only `GET /healthz`; every other path a request can reach is currently answered with no identity check at all. LeaveFlow's entire access model (ADR-001) is "no anonymous access: identity comes from the gateway-injected `X-User-Email`/`X-User-Name` headers, `401 no_user` otherwise". That boundary must exist before any API endpoint or page lands, and the resolved `{ email, name, isHr }` context is what F-002/F-003 endpoint authorization will consume.

## What Changes

- Add an identity middleware applied to every route except `GET /healthz`: absent or empty `X-User-Email` → `401 {"code":"no_user","message":...}` with no downstream handler run (SEC-001, NFR-SEC-001).
- Resolve the user context `{ email, name, isHr }` from `X-User-Email` / `X-User-Name`; missing name → `name: null` plus a PII-free warning log (SEC-007).
- Resolve `isHr` server-side by exact, case-sensitive comparison of the resolved email against the trimmed entries of `HR_EMAILS` (config parsed at start-up by CAP-1). Empty/absent list → nobody is HR. Never from a client-supplied header.
- Add `GET /api/me` returning `200 {email, name, isHr}` — the minimal observable surface of identity resolution (RS-001..RS-003).
- Add a catch-all so any other `/api` path returns `404 {"code":"not_found",...}` until F-002/F-003.
- Standardize the API error envelope `{"code","message"}` as a shared helper later capabilities reuse.
- The per-request structured log line gains the `isHr` boolean (the only identity-derived field); employee email/name are never logged.

## Capabilities

### New Capabilities

- `identity-middleware`: Gateway-injected identity resolution and the no-anonymous-access boundary — the middleware, the `{ email, name, isHr }` request context, `GET /api/me`, the unknown-API `404 not_found` behaviour and the shared error envelope.

### Modified Capabilities

(none — `service-runtime` already owns the unauthenticated `GET /healthz` exemption this middleware must preserve; its requirements are unchanged.)

## Impact

- New modules `src/identity.ts` (middleware + `isHr` resolver + context type) and `src/routes.ts` (`/api/me`, API catch-all, error envelope helper).
- `src/app.ts`: mounts the middleware and routes; the request log line gains `isHr`.
- `src/index.ts`: registers the middleware on every route except `/healthz`, before CAP-4's static routes.
- `tests/`: new identity and route tests (401 matrix, HR membership matrix, envelope, log redaction).
- No dependency or schema changes; reads CAP-1's config only.
