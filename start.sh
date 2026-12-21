#!/usr/bin/env bash
# Falcon launcher (bot + dashboard)
set -e
cd "$(dirname "$0")"
if [ ! -d node_modules ]; then
  bash install.sh
fi
echo "[START] Starting Falcon..."
exec node index.js "$@"
