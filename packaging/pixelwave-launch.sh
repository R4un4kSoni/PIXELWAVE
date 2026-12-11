#!/usr/bin/env bash
# Open PIXELWAVE for a normal desktop user.
#
# If the systemd user service is installed, start it and open the page. If not,
# fall back to run.sh, which starts the local bridge and opens the browser.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PORT="${PIXELWAVE_PORT:-8765}"
URL="http://127.0.0.1:${PORT}/"
HEALTH="http://127.0.0.1:${PORT}/api/health"

open_page() {
  if command -v xdg-open >/dev/null 2>&1; then
    xdg-open "$URL" >/dev/null 2>&1 && return 0
  fi
  if command -v gio >/dev/null 2>&1; then
    gio open "$URL" >/dev/null 2>&1 && return 0
  fi
  "${PYTHON:-python3}" -m webbrowser "$URL" >/dev/null 2>&1 || true
}

healthy() {
  "${PYTHON:-python3}" - "$HEALTH" >/dev/null 2>&1 <<'PY'
import sys
import urllib.request

with urllib.request.urlopen(sys.argv[1], timeout=0.6) as response:
    response.read(1)
PY
}

if command -v systemctl >/dev/null 2>&1 && systemctl --user cat pixelwave.service >/dev/null 2>&1; then
  systemctl --user start pixelwave.service >/dev/null 2>&1 || true
  for _ in $(seq 1 40); do
    if healthy; then
      open_page
      exit 0
    fi
    sleep 0.25
  done
fi

# No service installed, or it did not come up: run the bridge directly. run.sh
# opens the browser itself and is idempotent when a server is already listening.
exec "$ROOT/run.sh"
