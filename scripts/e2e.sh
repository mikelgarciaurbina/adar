#!/usr/bin/env bash
# Scripted end-to-end run of the REAL Electron app with screenshots (development only).
#
#   scripts/e2e.sh <workdir> <steps.json> [--no-build]
#
# - Builds the app into <workdir>/out (isolated, so several runs can happen in parallel).
# - Uses <workdir>/ud as the user-data dir (put a settings.json there, e.g.
#   {"openTabs":["/abs/repo"],"activeTab":"/abs/repo","autoFetchMinutes":0}).
# - Screenshots go to <workdir>/shots/<name>.png; js step results are printed as "[capture] js → …".
# Steps format (see runCaptureSteps in src/main/index.ts):
#   [{"size":[1440,900]}, {"wait":3000}, {"js":"document.title"}, {"shot":"01-main"}]
# In js steps, window.__adar exposes { store (zustand useApp), api } for inspection.
# E2E_OPEN=/abs/file starts the app with that file, as when it is opened with Adar: a Markdown file's preview shows,
# any other file of text opens to edit.
set -euo pipefail
cd "$(dirname "$0")/.."
WORK="$1"; STEPS="$2"; MODE="${3:-}"
mkdir -p "$WORK/ud" "$WORK/shots"
if [ "$MODE" != "--no-build" ]; then
  ./node_modules/.bin/electron-vite build --outDir "$WORK/out" >"$WORK/build.log" 2>&1 || { tail -30 "$WORK/build.log"; exit 1; }
fi
ADAR_USER_DATA="$WORK/ud" ADAR_CAPTURE_STEPS="$STEPS" ADAR_CAPTURE_DIR="$WORK/shots" \
  ./node_modules/.bin/electron "$WORK/out/main/index.js" --use-mock-keychain ${E2E_OPEN:+"$E2E_OPEN"} 2>&1 | grep -E "^\[capture\]|Error|error" &
PID=$!
# Watchdog: kill the app if the steps hang. The sleep itself is killed afterwards so it never holds stdout.
sleep "${E2E_TIMEOUT:-180}" &
SLEEP_PID=$!
( wait $SLEEP_PID 2>/dev/null; pkill -f "$WORK/out/main/index.js" 2>/dev/null ) &
wait $PID || true
kill $SLEEP_PID 2>/dev/null || true
