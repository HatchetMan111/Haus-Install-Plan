"""Generische CRUD-Helfer: Whitelist-Spalten je Tabelle, deutsch Fehlertexte."""
from __future__ import annotations

import sqlite3
from typing import Any

from fastapi import HTTPException

from ..db import execute, get_conn, query, query_one

# Tabelle -> erlaubte Spalten (Whitelist gegen SQL-Injection über Feldnamen)
TABLES: dict[str, dict] = {
    "properties": {
        "label": "Gebäude",
        "cols": ["name", "art", "notizen", "sort_order"],
        "required": ["name"],
        "order": "sort_order, id",
    },
    "levels": {
        "label": "Etage",
        "cols": ["name", "property_id", "sort_order", "plan_mode", "image_path", "image_w", "image_h",
                 "px_per_m", "img_x_m", "img_y_m", "img_opacity", "drawing_json"],
        "required": ["name"],
        "order": "sort_order, id",
    },
    "rooms": {
        "label": "Raum",
        "cols": ["name", "level_id", "rect_json", "polygon_json", "area_m2",
                 "ha_area_id", "icon", "notizen"],
        "required": ["name"],
        "order": "level_id, name",
    },
    "boards": {
        "label": "Verteiler",
        "cols": ["name", "room_id", "level_id", "x_m", "y_m", "position_note",
                 "incoming", "ha_device_id", "notizen"],
        "required": ["name"],
        "order": "name",
    },
    "circuits": {
        "label": "Stromkreis",
        "cols": ["label", "board_id", "fi_ref", "ls_typ", "pole", "phase", "cable",
                 "consumers_note", "sort_order", "notizen"],
        "required": ["label"],
        "order": "board_id, sort_order, id",
    },
    "points": {
        "label": "Installation",
        "cols": ["category", "type", "label", "room_id", "level_id", "x_m", "y_m",
                 "mount_height_m", "circuit_id", "board_id", "ha_entity_id",
                 "ha_device_id", "variant", "status", "verified_at",
                 "hand_fields_json", "notizen"],
        "required": ["type"],
        "order": "level_id, room_id, id",
    },
    "runs": {
        "label": "Leitung",
        "cols": ["category", "label", "level_id", "polyline_json", "from_ref", "to_ref",
                 "cable_type", "length_m", "verlegeart", "notizen"],
        "required": [],
        "order": "level_id, id",
    },
}


def _clean(table: str, body: dict[str, Any], partial: bool) -> dict[str, Any]:
    cfg = TABLES[table]
    out = {k: v for k, v in body.items() if k in cfg["cols"]}
    if not partial:
        for req in cfg["required"]:
            if out.get(req) in (None, ""):
                raise HTTPException(400, f"{cfg['label']}: Feld '{req}' ist Pflicht.")
    return out


def crud_list(table: str, where: str = "", params: tuple = ()) -> list[dict]:
    cfg = TABLES[table]
    sql = f"SELECT * FROM {table}"
    if where:
        sql += f" WHERE {where}"
    sql += f" ORDER BY {cfg['order']}"
    return [dict(r) for r in query(sql, params)]


def crud_get(table: str, rid: int) -> dict:
    row = query_one(f"SELECT * FROM {table} WHERE id=?", (rid,))
    if row is None:
        raise HTTPException(404, f"{TABLES[table]['label']} nicht gefunden.")
    return dict(row)


def crud_create(table: str, body: dict[str, Any]) -> dict:
    cfg = TABLES[table]
    cols = _clean(table, body, partial=False)
    if not cols:
        names = cfg["cols"]
        cols = {names[0]: ""}
    names = list(cols)
    try:
        cur = get_conn().execute(
            f"INSERT INTO {table} ({','.join(names)}) VALUES ({','.join('?' * len(names))})",
            [cols[n] for n in names],
        )
    except sqlite3.IntegrityError as exc:
        raise HTTPException(400, f"{cfg['label']} anlegen fehlgeschlagen: {exc}") from exc
    return crud_get(table, int(cur.lastrowid))


def crud_update(table: str, rid: int, body: dict[str, Any]) -> dict:
    cfg = TABLES[table]
    crud_get(table, rid)  # 404, wenn es den Datensatz nicht gibt
    cols = _clean(table, body, partial=True)
    if not cols:
        return crud_get(table, rid)
    sets = ",".join(f"{n}=?" for n in cols)
    params = [cols[n] for n in cols] + [rid]
    has_updated = "updated_at" in [r[1] for r in query(f"PRAGMA table_info({table})")]
    if has_updated:
        sets += ",updated_at=datetime('now')"
    try:
        execute(f"UPDATE {table} SET {sets} WHERE id=?", tuple(params))
    except sqlite3.IntegrityError as exc:
        raise HTTPException(400, f"{cfg['label']} speichern fehlgeschlagen: {exc}") from exc
    return crud_get(table, rid)


def crud_delete(table: str, rid: int) -> dict:
    cur = execute(f"DELETE FROM {table} WHERE id=?", (rid,))
    if cur.rowcount == 0:
        raise HTTPException(404, f"{TABLES[table]['label']} nicht gefunden.")
    return {"ok": True, "deleted": rid}
