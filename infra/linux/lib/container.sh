#!/usr/bin/env bash
# Shared by the root-owned container runner and deployment command.
load_container_config() {
  local config=/etc/syncwrite/deployment.env
  [[ $EUID -eq 0 ]] || { echo 'Run this operational command as root.' >&2; return 1; }
  [[ -f $config && ! -L $config && $(stat -c %u "$config") == 0 ]] || return 1
  [[ $(stat -c %a "$config") == 600 ]] || { echo 'deployment.env must be root-owned, mode 0600.' >&2; return 1; }
  # shellcheck disable=SC1090
  source "$config" || return 1
  [[ $SYNCWRITE_HOST =~ ^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$ && $SYNCWRITE_HOST == *.* ]] || return 1
  [[ $IMAGE_REPOSITORY =~ ^ghcr\.io/[a-z0-9_-]+/[a-z0-9._-]+$ ]]
}

validate_image_reference() {
  local reference=$1
  [[ ${reference%@*} == "$IMAGE_REPOSITORY" && ${reference#*@} =~ ^sha256:[a-f0-9]{64}$ ]] || {
    echo 'Expected the configured GHCR repository pinned to a sha256 digest.' >&2
    return 1
  }
}

wait_for_health() {
  # Docker can accept a connection before Node is ready, then reset it during startup.
  curl --fail --silent --show-error --retry 20 --retry-all-errors --retry-delay 1 \
    --connect-timeout 2 --max-time 5 --retry-max-time 90 "$1"
}

capture_deployment_state() {
  local destination=$1
  readlink -f /opt/syncwrite/current > "$destination/previous.release" || return 1
  cp /etc/systemd/system/syncwrite.service "$destination/previous.service" || return 1
  if [[ -f /etc/syncwrite/image-reference ]]; then
    cp /etc/syncwrite/image-reference "$destination/previous.image" || return 1
  fi
}

restore_deployment_state() {
  local state=$1 release
  release=$(cat "$state/previous.release") || return 1
  [[ $release =~ ^/opt/syncwrite/releases/[a-f0-9]{40}$ && -d $release ]] || return 1
  [[ -f $state/previous.service ]] || return 1
  if [[ -f $state/previous.image ]]; then
    validate_image_reference "$(cat "$state/previous.image")" || return 1
  fi
  systemctl stop syncwrite || return 1
  install -m 0644 "$state/previous.service" /etc/systemd/system/syncwrite.service || return 1
  if [[ -f $state/previous.image ]]; then
    install -m 0600 "$state/previous.image" /etc/syncwrite/image-reference || return 1
  else
    rm -f /etc/syncwrite/image-reference || return 1
  fi
  ln -s "$release" "$state/restore-link" || return 1
  mv -Tf "$state/restore-link" /opt/syncwrite/current || return 1
  systemctl daemon-reload || return 1
  systemctl start syncwrite || return 1
  wait_for_health http://127.0.0.1:1234/healthz
}

save_rollback_state() {
  local state=$1
  local files=(previous.service previous.release)
  if [[ -f $state/previous.image ]]; then
    files+=(previous.image)
  fi
  tar -C "$state" -cf "$state/rollback-state.tar" "${files[@]}"
  install -m 0600 "$state/rollback-state.tar" /etc/syncwrite/rollback-state.tar.next
  mv -Tf /etc/syncwrite/rollback-state.tar.next /etc/syncwrite/rollback-state.tar
}
