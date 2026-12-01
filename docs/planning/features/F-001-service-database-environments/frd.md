# F-001: LeaveFlow service, database and environments

The LeaveFlow API service runs end to end: a single Node.js 22 + Hono + TypeScript process serves the static web pages and talks to a SQLite file, the `leave_request` table is created at start-up with its check and indexes, and the gateway identity (X-User-Email / X-User-Name with a `401 no_user` fallback) and the HR-officer flag from `HR_EMAILS` are resolved on every request. Configuration comes from environment variables, and both the development (`npm run dev`, identity headers set by hand) and production environments exist.

| Kind | Wave | Priority | Size / risk | Estimate |
|---|---|---|---|---|
| setup | 1 | must | M / Standard | 1 day of IRIS run time (excludes approvals and working hours) |

## Requirements covered

- BRD-001 §3: In scope is a desktop-browser web application for one company covering annual, sick and unpaid leave; sign-in, balances, holidays, payroll, email and line-manager approval are out of scope.
- BRD-001 §6: Decided requests cannot be edited or deleted.
- BRD-001 §8: The network gateway provides each user's email and display name.
- BRD-001 §8: The list of HR officers' email addresses is known in advance and changes rarely.
- TDD-001 §2: Browser (plain HTML + JS) → API service (Node.js 22, Hono, TypeScript) → SQLite file (`better-sqlite3`).
- TDD-001 §2: One process, one container. No background jobs and no build step for the pages.
- TDD-001 §3: The gateway sets X-User-Email and X-User-Name on every request; the API returns 401 no_user when the email is missing.
- TDD-001 §3: A user is an HR officer when their email is in the comma-separated HR_EMAILS environment variable.
- TDD-001 §4: The leave_request table (with check `end_date >= start_date`, index `(employee_email, created_at desc)` and index `(status, created_at)`) is created at start-up if it does not exist; no migration tool.
- TDD-001 §4: Status changes are a single conditional UPDATE ... WHERE status = 'pending', so a decided request cannot change again.
- TDD-001 §8: Configuration by environment variables DATABASE_FILE, HR_EMAILS, PORT.
- TDD-001 §8: Environments: development (npm run dev, setting the identity headers by hand) and production.

## Source requirements

- BRD-001-R001
- BRD-001-R009
- BRD-001-R010
- BRD-001-R011
- BRD-001-R012
- BRD-001-R013
- TDD-001-R001
- TDD-001-R002
- TDD-001-R003
- TDD-001-R004
- TDD-001-R005
- TDD-001-R006
- TDD-001-R019
- TDD-001-R020

## Why these belong together

- The service scaffold, the SQLite table and the environment configuration change the same thing together: none of them can be shown working without the others — there is no running service without the table and no deployable environment without the configuration.
- The identity middleware and the HR role check cannot be tested without the running service they live in.
- The conditional-update guarantee (TDD-001 §4) is part of the same data layer as the table it protects and is verified by the same tests.

## Acceptance criteria

- Starting the service creates the `leave_request` table if it does not exist, with the stated columns, check and indexes.
- A request without an X-User-Email header receives `401` with code `no_user`; a request with the header resolves the user's email, name and HR-officer flag from `HR_EMAILS`.
- The service serves static pages and answers HTTP on the configured `PORT`; `DATABASE_FILE` selects the SQLite file.
- `npm run dev` runs the development environment with identity headers set by hand; a production configuration exists, one process, one container, no background jobs and no page build step.
- A decided request cannot be changed by a second status update (the conditional `UPDATE ... WHERE status = 'pending'` refuses it).

## Applicable NFRs

- BRD-001 §6: Decided requests cannot be edited or deleted (data-integrity guarantee, verified by test).

## Out of scope

- Any leave-request endpoint behaviour (F-002, F-003) and the web pages themselves — this FRD only stands the service, table, identity and environments up.
- Sign-in, balances and accruals, public holidays, payroll integration, email notifications, line-manager approval (BRD-001 §3, out of scope for the whole project).
- CI: neither source states a CI pipeline, so none is planned.

## Depends on

- Nothing — this is the setup FRD everything else builds on.

## Provides

- A running API service (Node.js 22, Hono, TypeScript) serving static pages.
- The SQLite `leave_request` table with schema, check and indexes, created at start-up.
- Identity middleware: X-User-Email / X-User-Name resolution, `401 no_user`, and the HR-officer flag from `HR_EMAILS`.
- Configuration (DATABASE_FILE, HR_EMAILS, PORT) and development and production environments.

## Estimate evidence

- Signals: 12 requirements; 1 entity (leave_request table); 2 assumptions that would change the FRD if wrong (gateway identity, HR_EMAILS list); 1 integrity NFR with its own test.
- Existing code: none — new project, no baseline.
- Assumptions: none outstanding beyond the two recorded source assumptions.

## Verdict

ready
