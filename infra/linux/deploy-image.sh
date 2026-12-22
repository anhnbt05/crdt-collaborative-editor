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
inspection=''
activation_started=false
stage=prepare-release

cleanup() {
  local result=$?
  local preserve_recovery=false
  trap - EXIT INT TERM
  if [[ -n $inspection ]]; then
    docker rm "$inspection" >/dev/null 2>&1 || true
  fi
  if [[ $result -ne 0 && $activation_started == true ]]; then
    echo 'Activation failed; restoring the previous code, image reference and service. Persistent data is retained.' >&2
    if ! restore_deployment_state "$work"; then
      preserve_recovery=true
      echo "Rollback failed. Recovery files retained at $work; operator intervention is required." >&2
    fi
  fi
  if [[ $preserve_recovery == false ]]; then
    rm -rf -- "$work"
  fi
  if [[ $result -ne 0 ]]; then
    printf '\nSYNCWRITE_DEPLOY_FAILURE stage=%s exit=%s\n' "$stage" "$result" >&2
  fi
  exit "$result"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
capture_deployment_state "$work"
inspection=$(docker create --network none "$image")
docker cp "$inspection:/app/client" "$work/client"
docker cp "$inspection:/app/server" "$work/server"
docker cp "$inspection:/app/LICENSE" "$work/LICENSE"
[[ -z $(find "$work/client" "$work/server" -type l -print -quit) ]]
node "$directory/verify-release.mjs" "$work/client/dist/release.json" "$commit" "$SYNCWRITE_HOST"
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

# The SQL migration must succeed before stopping the current release. Destructive
# schema changes require a separate, reviewed rollout; this path only expands it.
stage=migrate-database
bash "$directory/migrate-container.sh" "$image"
stage=backup
if systemctl is-active --quiet syncwrite; then
  bash "$directory/backup.sh" /var/backups/syncwrite
fi
stage=activate-service
activation_started=true
systemctl stop syncwrite
install -m 0644 "$directory/syncwrite-container.service" /etc/systemd/system/syncwrite.service
printf '%s\n' "$image" > "$work/image-reference"
install -m 0600 "$work/image-reference" /etc/syncwrite/image-reference
ln -s "$release" "$work/activate-link"
mv -Tf "$work/activate-link" /opt/syncwrite/current
systemctl daemon-reload
systemctl start syncwrite
stage=verify-health
wait_for_health http://127.0.0.1:1234/healthz
wait_for_health http://127.0.0.1:1234/api/readiness
wait_for_health "https://$SYNCWRITE_HOST/healthz"
wait_for_health "https://$SYNCWRITE_HOST/api/readiness"
wait_for_health "https://$SYNCWRITE_HOST/api/auth/session"
curl --fail --silent --show-error --max-time 15 \
  "https://$SYNCWRITE_HOST/release.json?deployment=$commit" > "$work/public-release.json"
node "$directory/verify-release.mjs" "$work/public-release.json" "$commit" "$SYNCWRITE_HOST"
echo "Activated $image from $commit. Code rollback retains the current persistent data."
stage=save-rollback
save_rollback_state "$work"
