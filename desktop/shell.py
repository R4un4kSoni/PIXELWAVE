"""Optional native desktop shell (PySide6 + QtWebEngine).

The app itself is a local web UI. This shell wraps it in a real desktop window
when PySide6 is installed:

    pip install PySide6
    python3 desktop/shell.py
"""

from __future__ import annotations

import sys
import threading
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))


def main() -> int:
    try:
        from PySide6.QtCore import QUrl, QTimer
        from PySide6.QtGui import QColor, QPalette
        from PySide6.QtWidgets import QApplication
        from PySide6.QtWebEngineWidgets import QWebEngineView
    except ImportError:
        print(
            "PySide6 is not installed.\n"
            "Install it with:  pip install PySide6\n"
            "or simply run ./run.sh and use your browser."
        )
        return 1

    from backend.server import run_server

    port = 8765
    server_thread = threading.Thread(
        target=run_server,
        kwargs={
            "host": "127.0.0.1",
            "port": port,
            "open_browser": False,
            "capture_audio": True,
        },
        daemon=True,
    )
    server_thread.start()

    app = QApplication(sys.argv)
    app.setApplicationName("PIXELWAVE")

    palette = app.palette()
    palette.setColor(QPalette.ColorRole.Window, QColor("#06050b"))
    app.setPalette(palette)

    view = QWebEngineView()
    view.setWindowTitle("PIXELWAVE")
    view.resize(1500, 960)
    view.show()

    QTimer.singleShot(700, lambda: view.load(QUrl(f"http://127.0.0.1:{port}/")))
    return app.exec()


if __name__ == "__main__":
    raise SystemExit(main())
