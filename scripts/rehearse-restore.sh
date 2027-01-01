#!/usr/bin/env bash
# Use an unprivileged Linux account with PostgreSQL binaries in PATH.
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
export PGHOST=$(mktemp -d /tmp/eve-restore.XXXXXXXX)
export PGDATA="$PGHOST/db" PGUSER=$(id -un) PGDATABASE=postgres
unset PGHOSTADDR PGSERVICE PGSERVICEFILE PGOPTIONS
initdb -A trust --no-locale -E UTF8 >/dev/null
pg_ctl -l "$PGHOST/log" -o "-k $PGHOST -h ''" -w start
trap 'pg_ctl -m fast -w stop' EXIT
sql(){ psql -X -q -v ON_ERROR_STOP=1 "$@"; }
sql -c "CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;"
sql -f supabase/migrations/20261214*.sql
sql -f supabase/migrations/20261228000100*.sql
sql -f supabase/repair-history.sql
sql -f tests/database/history-recovery.sql
sql -f tests/database/payment-integrity.sql
sql -c "INSERT INTO users(name,email) VALUES ('Recovery','synthetic@example.invalid')"
pg_dump -Fc -f "$PGHOST/synthetic.dump"
createdb recovered
pg_restore -e -d recovered "$PGHOST/synthetic.dump"
export PGDATABASE=recovered
sql -f tests/database/payment-integrity.sql
sql -f tests/database/history-recovery.sql
test "$(sql -Atc "select count(*) from users where email='synthetic@example.invalid'")" = 1
echo "Verified synthetic PostgreSQL restore in $PGHOST"
