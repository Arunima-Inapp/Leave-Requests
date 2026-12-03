# ADR-003. Deployment topology: Docker Compose on a single server, recreate rollout, manual deployment

## Status
Proposed

## Context

The requirement baseline left production hosting open (DEC-001, "Open for architecture decision": manual Docker, container orchestrator, or PaaS), with the deployment strategy (release planning) also open. On **2026-12-03 the human answered the deployment intake**, settling these decisions and one more fact that changes the pipeline's shape: the team deploys **themselves — IRIS produces the design, code and a written deployment runbook, and does not deploy**.

The team's recorded decisions:

| Question | Answer |
|---|---|
| Deployment mode | **Manual** — the team runs container start/updates by hand; no IRIS-driven deployment |
| Where the service runs | **Docker Compose on a single company server** — one command starts/updates the service; the SQLite file lives on the server's disk |
| Rollout strategy | **Recreate** — stop the old container, start the new one; safe with a single SQLite file |
| Environment ladder | **Production-only** (development is `npm run dev` on a developer machine, not a deployed environment) |
| User-facing address | **Platform/gateway-assigned name** (no custom domain work in scope) |
| Data at rest | **OS-level disk encryption** (DEC-002: option a) |
| Availability target | **99.9%** (DEC-004: option a) |

The intake answer on approval policy ("approve at each environment") does not map to an IRIS ladder here — there is no IRIS-driven ladder — so it is carried as guidance for the team's manual release process (Consequences, and the runbook's release-approval section). The baseline policy `production-deploy-human-approval` is satisfied by this same guidance: a named human approves every production update before it runs.

The baseline policy makes an ADR mandatory for any deployment-topology decision; this ADR is that record. The executable instructions live in `docs/design/deployment-runbook.md`, which operationalizes exactly the decisions recorded here.

## Decision

LeaveFlow deploys as **a single container managed by Docker Compose on one company server**, updated with a **recreate** strategy, **by the team manually** following the runbook. Specifically:

- **Environment ladder**: production only. Development runs on a developer machine (`npm run dev`, identity headers set by hand — FR-011) and is not a deployed environment. There is no staging; QA validates against a production-like local Compose configuration rather than a hosted one.
- **Rollout: recreate.** An update is: back up the SQLite file → stop the old container → pull/build the new image → start the new container → verify `/healthz` and a gateway smoke test. The old version never runs alongside the new one, which is what makes this safe with a single SQLite file and a schema with no migration tool: there is never a mixed-version window against one database.
- **Configuration**: `DATABASE_FILE`, `HR_EMAILS`, `PORT` injected via the compose environment (from a server-side `.env` file with restricted permissions, never committed). The SQLite file lives on a bind-mounted host directory on the **OS-encrypted disk** (LUKS on Linux / BitLocker on Windows Server), so employee leave data is encrypted at rest (SEC-004, DEC-002) without modifying the mandated SQLite stack (see ADR-002 for why application-level encryption was rejected).
- **Resilience primitives within one server**: `restart: unless-stopped`, a compose `healthcheck` against `GET /healthz`, and the gateway in front as the sole ingress (ADR-001).
- **Availability target: 99.9% monthly** (≈ ≤ 43 minutes downtime/month), measured by the team's uptime probes against `/healthz` through the gateway. This target is honest about the topology: one server means server maintenance, host reboots and recreate windows all count against the budget, and the runbook's monitoring section tells the team how to track it.
- **No CI pipeline, no IRIS-driven deploy.** The build stage delivers the Dockerfile, compose file, `.env.example` and the runbook; every deployment and update is a human-executed procedure.

## Alternatives Considered

| Option | Why not chosen |
|---|---|
| PaaS hosting (Render/Railway/Heroku — DEC-001 option c, the requirement document's own recommendation) | The team chose self-hosting on their own server (2026-12-03 intake); a PaaS also hosts the SQLite file on infrastructure the team does not control the encryption of, weakening the OS-level-encryption decision |
| Container orchestrator (ECS/GKE/EKS) | Operational overhead disproportionate to a single-service internal app; multi-node orchestration buys nothing for a single-file, single-writer database |
| Blue-green rollout | Needs two live instances or a traffic-splitting router; both are wrong against a single SQLite file (split-brain writes) and a single-instance mandate |
| Canary rollout | Same objection — requires concurrent versions sharing live state; disproportionate for an internal tool with recreate-sized downtime tolerance |
| `rolling` via Compose scale-up | Compose cannot safely run two app instances against one SQLite file with WAL without coordination; rejected as effectively blue-green with extra risk |
| SQLite built-in encryption instead of OS-level | better-sqlite3 ships neither SEE nor SQLCipher; a custom native build forks the mandated stack (ADR-002). OS-level encryption covers the DB file, WAL sidecars and any backup stored on the same volume |
| 99.99% availability | Would require redundant servers/regions and shared storage — a different architecture entirely (DEC-004 option b); disproportionate for an internal app whose fallback process today is a spreadsheet |
| Custom domain for the user address | The team chose the gateway-assigned name; no DNS/TLS work is in scope (TLS terminates at the existing gateway, SEC-005) |

## Consequences

- **A single server is a single point of failure.** Server loss loses availability until restored and, without a backup, loses data (RSK-001). The runbook therefore makes backups a hard step (before every update, plus a schedule) and lists restore as a procedure. Backup retention/loss-window remains an open operations decision (TDD open questions).
- **Recreate means a short downtime per update** — acceptable within the 99.9% budget if updates are minutes, not hours; the runbook's steps are ordered to keep the window small (backup and image pull happen *before* the stop).
- **Manual deployment shifts discipline to people, not pipelines**: the runbook is the control. Its checklist (gateway header stripping verified, `.env` permissions, encryption verified, smoke test) is the deployment gate; skipping steps has no pipeline to catch it. The team's "approve at each environment" answer is implemented as: **each production update is preceded by a recorded human approval** (code review + Product Owner sign-off), satisfying `production-deploy-human-approval` in the manual world.
- **The schema-immigration constraint is sharper here**: with recreate and no migration tool, a schema change must be shipped as a compatible step (the trigger in ADR-002) because there is no staging environment to rehearse it on — or the runbook's backup-restore path is the undo.
- **Availability accounting is the team's job**: nothing alerts them automatically in this design; the runbook's minimal probe-and-alert pattern is the floor, and full monitoring is an open operations question.

## Related
- Requirement(s): FR-010, FR-011, FR-012, SEC-004, SEC-005, SEC-006, NFR-AVAIL-001; DEC-001, DEC-002, DEC-004, DEC-005; risks RSK-001, RSK-004
- Depends on: ADR-001 (single ingress via gateway; the container must not be published directly), ADR-002 (the SQLite file's location, WAL sidecars and backup semantics)
- Supersedes / Superseded by: none
- Operationalized by: `docs/design/deployment-runbook.md`
