#!/usr/bin/env bash
# Looks through every commit for things that must never be in Git. Prints where, never what.
set -euo pipefail
bad=0
files=$(git log --all --diff-filter=A --name-only --format= -- '*.env' '*.env.*' '*.pem' '*.p8' '*.p12' '*.jks' '*.keystore' '*service-account*.json' 'google-services.json' | grep -v '\.example$' | sort -u || true)
if [ -n "$files" ]; then echo "Committed at some point:"; echo "$files"; bad=1; fi
# Sample addresses, taken out before looking again: the guide's, and any on .test, a name nobody can own.
samples='s#//(USER:PASSWORD@|[^:/@ ]+:[^@/ ]+@[a-z0-9.-]+\.test([^a-z0-9.-]|$))##g'
keys='-----BEGIN [A-Z ]*PRIVATE KEY|AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{30,}|xox[bap]-[A-Za-z0-9-]{20,}|hooks\.slack\.com/services/T[A-Z0-9]+/|AIza[0-9A-Za-z_-]{35}|(mongodb(\+srv)?|postgres(ql)?)://[^:/ @$<{]+:[^@ $<{*]{6,}@|atsk_[0-9a-f]{40,}|(DARAJA_CONSUMER_SECRET|DARAJA_PASSKEY|DARAJA_SECURITY_CREDENTIAL|AT_API_KEY|S3_SECRET_KEY|SESSION_PEPPER|ADMIN_SERVICE_TOKEN|ADMIN_SESSION_SECRET|MPESA_CALLBACK_SECRET)=[^ $<]{12,}'
found=$(git log --all --format=%h | while read -r c; do git grep -nIE -e "$keys" "$c" -- ':!scripts/check-secrets.sh' || true; done |
  sed -E "$samples" | { grep -E -e "$keys" || true; } | cut -d: -f1,2 | sort -u)
if [ -n "$found" ]; then echo "Looks like a key, in:"; echo "$found"; bad=1; fi
[ $bad = 0 ] && echo "Nothing found in $(git rev-list --all --count) commits."
exit $bad
