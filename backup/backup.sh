#!/usr/bin/env bash
# Dumps the database, proves the dump restores, then encrypts it. Runs as root in the postgres:18 image.
# Usage: BACKUP_DATABASE_URL=... backup.sh <output folder>
set -euo pipefail
out=${1:?output folder}
key=$(dirname "$0")/public-key.txt
fail() { echo "::error::$*"; exit 1; }

[ -n "${BACKUP_DATABASE_URL:-}" ] || fail "Add the BACKUP_DATABASE_URL secret in GitHub: Settings > Secrets and variables > Actions"
grep -q '^age1' "$key" 2>/dev/null || fail "backup/public-key.txt is missing: run backup/setup.sh"
url=${BACKUP_DATABASE_URL/-pooler./.} # pg_dump needs Neon's direct address
[ -z "${GITHUB_ACTIONS:-}" ] || echo "::add-mask::$url"

work=$(mktemp -d)
chmod 755 "$work"
stop() { gosu postgres pg_ctl -D "$work/pg" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$work"; }
trap stop EXIT
counts() { psql "$@" -XAtq -v ON_ERROR_STOP=1 -c "SELECT (SELECT count(*) FROM entries), (SELECT count(*) FROM adjustments)"; }

echo "Dumping..."
before=$(counts "$url")
# Sign-in sessions are left out: they are short-lived and shouldn't outlive the database.
pg_dump "$url" --no-owner --no-privileges --exclude-table-data=sessions > "$work/dump.sql"
after=$(counts "$url")

echo "Restoring into a temporary database..."
install -d -o postgres "$work/pg" "$work/sock"
gosu postgres initdb -D "$work/pg" -A trust >/dev/null
gosu postgres pg_ctl -D "$work/pg" -w -l "$work/sock/log" -o "-c listen_addresses='' -k $work/sock" start >/dev/null
test_db=(-h "$work/sock" -U postgres -d restored)
createdb -h "$work/sock" -U postgres restored
psql "${test_db[@]}" -Xq -v ON_ERROR_STOP=1 --single-transaction -f "$work/dump.sql" >/dev/null

restored=$(counts "${test_db[@]}")
IFS='|' read -r e0 a0 <<<"$before"; IFS='|' read -r e1 a1 <<<"$after"; IFS='|' read -r e a <<<"$restored"
# Someone may be working during the dump, so the copy must lie between the two counts.
{ ((e0 <= e && e <= e1)) && ((a0 <= a && a <= a1)); } || fail "Restored counts are wrong: entries $e (expected $e0-$e1), adjustments $a (expected $a0-$a1)"
drift=$(psql "${test_db[@]}" -XAtq -v ON_ERROR_STOP=1 -c "SELECT count(*) FROM (SELECT l.id FROM lots l
  JOIN entries e ON e.lot_id = l.id JOIN ledger g ON g.entry_id = e.id GROUP BY l.id
  HAVING l.on_hand <> sum(CASE WHEN g.type IN ('issue','wastage','count_out') THEN -g.qty ELSE g.qty END)) x")
[ "$drift" = 0 ] || fail "Stock and history disagree for $drift batches"
if psql "${test_db[@]}" -Xq -v ON_ERROR_STOP=1 -c "UPDATE entries SET amount = amount + 1" >/dev/null 2>&1 && ((e > 0)); then
  fail "The restored copy lost its protection against edits"
fi

mkdir -p "$out"
file="$out/clinic-$(date -u +%Y-%m-%d-%H%M).sql.gz.age"
gzip -9 < "$work/dump.sql" | age -R "$key" -o "$file"
echo "Backup verified: $e entries, $a adjustments, $(du -h "$file" | cut -f1) encrypted"
