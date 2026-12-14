#!/usr/bin/env bash
# Weekly cleanup on the VPS, run from cron (see "Disk space" in docs/deployment.md).
#
# Removes only what can be downloaded or built again: TraceIQ images that no container uses,
# and Docker build cache, both older than KEEP_HOURS. It never touches volumes, databases,
# backups or other projects' images. Container logs belong to root, so logrotate handles
# those (scripts/docker-logs.logrotate).
#
# Exits 1 when the disk is still fuller than WARN_PERCENT afterwards.
set -euo pipefail

KEEP_HOURS="${KEEP_HOURS:-168}"
WARN_PERCENT="${WARN_PERCENT:-80}"

echo "== $(date -u +%FT%TZ) TraceIQ cleanup"
echo "Before: $(df -h --output=used,avail,pcent / | tail -1)"

# Only images built by the deploy workflow carry this label.
docker image prune -af --filter label=run.traceiq.image --filter "until=${KEEP_HOURS}h" | tail -1
docker builder prune -af --filter "until=${KEEP_HOURS}h" | tail -1

echo "After:  $(df -h --output=used,avail,pcent / | tail -1)"

used=$(df --output=pcent / | tail -1 | tr -dc '0-9')
if [ "$used" -ge "$WARN_PERCENT" ]; then
  echo "WARNING: / is ${used}% full (limit ${WARN_PERCENT}%). Find the cause with:"
  echo "  sudo du -xh --max-depth=3 /var/lib/docker /var/lib/containerd /opt | sort -rh | head -25"
  exit 1
fi
