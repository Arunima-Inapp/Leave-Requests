# Tasks

## 1. Scaffold

- [x] 1.1 Create `package.json` (name `leaveflow`, Node 22 `engines` pin, `.nvmrc` with `22`, dependencies `hono` and `better-sqlite3`, devDependencies `typescript` and `tsx` at their current stable versions, scripts `dev`/`start`/`build`/`test`) and verify `npm install` succeeds
- [x] 1.2 Create `tsconfig.json` compiling `src/` with strict TypeScript and verify `npm run build` emits `dist/` without errors

## 2. Configuration and logging

- [x] 2.1 Implement `src/config.ts` (read `DATABASE_FILE`, `HR_EMAILS`, `PORT`; dev defaults `PORT=3000`, `DATABASE_FILE=data/leaveflow.db`, `HR_EMAILS=""`; trimmed exact-match HR list; create missing `DATABASE_FILE` parent directory; one validated exported object) and verify with unit tests: explicit values honoured, defaults when unset, parent directory created
- [x] 2.2 Implement `src/logger.ts` structured JSON logger (start-up, per-request, failure helpers; `HR_EMAILS` redacted to presence/count; no employee emails/names ever logged) and verify with a test that the start-up line contains a redacted HR field and no raw `HR_EMAILS` value

## 3. Service process

- [x] 3.1 Implement `src/index.ts` entry point: load config (DB open slot left for CAP-2), mount Hono app, register `GET /healthz` → `200 {"status":"ok"}` unauthenticated, listen on `PORT`, emit one structured redacted start-up line; on unusable configuration log a structured JSON error and exit non-zero; verify via tests (healthz 200 without headers; start-up log emitted) and a manual `npm run dev` + `curl -H "X-User-Email: dev@company.example" localhost:3000/healthz` check

## Workflow follow-up

- Run the full test suite and archive the change after all tasks are complete.
