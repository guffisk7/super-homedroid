#!/bin/sh
# For GitHub Actions (registration.yml): an empty APK of this app with $SNIPPET in assets/adi-registration.properties,
# signed with the release key from $SIGNING_KEYS, in the folder $1. With REHEARSE set, a throwaway key signs it.
set -eu
umask 077
root=$(cd "$(dirname "$0")/.." && pwd)
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
tools=$(ls -d "$ANDROID_HOME"/build-tools/* | sort -V | tail -1)
platform=$(ls -d "$ANDROID_HOME"/platforms/android-* | sort -V | tail -1)
id=$(sed -n 's/.*applicationId = .*"\([^"]*\)"$/\1/p' "$root/app/build.gradle.kts") # the last one on the line: not the camera test's
[ -n "$id" ] || { echo "no applicationId in app/build.gradle.kts" >&2; exit 1; }

# Exactly the snippet: no spaces or line ends around it.
snippet=$(printf %s "${SNIPPET:-}" | tr -d '\r\n' | sed 's/^[[:space:]]*//; s/[[:space:]]*$//')
[ -n "$snippet" ] || { echo "the snippet is empty" >&2; exit 1; }
mkdir -p "$work/assets" "$1"
printf %s "$snippet" > "$work/assets/adi-registration.properties"
cat > "$work/AndroidManifest.xml" <<XML
<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="$id" android:versionCode="1" android:versionName="registration">
  <uses-sdk android:minSdkVersion="26" android:targetSdkVersion="35"/>
  <application android:label="Super Homedroid registration" android:hasCode="false"/>
</manifest>
XML
"$tools/aapt2" link -o "$work/plain.apk" -I "$platform/android.jar" --manifest "$work/AndroidManifest.xml" -A "$work/assets"
"$tools/zipalign" -f 4 "$work/plain.apk" "$work/aligned.apk"

if [ -n "${REHEARSE:-}" ]; then sh "$root/tools/make-keys.sh" --quiet "$work/keys"; else sh "$root/tools/unpack-keys.sh" "$work/keys"; fi
out="$1/super-homedroid-registration.apk"
"$tools/apksigner" sign --ks "$work/keys/release.p12" --ks-key-alias super-homedroid \
  --ks-pass "file:$work/keys/release-password.txt" --out "$out" "$work/aligned.apk"

# Is it what the console will look for?
[ "$(unzip -p "$out" assets/adi-registration.properties)" = "$snippet" ] || { echo "the snippet did not arrive in the APK" >&2; exit 1; }
"$tools/aapt2" dump packagename "$out"
"$tools/apksigner" verify --print-certs "$out" | grep "SHA-256 digest" | grep -v "public key"
