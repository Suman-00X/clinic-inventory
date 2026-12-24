#!/usr/bin/env bash
# One-time setup on your own computer: creates the encryption key and saves the database address in GitHub.
set -euo pipefail
cd "$(dirname "$0")"
private=${CLINIC_BACKUP_KEY:-$HOME/clinic-backup-key.txt}
command -v age-keygen >/dev/null || { echo "First install the encryption tool: brew install age"; exit 1; }
if [ -e "$private" ]; then echo "Using the existing key: $private"
else (umask 077; age-keygen -o "$private" 2>/dev/null); echo "Created the private key: $private"; fi
age-keygen -y "$private" > public-key.txt
echo "Saved backup/public-key.txt (safe to commit)."
if [ "${1:-}" != --key-only ]; then
  echo; echo "Paste the Neon database address and press Enter (it stays hidden):"
  gh secret set BACKUP_DATABASE_URL -R Suman-00X/clinic-inventory
fi
echo; echo "IMPORTANT: copy $private to a password manager and one other safe place."
echo "Without it, no backup can ever be opened. Never commit it or send it to anyone."
