#!/usr/bin/env bash
# Falcon launcher (bot + dashboard) with wake lock and auto-restart watchdog.
cd "$(dirname "$0")" || exit 1

if [ ! -d node_modules ]; then
  bash install.sh || exit 1
fi

if command -v termux-wake-lock >/dev/null 2>&1; then
  if termux-wake-lock 2>/dev/null; then
    echo "[START] Termux wake lock enabled"
  fi
fi

CHILD=""
STOP=0

cleanup() {
  STOP=1
  echo ""
  echo "[STOP] Stopping Falcon..."
  if [ -n "$CHILD" ]; then
    kill "$CHILD" 2>/dev/null
    wait "$CHILD" 2>/dev/null
  fi
  if command -v termux-wake-unlock >/dev/null 2>&1; then
    termux-wake-unlock 2>/dev/null
  fi
  exit 0
}

trap cleanup INT TERM

echo "[START] Starting Falcon..."
while [ "$STOP" -eq 0 ]; do
  node index.js "$@" &
  CHILD=$!
  wait "$CHILD"
  CODE=$?
  CHILD=""
  if [ "$STOP" -eq 1 ]; then
    break
  fi
  if [ "$CODE" -eq 3 ]; then
    echo "[START] Another Falcon instance is already running."
    break
  fi
  echo "[WATCHDOG] Falcon stopped (exit code $CODE). Restarting in 3 seconds..."
  sleep 3
done

if command -v termux-wake-unlock >/dev/null 2>&1; then
  termux-wake-unlock 2>/dev/null
fi
exit 0
