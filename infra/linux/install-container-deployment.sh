#!/usr/bin/env bash
# Install reviewed operational files; this does not switch the running service or pull a release.
set -Eeuo pipefail
[[ $EUID -eq 0 ]] || { echo 'Run with sudo.' >&2; exit 1; }
directory=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
mountpoint -q /var/lib/syncwrite
id syncwrite >/dev/null
command -v node >/dev/null
if ! command -v docker >/dev/null; then
  apt-get update
  apt-get install -y docker.io
fi
systemctl enable --now docker
install -d -m 0755 /usr/local/libexec/syncwrite/lib
install -m 0755 "$directory/run-container.sh" "$directory/deploy-image.sh" "$directory/migrate-container.sh" "$directory/rollback-container.sh" "$directory/backup.sh" /usr/local/libexec/syncwrite/
install -m 0644 "$directory/verify-release.mjs" /usr/local/libexec/syncwrite/
install -m 0644 "$directory/lib/container.sh" "$directory/lib/release.mjs" /usr/local/libexec/syncwrite/lib/
install -m 0644 "$directory/syncwrite-container.service" /usr/local/libexec/syncwrite/
if [[ ! -e /etc/syncwrite/deployment.env ]]; then
  install -m 0600 "$directory/deployment.env.example" /etc/syncwrite/deployment.env
fi
if [[ -e /etc/syncwrite/server.env ]]; then
  [[ -f /etc/syncwrite/server.env && ! -L /etc/syncwrite/server.env && $(stat -c %u /etc/syncwrite/server.env) == 0 ]] || {
    echo 'server.env must be a regular root-owned file.' >&2; exit 1;
  }
  chmod 0600 /etc/syncwrite/server.env
fi
echo 'Deployment tooling installed. Review /etc/syncwrite/deployment.env; the running application has not been switched.'
