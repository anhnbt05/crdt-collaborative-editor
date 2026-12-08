#!/usr/bin/env bash
# Filesystem transaction checks in a disposable, network-isolated container, never on the deployment host.
set -Eeuo pipefail
[[ $EUID -eq 0 && -f /.dockerenv && ! -e /etc/syncwrite/deployment.env ]]
# shellcheck source=infra/linux/lib/container.sh
source /repo/infra/linux/lib/container.sh
mkdir -p /etc/syncwrite /etc/systemd/system /var/lib/syncwrite /opt/syncwrite/releases /tmp/state
install -m 0600 /repo/infra/linux/deployment.env.example /etc/syncwrite/deployment.env
load_container_config
first=$(printf 'a%.0s' {1..40})
second=$(printf 'b%.0s' {1..40})
digest=$(printf 'c%.0s' {1..64})
mkdir "/opt/syncwrite/releases/$first" "/opt/syncwrite/releases/$second"
ln -s "/opt/syncwrite/releases/$first" /opt/syncwrite/current
printf 'standalone service\n' > /etc/systemd/system/syncwrite.service
printf 'original data\n' > /var/lib/syncwrite/sample
# External service/network control is stubbed here; actual container controls are tested by container-smoke.ts.
systemctl() { return 0; }
curl() { return 0; }
capture_deployment_state /tmp/state
printf 'container service\n' > /etc/systemd/system/syncwrite.service
printf '%s@sha256:%s\n' "$IMAGE_REPOSITORY" "$digest" > /etc/syncwrite/image-reference
ln -s "/opt/syncwrite/releases/$second" /opt/syncwrite/new
mv -Tf /opt/syncwrite/new /opt/syncwrite/current
printf 'edits after deployment\n' > /var/lib/syncwrite/sample
restore_deployment_state /tmp/state
[[ $(readlink -f /opt/syncwrite/current) == "/opt/syncwrite/releases/$first" ]]
[[ $(cat /etc/systemd/system/syncwrite.service) == 'standalone service' ]]
[[ ! -e /etc/syncwrite/image-reference ]]
[[ $(cat /var/lib/syncwrite/sample) == 'edits after deployment' ]]
save_rollback_state /tmp/state
[[ $(stat -c %a /etc/syncwrite/rollback-state.tar) == 600 ]]
tar -tf /etc/syncwrite/rollback-state.tar | grep -qx previous.service

mkdir /tmp/container-state
printf '%s@sha256:%s\n' "$IMAGE_REPOSITORY" "$digest" > /etc/syncwrite/image-reference
capture_deployment_state /tmp/container-state
printf 'modified unit\n' > /etc/systemd/system/syncwrite.service
printf 'invalid image\n' > /etc/syncwrite/image-reference
restore_deployment_state /tmp/container-state
[[ $(cat /etc/syncwrite/image-reference) == "$IMAGE_REPOSITORY@sha256:$digest" ]]
[[ $(stat -c %a /etc/syncwrite/image-reference) == 600 ]]

# Invalid recovery references must fail before changing any current files.
printf 'another.example/foreign@sha256:%s\n' "$digest" > /tmp/container-state/previous.image
printf 'current unit must survive\n' > /etc/systemd/system/syncwrite.service
if restore_deployment_state /tmp/container-state 2>/dev/null; then echo 'Invalid image was accepted.' >&2; exit 1; fi
[[ $(cat /etc/systemd/system/syncwrite.service) == 'current unit must survive' ]]
printf '/var/lib/syncwrite\n' > /tmp/container-state/previous.release
if restore_deployment_state /tmp/container-state; then echo 'Invalid release path was accepted.' >&2; exit 1; fi
[[ $(cat /var/lib/syncwrite/sample) == 'edits after deployment' ]]

# Refusing to stop the current writer must prevent code/unit changes and a second writer.
printf '%s\n' "/opt/syncwrite/releases/$first" > /tmp/container-state/previous.release
printf '%s@sha256:%s\n' "$IMAGE_REPOSITORY" "$digest" > /tmp/container-state/previous.image
systemctl() { [[ $1 != stop ]]; }
if restore_deployment_state /tmp/container-state; then echo 'Failed stop was ignored.' >&2; exit 1; fi
[[ $(cat /etc/systemd/system/syncwrite.service) == 'current unit must survive' ]]
[[ $(cat /var/lib/syncwrite/sample) == 'edits after deployment' ]]
echo 'Rollback state passed: standalone/container restoration, private state files, invalid-input refusal and preservation of newer data.'
