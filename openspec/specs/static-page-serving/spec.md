# static-page-serving Specification

## Purpose
Serves the two LeaveFlow page routes from static files in `public/`, as-is, behind the identity middleware, so page content can arrive later with zero code changes.

## Requirements

### Requirement: Static route mapping
The service SHALL serve static files for the two page routes from `public/`: `GET /` serves `public/index.html` and `GET /hr` serves `public/hr.html`, as-is, with no bundling, transpiling or asset pipeline (FR-002).

#### Scenario: Index route serves the file
- **WHEN** `public/index.html` exists and `GET /` is requested with valid identity headers
- **THEN** the response is `200` with the file's content and `text/html` content type

#### Scenario: HR route serves the file
- **WHEN** `public/hr.html` exists and `GET /hr` is requested with valid identity headers
- **THEN** the response is `200` with the file's content and `text/html` content type

### Requirement: Absent page files return 404
Until F-002/F-003 create the page files, the page routes SHALL return `404` — this run ships `public/` empty, and that 404 is the designed behaviour this run (DEP-005).

#### Scenario: Empty scaffold 404s
- **WHEN** `GET /` (or `GET /hr`) is requested with valid identity headers and the corresponding file does not exist (the shipped state of this run)
- **THEN** the response is `404`, not a server error and not a directory listing

### Requirement: Static routes require identity
The static routes SHALL sit behind the identity middleware like every other non-health route — the pages have the same no-anonymous-access posture as the API (SEC-001, NFR-SEC-001).

#### Scenario: Anonymous page request refused
- **WHEN** `GET /` is requested without `X-User-Email`
- **THEN** the response is `401 {"code":"no_user"}`, and no page content is served even when the file exists

### Requirement: Serving path latency budget
The static serving path SHALL return `GET /` and `GET /hr` in p95 under 500 ms server-side, measured against a database seeded with 5,000 `leave_request` rows (NFR-PERF-001's measurable share this run).

#### Scenario: Serving path p95 within budget at scale
- **WHEN** `GET /` and `GET /hr` are sampled repeatedly with valid identity headers against a 5,000-row seeded database
- **THEN** the 95th percentile server-side response time is below 500 ms
