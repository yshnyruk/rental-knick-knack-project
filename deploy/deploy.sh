#!/usr/bin/env bash
# Runs ON the VPS (called by the GitHub deploy workflow over SSH, or by hand).
#   ./deploy.sh <image-tag>     deploy that tag (a git SHA)
#   ./deploy.sh rollback        go back to the tag deployed before the current one
set -euo pipefail
cd "$(dirname "$0")"

TAG="${1:?usage: deploy.sh <image-tag>|rollback}"
if [ "$TAG" = "rollback" ]; then
  TAG="$(cat .previous_tag 2>/dev/null)" || { echo "no previous tag"; exit 1; }
fi

CURRENT="$(grep -E '^IMAGE_TAG=' .env | cut -d= -f2- || true)"
set -a; . ./.env; set +a

echo "Deploying $TAG (was ${CURRENT:-none})"
# Back up before every deploy: migrations run on start and are not reversible.
if docker compose ps --status running --services 2>/dev/null | grep -qx db; then
  ./backup.sh
else
  echo "Database not running yet (first deploy?): skipping pre-deploy backup"
fi

# Starts a tag and succeeds only once the site serves it. Used as an `if` condition,
# where `set -e` is off, so every step is chained.
release() {
  sed -i.bak "s/^IMAGE_TAG=.*/IMAGE_TAG=$1/" .env && rm -f .env.bak &&
    # The shell already holds the old IMAGE_TAG from sourcing .env above, and compose
    # prefers the shell over .env: without this, every deploy ran the previous tag.
    export IMAGE_TAG="$1" &&
    docker compose pull api web &&
    docker compose up -d --remove-orphans &&
    runs "$1" &&
    healthy
}

# Fail rather than report success if the containers aren't running the requested images.
runs() {
  for svc in api web; do
    running="$(docker inspect --format '{{.Config.Image}}' "$(docker compose ps -q "$svc")")"
    if [ "$running" != "$IMAGE_REPO/$svc:$1" ]; then
      echo "$svc runs $running, expected $IMAGE_REPO/$svc:$1"
      return 1
    fi
  done
}

healthy() {
  echo "Waiting for health..."
  for i in $(seq 1 30); do
    curl -fsS "https://$DOMAIN/api/health" >/dev/null 2>&1 && return 0
    sleep 4
  done
  echo "Health check failed"
  return 1
}

if release "$TAG"; then
  [ -n "$CURRENT" ] && [ "$CURRENT" != "$TAG" ] && echo "$CURRENT" > .previous_tag
  docker image prune -f >/dev/null
  echo "Healthy on $TAG"
  exit 0
fi

echo "Deploy of $TAG failed; api logs:"
docker compose logs --tail=80 api || true
# Put the version that was serving back. Images only: a migration the failed release applied stays.
if [ -n "$CURRENT" ] && [ "$CURRENT" != "$TAG" ]; then
  echo "Rolling back to $CURRENT"
  if release "$CURRENT"; then
    echo "Rolled back: $CURRENT is serving. $TAG was NOT deployed."
  else
    echo "Rollback to $CURRENT failed too: the site is down."
  fi
fi
exit 1
