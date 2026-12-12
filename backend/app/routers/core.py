"""CRUD-Routen für Etagen, Räume, Verteiler, Stromkreise, Punkte, Leitungen."""
from __future__ import annotations

import json

from fastapi import APIRouter, Body, HTTPException, Query

from ..categories import CATEGORIES, RUN_CATEGORIES, default_height, flat_types
from ..db import execute, query, query_one
from ..services.util import polyline_length
from ._crud import TABLES, crud_create, crud_delete, crud_get, crud_list, crud_update

router = APIRouter()

JOINS_POINTS = """
SELECT p.*, r.name AS room_name, l.name AS level_name,
       c.label AS circuit_label, b.name AS board_name,
       EXISTS(SELECT 1 FROM photos ph WHERE ph.owner_type='point' AND ph.owner_id=p.id) AS has_photo
FROM points p
LEFT JOIN rooms r ON r.id=p.room_id
LEFT JOIN levels l ON l.id=p.level_id
LEFT JOIN circuits c ON c.id=p.circuit_id
LEFT JOIN boards b ON b.id=p.board_id
"""


def _point_out(row) -> dict:
    d = dict(row)
    if d.get("mount_height_m") is None:
        d["mount_height_m"] = default_height(d.get("type") or "")
    return d


@router.get("/api/meta")
def meta():
    return {"categories": CATEGORIES, "types": flat_types(), "run_categories": RUN_CATEGORIES}


# ---------------------------------------------------------------- Gebäude (Häuser/Gebäude)
@router.get("/api/properties")
def list_properties():
    return [_prop_out(r) for r in crud_list("properties")]


def _prop_out(row: dict) -> dict:
    n = query_one("SELECT COUNT(*) FROM levels WHERE property_id=?", (row["id"],))[0]
    return {**row, "level_count": int(n)}


@router.post("/api/properties", status_code=201)
def create_property(body: dict = Body(...)):
    return _prop_out(crud_create("properties", body))


@router.get("/api/properties/{rid}")
def get_property(rid: int):
    return _prop_out(crud_get("properties", rid))


@router.put("/api/properties/{rid}")
def update_property(rid: int, body: dict = Body(...)):
    return _prop_out(crud_update("properties", rid, body))


@router.post("/api/properties/merge")
def merge_properties(body: dict = Body(...)):
    """Gebäude zu einem zusammenführen: alle Etagen von source → target,
    danach wird das (leere) Quell-Gebäude gelöscht (Daten bleiben erhalten)."""
    target_id = body.get("target_id")
    source_id = body.get("source_id")
    if target_id in (None, "") or source_id in (None, ""):
        raise HTTPException(400, "target_id und source_id sind Pflicht.")
    target_id, source_id = int(target_id), int(source_id)
    if target_id == source_id:
        raise HTTPException(400, "Ziel und Quelle müssen verschieden sein.")
    crud_get("properties", target_id)
    crud_get("properties", source_id)
    cur = execute("UPDATE levels SET property_id=?, updated_at=datetime('now') WHERE property_id=?",
                  (target_id, source_id))
    moved = cur.rowcount
    execute("DELETE FROM properties WHERE id=?", (source_id,))
    return {"ok": True, "target_id": target_id, "source_id": source_id, "levels_moved": moved}


@router.delete("/api/properties/{rid}")
def delete_property(rid: int):
    # Etagen bleiben erhalten (property_id → NULL per FK); sie erscheinen
    # dann nur noch in der Ansicht „Alle Gebäude".
    return crud_delete("properties", rid)


# ---------------------------------------------------------------- Etagen
@router.get("/api/levels")
def list_levels():
    return crud_list("levels")


@router.post("/api/levels", status_code=201)
def create_level(body: dict = Body(...)):
    return crud_create("levels", body)


@router.get("/api/levels/{rid}")
def get_level(rid: int):
    return crud_get("levels", rid)


@router.put("/api/levels/{rid}")
def update_level(rid: int, body: dict = Body(...)):
    return crud_update("levels", rid, body)


@router.delete("/api/levels/{rid}")
def delete_level(rid: int):
    return crud_delete("levels", rid)


# ---------------------------------------------------------------- Räume
@router.get("/api/rooms")
def list_rooms(level_id: int | None = Query(None)):
    if level_id is not None:
        return crud_list("rooms", "level_id=?", (level_id,))
    return crud_list("rooms")


@router.post("/api/rooms", status_code=201)
def create_room(body: dict = Body(...)):
    return crud_create("rooms", body)


@router.get("/api/rooms/{rid}")
def get_room(rid: int):
    return crud_get("rooms", rid)


@router.put("/api/rooms/{rid}")
def update_room(rid: int, body: dict = Body(...)):
    return crud_update("rooms", rid, body)


@router.delete("/api/rooms/{rid}")
def delete_room(rid: int):
    return crud_delete("rooms", rid)


# ---------------------------------------------------------------- Verteiler
@router.get("/api/boards")
def list_boards():
    return crud_list("boards")


@router.post("/api/boards", status_code=201)
def create_board(body: dict = Body(...)):
    return crud_create("boards", body)


@router.get("/api/boards/{rid}")
def get_board(rid: int):
    return crud_get("boards", rid)


@router.put("/api/boards/{rid}")
def update_board(rid: int, body: dict = Body(...)):
    return crud_update("boards", rid, body)


@router.delete("/api/boards/{rid}")
def delete_board(rid: int):
    return crud_delete("boards", rid)


# ---------------------------------------------------------------- Stromkreise
@router.get("/api/circuits")
def list_circuits(board_id: int | None = Query(None)):
    rows = (crud_list("circuits", "board_id=?", (board_id,)) if board_id is not None
            else crud_list("circuits"))
    counts = {r["circuit_id"]: r["n"] for r in query(
        "SELECT circuit_id, COUNT(*) AS n FROM points WHERE circuit_id IS NOT NULL GROUP BY circuit_id")}
    for c in rows:
        c["point_count"] = counts.get(c["id"], 0)
    return rows


@router.post("/api/circuits", status_code=201)
def create_circuit(body: dict = Body(...)):
    return crud_create("circuits", body)


@router.get("/api/circuits/{rid}")
def get_circuit(rid: int):
    return crud_get("circuits", rid)


@router.put("/api/circuits/{rid}")
def update_circuit(rid: int, body: dict = Body(...)):
    return crud_update("circuits", rid, body)


@router.delete("/api/circuits/{rid}")
def delete_circuit(rid: int):
    return crud_delete("circuits", rid)


# ---------------------------------------------------------------- Punkte
def _prep_point(body: dict, base: dict | None = None) -> dict:
    merged = {**(base or {}), **body}
    typ = merged.get("type") or ""
    types = flat_types()
    if typ not in types:
        raise HTTPException(400, f"Unbekannter Punkt-Typ: {typ!r}. Siehe /api/meta.")
    merged["category"] = types[typ]["category"]
    if merged.get("mount_height_m") in (None, ""):
        merged["mount_height_m"] = types[typ].get("height")
    # x/y im Zeichenmodus: Raum-Zuordnung aus Position ableiten, wenn leer
    if merged.get("x_m") is not None and merged.get("y_m") is not None and not merged.get("room_id"):
        room = _room_at(merged.get("level_id"), float(merged["x_m"]), float(merged["y_m"]))
        if room:
            merged["room_id"] = room
    return merged


def _room_at(level_id, x: float, y: float):
    if level_id in (None, ""):
        return None
    for r in query("SELECT id, rect_json FROM rooms WHERE level_id=?", (level_id,)):
        if not r["rect_json"]:
            continue
        try:
            rect = json.loads(r["rect_json"])
        except ValueError:
            continue
        if (rect.get("x", 0) <= x <= rect.get("x", 0) + rect.get("w", 0)
                and rect.get("y", 0) <= y <= rect.get("y", 0) + rect.get("h", 0)):
            return r["id"]
    return None


@router.get("/api/points")
def list_points(room_id: int | None = Query(None), level_id: int | None = Query(None),
                circuit_id: int | None = Query(None), category: str | None = Query(None),
                type: str | None = Query(None), status: str | None = Query(None),
                q: str | None = Query(None)):
    conds, params = [], []
    for col, val in (("p.room_id", room_id), ("p.level_id", level_id),
                     ("p.circuit_id", circuit_id), ("p.category", category),
                     ("p.type", type), ("p.status", status)):
        if val not in (None, ""):
            conds.append(f"{col}=?")
            params.append(val)
    if q:
        conds.append("(p.label LIKE ? OR p.ha_entity_id LIKE ? OR p.notizen LIKE ?)")
        params += [f"%{q}%"] * 3
    sql = JOINS_POINTS + (" WHERE " + " AND ".join(conds) if conds else "") + " ORDER BY p.level_id, p.room_id, p.id"
    return [_point_out(r) for r in query(sql, tuple(params))]


@router.post("/api/points", status_code=201)
def create_point(body: dict = Body(...)):
    body = _prep_point(body)
    return _point_out(query_one(JOINS_POINTS + " WHERE p.id=?", (crud_create("points", body)["id"],)))


@router.get("/api/points/{rid}")
def get_point(rid: int):
    row = query_one(JOINS_POINTS + " WHERE p.id=?", (rid,))
    if row is None:
        raise HTTPException(404, "Installation nicht gefunden.")
    return _point_out(row)


@router.put("/api/points/{rid}")
def update_point(rid: int, body: dict = Body(...)):
    existing = crud_get("points", rid)
    body = _prep_point(body, base=existing)
    # nur Felder des Requests behalten (prep hat Defaults ergänzt), dann mergen ist ok:
    crud_update("points", rid, body)
    return get_point(rid)


@router.delete("/api/points/{rid}")
def delete_point(rid: int):
    return crud_delete("points", rid)


# ---------------------------------------------------------------- Leitungen
def _prep_run(body: dict) -> dict:
    out = dict(body)
    poly = out.get("polyline_json")
    if out.get("length_m") in (None, ""):
        pts = poly
        if isinstance(pts, str):
            try:
                pts = json.loads(pts)
            except ValueError:
                pts = []
        out["length_m"] = polyline_length(pts or [])
    return out


@router.get("/api/runs")
def list_runs(level_id: int | None = Query(None)):
    rows = crud_list("runs", "level_id=?", (level_id,)) if level_id is not None else crud_list("runs")
    for r in rows:
        try:
            pts = json.loads(r.get("polyline_json") or "[]")
        except ValueError:
            pts = []
        if r.get("length_m") is None:
            r["length_m"] = polyline_length(pts)
    return rows


@router.post("/api/runs", status_code=201)
def create_run(body: dict = Body(...)):
    return crud_create("runs", _prep_run(body))


@router.get("/api/runs/{rid}")
def get_run(rid: int):
    return crud_get("runs", rid)


@router.put("/api/runs/{rid}")
def update_run(rid: int, body: dict = Body(...)):
    return crud_update("runs", rid, _prep_run(body))


@router.delete("/api/runs/{rid}")
def delete_run(rid: int):
    return crud_delete("runs", rid)
