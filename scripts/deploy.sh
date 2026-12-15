#!/usr/bin/env bash
# Build and release to Nginx on this server, keeping old releases for rollback.
#   bash scripts/deploy.sh            pull, build, switch to the new release
#   bash scripts/deploy.sh rollback   switch back to the previous release
set -euo pipefail

RELEASES=/var/www/releases
CURRENT=/var/www/gps-gateway-console
KEEP=5

if [[ "${1:-}" == "rollback" ]]; then
  # The release just before the one the symlink points at now
  cur=$(basename "$(readlink -f "$CURRENT")")
  prev=$(ls -1 "$RELEASES" | sort | awk -v c="$cur" '$0 < c' | tail -n 1)
  [[ -n "$prev" ]] || { echo "No release older than $cur"; exit 1; }
  sudo ln -sfn "$RELEASES/$prev" "$CURRENT"
  echo "Rolled back to $prev"
  exit 0
fi

cd "$(dirname "$0")/.."
git pull --ff-only
npm ci
npm run build

rel=$(date +%Y%m%d-%H%M%S)
sudo mkdir -p "$RELEASES"
sudo cp -r dist "$RELEASES/$rel"
sudo ln -sfn "$RELEASES/$rel" "$CURRENT"
echo "Released $rel"

# Drop all but the newest $KEEP releases
ls -1 "$RELEASES" | sort | head -n -"$KEEP" | while read -r old; do
  sudo rm -rf "${RELEASES:?}/$old"
done
