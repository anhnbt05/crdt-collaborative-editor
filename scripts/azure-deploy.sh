#!/usr/bin/env bash
# OIDC login happens in the calling job; no SSH access or registry credential is sent to the VM.
set -Eeuo pipefail
[[ ${GITHUB_REF:?} == refs/heads/main ]]
[[ ${GITHUB_SHA:?} =~ ^[a-f0-9]{40}$ ]]
[[ ${AZURE_RESOURCE_GROUP:?} =~ ^[a-zA-Z0-9_-]+$ ]]
[[ ${AZURE_VM_NAME:?} =~ ^[a-zA-Z0-9_-]+$ ]]
[[ ${IMAGE_REFERENCE:?} == "ghcr.io/${GITHUB_REPOSITORY,,}@"* ]]
[[ ${IMAGE_REFERENCE#*@} =~ ^sha256:[a-f0-9]{64}$ ]]
marker="syncwrite-deployed-$(cat /proc/sys/kernel/random/uuid)"
result=$(mktemp)
trap 'rm -f -- "$result"' EXIT
az vm run-command invoke --resource-group "$AZURE_RESOURCE_GROUP" --name "$AZURE_VM_NAME" \
  --command-id RunShellScript \
  --scripts "set -eu; /usr/local/libexec/syncwrite/deploy-image.sh $IMAGE_REFERENCE $GITHUB_SHA; printf '\\n%s\\n' '$marker'" \
  --output json > "$result"
# Run Command's ARM success alone does not prove that the guest script succeeded.
node --input-type=module - "$result" "$marker" <<'NODE'
import { readFileSync } from 'node:fs';
const [file, marker] = process.argv.slice(2);
const result = JSON.parse(readFileSync(file, 'utf8'));
if (!result.value?.some(entry => entry.message?.split(/\r?\n/).includes(marker))) {
  throw new Error('Azure did not confirm guest deployment success. Inspect Run Command privately; deployment may have rolled back.');
}
NODE
printf 'Deployed image %s from commit %s.\n' "$IMAGE_REFERENCE" "$GITHUB_SHA" >> "$GITHUB_STEP_SUMMARY"
