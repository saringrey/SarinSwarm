#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
mode="${1:-run}"
case "$mode" in
  run|--verify|--logs|--debug) ;;
  *) echo "Usage: $0 [--verify|--logs|--debug]" >&2; exit 2 ;;
esac
npm run package
bundle="$PWD/release/mac-arm64/SarinSwarm.app"
executable="$bundle/Contents/MacOS/SarinSwarm"
test -x "$executable"
test -x "$bundle/Contents/Resources/native/swarm-control"
case "$mode" in
  --verify) echo "Verified: $bundle" ;;
  --logs) unset ELECTRON_RUN_AS_NODE; ELECTRON_ENABLE_LOGGING=1 exec "$executable" ;;
  --debug) unset ELECTRON_RUN_AS_NODE; exec lldb -o run -- "$executable" ;;
  run) open -n "$bundle" ;;
esac
