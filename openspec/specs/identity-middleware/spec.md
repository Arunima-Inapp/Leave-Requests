# identity-middleware Specification

## Purpose
Owns LeaveFlow's no-anonymous-access boundary and gateway-injected identity: the middleware that refuses every request without `X-User-Email`, the `{ email, name, isHr }` request context resolved from the gateway headers and server-side `HR_EMAILS` configuration, the observable `GET /api/me` endpoint, the unknown-API `404 not_found` behaviour, and the shared API error envelope.

## Requirements

### Requirement: No anonymous access
Every route except `GET /healthz` SHALL return `401 {"code":"no_user","message":...}` when `X-User-Email` is absent or empty, and SHALL process nothing else about the request (SEC-001, NFR-SEC-001: 0 requests served without the header).

#### Scenario: Missing header refused
- **WHEN** a request arrives without an `X-User-Email` header on any non-health route
- **THEN** the response is `401` with body `{"code":"no_user","message":...}` and no downstream handler runs

#### Scenario: Empty header refused
- **WHEN** a request arrives with `X-User-Email: ""` (present but empty)
- **THEN** the response is `401 {"code":"no_user"}`, identical to the absent case

#### Scenario: Health endpoint exemption holds
- **WHEN** `GET /healthz` is requested without any identity header after the middleware is installed
- **THEN** the response remains `200 {"status":"ok"}` — the documented single exception

### Requirement: Identity resolved from gateway headers
The middleware SHALL populate a user context `{ email, name, isHr }` from `X-User-Email` and `X-User-Name` on every authenticated request (FR-008).

#### Scenario: Both headers present
- **WHEN** a request arrives with `X-User-Email: employee@company.example` and `X-User-Name: Employee Name`
- **THEN** the context is `{ email: "employee@company.example", name: "Employee Name", isHr: false }` and the downstream handler sees it

#### Scenario: Missing name header
- **WHEN** a request arrives with `X-User-Email` present but no `X-User-Name`
- **THEN** the context carries `name: null` and a warning is logged that contains no personal data (the name itself is never logged, SEC-007)

### Requirement: HR flag resolved server-side
`isHr` SHALL be true exactly when the resolved email matches an entry of the comma-separated `HR_EMAILS` environment variable — entries trimmed of surrounding whitespace, comparison exact-string and case-sensitive; an empty or absent `HR_EMAILS` SHALL mean nobody is HR (FR-009). The role SHALL never come from a client-supplied header.

#### Scenario: HR email flagged
- **WHEN** a request arrives with `X-User-Email` set to an address listed in `HR_EMAILS`
- **THEN** the context carries `isHr: true`

#### Scenario: Non-HR email not flagged
- **WHEN** a request arrives with `X-User-Email` set to an address not listed in `HR_EMAILS`
- **THEN** the context carries `isHr: false`

#### Scenario: Empty HR list means nobody is HR
- **WHEN** `HR_EMAILS` is unset or `""` and any authenticated request arrives
- **THEN** every context carries `isHr: false`

#### Scenario: Matching is trimmed, exact and case-sensitive
- **WHEN** `HR_EMAILS` contains `alice@company.example, bob@company.example` and requests arrive as `alice@company.example`, ` alice@company.example ` (trimmed to a listed value), `Bob@company.example` and `alice@company.exampleX`
- **THEN** the first two resolve `isHr: true` and the last two resolve `isHr: false`

### Requirement: GET /api/me returns the resolved identity
`GET /api/me` SHALL return `200` with `{ email, name, isHr }` — the minimal observable surface of identity resolution.

#### Scenario: Identity endpoint
- **WHEN** an authenticated request hits `GET /api/me`
- **THEN** the response is `200` with exactly `{ email, name, isHr }` matching the resolved context

#### Scenario: Identity endpoint without header
- **WHEN** `GET /api/me` is requested without `X-User-Email`
- **THEN** the response is `401 {"code":"no_user"}` — the endpoint is not reachable anonymously

### Requirement: Unknown API paths return not_found
Any `/api` path other than `GET /api/me` SHALL return `404 {"code":"not_found","message":...}` until later capabilities add leave-request endpoints.

#### Scenario: Unknown /api path
- **WHEN** an authenticated request hits an `/api` path other than `/api/me`
- **THEN** the response is `404` with the error envelope and `code = "not_found"`

### Requirement: Error envelope on API errors
Every API error response SHALL use the envelope `{"code": string, "message": string}` (TDD-001 §5).

#### Scenario: Envelope shape on 401
- **WHEN** any request is refused with 401
- **THEN** the body has exactly the `code` and `message` fields, with `code = "no_user"`

#### Scenario: Envelope shape on 404
- **WHEN** an authenticated request hits an unknown `/api` path
- **THEN** the body has exactly the `code` and `message` fields, with `code = "not_found"`
