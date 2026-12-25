#!/bin/sh
# Makes the key that signs the app store's list (store/README.md). Run it once, on your own computer:
#
#   sh tools/make-store-key.sh            # writes ~/super-homedroid-store.pem
#   sh tools/make-store-key.sh /some/dir  # or another folder outside the repository
#
# Needs openssl. This is not the key that signs releases, so losing it is not the end: run this again,
# which adds the new public key beside the old one, and release an app update.
set -eu
umask 077

repo=$(cd "$(dirname "$0")/.." && pwd)
dir=$(cd "${1:-$HOME}" && pwd)
key="$dir/super-homedroid-store.pem"
public="$repo/app/src/main/assets/store-keys.pem"

command -v openssl > /dev/null || { echo "openssl not found: install it first" >&2; exit 1; }
[ ! -e "$key" ] || { echo "$key already exists; not replacing it" >&2; exit 1; }

openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -out "$key" 2> /dev/null
openssl pkey -in "$key" -pubout >> "$public"
chmod 644 "$public"

cat << END

Private key: $key (keep it to yourself and back it up)
Public key:  added to app/src/main/assets/store-keys.pem; commit that file

To let GitHub Actions sign the list, add the private key as a secret (needs the gh tool):

  gh secret set STORE_KEY < "$key"
END
