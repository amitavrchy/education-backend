#!/usr/bin/env bash
# Releases one ShikkhaAI service on the EC2 host. Called by GitHub Actions over SSH:
#   printf '%s\n' "$GITHUB_TOKEN" | ssh ec2-user@HOST bash /opt/shikkhaai/deploy/deploy.sh <api|web|ai> <git-sha> <github-user>
# Pulls ghcr.io/amitavrchy/<repo>:<sha>, records it in /opt/shikkhaai/.env, restarts only that service,
# waits until it is healthy and rolls back to the previous image if it is not.
set -euo pipefail

STACK=/opt/shikkhaai
svc=${1:?service (api|web|ai)}
sha=${2:?git sha}
user=${3:-github-actions}

case "$svc" in
  api) repo=education-backend var=API_IMAGE ;;
  web) repo=education-frontend var=WEB_IMAGE ;;
  ai) repo=education-ai var=AI_IMAGE ;;
  *) echo "unknown service: $svc" >&2; exit 2 ;;
esac
[[ $sha =~ ^[0-9a-f]{7,40}$ ]] || { echo "bad sha: $sha" >&2; exit 2; }
image="ghcr.io/amitavrchy/$repo:$sha"
token=$(cat)

cd "$STACK"
# One release at a time (the three repos deploy independently).
exec 9>"$STACK/.deploy.lock"
flock -w 900 9

DOCKER_CONFIG=$(mktemp -d)
trap 'rm -rf "$DOCKER_CONFIG"' EXIT
d() { sudo DOCKER_CONFIG="$DOCKER_CONFIG" docker "$@"; }

log() { printf '[deploy %s] %s\n' "$svc" "$*"; }

touch .env
prev=$(grep -E "^$var=" .env | tail -1 | cut -d= -f2- || true)
set_image() {
  { grep -vE "^$var=" .env || true; echo "$var=$1"; } > .env.tmp
  mv .env.tmp .env
}

wait_healthy() {
  local cid state deadline=$((SECONDS + ${1:-240}))
  while ((SECONDS < deadline)); do
    cid=$(d compose ps -q "$svc")
    state=$(d inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$cid" 2>/dev/null || echo missing)
    case "$state" in
      healthy) return 0 ;;
      unhealthy | exited | dead) log "container is $state"; return 1 ;;
    esac
    sleep 5
  done
  log "timed out waiting for a healthy container (last state: $state)"
  return 1
}

log "pulling $image"
printf '%s\n' "$token" | d login ghcr.io -u "$user" --password-stdin >/dev/null
d pull -q "$image"
d logout ghcr.io >/dev/null || true

set_image "$image"
log "starting (previous: ${prev:-none})"
d compose up -d --no-deps "$svc"

if ! wait_healthy 300; then
  d compose logs --tail 80 "$svc" || true
  if [[ -n $prev ]]; then
    log "rolling back to $prev"
    set_image "$prev"
    d compose up -d --no-deps "$svc"
    wait_healthy 300 || log "rollback is not healthy either"
  fi
  exit 1
fi

if [[ $svc == api ]]; then
  # The backend deploy also ships the Compose file and Caddyfile: apply proxy changes.
  d compose up -d --no-deps caddy
  d compose exec -T caddy caddy reload --config /etc/caddy/Caddyfile >/dev/null 2>&1 || d compose restart caddy
fi

# The disk is small (8 GB): drop images no container uses (old releases).
d image prune -af >/dev/null
log "released $image"
d compose ps --format 'table {{.Service}}\t{{.Status}}'
