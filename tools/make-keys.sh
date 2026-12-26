#!/bin/sh
# Makes the two keys of Super Homedroid, once, on your own computer, and packs them for GitHub Actions:
#
#   sh tools/make-keys.sh                 # in ~/super-homedroid-keys; on Windows: double-click tools/make-keys.cmd
#   sh tools/make-keys.sh --quiet <dir>   # in another folder, without the questions (a rehearsal uses this)
#
# release.p12   signs the app. Android installs an update only if it is signed with the same key: whoever loses it can
#               never update an installed copy again, and whoever gets hold of it can publish updates in your name.
# store.pem     signs the app store's list (store/README.md). This one can be replaced with an app update.
#
# Needs only openssl, which Git for Windows brings along. Run it again to copy the same keys once more: it never
# replaces a key. Nothing leaves this computer by itself.
set -eu
umask 077
quiet=; [ "${1:-}" != --quiet ] || { quiet=1; shift; }
dir="${1:-$HOME/super-homedroid-keys}"
command -v openssl > /dev/null || { echo "openssl not found: install it first" >&2; exit 1; }
# Git Bash would turn "/CN=..." into a Windows path.
export MSYS2_ARG_CONV_EXCL='/CN='
mkdir -p "$dir"
cd "$dir"

if [ ! -e release.p12 ]; then
  openssl rand -hex 24 | tr -d '\r\n' > release-password.txt
  PASS=$(cat release-password.txt); export PASS
  openssl req -x509 -newkey rsa:4096 -sha256 -days 10950 -subj "/CN=Super Homedroid" -passout env:PASS -keyout new.pem -out new.crt 2> /dev/null
  openssl pkcs12 -export -name super-homedroid -inkey new.pem -in new.crt -passin env:PASS -passout env:PASS -out release.p12.new
  rm -f new.pem new.crt
  mv release.p12.new release.p12
fi
[ -e store.pem ] || { openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -out store.pem.new 2> /dev/null; mv store.pem.new store.pem; }

# Read back what was written before anyone relies on it.
PASS=$(cat release-password.txt); export PASS
print=$(openssl pkcs12 -in release.p12 -passin env:PASS -nokeys 2> /dev/null | openssl x509 -noout -fingerprint -sha256 | sed 's/.*=//')
openssl pkcs12 -in release.p12 -passin env:PASS -nocerts -nodes 2> /dev/null | openssl pkey -noout
openssl pkey -in store.pem -noout
[ -n "$print" ]

{ printf 'password=%s\nkeystore=' "$PASS"; openssl base64 -A -in release.p12; printf '\nstore='; openssl base64 -A -in store.pem; echo; } | openssl base64 -A > github-secret.txt
cat > READ-ME.txt << END
The keys of Super Homedroid. Keep this whole folder private, and keep a copy of it somewhere that is not this computer
(a USB stick in a drawer, or a password manager that takes files). Without release.p12 and release-password.txt you can
never update an app that people have already installed.

Fingerprint of the release key (SHA-256, not a secret):
$print
END

[ -z "$quiet" ] || { echo "$print"; exit 0; }
repo=guffisk7/super-homedroid
echo
echo "  Both keys are in: $dir"
echo "  Release key: $print"
echo
echo "  1. Back up"
echo "     Copy that whole folder to a USB stick or into your password manager. If this computer breaks and there"
echo "     is no copy, installed apps can never be updated again."
echo
echo "  2. Let GitHub sign releases"
copy=
if command -v clip.exe > /dev/null; then copy=clip.exe; elif command -v pbcopy > /dev/null; then copy=pbcopy; fi
if [ -n "$copy" ]; then
  "$copy" < github-secret.txt
  echo "     The secret is on your clipboard. Never paste it into a chat or an e-mail, only into GitHub:"
else
  echo "     Copy the one line in $dir/github-secret.txt. Never paste it into a chat or an e-mail, only into GitHub:"
fi
echo
echo "       Name:    SIGNING_KEYS"
echo "       Secret:  paste (Ctrl+V)"
echo "       then press  Add secret"
echo
url="https://github.com/$repo/settings/secrets/actions/new"
printf '  Press Enter to open the page: '; read -r _ || true
if command -v explorer.exe > /dev/null; then explorer.exe "$url" || true; elif command -v open > /dev/null; then open "$url"; elif command -v xdg-open > /dev/null; then xdg-open "$url"; fi
echo "  $url"
printf '  Done? Press Enter to empty the clipboard: '; read -r _ || true
[ -z "$copy" ] || printf ' ' | "$copy"
if command -v explorer.exe > /dev/null; then explorer.exe "$(cygpath -w "$dir")" || true; fi
echo "  The folder to back up is open now."
