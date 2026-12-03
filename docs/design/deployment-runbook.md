# LeaveFlow Deployment Runbook — Docker Compose on a Single Server (F-001)

| Field | Value |
|---|---|
| Audience | The LeaveFlow team, executing deployments by hand |
| Mode | **Manual deployment** — IRIS produces the code and this runbook; the team runs every step. There is no CI pipeline and no IRIS-driven deployment (team decision, 2026-12-03) |
| Authority | ADR-003 (`docs/adrs/003-deployment-topology-compose-single-server.md`) records these decisions; this document operationalizes them |
| Scope | First deployment and every subsequent update of the production service. Development needs none of this — developers run `npm run dev` locally (FR-011) |

The decisions recorded here are the team's own, from the deployment intake of 2026-12-03: Docker Compose on a single server, recreate rollout, production-only environment, OS-level disk encryption, 99.9% availability target, gateway-assigned address.

## Preconditions

Before the first deployment, all of these must be true. **IRIS never handles credentials or server access** — everything below is done by the team, on the team's infrastructure.

1. **A server** running Docker Engine + Docker Compose v2, reachable by the team (SSH or equivalent).
2. **The OS disk (or at least the data volume) is encrypted** — see [Encryption at rest](#encryption-at-rest). This must be enabled **before** the first start creates the database file; encrypting afterwards does not protect what was already written.
3. **The network gateway is in front of the service**, configured to:
   - terminate TLS (SEC-005) and expose the service at the **gateway-assigned address** (team decision — no custom domain work);
   - **strip or overwrite any client-supplied `X-User-Email` / `X-User-Name` header**, then set the authenticated user's values on every request. This is the control that makes the identity model safe (ADR-001 threat model, RSK-004). If the gateway cannot strip inbound headers, do not deploy — every user could impersonate anyone, including HR officers.
4. **The HR officer email list** — HR supplies the production `HR_EMAILS` value before the first start (DEC-005: set as an environment variable at deployment time). Without it, nobody is an HR officer and HR endpoints will refuse everyone (that is the designed behaviour, not a bug).
5. **The built image** — produced by the build stage of this run (Dockerfile in the repository root). Either built on the server from a fetched source snapshot, or pushed to a registry the server can pull from — the team's choice; both paths appear below.
6. **A named human approves the release** — see [Release approval](#release-approval-guidance) before any production start or update.

## Environment configuration

The service reads exactly three environment variables at start-up (FR-010):

| Variable | Meaning | Production value (example) |
|---|---|---|
| `DATABASE_FILE` | Path of the SQLite file | `/data/leaveflow.db` (on the encrypted disk) |
| `HR_EMAILS` | Comma-separated HR officer emails | `alice@company.example,bob@company.example` |
| `PORT` | Port the service listens on inside the container | `8080` |

Setup:

1. On the server, next to `compose.yaml`, create a `.env` file containing the three values (compose interpolates it into the container environment):

   ```
   DATABASE_FILE=/data/leaveflow.db
   HR_EMAILS=alice@company.example,bob@company.example
   PORT=8080
   ```

2. Restrict its permissions: `chmod 600 .env`. It is **sensitive configuration** (SEC-006): role escalation if leaked (RSK-003). Never commit it, never paste it into chat or tickets, never log it. (The service itself never logs it — employee emails and names are absent from logs by design.)
3. `HR_EMAILS` uses exact string matching per entry (surrounding whitespace trimmed, case-sensitive). Changes take effect on the next restart — updating the list is a normal update, not an emergency.

## First deployment

In order. Steps 1–4 happen before the service exists on the disk.

1. **Verify encryption** (below) — must be active on the volume that will hold `/data`.
2. **Create the data directory** on the encrypted disk, e.g. `sudo mkdir -p /data && sudo chown <docker-user> /data`. The service creates the database file itself at start-up; the directory must exist and be writable.
3. **Get the image onto the server** — either
   - build in place: from the project root, `docker compose build`, or
   - pull: `docker pull <registry>/leaveflow:<tag>` (adjust `compose.yaml`'s `image:` accordingly).
4. **Set the `.env` file** as above.
5. **Start**: `docker compose up -d`. Compose starts one container (`restart: unless-stopped`) with a healthcheck against `/healthz`.
6. **Verify** (the deployment gate — do not skip):
   - `docker compose ps` shows the container healthy;
   - `curl -f http://localhost:8080/healthz` → `{"status":"ok"}`;
   - **through the gateway**, without headers: a request to any page/API returns **401 `no_user`** — proves the gateway is reaching the service and anonymous access is blocked;
   - **through the gateway**, with a real user: the gateway's identity headers resolve — a request as an HR officer's email shows `isHr: true` via `GET /api/me`, a non-HR user shows `false`;
   - the SQLite file exists at `DATABASE_FILE` and contains the `leave_request` table with the check constraint and both indexes (the run's start-up behaviour, RS-004): `sqlite3 /data/leaveflow.db ".schema leave_request"`.
7. Record the deployed image tag and date somewhere durable (the team's own changelog) — it is the rollback target for the next update.

## Updating the service (recreate strategy)

Recreate means: the old container is fully stopped before the new one starts. There is never a mixed-version window against the database — that is why this strategy is safe with a single SQLite file and no migration tool (ADR-003). Expect a short downtime; the steps are ordered so the slow parts (backup, image pull) happen **before** the stop, keeping the window to seconds.

1. **Release approval** (below) is recorded for this update.
2. **Back up the database** (mandatory, every time — RSK-001):
   - Safest: `docker compose stop` is *not* needed yet — use SQLite's own backup API against the live file: `sqlite3 /data/leaveflow.db ".backup '/data/backups/leaveflow-<date>.db'"`. Note: WAL mode keeps recent writes in `leaveflow.db-wal`; the `.backup` command produces a complete, consistent copy including them. Do **not** just copy the main file while the service runs.
   - Verify the backup exists and is non-trivial in size.
3. **Pull/build the new image** (step 3 of first deployment) — while the old version still serves.
4. **Stop and recreate**:

   ```
   docker compose stop
   docker compose up -d
   ```
   (or `docker compose up -d --force-recreate` after changing only the `.env`).
5. **Verify** exactly as in first deployment step 6: healthy container, `/healthz` 200, 401 without headers through the gateway, identity resolves, schema intact.
6. **Rollback**, if verification fails: `docker compose stop`; restore the database from the backup taken in step 2 (it predates the update, so any writes made between backup and stop are lost — that is the recreate trade-off, minutes of writes, and why updates should be short); start the previous image tag: `docker compose up -d` with `image:` set to the old tag; re-verify.

## Encryption at rest

Team decision (DEC-002): **OS-level disk encryption**. The SQLite file, its WAL sidecars (`-wal`, `-shm`) and any backups on the same volume are then all encrypted without touching the application stack (ADR-002 explains why SQLite built-in encryption was rejected — better-sqlite3 ships neither SEE nor SQLCipher, and a custom build forks the mandated stack).

- **Linux server (typical): LUKS/dm-crypt** on the data volume or the whole disk, unlocked at boot (key file or passphrase per the team's security policy). Enable **before** the first start (Precondition 2).
- **Windows Server: BitLocker** on the data volume, recovery key escrowed per the team's policy.
- Verify before first start: on Linux, `lsblk -o NAME,FSTYPE` shows `crypto_LUKS` on the data device; on Windows, `manage-bde -status` shows the volume as protection on.
- Backups stay protected only if they live on an encrypted volume too — if backups leave the server (offsite), encrypt the backup archive in transit and at rest.
- If the disk was not encrypted before the database was created: stop the service, enable encryption, and treat the pre-encryption file's exposure window as an incident to assess — do not assume it is fine.

## Availability (99.9% target)

Team decision (DEC-004): **99.9% monthly uptime** — a budget of about **43 minutes of downtime per month**. What counts against it, on this topology:

- **Server/host maintenance and reboots** — the largest expected contributor; schedule them and keep them inside the budget.
- **Recreate windows during updates** — seconds each, if the runbook's ordering is followed; several updates per month fit comfortably.
- **Container crashes** — `restart: unless-stopped` plus the `/healthz` healthcheck restarts the container automatically; the recovery gap is seconds to the healthcheck interval.
- **Gateway outages** — the service is unreachable if the gateway is down even when the container is healthy (ADR-001); the gateway team's availability is part of the user-perceived number.

Minimum practice to honour the target:

1. **Probe**: an external uptime probe (the team's choice of tool, even a scheduled script off-server) hitting `GET https://<gateway-address>/healthz` every minute; `/healthz` is deliberately unauthenticated for exactly this.
2. **Alert**: the probe alerts a named person when the endpoint fails for N consecutive minutes. Who that person is remains an open operational ownership question (TDD open questions) — until named, the team collectively.
3. **Track**: record downtime and reason per incident; monthly, compare the sum against the 43-minute budget. A month over budget is a signal to revisit the topology (a second server or a managed platform is the ADR-003 escalation path), not to quietly re-baseline.
4. After any unexpected restart, check `docker compose logs` for the structured start-up line and any failure-path log — the service logs structured JSON to stdout.

## Release approval guidance

The intake answer "approve at each environment" does not map to an IRIS ladder here — the team deploys manually and there is one deployable environment. Its intent is carried as this rule:

**Every production start or update is preceded by a recorded human approval**: a code review approval of the change, plus Product Owner sign-off that it may go to production. Record who approved, when, and what was deployed (the team's changelog from first deployment step 7 doubles as this record). This matches the baseline policy that a named human approves every production deployment — in a manual world, the approval happens before the human runs `docker compose up -d`, and the runbook entry is its evidence.

## Security checklist (verify at every deployment/update)

- [ ] Gateway strips/overwrites client-supplied `X-User-*` headers (ADR-001, RSK-004) — re-verify whenever gateway configuration changes
- [ ] Container port is bound to the server's internal interface only — the gateway is the sole ingress; the service is not directly reachable from user networks
- [ ] `.env` exists, has `600` permissions, is uncommitted, and its values never appear in logs or tickets
- [ ] Disk encryption active on the data volume (and on backup storage)
- [ ] Backup for this update exists and is verified
- [ ] `/healthz` answers 200; pages/API return 401 `no_user` without identity headers through the gateway
- [ ] Deployed image tag and date recorded, with the approval record

## Troubleshooting

| Symptom | Likely cause / action |
|---|---|
| Container exits at start | Config failure — check `docker compose logs` for the structured error (bad `DATABASE_FILE` path, unwritable data directory, missing variable) |
| Everything returns 401 `no_user` through the gateway | Gateway is not injecting `X-User-Email` — gateway configuration (ASM-001); also check it isn't stripping its own injected headers |
| `/healthz` 200 but pages/API 401 directly on the server | Expected: only `/healthz` is unauthenticated; direct access without headers is refused by design |
| 404 on `GET /` and `GET /hr` | Expected in this run — the static page files arrive with F-002/F-003 (the serving scaffold is what F-001 delivers) |
| Database locked errors | A write is blocking longer than `busy_timeout` (5 s); check for a second process holding the file (there must be exactly one service instance) |
| Role flag wrong after an HR change | `HR_EMAILS` is read at start-up — update `.env` and recreate (update step 4); exact-match rule: check spelling/case against the resolved email |
