#!/usr/bin/env bash
set -Eeuo pipefail
directory=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=infra/linux/lib/container.sh
source "$directory/lib/container.sh"
load_container_config
image=$(cat /etc/syncwrite/image-reference)
validate_image_reference "$image"
mountpoint -q /var/lib/syncwrite
exec /usr/bin/docker run --name syncwrite --init \
  --user "$(id -u syncwrite):$(id -g syncwrite)" \
  --read-only --cap-drop ALL --security-opt no-new-privileges \
  --pids-limit 128 --memory 512m --memory-swap 512m \
  --tmpfs /tmp:rw,nosuid,nodev,noexec,size=16777216 \
  --publish 127.0.0.1:1234:1234 \
  --mount type=bind,source=/var/lib/syncwrite,target=/var/lib/syncwrite \
  --env-file /etc/syncwrite/server.env \
  --env CRDT_ADDRESS=0.0.0.0 --env CRDT_PORT=1234 --env CRDT_DATA_DIR=/var/lib/syncwrite \
  --env NODE_ENV=production --env NODE_OPTIONS=--max-old-space-size=384 \
  --log-driver json-file --log-opt max-size=10m --log-opt max-file=3 \
  "$image"
