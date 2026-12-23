#!/usr/bin/env bash
# Validate the rendered proxy and its SPA indexing headers with an isolated fixture.
set -Eeuo pipefail
directory=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
work=$(mktemp -d)
cleanup() {
  if [[ -f $work/nginx.pid ]]; then
    nginx -s quit -p "$work/" -c "$work/nginx.conf"
  fi
  if [[ -n ${upstream_pid:-} ]]; then
    kill "$upstream_pid" 2>/dev/null || true
    wait "$upstream_pid" 2>/dev/null || true
  fi
  rm -rf -- "$work"
}
trap cleanup EXIT
# Nginx workers must be able to traverse the temporary fixture directory.
chmod 0755 "$work"
mkdir "$work/site" "$work/assets"
printf 'SyncWrite proxy fixture\n' > "$work/site/index.html"
chmod 0755 "$work/site" "$work/assets"
chmod 0644 "$work/site/index.html"
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=syncwrite.test -keyout "$work/key.pem" -out "$work/cert.pem" 2>/dev/null
sed 's/SYNCWRITE_HOST/syncwrite.test/g' "$directory/security-headers.conf" > "$work/security.conf"
{
  printf 'pid %s/nginx.pid;\nerror_log %s/error.log;\nevents {}\nhttp {\naccess_log off;\n' "$work" "$work"
  printf 'client_body_temp_path %s/body;\nproxy_temp_path %s/proxy;\nfastcgi_temp_path %s/fastcgi;\nuwsgi_temp_path %s/uwsgi;\nscgi_temp_path %s/scgi;\n' "$work" "$work" "$work" "$work" "$work"
  cat "$directory/log-format.conf"
  sed -e 's/SYNCWRITE_HOST/syncwrite.test/g' \
    -e 's/listen 80/listen 127.0.0.1:18080/g' \
    -e 's/listen 443/listen 127.0.0.1:18443/g' \
    -e 's|http://127.0.0.1:1234|http://127.0.0.1:19349|g' \
    -e "s|/opt/syncwrite/current/client/dist|$work/site|g" \
    -e "s|/srv/syncwrite/assets/|$work/assets/|g" \
    -e "s|/etc/letsencrypt/live/syncwrite.test/fullchain.pem|$work/cert.pem|g" \
    -e "s|/etc/letsencrypt/live/syncwrite.test/privkey.pem|$work/key.pem|g" \
    -e "s|/etc/nginx/snippets/syncwrite-security.conf|$work/security.conf|g" \
    -e "s|/var/log/nginx/syncwrite-access.log|$work/access.log|g" "$directory/syncwrite.conf"
  printf '}\n'
} > "$work/nginx.conf"
nginx -t -p "$work/" -c "$work/nginx.conf"
nginx -p "$work/" -c "$work/nginx.conf"
node --input-type=module -e '
  import { createServer } from "node:http";
  createServer(async (request, response) => {
    let bytes = 0;
    for await (const chunk of request) bytes += chunk.length;
    response.writeHead(200, { "Content-Type": "text/event-stream" });
    response.end("event: done\ndata: " + JSON.stringify({ path: request.url, bytes }) + "\n\n");
  }).listen(19349, "127.0.0.1");
' &
upstream_pid=$!
for _ in {1..30}; do
  if curl --silent --fail --noproxy '*' http://127.0.0.1:19349/ >/dev/null; then break; fi
  sleep 0.1
done

expect_robots() {
  local route=$1 expected=$2
  curl --fail --silent --show-error --insecure --noproxy '*' \
    --connect-timeout 2 --max-time 5 \
    --resolve syncwrite.test:18443:127.0.0.1 \
    --dump-header "$work/headers" --output "$work/response-body" \
    "https://syncwrite.test:18443$route"
  if ! tr -d '\r' < "$work/headers" | grep -Fixq "X-Robots-Tag: $expected"; then
    printf 'Incorrect indexing header for %s\n' "$route" >&2
    return 1
  fi
  grep -Fxq 'SyncWrite proxy fixture' "$work/response-body"
}

expect_robots / 'index, follow'
expect_robots /admin 'noindex, nofollow'
expect_robots /admin/ 'noindex, nofollow'
expect_robots '/admin?view=list' 'noindex, nofollow'
expect_robots '/?doc=fixture' 'noindex, nofollow'
expect_robots '/?user=fixture' 'noindex, nofollow'
expect_robots '/?preview=1&doc=fixture' 'noindex, nofollow'
expect_robots '/?utm_source=admin' 'index, follow'
head -c 70000 /dev/zero | tr '\0' a > "$work/payload"
curl --fail --silent --show-error --insecure --noproxy '*' \
  --connect-timeout 2 --max-time 5 --resolve syncwrite.test:18443:127.0.0.1 \
  --data-binary "@$work/payload" --dump-header "$work/headers" --output "$work/response-body" \
  https://syncwrite.test:18443/ai-api/v1/conversations/fixture/messages
grep -Fq '"path":"/ai-api/v1/conversations/fixture/messages","bytes":70000' "$work/response-body"
tr -d '\r' < "$work/headers" | grep -Fixq 'X-Robots-Tag: noindex, nofollow'
printf 'Nginx syntax, SPA indexing and AI gateway routing checks passed.\n'
