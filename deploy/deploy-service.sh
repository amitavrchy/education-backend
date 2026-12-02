#!/usr/bin/env bash
# Releases one of the stack's other services on the VPS: the AI service or the web app.
# Run by education-ai / education-frontend .github/workflows/deploy.yml (as the deploy user).
#   Usage: deploy-service.sh <ai|web> <image-tag> <ghcr-user>   (GHCR token on stdin)
# Pins the image in /opt/shikkhaai/.deploy.env, restarts only that service and rolls back when
# it does not become healthy.
set -euo pipefail

SERVICE=${1:?service required (ai|web)}
TAG=${2:?image tag required}
GHCR_USER=${3:?ghcr user required}
case "$SERVICE" in
  ai) IMAGE=ghcr.io/amitavrchy/education-ai; VAR=AI_IMAGE ;;
  web) IMAGE=ghcr.io/amitavrchy/education-frontend; VAR=WEB_IMAGE ;;
  *) echo "unknown service $SERVICE" >&2; exit 2 ;;
esac
ROOT=/opt/shikkhaai
cd "$ROOT"

exec 9>"$ROOT/.deploy.lock"
flock -w 600 9

compose() { docker compose --project-name shikkhaai --env-file "$ROOT/.env" --env-file "$ROOT/.deploy.env" -f "$ROOT/docker-compose.prod.yml" "$@"; }

read -r GHCR_TOKEN
printf '%s' "$GHCR_TOKEN" | docker login ghcr.io -u "$GHCR_USER" --password-stdin >/dev/null
trap 'docker logout ghcr.io >/dev/null 2>&1 || true' EXIT
docker pull -q "$IMAGE:$TAG"
docker logout ghcr.io >/dev/null 2>&1 || true

touch "$ROOT/.deploy.env"
cp "$ROOT/.deploy.env" "$ROOT/.deploy.env.previous"
{ grep -v "^$VAR=" "$ROOT/.deploy.env" || true; printf '%s=%s\n' "$VAR" "$IMAGE:$TAG"; } > "$ROOT/.deploy.env.next"
mv "$ROOT/.deploy.env.next" "$ROOT/.deploy.env"

echo "==> Starting $SERVICE $TAG"
if ! compose up -d --no-deps --wait --wait-timeout 180 "$SERVICE"; then
  echo "!! $SERVICE failed its health check; rolling back" >&2
  compose logs --tail 80 "$SERVICE" >&2 || true
  cp "$ROOT/.deploy.env.previous" "$ROOT/.deploy.env"
  compose up -d --no-deps --wait --wait-timeout 180 "$SERVICE" || true
  exit 1
fi
compose ps "$SERVICE"
