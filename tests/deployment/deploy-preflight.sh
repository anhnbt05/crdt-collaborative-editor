#!/usr/bin/env bash
# Exercise host deployment only inside a disposable, network-isolated container.
set -Eeuo pipefail
[[ $EUID -eq 0 && -f /.dockerenv && ! -e /etc/syncwrite/deployment.env ]]
work=$(mktemp -d)
export TEST_CALLS="$work/calls" TEST_COMMIT
TEST_COMMIT=$(printf 'a%.0s' {1..40})
mkdir -p "$work/tools/lib" /etc/syncwrite /etc/systemd/system /var/lib/syncwrite \
  /opt/syncwrite/releases /srv/syncwrite/assets /run/lock
touch /etc/syncwrite/server.env /etc/systemd/system/syncwrite.service
install -m 0644 /repo/infra/linux/deploy-image.sh "$work/tools/deploy-image.sh"
cat > "$work/tools/lib/container.sh" <<'LIB'
load_container_config() { SYNCWRITE_HOST=example.invalid; }
validate_image_reference() { return 0; }
capture_deployment_state() { return 0; }
restore_deployment_state() { echo rollback >> "$TEST_CALLS"; }
LIB
cat > "$work/tools/migrate-container.sh" <<'MIGRATE'
printf 'migrate\n' >> "$TEST_CALLS"
exit 42
MIGRATE
cat > "$work/tools/backup.sh" <<'BACKUP'
printf 'backup\n' >> "$TEST_CALLS"
BACKUP
mountpoint() { return 0; }
id() { stat -c %u /var/lib/syncwrite; }
node() { return 0; }
cp() { return 0; }
systemctl() { printf 'systemctl %s\n' "$*" >> "$TEST_CALLS"; }
docker() {
  case $1 in
    image) printf '%s\n' "$TEST_COMMIT" ;;
    create) printf 'synthetic-inspection\n' ;;
    cp)
      case $2 in
        *:/app/client) mkdir -p "$3/dist/assets" ;;
        *:/app/server) mkdir -p "$3/dist" ;;
        *:/app/LICENSE) touch "$3" ;;
        *) return 1 ;;
      esac
      ;;
    pull|rm) return 0 ;;
    *) return 1 ;;
  esac
}
export -f mountpoint id node cp systemctl docker
set +e
bash "$work/tools/deploy-image.sh" "ghcr.io/example/syncwrite@sha256:$(printf 'b%.0s' {1..64})" \
  "$TEST_COMMIT" > "$work/stdout" 2> "$work/stderr"
result=$?
set -e
if [[ $result -ne 42 ]]; then cat "$work/stderr" >&2; exit 1; fi
[[ $(cat "$TEST_CALLS") == migrate ]]
grep -qx 'SYNCWRITE_DEPLOY_FAILURE stage=migrate-database exit=42' "$work/stderr"
printf 'Failed configuration/migration leaves the running service untouched.\n'
