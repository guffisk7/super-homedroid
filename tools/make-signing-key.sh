#!/bin/sh
# Makes the key that signs Super Homedroid releases. Run it once, on your own computer:
#
#   sh tools/make-signing-key.sh            # writes ~/super-homedroid-release.jks
#   sh tools/make-signing-key.sh /some/dir  # or another folder outside the repository
#
# Needs keytool (part of any JDK). Android only installs an update signed with the same key, so
# back up the .jks file and its password somewhere safe: nobody can recover them.
set -eu
umask 077

repo=$(cd "$(dirname "$0")/.." && pwd)
dir=$(cd "${1:-$HOME}" && pwd)
jks="$dir/super-homedroid-release.jks"
props="$repo/keystore.properties"
alias=super-homedroid

command -v keytool > /dev/null || { echo "keytool not found: install a JDK (21 or newer) first" >&2; exit 1; }
for f in "$jks" "$props"; do
  [ ! -e "$f" ] || { echo "$f already exists; not replacing it" >&2; exit 1; }
done

pass=$(LC_ALL=C tr -dc 'A-Za-z0-9' < /dev/urandom | head -c 32)
export pass
keytool -genkeypair -keystore "$jks" -storetype PKCS12 -alias "$alias" -keyalg RSA -keysize 4096 \
  -validity 10950 -dname "CN=Super Homedroid" -storepass:env pass -keypass:env pass

# Local release builds read this file; git ignores it.
path="$jks"
if command -v cygpath > /dev/null; then path=$(cygpath -m "$jks"); fi
printf 'storeFile=%s\nstorePassword=%s\nkeyAlias=%s\nkeyPassword=%s\n' "$path" "$pass" "$alias" "$pass" > "$props"

cat << END

Key:      $jks
Password: in $props (ignored by git)

Back up both now. To let GitHub Actions sign releases, add the secrets (needs the gh tool):

  base64 < "$jks" | tr -d '\n' | gh secret set HOMEDROID_KEYSTORE_B64
  sed -n 's/^storePassword=//p' keystore.properties | tr -d '\n' | gh secret set HOMEDROID_KEYSTORE_PASSWORD
  sed -n 's/^keyPassword=//p' keystore.properties | tr -d '\n' | gh secret set HOMEDROID_KEY_PASSWORD
  printf %s $alias | gh secret set HOMEDROID_KEY_ALIAS
END
