#!/usr/bin/env bash
# Pull the image the Deploy workflow pushed. When it changed, restart the container on it and wait
# for the health check; if it never turns healthy, go back to the image that was running and
# remember the bad one so the next run does not try it again. Run by subsift-deploy.timer.
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"

log() { echo "subsift-deploy: $*"; }
health() { docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{end}}' subsift 2>/dev/null || true; }

image=$(docker compose config --images subsift)
running=$(docker inspect -f '{{.Image}}' subsift 2>/dev/null || true)

docker compose pull --quiet subsift
latest=$(docker image inspect -f '{{.Id}}' "$image")

if [[ "$latest" == "$running" ]]; then exit 0; fi
if [[ -f .failed-image && "$(cat .failed-image)" == "$latest" ]]; then exit 0; fi

log "rolling out ${latest:7:12} (was ${running:7:12})"
docker compose up -d --no-build subsift

for _ in $(seq 45); do
  case "$(health)" in
    healthy)
      rm -f .failed-image
      docker image prune -f >/dev/null
      log "healthy"
      exit 0
      ;;
    unhealthy) break ;;
  esac
  sleep 2
done

log "${latest:7:12} did not turn healthy; going back"
echo "$latest" > .failed-image
docker compose logs --no-color --tail 40 subsift || true
if [[ -n "$running" ]]; then
  docker tag "$running" "$image"
  docker compose up -d --no-build subsift
fi
exit 1
