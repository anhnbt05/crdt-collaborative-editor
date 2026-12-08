#!/usr/bin/env bash
# Deploy an already verified image. The caller verifies its GitHub attestation before invoking this command.
set -Eeuo pipefail
directory=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=infra/linux/lib/container.sh
source "$directory/lib/container.sh"
load_container_config
image=${1:?Usage: deploy-image.sh GHCR_IMAGE_AT_DIGEST FULL_COMMIT_SHA}
commit=${2:?Usage: deploy-image.sh GHCR_IMAGE_AT_DIGEST FULL_COMMIT_SHA}
validate_image_reference "$image"
[[ $commit =~ ^[a-f0-9]{40}$ ]] || { echo 'A full source SHA is required.' >&2; exit 1; }
exec 9>/run/lock/syncwrite-deploy.lock
flock -n 9 || { echo 'Another deployment is in progress.' >&2; exit 1; }
mountpoint -q /var/lib/syncwrite
[[ -f /etc/systemd/system/syncwrite.service && -f /etc/syncwrite/server.env ]]
[[ $(stat -c %u /var/lib/syncwrite) == "$(id -u syncwrite)" ]]

# Pull/inspect/extract before interrupting the running application. No data mount is used for inspection.
docker pull "$image"
[[ $(docker image inspect --format '{{ index .Config.Labels "org.opencontainers.image.revision" }}' "$image") == "$commit" ]]
work=$(mktemp -d /opt/syncwrite/.deployment-XXXXXX)
inspection=$(docker create --network none "$image")
changed=false
capture_deployment_state "$work"

cleanup() {
  local result=$?
  trap - EXIT INT TERM
  docker rm "$inspection" >/dev/null 2>&1 || true
  if [[ $result -ne 0 && $changed == true ]]; then
    echo 'Activation failed; restoring the previous code, image reference and service. Persistent data is retained.' >&2
    restore_deployment_state "$work" || echo 'Rollback failed; operator intervention is required.' >&2
  fi
  rm -rf -- "$work"
  exit "$result"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
docker cp "$inspection:/app/client" "$work/client"
docker cp "$inspection:/app/server" "$work/server"
docker cp "$inspection:/app/LICENSE" "$work/LICENSE"
[[ -z $(find "$work/client" "$work/server" -type l -print -quit) ]]
node --input-type=module - "$work/client/dist/release.json" "$commit" "$SYNCWRITE_HOST" <<'NODE'
import { readFileSync } from 'node:fs';
const [manifest, commit, hostname] = process.argv.slice(2);
const release = JSON.parse(readFileSync(manifest, 'utf8'));
if (release.development !== false || release.buildId !== commit || release.siteUrl !== `https://${hostname}`) {
  throw new Error('Image source/origin does not match the approved deployment.');
}
NODE
release="/opt/syncwrite/releases/$commit"
if [[ -e $release ]]; then
  [[ -f $release/.image-reference && $(cat "$release/.image-reference") == "$image" ]] || {
    echo 'An immutable release already exists with different contents.' >&2; exit 1;
  }
else
  install -d -m 0755 "$work/release"
  mv "$work/client" "$work/server" "$work/LICENSE" "$work/release/"
  printf '%s\n' "$image" > "$work/release/.image-reference"
  chown -R root:root "$work/release"
  chmod -R a+rX "$work/release"
  mv -T "$work/release" "$release"
fi
cp -a --update=none "$release/client/dist/assets/." /srv/syncwrite/assets/

if systemctl is-active --quiet syncwrite; then bash "$directory/backup.sh" /var/backups/syncwrite; fi
changed=true
systemctl stop syncwrite
install -m 0644 "$directory/syncwrite-container.service" /etc/systemd/system/syncwrite.service
printf '%s\n' "$image" > "$work/image-reference"
install -m 0600 "$work/image-reference" /etc/syncwrite/image-reference
ln -s "$release" "$work/activate-link"
mv -Tf "$work/activate-link" /opt/syncwrite/current
systemctl daemon-reload
systemctl start syncwrite
curl --fail --silent --retry 20 --retry-connrefused --retry-delay 1 http://127.0.0.1:1234/healthz
curl --fail --silent --retry 3 --retry-delay 1 "https://$SYNCWRITE_HOST/healthz"
node --input-type=module - "$commit" "$SYNCWRITE_HOST" <<'NODE'
const [commit, hostname] = process.argv.slice(2);
const response = await fetch(`https://${hostname}/release.json`, { signal: AbortSignal.timeout(15000), cache: 'no-store' });
if (!response.ok) throw new Error(`Public release check returned ${response.status}`);
const release = await response.json();
if (release.buildId !== commit || release.siteUrl !== `https://${hostname}`) throw new Error('Public origin still serves a different release.');
NODE
echo "Activated $image from $commit. Code rollback retains the current persistent data."
save_rollback_state "$work"
