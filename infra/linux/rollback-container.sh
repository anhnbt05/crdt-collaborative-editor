#!/usr/bin/env bash
# Restore the previous service/image/frontend together, including the first migration from standalone Node.
set -Eeuo pipefail
directory=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=infra/linux/lib/container.sh
source "$directory/lib/container.sh"
load_container_config
exec 9>/run/lock/syncwrite-deploy.lock
flock -n 9 || { echo 'Another deployment is in progress.' >&2; exit 1; }
mountpoint -q /var/lib/syncwrite
[[ -f /etc/syncwrite/rollback-state.tar ]]
work=$(mktemp -d /opt/syncwrite/.rollback-XXXXXX)
rollback_started=false
cleanup() {
  local result=$?
  local preserve_recovery=false
  trap - EXIT INT TERM
  if [[ $result -ne 0 && $rollback_started == true ]]; then
    if ! restore_deployment_state "$work/current"; then
      preserve_recovery=true
      echo "Recovery failed. Recovery files retained at $work; operator intervention is required." >&2
    fi
  fi
  if [[ $preserve_recovery == false ]]; then
    rm -rf -- "$work"
  fi
  exit "$result"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
mkdir "$work/current" "$work/previous"
capture_deployment_state "$work/current"
tar -tf /etc/syncwrite/rollback-state.tar > "$work/entries"
if grep -Eqv '^(previous\.service|previous\.release|previous\.image)$' "$work/entries"; then
  echo 'Unexpected rollback archive entries.' >&2
  exit 1
fi
tar -xf /etc/syncwrite/rollback-state.tar -C "$work/previous"
[[ -f $work/previous/previous.service && -f $work/previous/previous.release ]]
if systemctl is-active --quiet syncwrite; then
  bash "$directory/backup.sh" /var/backups/syncwrite
fi
rollback_started=true
restore_deployment_state "$work/previous"
curl --fail --silent --retry 3 --retry-delay 1 "https://$SYNCWRITE_HOST/healthz"
save_rollback_state "$work/current"
echo 'Previous service, image and frontend restored. Persistent data was not rolled back.'
