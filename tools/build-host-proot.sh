#!/usr/bin/env bash
# Builds the app's own proot (same source and patches as native/build-proot.sh) for this Linux PC, for
# tools/store-smoke.mjs. A distribution's proot lacks the patches and fails on newer kernels.
#
#   sudo apt-get install -y build-essential libtalloc-dev
#   tools/build-host-proot.sh /some/dir     # writes /some/dir/proot
set -euo pipefail
out="$(cd "${1:?usage: tools/build-host-proot.sh <dir>}" && pwd)"
native="$(cd "$(dirname "$0")/../native" && pwd)"
# One place for the version: native/build-proot.sh, with versions.env on top as in native/build-all.sh.
value() { sed -n "s/^$1=\"\${$1:-\(.*\)}\"\$/\1/p" "$native/build-proot.sh"; }
version="$(value PROOT_VERSION)" sum="$(value PROOT_SHA256)"
[[ -n "$version" && -n "$sum" ]] || { echo "Can't read the proot version from native/build-proot.sh" >&2; exit 1; }

work="$(mktemp -d)"
cd "$work"
curl -fsSL --retry 3 -o proot.tar.gz "https://github.com/termux/proot/archive/v$version.tar.gz"
echo "$sum  proot.tar.gz" | sha256sum -c --quiet
tar -xzf proot.tar.gz
cd "proot-$version/src"
sed -i '1i #include <string.h>' extension/ashmem_memfd/ashmem_memfd.c
# Some C libraries have SYS_SECCOMP as an enum, which proot's fallback clashes with: use its value instead.
sed -i '/define SYS_SECCOMP 1/d' compat.h
sed -i 's/== SYS_SECCOMP)/== 1)/' tracee/event.c
for p in "$native"/patches/proot-*.patch; do patch -s -p1 -d .. < "$p"; done
export CPPFLAGS="-DARG_MAX=131072 -DVERSION=\\\"$version\\\""
make -j"$(nproc)" proot > "$work/make.log" 2>&1 || { tail -30 "$work/make.log" >&2; exit 1; }
cp proot "$out/proot"
echo "Built proot $version in $out"
