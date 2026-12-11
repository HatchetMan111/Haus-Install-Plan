"""Zentrale Konfiguration von HausBauPlan.

Alle Pfade aus Umgebungsvariablen bzw. /opt/hausbauplan, damit die App
sowohl im LXC als auch lokal (Entwicklung) läuft.
"""
from __future__ import annotations

import os
import threading
import uuid
from pathlib import Path

APP_DIR = Path(os.environ.get("HAUSBAUPLAN_APP_DIR", "/opt/hausbauplan"))
DATA_DIR = Path(os.environ.get("HAUSBAUPLAN_DATA_DIR", APP_DIR / "data"))
DB_PATH = Path(os.environ.get("HAUSBAUPLAN_DB", DATA_DIR / "hausbauplan.db"))
UPLOAD_DIR = DATA_DIR / "uploads"
HOST = os.environ.get("HAUSBAUPLAN_HOST", "127.0.0.1")
PORT = int(os.environ.get("HAUSBAUPLAN_PORT", "8146"))
STATIC_DIR = APP_DIR / "static"


def ensure_dirs() -> None:
    """Legt Daten- und Upload-Verzeichnisse an (idempotent, mit Schreibtest)."""
    try:
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
        # Eindeutige Probe pro Aufruf: ensure_dirs läuft bei jeder neuen
        # Thread-Connection – parallele Requests mit festem Dateinamen würden
        # sich gegenseitig die Probe löschen (intermittente 500er, Live-Fund).
        probe = DATA_DIR / f".write-test-{os.getpid()}-{threading.get_ident()}-{uuid.uuid4().hex[:8]}"
        probe.write_text("ok")
        probe.unlink(missing_ok=True)
    except OSError as exc:
        raise RuntimeError(
            f"Datenverzeichnis {DATA_DIR} ist nicht beschreibbar: {exc}. "
            "Bitte HAUSBAUPLAN_DATA_DIR/DB im systemd-Unit prüfen."
        ) from exc
