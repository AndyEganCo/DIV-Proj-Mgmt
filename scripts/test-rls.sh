#!/usr/bin/env bash
# Runs the Supabase migrations and the row level security tests on a throwaway local Postgres.
# Needs Postgres 15+ binaries (initdb, pg_ctl, psql) on PATH or in /usr/lib/postgresql/*/bin.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
BIN="$(dirname "$(command -v initdb 2>/dev/null || ls -d /usr/lib/postgresql/*/bin/initdb | tail -1)")"
DIR="$(mktemp -d)"
PORT=54330
RUN=""
if [ "$(id -u)" = "0" ]; then chown postgres "$DIR"; RUN="su postgres -c"; fi
run() { if [ -n "$RUN" ]; then $RUN "$*"; else bash -c "$*"; fi; }
cleanup() { run "$BIN/pg_ctl -D $DIR/data -m immediate stop" >/dev/null 2>&1 || true; rm -rf "$DIR"; }
trap cleanup EXIT
run "$BIN/initdb -D $DIR/data -A trust -U postgres" >/dev/null
run "$BIN/pg_ctl -D $DIR/data -o '-p $PORT -k $DIR' -l $DIR/log start -w" >/dev/null
PSQL="psql -h $DIR -p $PORT -U postgres -d postgres -v ON_ERROR_STOP=1 -q"
$PSQL -f "$ROOT/supabase/tests/supabase_stub.sql"
for f in "$ROOT"/supabase/migrations/*.sql; do
  # The first migration changes a function Supabase creates itself
  grep -q "rls_auto_enable" "$f" && continue
  $PSQL -f "$f"
done
$PSQL -f "$ROOT/supabase/tests/rls_test.sql"
$PSQL -f "$ROOT/supabase/tests/schedule_rls_test.sql"
$PSQL -f "$ROOT/supabase/tests/photos_rls_test.sql"
$PSQL -f "$ROOT/supabase/tests/profile_rls_test.sql"
$PSQL -f "$ROOT/supabase/tests/email_test.sql"
$PSQL -f "$ROOT/supabase/tests/admin_audit_rls_test.sql"
$PSQL -f "$ROOT/supabase/tests/deactivate_rls_test.sql"
$PSQL -f "$ROOT/supabase/tests/issue_assignee_rls_test.sql"
$PSQL -f "$ROOT/supabase/tests/issue_mention_rls_test.sql"
$PSQL -f "$ROOT/supabase/tests/issue_delete_rls_test.sql"
$PSQL -f "$ROOT/supabase/tests/staff_view_rls_test.sql"
$PSQL -f "$ROOT/supabase/tests/status_reports_rls_test.sql"
$PSQL -f "$ROOT/supabase/tests/feature_requests_rls_test.sql"
$PSQL -f "$ROOT/supabase/tests/meeting_rls_test.sql"
$PSQL -f "$ROOT/supabase/tests/notifications_rls_test.sql"
$PSQL -f "$ROOT/supabase/tests/checklists_rls_test.sql"
$PSQL -f "$ROOT/supabase/tests/checklist_editing_rls_test.sql"
$PSQL -f "$ROOT/supabase/tests/rfis_rls_test.sql"
$PSQL -f "$ROOT/supabase/tests/purchasing_rls_test.sql"
$PSQL -f "$ROOT/supabase/tests/project_emails_rls_test.sql"
$PSQL -f "$ROOT/supabase/tests/outside_portal_rls_test.sql"
$PSQL -f "$ROOT/supabase/tests/project_team_rules_rls_test.sql"
$PSQL -f "$ROOT/supabase/tests/sync_deletes_rls_test.sql"
$PSQL -f "$ROOT/supabase/tests/live_schedule_rls_test.sql"
