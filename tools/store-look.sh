#!/bin/sh
# What a store definition needs to know about container images: digest, processors, size and how they start.
# Needs skopeo and jq (GitHub's runners have both). Pass image references; "image:?" lists its newest version tags.
#
#   sh tools/store-look.sh ghcr.io/owner/app:1.2 "docker.io/owner/other:?"
set -eu
for ref in "$@"; do
  echo "== $ref"
  case $ref in
    *:\?) skopeo list-tags "docker://${ref%:?}" | jq -r '.Tags[]' | grep -E '^v?[0-9]{1,4}\.[0-9]+' | sort -V | tail -n 12 | tr '\n' ' '; echo; continue ;;
  esac
  if ! skopeo inspect --raw "docker://$ref" > look.json; then echo "not found"; continue; fi
  echo "digest sha256:$(sha256sum look.json | cut -d' ' -f1)"
  jq -r 'if .manifests then "platforms " + ([.manifests[].platform | select(.os == "linux") | .architecture + (.variant // "")] | join(" ")) else "one platform only" end' look.json
  skopeo inspect --override-os linux --override-arch arm64 "docker://$ref" | jq -r '"arm64 download " + ((([.LayersData[].Size] | add) / 1000000 | floor) | tostring) + " MB, " + (.Created | tostring)'
  skopeo inspect --config --override-os linux --override-arch arm64 "docker://$ref" | jq -c '.config | {Entrypoint, Cmd, WorkingDir, User, Env}'
done
rm -f look.json
