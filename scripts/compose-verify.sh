#!/usr/bin/env bash
#
# LeaveFlow local Compose verification (CAP-5).
#
# Executes the deployment runbook's first-deployment verification (step 6,
# minus the two gateway-dependent checks — those need the real gateway) plus
# the container-level checks this capability's spec requires, against a
# SCRATCH deployment only: its own compose project, its own .env, its own
# data directory and its own scratch files under `.verify-scratch/`. Every
# scratch resource — container, network, files — is removed on exit, and the
# marker row it writes lives only in the scratch data directory. This script
# never touches a real deployment and never deploys anything (ADR-003).
#
# Checks performed (mapped to the spec scenarios):
#   1. Image builds (docker compose build)               — "Image builds and runs"
#   2. Container becomes healthy; /healthz answers       — "Compose starts a healthy service"
#      {"status":"ok"} on the configured PORT
#   3. Anonymous request returns 401 {"code":"no_user"}  — runbook step 6 (401 without headers)
#   4. PID 1 is the node service; no other node process  — "One process per container"
#   5. Marker row persists across stop → remove →        — "Data outlives the container"
#      recreate against the same DATABASE_FILE
#   6. Recreate sequence (backup → stop → recreate →     — "Recreate sequence works"
#      verify), schema intact, backup non-trivial
#   7. Service restarts automatically when the process   — compose restart policy (NFR-AVAIL-001)
#      exits on its own
#   8. Schema check: CREATE TABLE leave_request DDL      — runbook step 6 (sqlite3 .schema)
#      incl. both CHECK constraints and both indexes
#
# Usage:  scripts/compose-verify.sh
# Env:    VERIFY_PORT (default 8099)   host port for the scratch deployment
#         VERIFY_PROJECT (default leaveflow-verify) compose project name
# Requires: Docker with Compose v2, bash, curl. `sqlite3` is used for check 8
# when present on the host; otherwise the DDL is read through the container's
# own better-sqlite3 binding.
set -euo pipefail

# Git Bash on Windows rewrites POSIX-looking arguments (e.g. /app/...) into
# Windows paths; the container paths handed to docker must stay POSIX. This
# variable only exists on MSYS — on Linux it is inert.
export MSYS_NO_PATHCONV=1

PORT="${VERIFY_PORT:-8099}"
COMPOSE_PROJECT="${VERIFY_PROJECT:-leaveflow-verify}"
SCRATCH_DIR="$PWD/.verify-scratch"
# Windows form of the scratch path for docker's command line: docker.exe needs
# a Windows path once MSYS path conversion is disabled above; bash builtins
# (mkdir, rm, cat, [ -s) keep using SCRATCH_DIR.
SCRATCH_WIN="$(cygpath -m "$SCRATCH_DIR" 2>/dev/null || echo "$SCRATCH_DIR")"
DATA_DIR="$SCRATCH_DIR/data"
DB_HOST_WIN="$(cygpath -m "$DATA_DIR/leaveflow.db" 2>/dev/null || echo "$DATA_DIR/leaveflow.db")"
HEALTH_TIMEOUT="${VERIFY_HEALTH_TIMEOUT:-120}"
RESTART_TIMEOUT="${VERIFY_RESTART_TIMEOUT:-90}"
COMPOSE=(docker compose --project-name "$COMPOSE_PROJECT" --env-file "$SCRATCH_WIN/.env" --file compose.yaml)

fail() { echo "FAIL: $*" >&2; exit 1; }
pass() { echo "PASS: $*"; }

cleanup() {
  # Remove every scratch resource. Never fatal.
  "${COMPOSE[@]}" down --remove-orphans >/dev/null 2>&1 || true
  rm -rf "$SCRATCH_DIR"
  echo "Cleanup: scratch deployment, network and files removed."
}
trap cleanup EXIT

cid() { "${COMPOSE[@]}" ps -q leaveflow; }

wait_healthy() { # $1 = timeout seconds, $2 = label
  local deadline=$(( $(date +%s) + $1 ))
  while [ "$(date +%s)" -lt "$deadline" ]; do
    if [ "$(docker inspect --format '{{.State.Health.Status}}' "$(cid)" 2>/dev/null || true)" = "healthy" ]; then
      return 0
    fi
    sleep 2
  done
  fail "container did not become healthy within $1s ($2)"
}

http_code() { # writes the body to a scratch file — `-o /dev/null` breaks under MSYS_NO_PATHCONV (curl exit 23)
  curl -s -o "$SCRATCH_WIN/http.body" -w '%{http_code}' "http://localhost:$PORT$1"
}

# ---------------------------------------------------------------- preconditions
command -v docker >/dev/null 2>&1 || fail "docker not found"
docker compose version >/dev/null 2>&1 || fail "docker Compose v2 not available"
command -v curl >/dev/null 2>&1 || fail "curl not found"

mkdir -p "$DATA_DIR"

cat > "$SCRATCH_DIR/.env" <<EOF
DATABASE_FILE=/data/leaveflow.db
HR_EMAILS=compose-verify-hr@verify.test
PORT=$PORT
DATA_DIR=$(cygpath -m "$SCRATCH_DIR" 2>/dev/null || echo "$SCRATCH_DIR")/data
EOF

# Scratch helper scripts, copied next to the container's node_modules and run
# with the container's own Node + better-sqlite3 (ESM — the app package sets
# "type": "module"). The marker row's employee_email is uniquely tagged with
# the project name so it is always discoverable.
cat > "$SCRATCH_DIR/verify-insert.js" <<'EOF'
import Database from "better-sqlite3";
const db = new Database(process.env.DATABASE_FILE);
const tag = process.env.VERIFY_TAG;
const r = db.prepare(
  "INSERT INTO leave_request (employee_email, employee_name, type, start_date, end_date, reason, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
).run(`compose-verify-${tag}@verify.test`, "Compose Verify", "annual", "2026-01-01", "2026-01-02", null, new Date().toISOString());
console.log("inserted id", Number(r.lastInsertRowid));
EOF

cat > "$SCRATCH_DIR/verify-check.js" <<'EOF'
import Database from "better-sqlite3";
const db = new Database(process.env.DATABASE_FILE);
const tag = process.env.VERIFY_TAG;
const marker = db.prepare(
  "SELECT id FROM leave_request WHERE employee_email = ?"
).get(`compose-verify-${tag}@verify.test`);
console.log("marker:", marker ? marker.id : "MISSING");
const table = db.prepare(
  "SELECT sql FROM sqlite_master WHERE type='table' AND name='leave_request'"
).get();
console.log("tableDDL:", table ? table.sql.replace(/\s+/g, " ") : "MISSING");
const indexes = db.prepare(
  "SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='leave_request' AND name LIKE 'idx_%'"
).all().map(r => r.name).sort();
console.log("indexes:", indexes.join(","));
EOF

cat > "$SCRATCH_DIR/verify-backup.js" <<'EOF'
import Database from "better-sqlite3";
const db = new Database(process.env.DATABASE_FILE);
// SQLite's own backup API against the live file — the runbook's backup method,
// complete and consistent including WAL contents.
await db.backup("/data/backups/leaveflow-verify.db");
console.log("backup written");
EOF

VERIFY_TAG="$COMPOSE_PROJECT"
export VERIFY_TAG

# ------------------------------------------------------------------- 1. build
echo "== 1. Building the image (runbook first-deployment step 3a) =="
"${COMPOSE[@]}" build >/dev/null
IMAGE_TAG="${IMAGE:-leaveflow:local}" # compose tags the built image with its `image:` name
NODE_VERSION=$(docker run --rm --entrypoint node "$IMAGE_TAG" --version)
case "$NODE_VERSION" in
  v22.*) pass "image builds; base Node $NODE_VERSION" ;;
  *) fail "image Node version is not v22: $NODE_VERSION" ;;
esac

# ------------------------------------------------- 2. up, healthy, health body
echo "== 2. Starting the scratch deployment (runbook step 5) =="
"${COMPOSE[@]}" up -d
[ "$(cid | wc -l)" = "1" ] || fail "compose started more than one container"
wait_healthy "$HEALTH_TIMEOUT" "initial start"
pass "one container starts and reports healthy"
HEALTH_BODY=$(curl -s -f "http://localhost:$PORT/healthz")
echo "$HEALTH_BODY" | grep -q '"status":"ok"' || fail "unexpected /healthz body: $HEALTH_BODY"
pass "/healthz answers {\"status\":\"ok\"} on port $PORT (runbook step 6)"

# --------------------------------------------------------- 3. 401 without headers
CODE=$(http_code /)
BODY=$(curl -s "http://localhost:$PORT/")
[ "$CODE" = "401" ] || fail "anonymous request to / returned $CODE, expected 401"
echo "$BODY" | grep -q '"code":"no_user"' || fail "anonymous body lacks no_user: $BODY"
CODE=$(http_code /api/me)
[ "$CODE" = "401" ] || fail "anonymous request to /api/me returned $CODE, expected 401"
pass "401 {\"code\":\"no_user\"} without identity headers (runbook step 6)"

# ------------------------------------------------------------- 4. one process
# docker top shows host-side PIDs (there the PPID is the containerd shim), so
# the single-process check runs inside the container's own PID namespace: PID
# 1 must be the service process itself (no init/supervisor in front), and no
# other process may be executing node.
CMDLINE=$(docker exec "$(cid)" sh -c 'tr "\0" " " </proc/1/cmdline')
case "$CMDLINE" in
  node\ dist/index.js*) ;;
  *) fail "PID 1 is not the service process (no init/supervisor may serve in front): '$CMDLINE'" ;;
esac
NODE_COUNT=$(docker exec "$(cid)" sh -c 'c=0; for p in /proc/[0-9]*; do case "$(readlink "$p/exe" 2>/dev/null)" in */node) c=$((c+1));; esac; done; echo $c')
[ "$NODE_COUNT" = "1" ] || fail "expected exactly 1 node process in the container, saw $NODE_COUNT"
pass "exactly one Node process, PID 1 = the service itself (no init/sidecars)"

# ------------------------------------------------------------- 5. marker row
"${COMPOSE[@]}" cp "$SCRATCH_WIN/verify-insert.js" leaveflow:/app/.compose-verify-insert.js >/dev/null
"${COMPOSE[@]}" exec -e VERIFY_TAG="$VERIFY_TAG" leaveflow node /app/.compose-verify-insert.js >/dev/null
pass "marker row created in the scratch database"

# --------------------------------------------- 6. recreate: backup→stop→recreate
echo "== 6. Recreate sequence (runbook update steps 2–5, minus gateway checks) =="
mkdir -p "$DATA_DIR/backups"
"${COMPOSE[@]}" cp "$SCRATCH_WIN/verify-backup.js" leaveflow:/app/.compose-verify-backup.js >/dev/null
"${COMPOSE[@]}" exec leaveflow node /app/.compose-verify-backup.js >/dev/null
[ -s "$DATA_DIR/backups/leaveflow-verify.db" ] || fail "backup file missing or empty"
pass "backup taken while the service runs (SQLite .backup API), non-trivial size"
"${COMPOSE[@]}" stop >/dev/null
"${COMPOSE[@]}" up -d --force-recreate
wait_healthy "$HEALTH_TIMEOUT" "recreate"
pass "recreated container healthy against the same DATABASE_FILE (no mixed-version window)"
"${COMPOSE[@]}" cp "$SCRATCH_WIN/verify-check.js" leaveflow:/app/.compose-verify-check.js >/dev/null
CHECK=$("${COMPOSE[@]}" exec -e VERIFY_TAG="$VERIFY_TAG" leaveflow node /app/.compose-verify-check.js)
echo "$CHECK" | grep -q '^marker: [0-9]' || fail "marker row lost across recreate: $CHECK"
pass "data persisted across stop/remove/recreate (marker row present)"

# ----------------------------------------------------- 7. schema DDL (runbook)
DDL_OK() {
  echo "$1" | grep -q "CREATE TABLE leave_request" &&
  echo "$1" | grep -q "CHECK (type IN" &&
  echo "$1" | grep -q "CHECK (status IN" &&
  echo "$1" | grep -q "CHECK (end_date >= start_date)"
}
if command -v sqlite3 >/dev/null 2>&1; then
  SCHEMA=$(sqlite3 "$DB_HOST_WIN" ".schema leave_request")
  if DDL_OK "$SCHEMA"; then
    pass "schema check via sqlite3 on the host (runbook verbatim)"
  else
    fail "sqlite3 .schema output incomplete: $SCHEMA"
  fi
  INDEXES=$(sqlite3 "$DB_HOST_WIN" "SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='leave_request' ORDER BY name")
else
  echo "$CHECK" | grep -q '^tableDDL: CREATE TABLE' || fail "leave_request DDL missing: $CHECK"
  SCHEMA=$(echo "$CHECK" | sed -n 's/^tableDDL: //p')
  INDEXES=$(echo "$CHECK" | sed -n 's/^indexes: //p')
fi
DDL_OK "$SCHEMA" || fail "leave_request DDL incomplete"
echo "$INDEXES" | grep -q "idx_leave_request_employee" || fail "employee index missing"
echo "$INDEXES" | grep -q "idx_leave_request_status" || fail "status index missing"
pass "CAP-2 DDL intact: table + check constraints + both indexes"

# ------------------------------- 8. automatic restart after the process exits
echo "== 8. Restart policy: the process dies, expect automatic recovery =="
# `docker compose kill` is a user stop — the unless-stopped policy
# deliberately does not restart that. What the policy must recover from is
# the process exiting on its own: SIGTERM the service's PID 1 from inside.
docker exec "$(cid)" sh -c 'kill 1'
wait_healthy "$RESTART_TIMEOUT" "restart after process exit"
[ "$(http_code /healthz)" = "200" ] || fail "/healthz not 200 after automatic restart"
pass "container restarted automatically after its process exited and is healthy again"

echo
echo "All compose verification checks passed."
