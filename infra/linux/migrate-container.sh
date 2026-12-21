#!/usr/bin/env bash
# Apply reviewed, additive SQL migrations from the exact image being activated.
set -Eeuo pipefail
directory=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=infra/linux/lib/container.sh
source "$directory/lib/container.sh"
load_container_config
image=${1:?Usage: migrate-container.sh IMAGE_AT_DIGEST}
validate_image_reference "$image"
[[ -f /etc/syncwrite/server.env && $(stat -c %u /etc/syncwrite/server.env) == 0 && $(stat -c %a /etc/syncwrite/server.env) == 600 ]]
# Validate names only; credential values never enter command output or image layers.
docker run --rm --read-only --network none --cap-drop ALL --security-opt no-new-privileges \
  --env-file /etc/syncwrite/server.env --env "EXPECTED_AUTH_ORIGIN=https://$SYNCWRITE_HOST" \
  --entrypoint node "$image" --input-type=module -e '
const env = process.env;
const missing = ["DATABASE_URL", "DATABASE_DIRECT_URL", "BETTER_AUTH_SECRET", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"]
  .filter(key => !env[key]?.trim());
if (env.BETTER_AUTH_URL !== env.EXPECTED_AUTH_ORIGIN) missing.push("BETTER_AUTH_URL (exact application HTTPS origin)");
if ((env.BETTER_AUTH_SECRET || "").length < 32) missing.push("BETTER_AUTH_SECRET (at least 32 characters)");
if (!(env.CRDT_ALLOWED_ORIGINS || "").split(",").map(value => value.trim()).includes(env.EXPECTED_AUTH_ORIGIN))
  missing.push("CRDT_ALLOWED_ORIGINS (must include the application HTTPS origin)");
if (!(env.SMTP_USER && env.SMTP_PASS || env.RESEND_API_KEY && env.MAIL_FROM)) missing.push("email sender");
if (missing.length) { console.error("Deployment configuration missing: " + missing.join(", ")); process.exit(1); }
'
docker run --rm --read-only --cap-drop ALL --security-opt no-new-privileges \
  --user "$(id -u syncwrite):$(id -g syncwrite)" --pids-limit 128 --memory 512m \
  --env-file /etc/syncwrite/server.env --entrypoint node "$image" server/dist/migrate.mjs
