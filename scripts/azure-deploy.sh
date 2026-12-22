#!/usr/bin/env bash
# OIDC login happens in the calling job; no SSH access or registry credential is sent to the VM.
set -Eeuo pipefail
[[ ${GITHUB_REF:?} == refs/heads/main ]]
[[ ${GITHUB_SHA:?} =~ ^[a-f0-9]{40}$ ]]
[[ ${AZURE_RESOURCE_GROUP:?} =~ ^[a-zA-Z0-9_-]+$ ]]
[[ ${AZURE_VM_NAME:?} =~ ^[a-zA-Z0-9_-]+$ ]]
[[ ${IMAGE_REFERENCE:?} == "ghcr.io/${GITHUB_REPOSITORY,,}@"* ]]
[[ ${IMAGE_REFERENCE#*@} =~ ^sha256:[a-f0-9]{64}$ ]]
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
marker="syncwrite-deployed-$(node -e 'console.log(crypto.randomUUID())')"
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
# Ship the reviewed tooling from this checkout, rather than trusting an older VM installation.
tar -C "$root/infra/linux" -czf "$work/tools.tar.gz" \
  backup.sh deploy-image.sh install-container-deployment.sh migrate-container.sh \
  rollback-container.sh run-container.sh syncwrite-container.service deployment.env.example \
  verify-release.mjs lib/container.sh lib/release.mjs
{
  printf '%s\n' '#!/bin/sh' "exec /bin/bash <<'SYNCWRITE_GUEST_SCRIPT'"
  printf 'image=%q\ncommit=%q\nmarker=%q\n' "$IMAGE_REFERENCE" "$GITHUB_SHA" "$marker"
  printf 'tools_archive=%q\n' "$(base64 < "$work/tools.tar.gz" | tr -d '\n')"
  cat "$root/scripts/azure-deploy-guest.sh"
  printf '\nSYNCWRITE_GUEST_SCRIPT\n'
} > "$work/guest.sh"
az vm run-command invoke --resource-group "$AZURE_RESOURCE_GROUP" --name "$AZURE_VM_NAME" \
  --command-id RunShellScript \
  --scripts "@$work/guest.sh" --output json > "$work/result.json"
# Run Command's ARM success alone does not prove that the guest script succeeded.
node "$root/scripts/verify-azure-deploy.mjs" "$work/result.json" "$marker"
printf 'Deployed image %s from commit %s.\n' "$IMAGE_REFERENCE" "$GITHUB_SHA" >> "$GITHUB_STEP_SUMMARY"
