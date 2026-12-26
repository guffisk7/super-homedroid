#!/bin/sh
# For GitHub Actions: writes the keys in $SIGNING_KEYS (tools/make-keys.sh) to the folder $1 as release.p12,
# release-password.txt and store.pem, and tells GitHub to hide the password in logs.
set -eu
umask 077
[ -n "${SIGNING_KEYS:-}" ] || { echo "the secret SIGNING_KEYS is missing: run tools/make-keys.sh (README, Release)" >&2; exit 1; }
mkdir -p "$1"
all=$(printf %s "$SIGNING_KEYS" | tr -d ' \r\n' | openssl base64 -d -A)
part() { printf '%s\n' "$all" | sed -n "s/^$1=//p"; }
[ -n "$(part keystore)" ] && [ -n "$(part password)" ] && [ -n "$(part store)" ] || { echo "SIGNING_KEYS is not what tools/make-keys.sh made: copy it again" >&2; exit 1; }
[ -z "${GITHUB_ACTIONS:-}" ] || echo "::add-mask::$(part password)"
part password | tr -d '\n' > "$1/release-password.txt"
part keystore | openssl base64 -d -A > "$1/release.p12"
part store | openssl base64 -d -A > "$1/store.pem"
