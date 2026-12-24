#!/usr/bin/env bash
# Restores a backup into a NEW, EMPTY database. Asks for the address so it stays out of your shell history.
# Usage: backup/restore.sh <backup file.age> [private key file]
set -euo pipefail
file=${1:?backup file}; private=${2:-$HOME/clinic-backup-key.txt}
url=${RESTORE_DATABASE_URL:-}
[ -n "$url" ] || { read -rsp "Address of the new, empty database: " url; echo; }
url=${url/-pooler./.}
n=$(psql "$url" -XAtq -c "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public'")
[ "$n" = 0 ] || { echo "That database already has $n tables. Create a new empty one; nothing was changed."; exit 1; }
age -d -i "$private" "$file" | gunzip | psql "$url" -Xq -v ON_ERROR_STOP=1 --single-transaction >/dev/null
echo "Restored $(psql "$url" -XAtq -c 'SELECT count(*) FROM entries') entries. Now set DATABASE_URL on Render to this database."
