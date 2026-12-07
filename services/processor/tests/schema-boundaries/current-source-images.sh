#!/usr/bin/env bash
# Verify every database consumer from current source using the
# shipping Dockerfiles and sync filters. All generated contexts are disposable.
set -euo pipefail

suite_dir="$(cd "$(dirname "$0")" && pwd)"
workspace="$(cd "${SAMSAR_SCHEMA_WORKSPACE:-$suite_dir/../../..}" && pwd)"
standalone="$workspace/samsar"
production="$workspace/../samsar-production"
mode=images
case "${1:-}" in
  --contexts-only) mode=contexts ;;
  --snapshots) mode=snapshots ;;
  "") ;;
  *) echo "Usage: bash $0 [--contexts-only|--snapshots]" >&2; exit 2 ;;
esac
if [[ "$mode" == images ]]; then docker version --format '{{.Server.Version}}'; fi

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

# Run the same source mappings, dependency checks and exclusions as a real sync.
common=(processor generator audio-generator frames-processor video-generator ai-video-layer-generator
        express-video-listener assistant-query-processor task-processor)
production_consumers=("${common[@]}" mail-processor)
mkdir -p "$inputs" "$public/pages"
for service in "${production_consumers[@]}"; do
  item="samsar_${service//-/_}"
  ln -s "$workspace/$item" "$inputs/$item"
done
for item in samsar_db scripts provision-vast-flux2.sh configure-samsar-custom-image-model.sh; do
  ln -s "$workspace/$item" "$inputs/$item"
done
git init -q "$public"
(cd "$standalone" && rsync -aR Dockerfile .dockerignore .gitignore package.json \
  deploy/compose/docker-compose.yml deploy/helm/samsar/Chart.yaml packages/backblaze-native-client "$public/")
bash "$workspace/scripts/sync-projects.sh" --source "$inputs" --target "$public"
node "$public/packages/db/scripts/distribute.mjs" --check
git -C "$public" add -A -- packages/db services

# Production sync derives its target from its own path. Run a copy in the
# fixture, with the same allowlist and Docker overlay used by the deployment.
mkdir -p "$private/apps"
(cd "$production" && rsync -aR Dockerfile.production compose.production.yml .dockerignore .samsar-production-root \
  SOURCE_MANIFEST.md scripts/sync-production.sh docker/install-production-fonts.sh \
  docker/overlays/production-assets services/frames-processor/install_fonts.sh "$private/")
bash "$private/scripts/sync-production.sh" --source "$workspace" --only samsar_db
for service in "${production_consumers[@]}"; do
  source="samsar_${service//-/_}"
  bash "$private/scripts/sync-production.sh" --source "$workspace" --only "$source"
done

for edition in standalone production; do
  services=("${common[@]}")
  if [[ "$edition" == production ]]; then services=("${production_consumers[@]}"); fi
  for service in "${services[@]}"; do
    context="$scratch/$edition"
    source="$workspace/samsar_${service//-/_}"
    staged="$context/services/$service"
    tarball="$(node -e 'const pkg = require(process.argv[1]); process.stdout.write(pkg.dependencies["@samsar/db"].slice(5))' "$source/package.json")"
    for path in package.json package-lock.json "$tarball"; do
      cmp "$source/$path" "$staged/$path"
    done
    if [[ "$edition" == standalone ]]; then
      git -C "$context" ls-files --error-unmatch -- "services/$service/$tarball" >/dev/null
    fi
    if [[ "$edition" == standalone && "$service" == processor ]]; then [[ ! -e "$staged/src/schema/License.js" ]]; fi
    echo "Verified current $edition/$service source and lockfile in temporary context"
    if [[ "$mode" != images ]]; then continue; fi

    recipe=Dockerfile.production
    node_version=20
    target=()
    if [[ "$edition" == standalone ]]; then
      recipe=Dockerfile
      node_version=24
      if [[ "$service" == assistant-query-processor ]]; then target=(--target assistant-runtime); fi
    fi
    case "$service" in frames-processor|video-generator) node_version=22 ;; esac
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
  if [[ "$mode" == snapshots ]]; then
    SAMSAR_SCHEMA_WORKSPACE="$scratch/$edition" node "$suite_dir/images.mjs" --snapshots "$edition"
  fi
done
