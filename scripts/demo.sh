#!/bin/bash
set -eu
cd "$(dirname "$0")/.."
docker compose up -d --build
for port in 3000 3001; do
  curl -fsS --retry 30 --retry-delay 2 --retry-all-errors "http://localhost:$port/api/events" >/dev/null
  echo "Local app ready on $port"
done
if [ -n "${CODESPACE_NAME:-}" ]; then
  echo "In Ports, set only 3000 and 3001 to Public to share the demo."
fi
