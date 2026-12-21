#!/usr/bin/env bash
# Falcon Termux installer
set -e
cd "$(dirname "$0")"

if ! command -v node >/dev/null 2>&1; then
  echo "[ERROR] Node.js is not installed."
  echo "        Run: pkg install nodejs-lts"
  exit 1
fi

if ! command -v pnpm >/dev/null 2>&1; then
  echo "[SETUP] Installing pnpm..."
  npm install -g pnpm
fi

echo "[SETUP] Installing packages and Baileys patch..."
pnpm install

mkdir -p data/accounts
echo "[OK] Installation complete. Run: bash start.sh"
