# container-deployment-artifacts Specification

## Purpose
Packages the LeaveFlow service into the deployment artifacts the team deploys by hand: a Node 22 single-process Docker image, a Compose service carrying the ADR-003 resilience primitives, and the configuration template — conforming verbatim to the procedures in `docs/design/deployment-runbook.md`.

## Requirements

### Requirement: Single-process production container

The service SHALL run in production as exactly one process in one container built from a Node.js 22 base image, with no background jobs and no page build step (FR-012).

#### Scenario: Image builds and runs
- **WHEN** `docker build` runs from the repository root
- **THEN** it produces a working image; when the container starts, the service answers HTTP on the configured `PORT`

#### Scenario: One process per container
- **WHEN** the container is inspected while running
- **THEN** it runs exactly one Node.js process — no sidecars, no init daemons serving traffic, no background workers

### Requirement: Compose service with resilience primitives

`compose.yaml` SHALL define a single service with `restart: unless-stopped`, a healthcheck against `GET /healthz`, configuration injected from a server-side `.env` (`DATABASE_FILE`, `HR_EMAILS`, `PORT`), and the SQLite file on a bind-mounted host directory (per ADR-003).

#### Scenario: Compose starts a healthy service
- **WHEN** `docker compose up -d` runs with a `.env` defining the three variables
- **THEN** one container starts, reports healthy once `/healthz` answers `200`, and restarts automatically if it exits

#### Scenario: Data outlives the container
- **WHEN** the container is stopped and removed, then started again with the same `DATABASE_FILE` on the bind-mounted volume
- **THEN** the previously created database file and its rows persist (CAP-2's idempotent start-up runs against them)

### Requirement: Configuration template provided

A `.env.example` SHALL ship with the three variable names, placeholder values and comments stating that `HR_EMAILS` is sensitive (SEC-006), that the real `.env` is never committed and gets `600` permissions (runbook).

#### Scenario: Template matches the runbook
- **WHEN** an operator copies `.env.example` to `.env`, fills the three values and runs the runbook's commands
- **THEN** every command works without editing compose or code — the template's names match exactly what the service reads

### Requirement: Runbook conformance

The shipped artifacts SHALL support the runbook's procedures verbatim: build in place (`docker compose build`) or pull from a registry (`image:` override), the recreate sequence, and the verification steps (`docker compose ps` healthy, `/healthz` 200, 401 without headers, schema check via `sqlite3`).

#### Scenario: Verification steps pass against the artifacts
- **WHEN** the runbook's first-deployment verification (step 6) is executed against a local Compose deployment of this build
- **THEN** each check passes: container healthy, `/healthz` `{"status":"ok"}`, `401 no_user` without headers, `sqlite3 "$DATABASE_FILE" ".schema leave_request"` shows the CAP-2 DDL

#### Scenario: Recreate sequence works
- **WHEN** the runbook's update sequence (backup → stop → recreate → verify) is executed locally
- **THEN** the new container starts against the same database file with the schema intact and no mixed-version window
