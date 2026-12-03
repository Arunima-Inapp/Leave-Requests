# ADR-001. Single-process Hono service behind the network gateway, with gateway-injected identity

## Status
Proposed

## Context

LeaveFlow is a greenfield internal application (F-001 is the foundation run; the requirement baseline is `docs/requirement/service-database-environments.md`). The corporate network gateway (an existing constraint, BRD-001 §8, DEP-001) terminates TLS and identifies every user, adding `X-User-Email` and `X-User-Name` headers to each request. TDD-001 §2 mandates the stack — Node.js 22, Hono, TypeScript — and the shape: one process, one container, serving both the REST API and the two static pages, with no background jobs and no page build step.

This creates a new externally-reachable boundary (the HTTP service), so the baseline policy `threat-model-required-for-new-external-boundaries` applies: the ADR must carry the threat model, not defer it to a post-hoc security pass. The specific trust question is RSK-004 — the service's entire identity model depends on those headers not being forgeable by clients.

Not applicable here, and stated so the record is explicit: this design introduces no identity-provider configuration and no self-service/public registration path — there is no signup endpoint of any kind. User principals come from the corporate identity system via the gateway. The equivalent control the policy demands — server-side authorization independent of the gateway's authentication — is part of this decision (below).

## Decision

LeaveFlow runs as **one Node.js 22 + Hono + TypeScript process** that serves the JSON API under `/api`, the static pages at `/` and `/hr`, and the health endpoint `/healthz`, in one container. The service performs **no authentication of its own**: identity is resolved from the gateway-injected `X-User-Email` / `X-User-Name` headers on every request, with `401 {"code":"no_user"}` when the email header is absent or empty. The HR-officer role is resolved server-side by comparing the resolved email against the `HR_EMAILS` environment variable — this check lives in this service, independent of the gateway's authentication, and later features (F-002/F-003) enforce HR-only authorization from it.

The service is reachable **only through the gateway**: in production the container port is bound to the server's internal interface (loopback or the gateway-facing network), never published directly to user networks. The gateway is the single ingress and the only component permitted to set the identity headers.

### Threat model (STRIDE) — the gateway→service trust path

| Threat | Scenario | Mitigation | Residual risk |
|---|---|---|---|
| **Spoofing** (RSK-004) | A client forges `X-User-Email: <hr-officer@company>` to impersonate someone, or to skip authentication entirely | The gateway **strips or overwrites** any client-supplied `X-User-*` header on inbound requests before adding the authenticated values (runbook precondition — a deployment gate, not a code concern); the service is not directly reachable except via the gateway (port binding above); the service treats the headers as trusted only because of that placement | Low, contingent on the gateway configuration being verified at each deployment (runbook checklist item) |
| **Tampering** | Modification of requests between client and service | TLS terminates at the gateway (SEC-005, ASM-003); the gateway→service hop is inside the trusted single-server network | Low; revisited if the gateway ever moves off-server |
| **Repudiation** | An HR officer denies having decided a request | The schema records `decided_by` / `decided_at` on every decision (data model); structured request logs exist — but intentionally carry no employee email/name (see Information disclosure) | Low; full audit-log retention is an operations question (TDD open questions), not a design gap |
| **Information disclosure** | Employee leave data (type incl. sick/unpaid, dates, reason) is internally sensitive (SEC-007); static pages and API are both exposed | No anonymous access — identity middleware on every route except `/healthz` (SEC-001, NFR-SEC-001); logs omit employee emails and names (redaction); the SQLite file is encrypted at rest (ADR-003, DEC-002); HR-only visibility of others' requests is enforced at endpoints in F-002/F-003 using this run's `isHr` flag (SEC-002/003) | Medium overall — carried by the F-002/F-003 endpoint work, which is out of this run's scope; the flag and the posture are established here |
| **Denial of service** | Request floods, or the synchronous SQLite layer blocking the event loop (RSK-002) | Accepted at the stated scale (one company, ≤ 5,000 requests); WAL mode reduces contention; compose restart policy + `/healthz` healthcheck auto-restart (ADR-003); no rate limiting in this run | Medium; revisit if usage grows beyond the stated scale |
| **Elevation of privilege** | A non-HR user reaches HR functions; or an `HR_EMAILS` leak lets anyone claim the role (RSK-003) | `isHr` is computed server-side from `HR_EMAILS` on every request — never from a client-supplied role header; `HR_EMAILS` is handled as a secret (restricted `.env` permissions, never committed, never logged, SEC-006); authorization enforcement per endpoint is the explicit scope of F-002/F-003 | Low for the flag mechanism; endpoint enforcement lands with the endpoints |

## Alternatives Considered

| Option | Why not chosen |
|---|---|
| Separate SPA frontend + API service | Violates the mandated one-process/one-container model (TDD-001 §2); two pages with no build step need no second service |
| Service-level authentication (sessions, JWT) | Duplicates the corporate gateway's identity function the sources mandate (TDD-001 §3); adds sign-in UI explicitly out of scope (BRD-001 §3) |
| Trust client headers without gateway-side stripping | Accepts RSK-004 as an open hole — rejected; header stripping at the gateway is a precondition, not optional |
| Trust a client-supplied role header (`X-User-Role`) | Role must not be spoofable by the same path as identity; `isHr` is derived server-side from server-side configuration |

## Consequences

- The service cannot be deployed without a working gateway in front of it: a gateway outage is a total outage for LeaveFlow (accounted for in ADR-003's availability target and the runbook's dependency note).
- Any future ingress that bypasses the gateway (a second deployment, a direct port exposure, an internal script calling the API) silently breaks the identity model — deployments must keep the single-ingress rule, and the runbook's verification step (401 without headers through the gateway) catches violations.
- Identity quality equals gateway quality: missing/malformed headers surface as 401s or null names, per ASM-001's assumption; the network team owns that contract.
- Adding a public or unauthenticated surface later (e.g. a status page) requires revisiting this ADR and the threat model.

## Related
- Requirement(s): FR-001, FR-002, FR-007, FR-008, FR-009, SEC-001, SEC-002, SEC-003, SEC-005, SEC-006, SEC-007, NFR-SEC-001; risks RSK-002, RSK-003, RSK-004
- Supersedes / Superseded by: none (first ADR; greenfield)
