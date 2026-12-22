#!/usr/bin/env bash
# Inputs are supplied by azure-deploy.sh from its validated main-branch checkout.
set -Eeuo pipefail
: "${image:?}" "${commit:?}" "${marker:?}" "${tools_archive:?}"
stage=install-tools
work=$(mktemp -d)
cleanup() {
  local result=$?
  trap - EXIT
  rm -rf -- "$work"
  if [[ $result -ne 0 ]]; then
    printf '\nSYNCWRITE_DEPLOY_FAILURE stage=%s exit=%s\n' "$stage" "$result" >&2
  fi
  exit "$result"
}
trap cleanup EXIT
printf '%s' "$tools_archive" | base64 --decode | tar -xz -C "$work" --no-same-owner --no-same-permissions
exec 9>/run/lock/syncwrite-deploy.lock
flock -n 9 || { echo 'Another deployment is in progress.' >&2; exit 1; }
bash "$work/install-container-deployment.sh"
flock -u 9
exec 9>&-
stage=activate-image
bash /usr/local/libexec/syncwrite/deploy-image.sh "$image" "$commit"
printf '\n%s\n' "$marker"
