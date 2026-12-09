# Tasks

## 1. Identity middleware and context

- [x] 1.1 Implement `src/identity.ts`: the middleware that exempts exactly `GET /healthz`, returns `401 {"code":"no_user","message":...}` (envelope) on absent/empty `X-User-Email` without calling downstream, and otherwise attaches `UserContext { email, name, isHr }` to the request context; verify unit tests for absent/empty header and the health exemption pass
- [x] 1.2 Implement the `isHr` resolver in `src/identity.ts` over the config's trimmed `HR_EMAILS` list: exact, case-sensitive comparison; empty/absent list → `false` for all; verify the HR membership matrix tests pass (listed / unlisted / empty list / whitespace-trimmed / case-different / near-match)
- [x] 1.3 Log a PII-free warning when `X-User-Name` is missing (name `null`, never the name or email in the log); verify a test asserts the warning exists and captured log lines contain no employee email/name

## 2. Routes and error envelope

- [x] 2.1 Implement `src/routes.ts`: `GET /api/me` → `200 {email, name, isHr}`; catch-all for other `/api/*` → `404 {"code":"not_found","message":...}`; shared `apiError(code, message)` envelope helper; verify tests for the authenticated 200, the unauthenticated 401 and the unknown-API 404 pass
- [x] 2.2 Register the middleware and routes in `src/app.ts`/`src/index.ts` on every route except `/healthz`, before CAP-4's static routes, and add `isHr` (only when a user context exists) to the per-request log line; verify the full suite still passes with `npm test`

## 3. Integration verification

- [x] 3.1 Assert in tests that every mounted route without `X-User-Email` returns `401 {"code":"no_user"}` and the exemption list is exactly `/healthz` (NFR-SEC-001); verify via the test suite
- [x] 3.2 Manual verification in development: start `npm run dev`, then `curl -H "X-User-Email: hr@company.example" localhost:3000/api/me` with `HR_EMAILS=hr@company.example` → `isHr: true`; without headers → `401 no_user`; `/healthz` → `200 {"status":"ok"}`; confirm the observed responses and log lines match the spec scenarios

## Workflow follow-up

- Run the IRIS test receipt for the capability, then the OpenSpec observer gate, then archive and integrate to `plan-v1`.
