#!/usr/bin/env bash
# PIXELWAVE launcher: starts the local server and opens the app.
set -euo pipefail
cd "$(dirname "$0")"
exec python3 -m backend.main --serve "$@"
