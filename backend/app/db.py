"""SQLite-Zugriffsschicht (WAL-Mode, Thread-local connections).

Schema v1: Etagen/Räume (Geometrie als JSON in Metern), Verteiler, Stromkreise,
Einbaupunkte (alle Kategorien in einer Tabelle), Leitungswege, Fotos, Settings.
"""
from __future__ import annotations

import sqlite3
import threading
from typing import Any, Iterable, Sequence

from .config import DB_PATH, ensure_dirs

_local = threading.local()

SCHEMA = """
PRAGMA journal_mode=WAL;
PRAGMA foreign_keys=ON;

CREATE TABLE IF NOT EXISTS properties (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    name        TEXT    NOT NULL,
    art         TEXT    NOT NULL DEFAULT 'Wohnhaus',  -- Wohnhaus|Scheune|Garage|Büro|Werkstatt|Sonstiges
    notizen     TEXT    DEFAULT '',
    sort_order  INTEGER NOT NULL DEFAULT 0,
    created_at  TEXT    NOT NULL DEFAULT (datetime('now')),
    updated_at  TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS levels (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    name        TEXT    NOT NULL,
    property_id INTEGER REFERENCES properties(id) ON DELETE SET NULL,  -- Gebäude (Migration s. init_db)
    sort_order  INTEGER NOT NULL DEFAULT 0,
    plan_mode   TEXT    NOT NULL DEFAULT 'none' CHECK (plan_mode IN ('none','drawing','image')),
    image_path  TEXT    DEFAULT '',
    image_w     INTEGER DEFAULT 0,          -- Pixelbreite des Grundriss-Bildes
    image_h     INTEGER DEFAULT 0,
    px_per_m    REAL,                       -- Kalibrierung: Pixel pro Meter (NULL = nicht kalibriert)
    img_x_m     REAL    NOT NULL DEFAULT 0, -- Bild-Position in Plan-Metern (linke Oberkante)
    img_y_m     REAL    NOT NULL DEFAULT 0,
    img_opacity REAL    NOT NULL DEFAULT 0.9,
    drawing_json TEXT   NOT NULL DEFAULT '{}',  -- {openings:[...]} im Zeichenmodus (ha-house3d-kompatibel)
    created_at  TEXT    NOT NULL DEFAULT (datetime('now')),
    updated_at  TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS rooms (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    name        TEXT    NOT NULL,
    level_id    INTEGER REFERENCES levels(id) ON DELETE SET NULL,
    rect_json   TEXT,                       -- {"x":..,"y":..,"w":..,"h":..} in Metern (Zeichenmodus)
    polygon_json TEXT,                      -- [[x,y],...] in Metern (Bildmodus, optional)
    area_m2     REAL,
    ha_area_id  TEXT    DEFAULT '',         -- Home-Assistant-Area (z. B. living_room)
    icon        TEXT    DEFAULT '',
    notizen     TEXT    DEFAULT '',
    created_at  TEXT    NOT NULL DEFAULT (datetime('now')),
    updated_at  TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS boards (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    name          TEXT    NOT NULL,
    room_id       INTEGER REFERENCES rooms(id) ON DELETE SET NULL,
    level_id      INTEGER REFERENCES levels(id) ON DELETE SET NULL,
    x_m           REAL, y_m REAL,           -- Position auf dem Plan (optional)
    position_note TEXT    DEFAULT '',       -- z. B. "Flur, rechte Wand über Tür"
    incoming      TEXT    DEFAULT '',       -- Zuleitung/FI-Vorlage
    ha_device_id  TEXT    DEFAULT '',
    notizen       TEXT    DEFAULT '',
    created_at    TEXT    NOT NULL DEFAULT (datetime('now')),
    updated_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS circuits (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    label          TEXT    NOT NULL,        -- z. B. "B10 EG Licht"
    board_id       INTEGER REFERENCES boards(id) ON DELETE SET NULL,
    fi_ref         TEXT    DEFAULT '',      -- FI-Gruppe, z. B. "FI EG"
    ls_typ         TEXT    DEFAULT '',      -- B16, C20, ...
    pole           TEXT    DEFAULT '',      -- 1-polig, 3-polig
    phase          TEXT    DEFAULT '',      -- L1/L2/L3
    cable          TEXT    DEFAULT '',      -- NYM-J 3x1,5
    consumers_note TEXT    DEFAULT '',
    sort_order     INTEGER NOT NULL DEFAULT 0,
    notizen        TEXT    DEFAULT '',
    created_at     TEXT    NOT NULL DEFAULT (datetime('now')),
    updated_at     TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS points (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    category        TEXT    NOT NULL DEFAULT 'elektro',
    type            TEXT    NOT NULL,       -- switch|outlet|light|shutoff|radiator|...
    label           TEXT    NOT NULL DEFAULT '',
    room_id         INTEGER REFERENCES rooms(id) ON DELETE SET NULL,
    level_id        INTEGER REFERENCES levels(id) ON DELETE SET NULL,
    x_m             REAL, y_m REAL,         -- Plan-Position in Metern (NULL = nur Liste/Rundgang)
    mount_height_m  REAL,
    circuit_id      INTEGER REFERENCES circuits(id) ON DELETE SET NULL,
    board_id        INTEGER REFERENCES boards(id) ON DELETE SET NULL,
    ha_entity_id    TEXT    DEFAULT '',     -- z. B. light.wohnen_decke
    ha_device_id    TEXT    DEFAULT '',
    variant         TEXT    DEFAULT '',     -- Wechsler/Dimmer/Doppelt/...
    status          TEXT    NOT NULL DEFAULT 'exists' CHECK (status IN ('exists','planned','removed')),
    verified_at     TEXT    DEFAULT '',     -- Datum (YYYY-MM-DD), an dem das Objekt gesehen wurde
    hand_fields_json TEXT   NOT NULL DEFAULT '{}',  -- Freifelder {key: wert}
    notizen         TEXT    DEFAULT '',
    created_at      TEXT    NOT NULL DEFAULT (datetime('now')),
    updated_at      TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS runs (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    category      TEXT    NOT NULL DEFAULT 'electric' CHECK (category IN ('electric','water','heating','network')),
    label         TEXT    NOT NULL DEFAULT '',
    level_id      INTEGER REFERENCES levels(id) ON DELETE SET NULL,
    polyline_json TEXT    NOT NULL DEFAULT '[]',  -- [[x,y],...] in Metern
    from_ref      TEXT    DEFAULT '',       -- z. B. "board:1" / "point:12" / "room:3"
    to_ref        TEXT    DEFAULT '',
    cable_type    TEXT    DEFAULT '',       -- NYM-J 3x1,5 / Leerrohr ...
    length_m      REAL,                     -- NULL = automatisch aus Polyline
    verlegeart    TEXT    DEFAULT '',       -- in Wand / Aufputz / Fußboden / Decke
    notizen       TEXT    DEFAULT '',
    created_at    TEXT    NOT NULL DEFAULT (datetime('now')),
    updated_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS photos (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_type TEXT    NOT NULL,            -- point|room|board|level|circuit
    owner_id   INTEGER NOT NULL,
    path       TEXT    NOT NULL,            -- relativ zu DATA_DIR/uploads
    filename   TEXT    NOT NULL DEFAULT '',
    caption    TEXT    DEFAULT '',
    created_at TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS settings (
    schluessel TEXT PRIMARY KEY,
    wert       TEXT
);

CREATE INDEX IF NOT EXISTS idx_points_room    ON points(room_id);
CREATE INDEX IF NOT EXISTS idx_points_level   ON points(level_id);
CREATE INDEX IF NOT EXISTS idx_points_circuit ON points(circuit_id);
CREATE INDEX IF NOT EXISTS idx_points_type    ON points(type);
CREATE INDEX IF NOT EXISTS idx_circuits_board ON circuits(board_id);
CREATE INDEX IF NOT EXISTS idx_runs_level     ON runs(level_id);
CREATE INDEX IF NOT EXISTS idx_photos_owner   ON photos(owner_type, owner_id);
CREATE INDEX IF NOT EXISTS idx_rooms_level    ON rooms(level_id);

CREATE TABLE IF NOT EXISTS meta (
    schluessel TEXT PRIMARY KEY,
    wert       TEXT
);
"""


def connect() -> sqlite3.Connection:
    ensure_dirs()
    conn = sqlite3.connect(str(DB_PATH), timeout=30.0, isolation_level=None)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys=ON")
    conn.execute("PRAGMA busy_timeout=30000")
    return conn


def get_conn() -> sqlite3.Connection:
    """Thread-lokale Verbindung (WAL erlaubt parallele Reader)."""
    conn = getattr(_local, "conn", None)
    if conn is None:
        conn = connect()
        _local.conn = conn
    return conn


def query(sql: str, params: Sequence[Any] = ()) -> list[sqlite3.Row]:
    return list(get_conn().execute(sql, params).fetchall())


def query_one(sql: str, params: Sequence[Any] = ()) -> sqlite3.Row | None:
    return get_conn().execute(sql, params).fetchone()


def execute(sql: str, params: Sequence[Any] = ()) -> sqlite3.Cursor:
    cur = get_conn().execute(sql, params)
    if get_conn().in_transaction:
        get_conn().commit()
    return cur


def execute_many(sql: str, rows: Iterable[Sequence[Any]]) -> None:
    cur = get_conn().executemany(sql, rows)
    if get_conn().in_transaction:
        get_conn().commit()
    del cur


def init_db() -> None:
    """Legt Schema an (idempotent) und setzt Default-Settings."""
    ensure_dirs()
    conn = connect()
    try:
        conn.executescript(SCHEMA)
        # Migration: Gebäude-Zuordnung der Etagen (Bestands-DBs haben die Spalte nicht)
        level_cols = [r[1] for r in conn.execute("PRAGMA table_info(levels)")]
        if "property_id" not in level_cols:
            conn.execute(
                "ALTER TABLE levels ADD COLUMN property_id INTEGER "
                "REFERENCES properties(id) ON DELETE SET NULL"
            )
        if conn.execute("SELECT COUNT(*) FROM properties").fetchone()[0] == 0:
            conn.execute(
                "INSERT INTO properties (name, art) VALUES ('Mein Haus', 'Wohnhaus')"
            )
        conn.execute(
            "UPDATE levels SET property_id = (SELECT MIN(id) FROM properties) "
            "WHERE property_id IS NULL"
        )
        for key, wert in (
            ("hausname", "Mein Haus"),
            ("ha_basis_url", ""),
            ("ui_einfach", "0"),  # 1 = Einfach-Modus (versteckt HA-IDs/Koordinaten)
        ):
            conn.execute(
                "INSERT OR IGNORE INTO settings (schluessel, wert) VALUES (?,?)", (key, wert)
            )
        conn.execute(
            "INSERT OR IGNORE INTO meta (schluessel, wert) VALUES ('schema_version','1')"
        )
        conn.commit()
    finally:
        conn.close()
