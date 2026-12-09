#!/usr/bin/env bash
# Administrator-only cold backup; destination must be outside the data directory.
set -Eeuo pipefail
[[ $EUID -eq 0 ]] || { echo 'Run with sudo.' >&2; exit 1; }
destination=${1:?Usage: sudo backup.sh /absolute/backup/directory}
[[ "$destination" == /* ]] || { echo 'Destination must be absolute.' >&2; exit 1; }
install -d -m 0700 "$destination"
destination=$(realpath "$destination")
[[ "$destination" != /var/lib/syncwrite && "$destination" != /var/lib/syncwrite/* ]] || { echo 'Backup must be outside the data directory.' >&2; exit 1; }
systemctl is-active --quiet syncwrite || { echo 'Service must be active before backup.' >&2; exit 1; }
systemctl stop syncwrite
trap 'systemctl start syncwrite' EXIT
umask 077
archive="$destination/syncwrite-$(date -u +%Y%m%dT%H%M%SZ).tar.gz"
[[ ! -e "$archive" ]] || { echo 'Backup filename already exists; retry after this second.' >&2; exit 1; }
tar -C /var/lib/syncwrite -czf "$archive.partial" .
tar -tzf "$archive.partial" > /dev/null
mv -- "$archive.partial" "$archive"
sha256sum "$archive" > "$archive.sha256"
readlink -f /opt/syncwrite/current > "$archive.release.txt"
echo "$archive"
