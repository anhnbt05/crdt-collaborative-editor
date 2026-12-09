#!/usr/bin/env bash
# Validate the rendered proxy configuration with a temporary self-signed test certificate.
set -Eeuo pipefail
directory=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=syncwrite.test -keyout "$work/key.pem" -out "$work/cert.pem" 2>/dev/null
sed 's/SYNCWRITE_HOST/syncwrite.test/g' "$directory/security-headers.conf" > "$work/security.conf"
{
  printf 'pid %s/nginx.pid;\nerror_log %s/error.log;\nevents {}\nhttp {\naccess_log off;\n' "$work" "$work"
  cat "$directory/log-format.conf"
  sed -e 's/SYNCWRITE_HOST/syncwrite.test/g' \
    -e 's/listen 80/listen 18080/g' \
    -e 's/listen 443/listen 18443/g' \
    -e "s|/etc/letsencrypt/live/syncwrite.test/fullchain.pem|$work/cert.pem|g" \
    -e "s|/etc/letsencrypt/live/syncwrite.test/privkey.pem|$work/key.pem|g" \
    -e "s|/etc/nginx/snippets/syncwrite-security.conf|$work/security.conf|g" \
    -e "s|/var/log/nginx/syncwrite-access.log|$work/access.log|g" "$directory/syncwrite.conf"
  printf '}\n'
} > "$work/nginx.conf"
nginx -t -p "$work/" -c "$work/nginx.conf"
