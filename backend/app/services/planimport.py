"""Import: eigenes hausbauplan.json (Roundtrip) + ha-house3d-Plan-JSON.

Beide Formate werden als neue Datensätze angelegt (kein Überschreiben);
Fremdschlüssel werden über Laufzeit-Zuordnungen (alt-id → neu-id) übersetzt.
"""
from __future__ import annotations

import json

from .. import db
from ..categories import default_height
from ..db import get_conn
from .util import slugify


def _ins(table: str, cols: dict) -> int:
    names = list(cols)
    cur = get_conn().execute(
        f"INSERT INTO {table} ({','.join(names)}) VALUES ({','.join('?' * len(names))})",
        [cols[n] for n in names],
    )
    return int(cur.lastrowid)


def import_hb(data: dict) -> dict:
    """Eigenes Format: levels/rooms/boards/circuits/points/runs mit alter id-Spalte."""
    lmap: dict[int, int] = {}
    rmap: dict[int, int] = {}
    bmap: dict[int, int] = {}
    cmap: dict[int, int] = {}
    pmap: dict[int, int] = {}
    for pr in data.get("properties", []) or []:
        nid = _ins("properties", {
            "name": pr.get("name") or "Gebäude", "art": pr.get("art") or "Wohnhaus",
            "notizen": pr.get("notizen") or "", "sort_order": pr.get("sort_order") or 0,
        })
        pmap[pr["id"]] = nid
    default_prop = None
    if pmap:
        default_prop = next(iter(pmap.values()))
    else:
        row = get_conn().execute("SELECT MIN(id) FROM properties").fetchone()
        default_prop = row[0] if row else None
    for lv in data.get("levels", []):
        nid = _ins("levels", {
            "name": lv.get("name") or "Etage",
            "property_id": pmap.get(lv.get("property_id"), default_prop),
            "sort_order": lv.get("sort_order") or 0,
            "plan_mode": "drawing" if lv.get("plan_mode") == "drawing" else "none",
            "drawing_json": lv.get("drawing_json") or "{}",
        })
        lmap[lv["id"]] = nid
    for r in data.get("rooms", []):
        nid = _ins("rooms", {
            "name": r.get("name") or "Raum", "level_id": lmap.get(r.get("level_id")),
            "rect_json": r.get("rect_json"), "polygon_json": r.get("polygon_json"),
            "area_m2": r.get("area_m2"), "ha_area_id": r.get("ha_area_id") or "",
            "icon": r.get("icon") or "", "notizen": r.get("notizen") or "",
        })
        rmap[r["id"]] = nid
    for b in data.get("boards", []):
        nid = _ins("boards", {
            "name": b.get("name") or "Verteiler", "room_id": rmap.get(b.get("room_id")),
            "level_id": lmap.get(b.get("level_id")), "x_m": b.get("x_m"), "y_m": b.get("y_m"),
            "position_note": b.get("position_note") or "", "incoming": b.get("incoming") or "",
            "ha_device_id": b.get("ha_device_id") or "", "notizen": b.get("notizen") or "",
        })
        bmap[b["id"]] = nid
    for c in data.get("circuits", []):
        nid = _ins("circuits", {
            "label": c.get("label") or "Kreis", "board_id": bmap.get(c.get("board_id")),
            "fi_ref": c.get("fi_ref") or "", "ls_typ": c.get("ls_typ") or "", "pole": c.get("pole") or "",
            "phase": c.get("phase") or "", "cable": c.get("cable") or "",
            "consumers_note": c.get("consumers_note") or "", "sort_order": c.get("sort_order") or 0,
            "notizen": c.get("notizen") or "",
        })
        cmap[c["id"]] = nid
    np_ = 0
    for p in data.get("points", []):
        _ins("points", {
            "category": p.get("category") or "elektro", "type": p.get("type") or "switch",
            "label": p.get("label") or "", "room_id": rmap.get(p.get("room_id")),
            "level_id": lmap.get(p.get("level_id")), "x_m": p.get("x_m"), "y_m": p.get("y_m"),
            "mount_height_m": p.get("mount_height_m"), "circuit_id": cmap.get(p.get("circuit_id")),
            "board_id": bmap.get(p.get("board_id")), "ha_entity_id": p.get("ha_entity_id") or "",
            "ha_device_id": p.get("ha_device_id") or "", "variant": p.get("variant") or "",
            "status": p.get("status") if p.get("status") in ("exists", "planned", "removed") else "exists",
            "verified_at": p.get("verified_at") or "", "hand_fields_json": p.get("hand_fields_json") or "{}",
            "notizen": p.get("notizen") or "",
        })
        np_ += 1
    for r in data.get("runs", []):
        _ins("runs", {
            "category": r.get("category") or "electric", "label": r.get("label") or "",
            "level_id": lmap.get(r.get("level_id")), "polyline_json": r.get("polyline_json") or "[]",
            "from_ref": r.get("from_ref") or "", "to_ref": r.get("to_ref") or "",
            "cable_type": r.get("cable_type") or "", "length_m": r.get("length_m"),
            "verlegeart": r.get("verlegeart") or "", "notizen": r.get("notizen") or "",
        })
    result = {"format": "hausbauplan", "properties": len(pmap), "levels": len(lmap), "rooms": len(rmap),
              "boards": len(bmap), "circuits": len(cmap), "points": np_}
    if any(lv.get("image_path") for lv in data.get("levels", [])):
        result["hinweis"] = ("Grundriss-Bilder aus dem Export wurden nicht mit-importiert "
                             "(bitte je Etage im Plan neu hochladen).")
    return result


def import_h3d(data: dict) -> dict:
    """ha-house3d: levels/rooms(rect)/openings/lights → levels/rooms/points."""
    lmap: dict[str, int] = {}
    openings_by_level: dict[str, list] = {}
    for o in data.get("openings", []) or []:
        openings_by_level.setdefault(str(o.get("level", "")), []).append(o)
    for lv in data.get("levels", []) or []:
        lid = str(lv.get("id") or slugify(lv.get("name") or "Etage"))
        nid = _ins("levels", {
            "name": lv.get("name") or lid, "plan_mode": "drawing",
            "drawing_json": json.dumps({"openings": openings_by_level.get(lid, [])}, ensure_ascii=False),
        })
        lmap[lid] = nid
    if not lmap and data.get("rooms"):
        lid = _ins("levels", {"name": "Erdgeschoss", "plan_mode": "drawing", "drawing_json": "{}"})
        lmap[""] = lid
    rmap: dict[str, int] = {}
    room_levels: dict[str, int | None] = {}
    for r in data.get("rooms", []) or []:
        rect = r.get("rect") or [0, 0, 0, 0]
        try:
            rx, ry, rw, rh = (float(rect[0]), float(rect[1]), float(rect[2]), float(rect[3]))
        except (TypeError, ValueError, IndexError):
            rx = ry = rw = rh = 0.0
        # Level-Auflösung robust: explizite Etage → erste Etage als Fallback
        # (manche ha-house3d-Pläne lassen `level` bei Räumen/Lichtern weg)
        room_level = lmap.get(str(r.get("level", "")))
        if room_level is None and lmap:
            room_level = next(iter(lmap.values()))
        nid = _ins("rooms", {
            "name": r.get("name") or r.get("id") or "Raum",
            "level_id": room_level,
            "rect_json": json.dumps({"x": rx, "y": ry, "w": rw, "h": rh}),
            "area_m2": round(rw * rh, 2) if rw and rh else None,
        })
        rmap[str(r.get("id", ""))] = nid
        room_levels[str(r.get("id", ""))] = room_level
    np_ = 0
    for li in data.get("lights", []) or []:
        pos = li.get("pos") or [None, None]
        try:
            px, py = float(pos[0]), float(pos[1])
        except (TypeError, ValueError, IndexError):
            px = py = None
        link = li.get("link") or {}
        entity = link.get("id", "") if isinstance(link, dict) else ""
        note = ""
        if li.get("poweredBy"):
            note = f"Versorgt laut ha-house3d-Plan durch: {li['poweredBy']}"
        # Etage: explizit am Licht → aus dem Raum → erste Etage. Ohne das blieben
        # Lichter aus level-losen Plänen (z. B. ha-house3d-Demo) unsichtbar im Plan.
        light_level = lmap.get(str(li.get("level", "")))
        if light_level is None:
            light_level = room_levels.get(str(li.get("room", "")))
        if light_level is None and lmap:
            light_level = next(iter(lmap.values()))
        _ins("points", {
            "category": "elektro", "type": "light", "label": li.get("name") or "",
            "room_id": rmap.get(str(li.get("room", ""))),
            "level_id": light_level,
            "x_m": px, "y_m": py, "mount_height_m": default_height("light"),
            "ha_entity_id": entity, "status": "planned", "notizen": note,
        })
        np_ += 1
    return {"format": "ha-house3d", "levels": len(lmap), "rooms": len(rmap), "points": np_}


def import_any(data: dict) -> dict:
    if not isinstance(data, dict):
        raise ValueError("JSON muss ein Objekt sein.")
    if data.get("format") == "hausbauplan" or "circuits" in data or "boards" in data:
        return import_hb(data)
    if "rooms" in data or "levels" in data or "lights" in data:
        return import_h3d(data)
    raise ValueError("Unbekanntes Format: erwartet hausbauplan.json oder ha-house3d-Plan.")
