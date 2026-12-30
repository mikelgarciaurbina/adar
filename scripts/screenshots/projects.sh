#!/usr/bin/env bash
# The website's pictures that have agents in them, taken from the real app on demo projects (macOS, under a minute).
#
#   scripts/screenshots/projects.sh <workdir> [--no-build] [scene…]
#
# Scenes: window (screenshot, files, editor, terminal, both, board, agents), ask, commands and parallel. They are left in
# <workdir>/<scene>/shots. Look at them, then: python3 scripts/screenshots/projects-install.py <workdir>
# claude, codex and npm are stand-ins (projects.py). The notes over them (NOTES in site/src/views/Home.astro) are placed by hand.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; cd "$HERE/../.."
[ $# -ge 1 ] || { sed -n '2,9p' "$0" | sed 's/^# \{0,1\}//'; exit 1; }
mkdir -p "$1"; export WORK="$(cd "$1" && pwd -P)"; shift; export OUT="$WORK/out"
if [ "${1:-}" = "--no-build" ]; then shift; else ./node_modules/.bin/electron-vite build --outDir "$OUT" >"$WORK/build.log" 2>&1 || { tail -30 "$WORK/build.log"; exit 1; }; fi
[ $# -gt 0 ] || set -- window ask commands parallel
python3 -I "$HERE/projects.py" "$WORK" "$@"
for n in "$@"; do
  SCENE=$n HOME="$WORK/$n/home" ADAR_USER_DATA="$WORK/$n/ud" ADAR_CAPTURE_STEPS="$WORK/$n/steps.json" ADAR_CAPTURE_DIR="$WORK/$n/shots" GIT_CONFIG_GLOBAL="$WORK/$n/home/.gitconfig" GIT_CONFIG_NOSYSTEM=1 \
    bash -c 'echo "[{\"wait\":900000}]" > "$ADAR_CAPTURE_STEPS"; perl -e "alarm shift; exec @ARGV" 75 ./node_modules/electron/dist/Electron.app/Contents/MacOS/Electron "$0" --force-device-scale-factor=2 -ApplePersistenceIgnoreState YES' "$HERE/projects.cjs" >"$WORK/$n/log.txt" 2>&1 &
done
wait
for n in "$@"; do grep -E '^\[p\]|Uncaught' "$WORK/$n/log.txt" || tail -5 "$WORK/$n/log.txt"; done
