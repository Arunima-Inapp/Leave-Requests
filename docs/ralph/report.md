# LeaveFlow F-001 Build Report — Service, Database and Environments

**Run:** `run_20261209T061920` · **Track:** full · **Integration branch:** `plan-v1`
**Requirement:** `docs/requirement/service-database-environments.md`
**Design:** `docs/design/service-database-environments.md` + `docs/design/deployment-runbook.md`, ADRs under `docs/adrs/`

All five capabilities selected for this run completed, were observed COMPLETE by the OpenSpec observer, and were archived and merged into `plan-v1`.

## Completed items

| Item | Capability | Branch | Commit | Tasks | Final test receipt |
|---|---|---|---|---|---|
| CAP-1 | Project Scaffold, Configuration and Service Process | `change/cap-1-project-scaffold-configuration-and-service-process` | `806c1f4` | 5/5 | `tr_20261209T064028Z_524e1a98` — 10/10 passed |
| CAP-2 | SQLite Data Layer and Schema | `change/cap-2-sqlite-data-layer-and-schema` | `dde8f07` | 9/9 | `tr_20261209T072016Z_e3debc93` — 28/28 passed |
| CAP-3 | Identity Middleware and GET /api/me | `change/cap-3-identity-middleware-and-get-api-me` | `19e0e4b` | 7/7 | `tr_20261209T074733Z_72395242` — 40/40 passed |
| CAP-4 | Static Page Serving Scaffold | `change/cap-4-static-page-serving-scaffold` | `642c3f4` | 6/6 | `tr_20261209T075954Z_6668d605` — 45/45 passed |
| CAP-5 | Containerization and Manual-Deployment Artifacts | `change/cap-5-containerization-and-manual-deployment-artifacts` | `49fa9e4` (merged as `4c80d1f`) | 8/8 | `tr_20261209T091631Z_822f968c` — 45/45 passed |

Every capability: change proposed and strict-validated, IRIS test receipt `passed` (only outcome `passed`, no known-failure waivers were needed anywhere), observer verdict COMPLETE, archived non-interactively under `openspec/changes/archive/2026-12-09-<slug>/`, and merged `--no-ff` into `plan-v1`. Item branches were kept after merging; nothing was pushed (no remote interaction of any kind). The suite grew monotonically 10 → 28 → 40 → 45 executed tests; no test shrinkage occurred.

## Blocked and skipped items

- **Blocked:** none.
- **Skipped:** none.

## Spec rewrites

**None.** No capability's OpenSpec change required a specification rewrite — `specRewrites` is empty for all five items. The context pack for CAP-5 noted "no requirement heading matched AVAIL-001"; NFR-AVAIL-001 is a non-functional identifier in the design's NFR table rather than a requirement-document heading, and its substance (restart policy + `/healthz` healthcheck) is carried in the shipped `compose.yaml` and covered by the capability's requirement coverage section. No defect.

## Demo / seed data reconciliation

**Clean.** No capability in this run ships a human-facing demo or seed dataset:

- Every `### Demonstrates Reference Scenarios` section is "Not applicable" (CAP-1, CAP-4, CAP-5) or demonstrates the reference scenarios **through the test suite itself** (CAP-2: RS-004 via in-memory SQLite; CAP-3: RS-001..003 via header fixtures), not via a persisted shared dataset.
- `git ls-files` shows no committed seed, demo, fixture, `.db` or `.sqlite` files. The development database (`data/leaveflow.db`) is gitignored and excluded from the Docker build context via `.dockerignore`.
- CAP-5's `scripts/compose-verify.sh` writes its persistence-test rows only into a scratch database under `.verify-scratch/` and removes the directory on exit via a trap; the compose verification left no scratch resources behind.

## UI design contract

No UI design contract exists for this run (`docs/design/ui-inventory.md` absent; no `ui` state fields on any item) — F-001 deliberately delivers no page content, only the static serving scaffold. No `ralph-ui-capability` work applied.

## Environment restoration

- The Node.js junction `C:\nvm4w\nodejs` was restored to the operator's machine default **v20.19.5** by direct junction recreation (removed and recreated against `C:\Users\Arunima\AppData\Local\nvm\v20.19.5`; `node --version` → `v20.19.5`). The Node 22 install used for this build remains side-by-side at `...\nvm\v22.23.5`, per the recorded provisioning decision — never `nvm use`, no default alias changed. The project pins its stack with `.nvmrc` (`22`); developers switch locally when working on it.

## Noticed but deliberately left alone

- `plan-v1` is ahead of `origin/plan-v1` and intentionally not pushed — pushing and PRs are outside the build loop; publication is the team's step.
- `docs/design/deployment-runbook.md` steps that require the real corporate gateway (TLS termination, header-stripping verification, gateway smoke test) are the network team's preconditions per ADR-001/ADR-003; CAP-5 verified everything verifiable locally and recorded the rest as runbook preconditions.
- OpenSpec version in use (1.15.0) matches what the run recorded (`run.openspecVersion`); no finding.
- Backup retention/loss-window and full monitoring remain open operations questions (TDD open questions), owned by the team, not by this build.
