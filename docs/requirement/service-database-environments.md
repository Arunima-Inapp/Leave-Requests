# LeaveFlow Service, Database and Environments — End-to-End Discovery and Requirements Baseline

## Document Control
| Field | Value |
|---|---|
| Title | LeaveFlow Service, Database and Environments — End-to-End Discovery and Requirements Baseline |
| Version | 1.0 |
| Status | Draft for analysis gate |
| Date | 2026-12-02 |
| Prepared from | FRD F-001 (docs/planning/features/F-001-service-database-environments/frd.md); BRD-001 (docs/sources/BRD-001-leaveflow-business-requirements-document/extracted.md); TDD-001 (docs/sources/TDD-001-leaveflow-technical-design-document/extracted.md) |
| Owners | Product Owner, Human Resources |
| Approver | The project's Architect, in the IRIS Console |

## Run Configuration Answers
| Answer | Value | Status | Source |
|---|---|---|---|
| UI Design | not-applicable | contested | FRD §Out of scope excludes web pages content ("this FRD only stands the service, table, identity and environments up"), but TDD-001 §2 specifies "Two static HTML pages with vanilla JavaScript" as the frontend and the service serves them. UI Design is not needed for this run's narrow scope (scaffold + table + identity + env), but the tension between "serves static pages" and "web pages out of scope" is notable. |
| Deployment intake | development + production | confirmed | TDD-001 §8; FRD line 22: "Environments: development (npm run dev, setting the identity headers by hand) and production" |

## Executive Summary

HR currently tracks leave requests by email and a shared spreadsheet — requests are sometimes missed and employees cannot see their request status. This run (F-001) builds the infrastructure foundation: a Node.js 22 + Hono + TypeScript API service that serves static web pages, a SQLite `leave_request` table with integrity constraints, identity middleware resolving user email/name/HR role from gateway-provided headers, and development and production environment configuration. The actual leave-request endpoints (F-002, F-003) and web page content are deferred to later features.

**Readiness:** Conditionally Ready — the architecture-driving requirements are clear (TDD-001 provides a complete design), but blocking decisions remain on production deployment mechanics, security controls for data-at-rest, and operational responsibilities.

## Business Context and Success Measures

The current process — email to HR, tracking in a shared spreadsheet — is error-prone: requests are missed, employees have no visibility into decision status, and HR has no single queue of pending requests.

This run establishes the service infrastructure that later features build upon. The end-to-end application (after all features deliver) will replace the email-and-spreadsheet process with a structured web application.

**Success measures** (BRD-001 §7):
- All leave requests are made through the application within one month of launch.
- Leave is no longer tracked in the HR spreadsheet.

These are project-level measures; they cannot be validated by this run alone. This run succeeds if the service starts, creates the table, handles identity correctly, and runs in both environments.

## Stakeholders, Users, Roles and Personas

| Role | Interest | Source |
|---|---|---|
| Employee | Requests leave, checks status | BRD-001 §4 |
| HR officer | Sees pending requests, approves/rejects | BRD-001 §4 |
| Product Owner | Owns the initiative, acceptance authority | BRD-001 document control |
| Tech Lead, HR | Owns the technical design | TDD-001 document control |

## Scope

### In Scope
- Node.js 22 + Hono + TypeScript API service process
- SQLite `leave_request` table creation at start-up with check constraint and indexes
- Identity middleware: X-User-Email / X-User-Name header resolution, 401 no_user fallback
- HR-officer flag resolution from HR_EMAILS environment variable
- Static page serving (scaffold only; page content deferred)
- Environment configuration: DATABASE_FILE, HR_EMAILS, PORT
- Development environment (npm run dev, identity headers set by hand)
- Production environment configuration (one process, one container, no background jobs)
- Data integrity: conditional UPDATE prevents changing decided requests

### Out of Scope
- Leave-request endpoint behaviour (POST /requests, GET /requests/mine, cancel, approve, reject) — deferred to F-002 and F-003
- Web page content and experience — deferred to later features
- Sign-in, leave balances and accruals, public holidays, payroll integration, email notifications, line-manager approval (BRD-001 §3)
- CI pipeline — "neither source states a CI pipeline, so none is planned" (FRD line 63)

### Future Scope
Covered by later features (F-002 employee leave requests, F-003 HR review and decisions, F-004 API test suite) and the broader BRD-001 scope.

## Current State

Greenfield project. No existing system, no existing code, no prior IRIS runs.

## User Journeys and Business Workflows

### Employee submits a leave request (journey for later features)
1. Employee accesses the application in a desktop browser
2. Network gateway identifies the user by email and name, adds X-User-Email and X-User-Name headers
3. API service resolves the user's identity and role (HR or employee)
4. Employee sees their "My leave" page and fills in a form
5. Employee submits the request; the service creates a pending leave_request record
6. Employee can see the request's status update

### HR officer reviews and decides (journey for later features)
1. HR officer accesses the application in a desktop browser
2. Network gateway identifies the user; API service flags them as HR (email in HR_EMAILS)
3. HR officer sees the "Pending requests" page with all pending requests
4. HR officer approves or rejects a request; the service updates its status with who and when
5. Employee sees the updated status on their page

This run (F-001) provides the infrastructure for steps 2-3 in both journeys (identity resolution). The actual endpoint and page behaviour are out of scope.

## Functional Requirements

| ID | Requirement | Source | Stakeholder | Journey | Acceptance Criterion | Status |
|---|---|---|---|---|---|---|
| FR-001 | The API service runs on Node.js 22 with Hono framework and TypeScript | TDD-001 §2; FRD line 15 | Tech Lead | Both | Service starts and responds to HTTP on configured PORT | Confirmed |
| FR-002 | The service serves static web pages | TDD-001 §2; FRD line 3 | Tech Lead | Both | GET / and GET /hr return the respective static HTML files | Confirmed |
| FR-003 | The `leave_request` table is created at start-up if it does not exist, with the defined columns, check constraint and indexes | TDD-001 §4; FRD line 19 | Tech Lead | Both | Table exists after first start; schema matches TDD-001 §4 definition | Confirmed |
| FR-004 | The table includes a check constraint: end_date >= start_date | TDD-001 §4; FRD line 19 | Tech Lead | N/A | Inserting a row with end_date < start_date fails | Confirmed |
| FR-005 | The table includes index (employee_email, created_at desc) | TDD-001 §4; FRD line 19 | Tech Lead | N/A | Index exists on the table after creation | Confirmed |
| FR-006 | The table includes index (status, created_at) | TDD-001 §4; FRD line 19 | Tech Lead | N/A | Index exists on the table after creation | Confirmed |
| FR-007 | The identity middleware checks for X-User-Email header on every request; returns 401 with code no_user when absent | TDD-001 §3; FRD line 17 | Tech Lead | Both | Request without X-User-Email → 401 {code: no_user} | Confirmed |
| FR-008 | The identity middleware resolves the user's email from X-User-Email and name from X-User-Name | TDD-001 §3; FRD line 17 | Tech Lead | Both | Request with headers → user context populated | Confirmed |
| FR-009 | A user is flagged as HR officer when their email (from X-User-Email) is in the comma-separated HR_EMAILS environment variable | TDD-001 §3; FRD line 18 | Tech Lead | Both | HR email → is_hr = true; non-HR email → is_hr = false | Confirmed |
| FR-010 | Configuration is provided via environment variables: DATABASE_FILE, HR_EMAILS, PORT | TDD-001 §8; FRD line 21 | Tech Lead | N/A | Service reads and uses all three variables at start | Confirmed |
| FR-011 | Development environment: npm run dev, identity headers set by hand | TDD-001 §8; FRD line 22 | Tech Lead | N/A | npm run dev starts the service; headers can be injected manually | Confirmed |
| FR-012 | Production environment: one process, one container, no background jobs, no page build step | TDD-001 §2; FRD line 16 | Tech Lead | N/A | Service runs as single process in container | Confirmed |
| FR-013 | Decided requests cannot be changed by a subsequent status update — enforced by conditional UPDATE ... WHERE status = 'pending' | TDD-001 §4; FRD line 20 | Tech Lead | N/A | Second UPDATE on non-pending request returns 0 rows affected | Confirmed |

## Reference Scenarios

| ID | Actors | Trigger / Input | Expected Observable Outcome | Source |
|---|---|---|---|---|
| RS-001 | Any user | Request without X-User-Email header | 401 response with code "no_user" | FRD acceptance criteria line 50; TDD-001 §3 |
| RS-002 | HR officer (email in HR_EMAILS) | Request with X-User-Email header set to an HR email | Identity middleware resolves email, name, and is_hr = true | FRD acceptance criteria line 50 |
| RS-003 | Employee (email not in HR_EMAILS) | Request with X-User-Email header set to a non-HR email | Identity middleware resolves email, name, and is_hr = false | FRD acceptance criteria line 50; TDD-001 §3 |
| RS-004 | System (at start-up) | No existing database file at DATABASE_FILE path | leave_request table is created with all columns, check constraint and two indexes | FRD acceptance criteria line 49; TDD-001 §4 |

## Business Rules

| ID | Rule | Source | Status |
|---|---|---|---|
| BR-001 | Decided requests (status ≠ pending) cannot be edited or deleted | BRD-001 §6; TDD-001 §4 | Confirmed |
| BR-002 | A request's end_date must be >= start_date | TDD-001 §4 (check constraint) | Confirmed |
| BR-003 | Leave type is one of: annual, sick, unpaid | TDD-001 §4 (type column comment) | Confirmed |
| BR-004 | Leave request status is one of: pending, approved, rejected, cancelled | TDD-001 §4 (status column comment) | Confirmed |
| BR-005 | Reason is optional, maximum 200 characters | TDD-001 §4 (reason column comment) | Confirmed |

## Data Requirements

- **Entity: leave_request** — the only business entity in this run. System of record: SQLite file. Schema defined in TDD-001 §4. Status: Confirmed.
- **Storage: SQLite** — single file, accessed via better-sqlite3 Node.js binding. No migration tool. Table created at start-up. Status: Confirmed.
- **Data classification** — employee names, emails, leave types (including sick/unpaid) are internally sensitive. No regulatory classification stated. Status: Open – Non-blocking.
- **Encryption at rest** — not specified. SQLite stores data in a plain file on disk. Status: Open – Non-blocking.
- **Backup and recovery** — not specified. Status: Open – Non-blocking.
- **Data retention** — not specified. Status: Open – Non-blocking.
- **Expected data volume** — BRD-001 §6 NFR mentions "up to 5,000 requests" as a performance baseline. Growth rate not stated. Status: Assumed.
- **No multi-tenancy** — one company, one database file. Status: Confirmed.

## Integration Requirements

- **Network gateway** — provides X-User-Email and X-User-Name headers on every request. Owned by the company's network/identity team. The gateway's own technology, protocol and reliability are not specified. Status: Assumed.
- **No other integrations** — no external APIs, queues, webhooks, or batch interfaces in scope for this run. Status: Confirmed.

## UI/UX and Accessibility Requirements

- **Frontend technology** — plain HTML + vanilla JavaScript. Two static pages served by the API process. No build step. No CSS framework. Status: Confirmed (per TDD-001 §2).
- **Channel** — desktop browser only. Status: Confirmed (per BRD-001 §3).
- **Accessibility target** — not specified. Status: Open – Non-blocking.
- **Supported browsers** — not specified. Status: Open – Non-blocking.
- **Page content and experience** — deferred to later features. This run only provides the static file serving scaffold. Status: Not Applicable (out of scope).

## Security, Privacy and Compliance Requirements

| ID | Requirement | Driver (regulation / policy / risk) | Evidence Needed | Status |
|---|---|---|---|---|
| SEC-001 | Requests without X-User-Email receive 401 — no anonymous access | TDD-001 §3; risk: unauthenticated access | Test verifying 401 on missing header | Confirmed |
| SEC-002 | HR role flag restricts access to HR-only endpoints (enforced in later features) | TDD-001 §3; BRD-001 §6 NFR; risk: data exposure | Test verifying non-HR users cannot access HR endpoints | Confirmed (flag resolution) |
| SEC-003 | Only HR officers can see other employees' requests or make decisions | BRD-001 §6; risk: PII exposure | Authorization test at endpoint level | Confirmed (policy) |
| SEC-004 | Data-at-rest encryption for SQLite file | Risk: file on disk is plaintext | Encryption implementation or encryption waiver | Open – Non-blocking |
| SEC-005 | Network gateway provides encrypted transport (HTTPS) to the service | Risk: credentials in transit | TLS configuration evidence | Assumed |
| SEC-006 | HR_EMAILS environment variable is treated as sensitive configuration | Risk: role escalation if leaked | Secret management practice | Recommended |
| SEC-007 | Employee leave data (type, dates, reason) is internally sensitive | Risk: unauthorized disclosure | Data classification policy | Assumed |

## Non-Functional Requirements

| ID | Metric | Target | Measurement Point | Workload / Condition | Validation Method | Environment | Owner | Status |
|---|---|---|---|---|---|---|---|---|
| NFR-PERF-001 | Page load time | Under 2 seconds | Client browser | Up to 5,000 leave requests in database | Manual test or automated load test | Production | Product Owner | Confirmed |
| NFR-INTEG-001 | Decided requests cannot be edited or deleted | 0 rows affected on second UPDATE | Database / SQL | Single request, any status ≠ pending | Unit test: UPDATE ... WHERE status = 'pending' on decided row | Development | Tech Lead | Confirmed |
| NFR-AVAIL-001 | Service availability | 99.9% (Recommended) | Service health endpoint | Normal production operation | Monitoring / uptime tracking | Production | Operations | Open – Non-blocking |
| NFR-SEC-001 | No unauthenticated access | 0 requests served without X-User-Email | API middleware | Any request | Automated test | Development | Tech Lead | Confirmed |

## Architecture-Driving Requirements and Constraints

- **Single process, single container** — the entire application (web server, API, static file server, database access) runs in one process. TDD-001 §2. This constrains deployment topology: no horizontal scaling of the process, no separate API and frontend deployments, no background worker processes.
- **SQLite with better-sqlite3** — synchronous Node.js SQLite binding. No connection pooling, no async I/O for database operations. Each SQL call blocks the event loop. This constrains concurrency: a single write can delay all other requests.
- **No migration tool** — the table is created at start-up. Schema evolution (adding columns, changing types) is not supported by the stated approach. This constrains future data model changes.
- **Gateway identity** — the service does not authenticate itself. It relies entirely on the network gateway to set X-User-Email and X-User-Name headers. This constrains the trust model: the service must trust the gateway, and the gateway must be configured to protect these headers from client spoofing.
- **Environment variable configuration** — all runtime configuration comes from environment variables, not config files. This constrains the deployment model: the container orchestrator or process starter must inject these variables.
- **No build step for pages** — static HTML/JS files are served as-is. This constrains the frontend: no bundling, no transpilation, no asset pipeline.

## Technology Constraints, Preferences and Open Selections

| Area | Item | Tech Status | Driver / Rationale | Decision Owner |
|---|---|---|---|---|
| Backend | Node.js 22 | Mandated | TDD-001 §2 | Tech Lead |
| Backend | Hono framework | Mandated | TDD-001 §2 | Tech Lead |
| Backend | TypeScript | Mandated | TDD-001 §2 | Tech Lead |
| Data stores | SQLite (better-sqlite3 binding) | Mandated | TDD-001 §2 | Tech Lead |
| Frontend | Plain HTML + vanilla JavaScript | Mandated | TDD-001 §2 | Tech Lead |
| Infrastructure | Container (one process per container) | Mandated | TDD-001 §2 | Tech Lead |
| Infrastructure | Production hosting platform | Open for architecture decision | Not specified in source | DevOps / Architect |
| Integration | Network gateway (identity headers) | Existing constraint | BRD-001 §8; TDD-001 §3 | Network team |

## Environment and Infrastructure Requirements

- **Development environment** — `npm run dev`, identity headers set by hand. Running on a developer's local machine. Status: Confirmed.
- **Production environment** — one process, one container. Hosting platform, container orchestration, domain name, TLS termination not specified. Status: Open – Blocking (blocks deployment planning).
- **Environment parity** — same codebase, different environment variables. DATABASE_FILE, HR_EMAILS and PORT vary between environments. Status: Recommended.
- **Configuration management** — environment variables injected by the container orchestrator or process starter. No config files. Status: Confirmed.

## Engineering and Quality Requirements

- **Language** — TypeScript. Status: Confirmed.
- **Code style** — not specified. Status: Open – Non-blocking.
- **Static analysis / linting** — not specified. Status: Open – Non-blocking.
- **Test framework** — not specified. TDD-001 §7 says "API tests with an in-memory SQLite database." Status: Open – Non-blocking.
- **CI/CD** — "neither source states a CI pipeline, so none is planned" (FRD line 63). Status: Confirmed (none planned).
- **Local development** — `npm run dev`. Developer manually sets identity headers. Status: Confirmed.

## Testing and Acceptance Strategy

- **API tests** — in-memory SQLite database, covering: create, invalid dates, overlap, cancel, cancel refused once decided, approve, reject without comment refused, HR endpoints refused for employees, missing header. (TDD-001 §7). Status: Confirmed.
- **No end-to-end tests** — explicitly excluded. (TDD-001 §7). Status: Confirmed.
- **Data integrity test** — verify that a decided request cannot be changed (conditional UPDATE returns 0 rows). Status: Confirmed.
- **Identity tests** — 401 on missing header, HR flag resolution from HR_EMAILS. Status: Confirmed.
- **Acceptance authority** — Product Owner, Human Resources. Status: Confirmed (per BRD-001 document control).
- **Acceptance criteria** — five criteria listed in FRD §Acceptance criteria. Status: Confirmed.

## Delivery, Release and Deployment Requirements

- **Deployment strategy** — not specified. Status: Open – Blocking (blocks release planning).
- **Rollback strategy** — not specified. SQLite file changes are not tracked by a migration tool, so rollback is not mechanically supported. Status: Open – Non-blocking.
- **Maintenance windows** — not specified. Status: Open – Non-blocking.
- **Release communication** — not specified. Status: Open – Non-blocking.
- **CI/CD** — not planned. Status: Confirmed.

## Migration and Rollout Requirements

Not Applicable — greenfield project, no existing system to migrate from.

## Operations and Support Requirements

- **Service owner** — not specified. Status: Open – Non-blocking.
- **Operational owner** — not specified. Status: Open – Non-blocking.
- **Monitoring** — not specified. Status: Open – Non-blocking.
- **Logging** — not specified. Status: Open – Non-blocking.
- **Alerting** — not specified. Status: Open – Non-blocking.
- **Runbooks** — not specified. Status: Open – Non-blocking.
- **Backup** — not specified. Status: Open – Non-blocking.
- **Support model and hours** — not specified. Status: Open – Non-blocking.

## Traceability Matrix

| Requirement ID | Source | Stakeholder / Owner | Acceptance Criterion | Validation Method | Status |
|---|---|---|---|---|---|
| FR-001 | TDD-001 §2; FRD | Tech Lead | Service starts and responds on PORT | Manual test: HTTP request to service | Confirmed |
| FR-002 | TDD-001 §2; FRD | Tech Lead | GET / and GET /hr return HTML | Manual test: fetch pages | Confirmed |
| FR-003 | TDD-001 §4; FRD | Tech Lead | Table exists with correct schema after start | Inspect SQLite schema | Confirmed |
| FR-004 | TDD-001 §4; FRD | Tech Lead | Insert with end < start fails | SQL test | Confirmed |
| FR-005 | TDD-001 §4; FRD | Tech Lead | Index exists | Inspect SQLite indexes | Confirmed |
| FR-006 | TDD-001 §4; FRD | Tech Lead | Index exists | Inspect SQLite indexes | Confirmed |
| FR-007 | TDD-001 §3; FRD | Tech Lead | 401 on missing X-User-Email | Automated test | Confirmed |
| FR-008 | TDD-001 §3; FRD | Tech Lead | User context populated from headers | Automated test | Confirmed |
| FR-009 | TDD-001 §3; FRD | Tech Lead | is_hr matches HR_EMAILS membership | Automated test | Confirmed |
| FR-010 | TDD-001 §8; FRD | Tech Lead | All three env vars read at start | Code inspection / test | Confirmed |
| FR-011 | TDD-001 §8; FRD | Tech Lead | npm run dev works with manual headers | Developer test | Confirmed |
| FR-012 | TDD-001 §2; FRD | Tech Lead | Single process in container | Container inspection | Confirmed |
| FR-013 | TDD-001 §4; FRD | Tech Lead | Second UPDATE on decided row → 0 rows | Automated test | Confirmed |

## Decision Register

| ID | Decision Required | Context and Constraints | Options | Recommendation | Owner | Decision Deadline | Status | Downstream Impact |
|---|---|---|---|---|---|---|---|---|
| DEC-001 | Production deployment mechanics | TDD-001 says "one container" but does not specify the hosting platform, container orchestrator or deployment tool | (a) Manual Docker deploy to a server; (b) Container platform (ECS, GKE, etc.); (c) PaaS (Render, Railway, etc.) | (c) PaaS for simplicity and proportional cost | DevOps / Architect | Before design stage | Open – Blocking | Deployment plan, infrastructure provisioning |
| DEC-002 | Data-at-rest encryption for SQLite file | SQLite stores data in a plaintext file on disk; employee leave data is internally sensitive | (a) OS-level disk encryption (LUKS, BitLocker); (b) SQLite built-in encryption (not in better-sqlite3); (c) Accept risk with access controls only | (a) OS-level encryption is simplest | Security / DevOps | Before production deploy | Open – Non-blocking | Security controls, compliance |
| DEC-003 | Data classification and privacy exposure | Employee leave data includes type (sick/unpaid), dates, and optional reason — all internally sensitive | (a) Internal-only access behind gateway (current design); (b) Formal data classification required; (c) Privacy impact assessment | (a) is already the design; (b) strengthens governance | Security / Product Owner | Before production | Open – Non-blocking | Security policy, compliance evidence |
| DEC-004 | Service availability target | Not specified; affects infrastructure choices and cost | (a) 99.9% (~8h/year downtime, single region); (b) 99.99% (~52min/year, multi-region, higher cost) | (a) 99.9% — proportional for internal app | Product Owner | Before design | Open – Non-blocking | Infrastructure sizing, SLAs |
| DEC-005 | Production environment HR_EMAILS value | HR_EMAILS must be set for production; the list is "known in advance and changes rarely" (BRD-001 §8) | (a) Set at deployment time; (b) External config service; (c) Embedded in code (not recommended) | (a) Environment variable at deployment | DevOps / HR | Before production deploy | Open – Non-blocking | Role resolution correctness |

## Assumption Register

| ID | Assumption | Reason | Validation Owner | Validation Deadline | Impact if Incorrect |
|---|---|---|---|---|---|
| ASM-001 | The network gateway will consistently provide X-User-Email and X-User-Name headers on every request to the service | BRD-001 §8; TDD-001 §3; the entire identity model depends on this | Network team / DevOps | Before production deploy | Service cannot identify users; identity middleware returns 401 for all requests |
| ASM-002 | The HR_EMAILS list is small enough and changes infrequently enough to be managed as a comma-separated environment variable | BRD-001 §8: "known in advance and changes rarely" | HR / DevOps | Before production deploy | If the list is large or changes frequently, environment variable approach becomes unmanageable; would need config service or database table |
| ASM-003 | The network gateway terminates TLS and forwards requests to the service over a trusted internal network | Standard architecture for gateway-protected apps | Network team / Security | Before production deploy | Headers could be spoofed; identity model is compromised |
| ASM-004 | SQLite single-file storage is sufficient for the expected load (one company, one database, no concurrent writer contention) | TDD-001 specifies SQLite; one company; no multi-tenancy | Tech Lead | During load testing | Concurrent writes block; performance degradation under load |
| ASM-005 | better-sqlite3 synchronous I/O is acceptable for the expected request rate | TDD-001 mandates better-sqlite3 | Tech Lead | During performance testing | Each DB operation blocks the event loop; throughput limited |

## Dependency Register

| ID | Dependency | Type | Owner | Needed By | Status | Impact if Unavailable |
|---|---|---|---|---|---|---|
| DEP-001 | Network gateway providing X-User-Email and X-User-Name headers | Infrastructure | Network team | Service start-up | Assumed | Service cannot identify users; all requests return 401 |
| DEP-002 | Node.js 22 runtime | Runtime | Development team | Build / deploy | Available | Service cannot run |
| DEP-003 | better-sqlite3 npm package | Library | Development team | Build / deploy | Available | Database layer cannot function |
| DEP-004 | Hono npm package | Framework | Development team | Build / deploy | Available | Service framework unavailable |
| DEP-005 | Static HTML page files | Content | Later features (F-002, F-003) | Page serving | Not yet created | GET / and GET /hr return 404 |

## Risk Register

| ID | Risk | Likelihood | Impact | Mitigation | Owner | Status |
|---|---|---|---|---|---|---|
| RSK-001 | SQLite file corruption — no backup, no migration tool | Low | High | Implement regular file backups; consider migration tool for future changes | DevOps | Open |
| RSK-002 | better-sqlite3 synchronous I/O blocks the event loop under concurrent load | Medium | Medium | Monitor response times; if blocking becomes a problem, evaluate async SQLite alternative | Tech Lead | Open |
| RSK-003 | HR_EMAILS leak enables role escalation | Low | High | Treat HR_EMAILS as sensitive; restrict environment variable access | Security | Open |
| RSK-004 | Gateway header spoofing — headers not protected from client manipulation | Low | High | Ensure gateway is on trusted network; validate headers at gateway level | Network team / Security | Open |
| RSK-005 | Schema evolution not supported — no migration tool | Medium | Medium | If schema changes are needed, implement migration tool before first change | Tech Lead | Open |
| RSK-006 | Single-file SQLite cannot be scaled horizontally | Low | Medium | SQLite is sufficient for one company; if growth requires it, plan database migration early | Architect | Open |
| RSK-007 | Overlap detection (BRD-001-R002) not implemented in this run's table layer | Medium | Low | The conditional UPDATE (FR-013) only protects against double-decision; overlap detection is a separate business rule implemented by endpoint logic in F-002 | Tech Lead | Open |

## Open Questions

### Blocking

1. **Production hosting platform** — The TDD states "one container" but does not specify where it runs: a virtual machine, a container orchestrator (ECS, GKE, EKS), or a PaaS (Render, Railway, Heroku). This blocks the deployment plan and infrastructure provisioning.
   - **Blocks:** DevOps (infrastructure provisioning), Architect (deployment design)
   - **Options:** (a) Manual Docker deploy; (b) Container orchestrator; (c) PaaS. Recommend PaaS for proportionality.

2. **Production deployment mechanism** — How is the production container started, configured and updated? No CI pipeline is planned, so deployment is manual. What is the manual process?
   - **Blocks:** DevOps (release planning)
   - **Context:** "npm run dev" covers development. Production needs a corresponding start command and configuration.

### Non-blocking

3. **Data-at-rest encryption** — SQLite stores data in a plaintext file. Is OS-level disk encryption sufficient, or is application-level encryption required?
   - **Owner:** Security team; **Target stage:** Security review

4. **Data classification** — Employee leave data includes type (sick/unpaid), dates, and reason. Is this subject to any internal data classification policy or privacy regulation?
   - **Owner:** Product Owner / Security; **Target stage:** Security review

5. **Service availability target** — What is the expected uptime? 99.9% (single region) or higher?
   - **Owner:** Product Owner; **Target stage:** Architecture

6. **Service and operational ownership** — Who owns the service in production? Who responds to incidents?
   - **Owner:** Product Owner; **Target stage:** Operations planning

7. **Production HR_EMAILS value** — What is the actual list of HR officer emails for the production environment?
   - **Owner:** HR / DevOps; **Target stage:** Before production deploy

8. **Monitoring and logging requirements** — What observability is expected in production? (metrics, logs, alerts, dashboards)
   - **Owner:** DevOps / Operations; **Target stage:** Operations planning

9. **Backup policy** — How often should the SQLite file be backed up? What is the acceptable data loss window?
   - **Owner:** DevOps; **Target stage:** Operations planning

10. **Supported browsers** — The BRD says "desktop browsers" but does not specify which ones. Any compatibility constraints?
    - **Owner:** Product Owner; **Target stage:** UX / Development

## Readiness Assessment

**Overall rating: Conditionally Ready**

The architecture-driving requirements are sufficiently clear: TDD-001 provides a complete technical design with mandated technology choices, a defined data model, identity model and environment configuration. The functional scope of this run is narrow and well-bounded.

However, three blocking decisions remain that affect the deployment and production readiness of the service: production hosting platform, deployment mechanics, and data classification. These do not block the design or build of the service scaffold, but they must be resolved before the service can be deployed to production or pass a QA pass against a production-like environment.

Additionally, seven non-blocking items remain open (encryption, availability, ownership, monitoring, backup, HR_EMAILS value, browser support) — each with a named owner and target stage, so they do not stall the pipeline.

### Per-workstream Readiness

| Workstream | Ready / Conditional / Blocked | Evidence | Remaining gap | Owner |
|---|---|---|---|---|
| Product and business | Conditional | BRD-001 provides full business context, scope, users and success measures | Success measures are project-level, not run-level; acceptance authority confirmed | Product Owner |
| UX | Conditional | TDD-001 §6 defines page structure; BRD-001 §3 confirms desktop browser; page content is out of scope | Accessibility target, supported browsers not specified | Product Owner |
| Architecture | Conditional | TDD-001 provides complete technical design: stack, data model, identity, API, deployment | Production hosting platform (DEC-001) not decided | Architect |
| Data | Conditional | TDD-001 §4 defines full schema, constraints, indexes and creation approach | Encryption at rest, backup, retention not specified | Tech Lead |
| Security | Conditional | Identity model confirmed (SEC-001, SEC-002); authorization policy stated (SEC-003) | Data classification (SEC-006), encryption at rest (SEC-004), gateway trust model (ASM-003) not confirmed | Security team |
| Development | Ready | Technology stack mandated (Node.js 22, Hono, TypeScript, better-sqlite3); code scope clear | No gap blocking development | Tech Lead |
| QA | Conditional | Acceptance criteria defined (5 criteria); test scope defined (TDD-001 §7) | Production-like test environment depends on deployment decisions | QA |
| Infrastructure and DevOps | Blocked | Development environment confirmed; container model stated | Production hosting platform, deployment mechanism not decided (DEC-001, DEC-002) | DevOps |
| Migration | Not Applicable | Greenfield project — no existing system | N/A | N/A |
| Operations | Blocked | No operational requirements specified at all | Service owner, monitoring, logging, backup, support model all open | Operations |

## Delivery Workstreams and Todo List

- **Business analysis** — Functional baseline complete. Workflows and business rules documented. Out-of-scope items recorded for later features.
- **UX** — Page structure defined in TDD-001 §6. Page content and experience are deferred to F-002/F-003. Accessibility and browser support questions recorded.
- **Architecture** — TDD-001 provides the design. Architecture must validate production hosting (DEC-001) and data-at-rest encryption (DEC-002).
- **Security** — Identity and authorization requirements confirmed. Data classification, encryption and gateway trust model need confirmation.
- **Data** — Schema, constraints and indexes defined. Backup, retention and encryption are open.
- **Development** — Service scaffold, table creation, identity middleware and environment configuration. All technology choices mandated.
- **Testing** — API tests with in-memory SQLite, covering identity, data integrity and the five FRD acceptance criteria. No end-to-end tests.
- **DevOps** — Development environment ready. Production environment needs hosting platform decision and deployment mechanics.
- **Operations** — Service ownership, monitoring, logging, backup and support model all need definition before production.

## Handoff Contract

- **Product / BA** — Functional baseline (13 confirmed requirements), business rules (5), scope (in/out/future), acceptance criteria (5), success measures.
- **UX** — Two static pages defined in TDD-001 §6 (My leave at /, Pending requests at /hr). Desktop browser channel confirmed. Accessibility target and browser list open (questions 8-10).
- **Architect** — Architecture drivers: single process/container, SQLite + better-sqlite3, gateway identity, environment variable config, no migration tool. Open decisions: DEC-001 (production hosting), DEC-002 (encryption), DEC-004 (availability).
- **Security** — Identity model (X-User-Email, 401 fallback), authorization policy (HR-only endpoints), data sensitivity (employee leave data). Open: SEC-004 (encryption), SEC-006 (HR_EMAILS sensitivity), DEC-003 (data classification).
- **Developer** — Confirmed tech stack (Node.js 22, Hono, TypeScript, better-sqlite3). 13 functional requirements with acceptance criteria. 5 business rules. 1 integrity NFR with test. Environment variables: DATABASE_FILE, HR_EMAILS, PORT.
- **QA** — 5 FRD acceptance criteria. 13 functional requirements with acceptance criteria. TDD-001 §7 test scope (in-memory SQLite, no E2E). Measurable NFRs: NFR-INTEG-001, NFR-SEC-001. Test environment depends on deployment decisions.
- **DevOps** — Environments: development (npm run dev) and production (container). Configuration: DATABASE_FILE, HR_EMAILS, PORT. Open: production hosting platform, deployment mechanism, CI/CD (not planned).
- **Operations** — Service owner, monitoring, logging, alerting, runbooks, backup and support model all open. No operational requirements confirmed yet.

