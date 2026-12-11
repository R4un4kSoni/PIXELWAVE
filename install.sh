#!/usr/bin/env bash
# Install PIXELWAVE as a per-user desktop app on Linux.
#
#   ./install.sh              install + start the local bridge at login
#   ./install.sh --uninstall  remove the launcher and stop the bridge
#
# Nothing is installed system-wide and no sudo is required. The service runs
# the same local backend as ./run.sh, so Spotify playback and system audio are
# available whenever you open PIXELWAVE from your app menu.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
PYTHON="$(command -v python3 || true)"
SERVICE_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
APP_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
ICON_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/icons/hicolor/scalable/apps"
UNINSTALL=0

for arg in "$@"; do
  case "$arg" in
    --uninstall) UNINSTALL=1 ;;
    -h|--help)
      sed -n '2,9p' "$0" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *)
      echo "unknown option: $arg" >&2
      exit 2
      ;;
  esac
done

refresh_caches() {
  if command -v update-desktop-database >/dev/null 2>&1; then
    update-desktop-database "$APP_DIR" >/dev/null 2>&1 || true
  fi
  if command -v gtk-update-icon-cache >/dev/null 2>&1; then
    gtk-update-icon-cache -f -t "${XDG_DATA_HOME:-$HOME/.local/share}/icons/hicolor" >/dev/null 2>&1 || true
  fi
}

if [ "$UNINSTALL" -eq 1 ]; then
  if command -v systemctl >/dev/null 2>&1; then
    systemctl --user disable --now pixelwave.service >/dev/null 2>&1 || true
  fi
  rm -f "$SERVICE_DIR/pixelwave.service" "$APP_DIR/pixelwave.desktop" "$ICON_DIR/pixelwave.svg"
  if command -v systemctl >/dev/null 2>&1; then
    systemctl --user daemon-reload >/dev/null 2>&1 || true
  fi
  refresh_caches
  echo "PIXELWAVE launcher and user service removed."
  echo "Your music, caches and the project directory were not touched."
  exit 0
fi

if [ -z "$PYTHON" ]; then
  echo "python3 was not found. Install Python 3.10+ first." >&2
  exit 1
fi

if ! "$PYTHON" -c 'import numpy' >/dev/null 2>&1; then
  echo "warning: NumPy is missing; install it with: $PYTHON -m pip install -r \"$ROOT/requirements.txt\"" >&2
fi

if ! command -v parec >/dev/null 2>&1; then
  echo "warning: parec is missing; PIXELWAVE cannot read system audio until pipewire-pulse/pulseaudio-utils is installed." >&2
fi

mkdir -p "$SERVICE_DIR" "$APP_DIR" "$ICON_DIR"

"$PYTHON" - "$ROOT" "$PYTHON" \
  "$ROOT/packaging/pixelwave.service.in" "$SERVICE_DIR/pixelwave.service" \
  "$ROOT/packaging/pixelwave.desktop.in" "$APP_DIR/pixelwave.desktop" <<'PY'
import sys
from pathlib import Path

root, python, service_in, service_out, desktop_in, desktop_out = sys.argv[1:]
replacements = {"@ROOT@": root, "@PYTHON@": python}

for source, target in ((service_in, service_out), (desktop_in, desktop_out)):
    text = Path(source).read_text(encoding="utf-8")
    for needle, value in replacements.items():
        text = text.replace(needle, value)
    Path(target).write_text(text, encoding="utf-8")
PY

cp "$ROOT/frontend/assets/icons/pixelwave.svg" "$ICON_DIR/pixelwave.svg"
chmod +x "$ROOT/packaging/pixelwave-launch.sh" "$ROOT/run.sh" "$ROOT/install.sh"
refresh_caches

if command -v systemctl >/dev/null 2>&1; then
  systemctl --user daemon-reload >/dev/null 2>&1 || true
  if systemctl --user enable --now pixelwave.service >/dev/null 2>&1; then
    echo "PIXELWAVE bridge started and enabled at login."
  else
    echo "warning: could not start pixelwave.service." >&2
    echo "Check it with: systemctl --user status pixelwave.service" >&2
  fi
else
  echo "systemd is unavailable; the launcher will use run.sh instead."
fi

echo
echo "Installed for $USER:"
echo "  app menu      PIXELWAVE"
echo "  service       systemctl --user status pixelwave.service"
echo "  uninstall     $ROOT/install.sh --uninstall"
echo
echo "Open PIXELWAVE from your app menu. Keep Spotify/VLC playing; the local"
echo "bridge reads the system monitor and MPRIS automatically."
