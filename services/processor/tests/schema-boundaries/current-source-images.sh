#!/usr/bin/env bash
# Verify the two AssistantWorkspace consumers from current source using the
# shipping Dockerfiles and sync filters. All generated contexts are disposable.
set -euo pipefail

suite_dir="$(cd "$(dirname "$0")" && pwd)"
workspace="$(cd "$suite_dir/../../.." && pwd)"
standalone="$workspace/samsar"
production="$workspace/../samsar-production"
context_only=false
case "${1:-}" in
  --contexts-only) context_only=true ;;
  "") ;;
  *) echo "Usage: bash $0 [--contexts-only]" >&2; exit 2 ;;
esac
if ! "$context_only"; then docker version --format '{{.Server.Version}}'; fi

scratch="$(mktemp -d "${TMPDIR:-/tmp}/samsar-schema-build.XXXXXXXX")"
tags=()
cleanup() {
  local tag
  for tag in "${tags[@]-}"; do
    if [[ -n "$tag" ]]; then docker image rm "$tag" >/dev/null 2>&1 || true; fi
  done
  rm -rf -- "$scratch"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

public="$scratch/standalone"
private="$scratch/production"
inputs="$scratch/inputs"

# The standalone sync accepts a source root. Limit it to the two services
# under test and the required font installer, wizard helper, and utilities.
mkdir -p "$inputs/samsar_frames_processor" "$public/pages"
for item in samsar_processor samsar_assistant_query_processor scripts \
    provision-vast-flux2.sh configure-samsar-custom-image-model.sh; do
  ln -s "$workspace/$item" "$inputs/$item"
done
cp "$workspace/samsar_frames_processor/install_fonts.sh" "$inputs/samsar_frames_processor/"
git init -q "$public"
(cd "$standalone" && rsync -aR Dockerfile .dockerignore package.json \
  deploy/compose/docker-compose.yml deploy/helm/samsar/Chart.yaml packages/backblaze-native-client "$public/")
bash "$workspace/scripts/sync-projects.sh" --source "$inputs" --target "$public"

# Production sync derives its target from its own path. Run a copy in the
# fixture, with the same allowlist and Docker overlay used by the deployment.
mkdir -p "$private/apps"
(cd "$production" && rsync -aR Dockerfile.production .dockerignore .samsar-production-root \
  SOURCE_MANIFEST.md scripts/sync-production.sh docker/install-production-fonts.sh \
  docker/overlays/production-assets services/frames-processor/install_fonts.sh "$private/")
for source in samsar_processor samsar_assistant_query_processor; do
  bash "$private/scripts/sync-production.sh" --source "$workspace" --only "$source"
done

for edition in standalone production; do
  for service in processor assistant-query-processor; do
    context="$scratch/$edition"
    source="$workspace/samsar_${service//-/_}"
    staged="$context/services/$service"
    for path in package.json package-lock.json src/schema/AssistantWorkspace.js; do
      cmp "$source/$path" "$staged/$path"
    done
    if [[ "$edition" == standalone && "$service" == processor ]]; then
      [[ ! -e "$staged/src/schema/License.js" ]]
    fi
    echo "Verified current $edition/$service source and lockfile in temporary context"
    if "$context_only"; then continue; fi

    recipe=Dockerfile.production
    node_version=20
    target=()
    if [[ "$edition" == standalone ]]; then
      recipe=Dockerfile
      node_version=24
      if [[ "$service" == assistant-query-processor ]]; then target=(--target assistant-runtime); fi
    fi
    tag="samsar-schema-test/$edition-$service:$(basename "$scratch" | tr '[:upper:]' '[:lower:]')"
    tags+=("$tag")
    # Bash 3.2 may treat an empty array as unset under nounset.
    docker build -f "$context/$recipe" --build-arg "NODE_VERSION=$node_version" \
      --build-arg "SERVICE_PATH=services/$service" ${target[@]+"${target[@]}"} -t "$tag" "$context"
    id="$(docker image inspect --format '{{.Id}}' "$tag")"
    docker run --rm --pull=never --network=none --read-only --cap-drop=ALL \
      --security-opt=no-new-privileges --entrypoint=node -e "CURRENT_ENV=$edition" \
      -e "SAMSAR_DEPLOYMENT_EDITION=$edition" -e SAMSAR_RUNTIME=docker \
      -i "$id" --input-type=module - "$edition" "$service" < "$suite_dir/images-probe.mjs"
    echo "Passed current-source image $edition/$service ($id)"
  done
done
