#!/usr/bin/env bash
# Run as the administrator, after mounting the data disk and installing the unit.
set -Eeuo pipefail
commit=${1:?Usage: deploy.sh FULL_COMMIT_SHA HOSTNAME}
hostname=${2:?Usage: deploy.sh FULL_COMMIT_SHA HOSTNAME}
[[ "$commit" =~ ^[a-f0-9]{40}$ ]] || { echo 'A full verified commit SHA is required.' >&2; exit 1; }
[[ "$hostname" =~ ^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$ && "$hostname" == *.* ]] || { echo 'Invalid hostname.' >&2; exit 1; }
[[ $EUID -ne 0 ]] || { echo 'Build as a non-root administrator; sudo is used only for activation.' >&2; exit 1; }
[[ $(node -p 'process.versions.node.split(".")[0]') == 22 ]] || { echo 'Node.js 22 required.' >&2; exit 1; }
[[ $(pnpm --version) == 10.34.1 ]] || { echo 'pnpm 10.34.1 required.' >&2; exit 1; }
mountpoint -q /var/lib/syncwrite || { echo 'Mount the managed data disk at /var/lib/syncwrite first.' >&2; exit 1; }
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
git clone --no-checkout https://github.com/anhnbt05/crdt-collaborative-editor.git "$work/source"
cd "$work/source"
git checkout --detach "$commit"
[[ $(git rev-parse HEAD) == "$commit" ]]
pnpm install --frozen-lockfile
pnpm audit --audit-level low
pnpm notices
pnpm test:unit
SITE_URL="https://$hostname" APP_BUILD_ID="$commit" pnpm build
release="/opt/syncwrite/releases/$commit"
[[ ! -e "$release" ]] || { echo 'Release already exists; use documented rollback or a new commit.' >&2; exit 1; }
sudo cp -a "$work/source" "$release"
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
