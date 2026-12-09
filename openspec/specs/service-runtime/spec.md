# service-runtime Specification

## Purpose
Owns the LeaveFlow service process: how the single Node.js 22 + Hono + TypeScript process starts, how it reads and validates its environment-variable configuration, how it logs, and the unauthenticated health endpoint every deployment probe relies on. Later capabilities mount data, identity and page behaviour onto the process this capability establishes.

## Requirements

### Requirement: Service starts and answers HTTP
The service SHALL run as a single Node.js 22 process using the Hono framework with TypeScript, and SHALL respond to HTTP on the configured `PORT`.

#### Scenario: Service starts and serves health
- **WHEN** the service is started with `npm run dev` (or `npm start`)
- **THEN** it listens on the configured `PORT` and `GET /healthz` returns `200` with body `{"status":"ok"}`

#### Scenario: Single process
- **WHEN** the service is started
- **THEN** exactly one Node.js process serves the API, static routes and health endpoint — no background jobs, no worker processes

### Requirement: Environment-variable configuration
The service SHALL read `DATABASE_FILE`, `HR_EMAILS` and `PORT` from the environment at start-up, and SHALL honour all three. No configuration files are read.

#### Scenario: Explicit configuration honoured
- **WHEN** the service starts with `PORT=8123`, `DATABASE_FILE=/tmp/x/lf.db` and `HR_EMAILS=hr@company.example`
- **THEN** it listens on 8123, uses `/tmp/x/lf.db` as the SQLite path, and resolves the HR list from `HR_EMAILS`

#### Scenario: Developer defaults when unset
- **WHEN** the service starts with none of the three variables set
- **THEN** it uses `PORT=3000`, `DATABASE_FILE=data/leaveflow.db` (relative to the working directory) and `HR_EMAILS=""` (nobody is HR)

#### Scenario: Missing parent directory created
- **WHEN** `DATABASE_FILE` names a path whose parent directory does not exist
- **THEN** the service creates the parent directory at start-up instead of failing

### Requirement: Development environment with hand-set headers
The development environment SHALL start the service with `npm run dev`, and identity headers SHALL be injectable by hand for manual testing.

#### Scenario: npm run dev works for a developer
- **WHEN** a developer runs `npm run dev` locally and requests the service with `-H "X-User-Email: dev@company.example"`
- **THEN** the request reaches the service with the hand-set header available to later middleware (no infrastructure prevents header injection)

### Requirement: Structured JSON logging with redacted config
The service SHALL log structured JSON to stdout, including a start-up line with the effective configuration values redacted where sensitive, and SHALL log failure paths. Employee emails and names SHALL never appear in logs.

#### Scenario: Start-up log line
- **WHEN** the service starts successfully
- **THEN** a single structured JSON line is written to stdout describing the start-up, with `HR_EMAILS` redacted (count or presence only, never the raw list)

#### Scenario: Start-up failure exits non-zero
- **WHEN** configuration is unusable or a hard start-up failure occurs
- **THEN** the process logs a structured JSON error and exits with a non-zero exit code

### Requirement: Unauthenticated health endpoint
`GET /healthz` SHALL answer `200 {"status":"ok"}` without any identity header — the single documented exception to the authenticated-route policy (container healthcheck and uptime probes cannot supply user headers).

#### Scenario: Health is reachable unauthenticated
- **WHEN** `GET /healthz` is requested with no `X-User-Email` header
- **THEN** the response is `200 {"status":"ok"}`, not `401`
