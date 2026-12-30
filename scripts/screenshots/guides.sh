#!/usr/bin/env bash
# The website's pictures that have no agents in them, taken from the real app on demo projects (macOS, about a minute).
#
#   scripts/screenshots/guides.sh <workdir> [--no-build] [scene…]
#
# Scenes: work (partial, staged, conflicts, aiReview), graph (tree, history), undo, light, pulls (review, since) and recover.
# They are left in <workdir>/<scene>/shots. Look at them, then: python3 scripts/screenshots/guides-install.py <workdir>
# The projects are made by guides.py and GitHub is a stand-in (guides-github.cjs): nothing real is asked.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; cd "$HERE/../.."
[ $# -ge 1 ] || { sed -n '2,9p' "$0" | sed 's/^# \{0,1\}//'; exit 1; }
mkdir -p "$1"; export WORK="$(cd "$1" && pwd -P)"; shift; export OUT="$WORK/out"
if [ "${1:-}" = "--no-build" ]; then shift; else ./node_modules/.bin/electron-vite build --outDir "$OUT" >"$WORK/build.log" 2>&1 || { tail -30 "$WORK/build.log"; exit 1; }; fi
[ $# -gt 0 ] || set -- work graph undo light pulls recover
[ -x "$WORK/nonce" ] || cc -O2 -o "$WORK/nonce" "$HERE/nonce.c"
for n in "$@"; do python3 -I "$HERE/guides.py" "$WORK" "$n" & done; wait
take() (
  D="$WORK/$1"
  if [ "$1" = pulls ]; then
    export GH_CONFIG_DIR="$D/ghcfg" ADAR_GITHUB_API=http://127.0.0.1:5873 GIT_SSH_COMMAND="$D/bin/ssh" PATH="$D/bin:$PATH"
    node "$HERE/guides-github.cjs" 5873 "$D" & FAKE=$!; trap 'kill $FAKE 2>/dev/null || true' EXIT; sleep 1
  fi
  export SCENE=$1 HOME="$D/home" ADAR_USER_DATA="$D/ud" ADAR_CAPTURE_STEPS="$D/steps.json" ADAR_CAPTURE_DIR="$D/shots" GIT_CONFIG_GLOBAL="$D/home/.gitconfig" GIT_CONFIG_NOSYSTEM=1
  echo '[{"wait":900000}]' >"$ADAR_CAPTURE_STEPS"
  perl -e 'alarm shift; exec @ARGV' 60 ./node_modules/electron/dist/Electron.app/Contents/MacOS/Electron "$HERE/guides.cjs" --force-device-scale-factor=2 -ApplePersistenceIgnoreState YES >"$D/log.txt" 2>&1 || true
)
# three at a time
RUNNING=0
for n in "$@"; do take "$n" & RUNNING=$((RUNNING + 1)); if [ $RUNNING -eq 3 ]; then wait; RUNNING=0; fi; done
wait
for n in "$@"; do grep -E '^\[g\]|Uncaught' "$WORK/$n/log.txt" || { echo "$n:"; tail -5 "$WORK/$n/log.txt"; }; done
