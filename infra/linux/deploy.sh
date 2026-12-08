#!/usr/bin/env bash
# Activate a trusted CI artifact; do not build or run tests on the small VM.
set -Eeuo pipefail
commit=${1:?Usage: deploy.sh FULL_COMMIT_SHA HOSTNAME ARTIFACT_DIRECTORY}
hostname=${2:?Usage: deploy.sh FULL_COMMIT_SHA HOSTNAME ARTIFACT_DIRECTORY}
artifact=$(realpath "${3:?Usage: deploy.sh FULL_COMMIT_SHA HOSTNAME ARTIFACT_DIRECTORY}")
[[ "$commit" =~ ^[a-f0-9]{40}$ ]] || { echo 'A full verified commit SHA is required.' >&2; exit 1; }
[[ "$hostname" =~ ^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$ && "$hostname" == *.* ]] || { echo 'Invalid hostname.' >&2; exit 1; }
[[ $EUID -ne 0 ]] || { echo 'Run as a non-root administrator; sudo is used only for activation.' >&2; exit 1; }
[[ $(node -p 'process.versions.node.split(".")[0]') == 22 ]] || { echo 'Node.js 22 required.' >&2; exit 1; }
mountpoint -q /var/lib/syncwrite || { echo 'Mount the managed data disk at /var/lib/syncwrite first.' >&2; exit 1; }
[[ -f "$artifact/server/dist/server.mjs" && -f "$artifact/client/dist/index.html" && -f "$artifact/LICENSE" ]] || { echo 'Incomplete runtime-build artifact.' >&2; exit 1; }
[[ -z $(find "$artifact" -type l -print -quit) ]] || { echo 'Artifact must not contain symlinks.' >&2; exit 1; }
node --input-type=module - "$artifact/client/dist/release.json" "$commit" "$hostname" <<'NODE'
import { readFileSync } from 'node:fs';
const [manifest, commit, hostname] = process.argv.slice(2);
const release = JSON.parse(readFileSync(manifest, 'utf8'));
if (release.development !== false || release.buildId !== commit || release.siteUrl !== `https://${hostname}`) {
  throw new Error('Artifact commit/origin mismatch. Build the exact reviewed commit with the actual SITE_URL.');
}
NODE
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
mkdir -m 0755 "$work/release"
mkdir -p "$work/release/client" "$work/release/server"
cp -a "$artifact/client/dist" "$work/release/client/dist"
cp -a "$artifact/server/dist" "$work/release/server/dist"
cp "$artifact/LICENSE" "$work/release/LICENSE"
release="/opt/syncwrite/releases/$commit"
[[ ! -e "$release" ]] || { echo 'Release already exists; use documented rollback or a new commit.' >&2; exit 1; }
sudo cp -a "$work/release" "$release"
sudo chown -R root:root "$release"
sudo cp -an "$release/client/dist/assets/." /srv/syncwrite/assets/
previous=$(readlink -f /opt/syncwrite/current || true)
sudo ln -s "$release" /opt/syncwrite/current.next
sudo mv -Tf /opt/syncwrite/current.next /opt/syncwrite/current
if sudo systemctl restart syncwrite && curl --fail --silent --retry 10 --retry-connrefused --retry-delay 1 http://127.0.0.1:1234/healthz; then
  echo "Activated $commit. Verify HTTPS/WSS and multi-client editing before announcing the demo."
else
  if [[ -n "$previous" ]]; then
    sudo ln -s "$previous" /opt/syncwrite/current.rollback
    sudo mv -Tf /opt/syncwrite/current.rollback /opt/syncwrite/current
    sudo systemctl restart syncwrite
  fi
  echo 'Health check failed. Previous code restored when available; data has not been rolled back.' >&2
  exit 1
fi
