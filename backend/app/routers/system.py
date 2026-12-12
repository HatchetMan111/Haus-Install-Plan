"""Health, Statistik/Übersicht, Settings, Suche, Notfall-Ansicht, Demo-Daten."""
from __future__ import annotations

import json
from datetime import date

from fastapi import APIRouter, Body, Query

from .. import __version__, db
from ..db import execute, get_conn, query, query_one
from .core import _prep_point

router = APIRouter()


@router.get("/api/health")
def health():
    return {"status": "ok", "app": "HausBauPlan", "version": __version__}


@router.get("/api/stats")
def stats():
    def count(sql):
        row = query_one(sql)
        return int(row[0]) if row else 0

    by_cat = {r["category"]: r["n"] for r in query(
        "SELECT category, COUNT(*) AS n FROM points GROUP BY category")}
    open_no_circuit = count(
        "SELECT COUNT(*) FROM points WHERE category='elektro' AND circuit_id IS NULL AND type NOT IN ('board')")
    open_no_photo = count(
        "SELECT COUNT(*) FROM points p WHERE NOT EXISTS "
        "(SELECT 1 FROM photos ph WHERE ph.owner_type='point' AND ph.owner_id=p.id)")
    open_unverified = count(
        "SELECT COUNT(*) FROM points WHERE (verified_at IS NULL OR verified_at='')")
    recent = [dict(r) for r in query(
        "SELECT p.id, p.label, p.type, p.category, p.updated_at, r.name AS room_name "
        "FROM points p LEFT JOIN rooms r ON r.id=p.room_id ORDER BY p.updated_at DESC, p.id DESC LIMIT 8")]
    return {
        "levels": count("SELECT COUNT(*) FROM levels"),
        "rooms": count("SELECT COUNT(*) FROM rooms"),
        "boards": count("SELECT COUNT(*) FROM boards"),
        "circuits": count("SELECT COUNT(*) FROM circuits"),
        "points": count("SELECT COUNT(*) FROM points"),
        "runs": count("SELECT COUNT(*) FROM runs"),
        "photos": count("SELECT COUNT(*) FROM photos"),
        "by_category": by_cat,
        "offen": {
            "ohne_stromkreis": open_no_circuit,
            "ohne_foto": open_no_photo,
            "unverifiziert": open_unverified,
        },
        "zuletzt": recent,
    }


@router.get("/api/notfall")
def notfall():
    """Wichtigste Stellen im Ernstfall: Absperrventil, Zähler, Verteiler, Heizung."""
    points = [dict(r) for r in query(
        "SELECT p.*, r.name AS room_name, l.name AS level_name FROM points p "
        "LEFT JOIN rooms r ON r.id=p.room_id LEFT JOIN levels l ON l.id=p.level_id "
        "WHERE p.type IN ('shutoff','meter','boiler','manifold') ORDER BY p.type, p.id")]
    boards = [dict(r) for r in query("SELECT * FROM boards ORDER BY name")]
    return {"punkte": points, "verteiler": boards}


@router.get("/api/suche")
def suche(q: str = Query("", min_length=0)):
    q = (q or "").strip()
    if len(q) < 1:
        return {"punkte": [], "raeume": [], "verteiler": [], "kreise": []}
    like = f"%{q}%"
    return {
        "punkte": [dict(r) for r in query(
            "SELECT p.id, p.label, p.type, p.category, p.ha_entity_id, r.name AS room_name "
            "FROM points p LEFT JOIN rooms r ON r.id=p.room_id "
            "WHERE p.label LIKE ? OR p.ha_entity_id LIKE ? OR p.type LIKE ? OR p.notizen LIKE ? LIMIT 50",
            (like, like, like, like))],
        "raeume": [dict(r) for r in query(
            "SELECT * FROM rooms WHERE name LIKE ? OR ha_area_id LIKE ? LIMIT 20", (like, like))],
        "verteiler": [dict(r) for r in query(
            "SELECT * FROM boards WHERE name LIKE ? OR position_note LIKE ? LIMIT 20", (like, like))],
        "kreise": [dict(r) for r in query(
            "SELECT * FROM circuits WHERE label LIKE ? OR consumers_note LIKE ? LIMIT 20", (like, like))],
    }


@router.get("/api/settings")
def get_settings():
    return {r["schluessel"]: r["wert"] for r in query("SELECT * FROM settings")}


@router.put("/api/settings")
def put_settings(body: dict = Body(...)):
    allowed = {"hausname", "ha_basis_url", "ui_einfach"}
    for k, v in body.items():
        if k in allowed:
            execute("INSERT OR REPLACE INTO settings (schluessel, wert) VALUES (?,?)", (k, str(v)))
    return get_settings()


@router.post("/api/demo")
def demo():
    """Beispiel-Haus anlegen (EG mit Räumen, Verteiler, Kreisen, Punkten) – nur wenn leer."""
    if query_one("SELECT COUNT(*) FROM levels")[0] > 0:
        return {"hinweis": "Datenbank ist nicht leer – Demo übersprungen."}
    conn = get_conn()
    # Etagen gehören zum Standard-Gebäude ("Mein Haus" aus init_db)
    prop = conn.execute("SELECT MIN(id) FROM properties").fetchone()[0]

    def level(name, sort, openings):
        cur = conn.execute(
            "INSERT INTO levels (name, property_id, sort_order, plan_mode, drawing_json) VALUES (?,?,?,?,?)",
            (name, prop, sort, "drawing", json.dumps({"openings": openings}, ensure_ascii=False)))
        return int(cur.lastrowid)

    # --- Grundrisse: EG und OG sind je 10 x 7 m komplett in Räume gekachelt,
    # --- mit Türen/Fenstern als Öffnungen auf den Wänden.
    eg_openings = [
        {"from": [6, 2], "to": [6, 3], "type": "door"},          # Wohnen <-> Küche
        {"from": [2, 5], "to": [3, 5], "type": "door"},          # Wohnen -> Flur
        {"from": [7, 5], "to": [8.5, 5], "type": "door"},        # Küche -> Flur
        {"from": [4.5, 7], "to": [5.5, 7], "type": "door"},      # Haustür (Südwand)
        {"from": [0, 1.5], "to": [0, 3.5], "type": "window"},    # Wohnen West
        {"from": [7, 0], "to": [9, 0], "type": "window"},        # Küche Nord
        {"from": [1, 7], "to": [3, 7], "type": "window"},        # Flur Süd
    ]
    og_openings = [
        {"from": [1.5, 4], "to": [2.5, 4], "type": "door"},      # Schlafzimmer -> Galerie
        {"from": [5, 4], "to": [6, 4], "type": "door"},          # Kind 1 -> Galerie
        {"from": [8, 4], "to": [9, 4], "type": "door"},          # Büro -> Galerie
        {"from": [0, 5.5], "to": [0, 6.5], "type": "window"},    # Bad West
        {"from": [1, 0], "to": [3, 0], "type": "window"},        # Schlafzimmer Nord
        {"from": [8, 0], "to": [9.5, 0], "type": "window"},      # Büro Nord
        {"from": [4, 7], "to": [6, 7], "type": "window"},        # Galerie Süd
    ]
    eg = level("Erdgeschoss", 1, eg_openings)
    og = level("Obergeschoss", 2, og_openings)

    def room(name, level_id, x, y, w, h, area_id=""):
        c = conn.execute(
            "INSERT INTO rooms (name, level_id, rect_json, area_m2, ha_area_id) VALUES (?,?,?,?,?)",
            (name, level_id, json.dumps({"x": x, "y": y, "w": w, "h": h}), w * h, area_id))
        return int(c.lastrowid)

    wohnen = room("Wohnen", eg, 0, 0, 6, 5, "living_room")
    kueche = room("Küche", eg, 6, 0, 4, 5, "kitchen")
    flur = room("Flur", eg, 0, 5, 10, 2, "hallway")
    schlafen = room("Schlafzimmer", og, 0, 0, 4, 4, "bedroom")
    kind1 = room("Kind 1", og, 4, 0, 3, 4, "kids_room")
    buero = room("Büro", og, 7, 0, 3, 4, "office")
    bad = room("Bad", og, 0, 4, 4, 3, "bathroom")
    galerie = room("Galerie", og, 4, 4, 6, 3, "landing")

    cur = conn.execute(
        "INSERT INTO boards (name, room_id, level_id, x_m, y_m, position_note, incoming) VALUES (?,?,?,?,?,?,?)",
        ("Hauptverteiler EG", flur, eg, 9.6, 5.4, "Flur, Ostwand direkt hinter der Haustür", "Zuleitung vom Hausanschluss, FI EG"))
    board = int(cur.lastrowid)

    def circuit(label, fi, ls, phase, cable, note=""):
        c = conn.execute(
            "INSERT INTO circuits (label, board_id, fi_ref, ls_typ, pole, phase, cable, consumers_note) "
            "VALUES (?,?,?,?,?,?,?,?)", (label, board, fi, ls, "1-polig", phase, cable, note))
        return int(c.lastrowid)

    c_licht = circuit("B10 EG Licht", "FI EG", "B10", "L1", "NYM-J 3x1,5")
    c_steck = circuit("B11 EG Steckdosen", "FI EG", "B16", "L1", "NYM-J 3x2,5")
    c_herd = circuit("B12 Herd", "FI EG", "B16 3-polig", "L1-L3", "NYM-J 5x2,5", "Cerankochfeld")
    c_og = circuit("B20 OG Licht + Steckdosen", "FI EG", "B16", "L2", "NYM-J 3x2,5")

    def point(typ, label, rm, lvl, x, y, circ=None, entity="", variant=""):
        b = _prep_point({"type": typ, "label": label, "room_id": rm, "level_id": lvl,
                         "x_m": x, "y_m": y, "circuit_id": circ, "ha_entity_id": entity,
                         "variant": variant, "verified_at": date.today().isoformat()})
        names = [k for k in b if k in (
            "category", "type", "label", "room_id", "level_id", "x_m", "y_m", "mount_height_m",
            "circuit_id", "board_id", "ha_entity_id", "ha_device_id", "variant", "status",
            "verified_at", "hand_fields_json", "notizen")]
        conn.execute(
            f"INSERT INTO points ({','.join(names)}) VALUES ({','.join('?' * len(names))})",
            [b[n] for n in names])

    # EG – Schalter sitzen an den Türen, Steckdosen an den Wänden
    point("switch", "Schalter Wohnen Eingang", wohnen, eg, 2.8, 4.8, c_licht, "", "Wechsler")
    point("light", "Deckenlicht Wohnen", wohnen, eg, 3.0, 2.5, c_licht, "light.wohnen_decke")
    point("outlet", "Steckdose neben Sofa", wohnen, eg, 2.0, 4.85, c_steck)
    point("outlet", "Steckdose Küche Arbeitsfläche", kueche, eg, 9.85, 0.6, c_steck)
    point("consumer", "Herd", kueche, eg, 7.0, 0.3, c_herd, "", "Herd")
    point("switch", "Schalter Küche", kueche, eg, 6.3, 3.2, c_licht, "", "Ein/Aus")
    point("shutoff", "Wasser-Hauptabsperrung", flur, eg, 9.5, 6.5, None, "", "Hauptabsperrung")
    point("radiator", "Heizkörper Wohnen", wohnen, eg, 3.0, 0.2, None, "", "")
    point("sensor", "Temperatur Wohnen", wohnen, eg, 5.8, 2.5, None, "sensor.wohnen_temperatur", "Temperatur")
    # OG
    point("light", "Deckenlicht Schlafzimmer", schlafen, og, 2.0, 2.0, c_og, "light.schlafzimmer_decke")
    point("radiator", "Heizkörper Schlafzimmer", schlafen, og, 2.0, 0.25, None, "", "")
    point("outlet", "Steckdose Kind 1", kind1, og, 5.5, 3.85, c_og)
    point("lan", "LAN-Dose Büro", buero, og, 9.85, 2.0, None, "", "CAT6A")
    point("water_outlet", "Waschbecken Bad", bad, og, 0.6, 6.8, None, "", "Kalt+Warm")
    point("thermostat", "Raumthermostat Galerie", galerie, og, 6.2, 4.2, None, "", "Raumthermostat smart")

    def run(cat, label, lvl, pts, cable, verlege="in Wand"):
        conn.execute(
            "INSERT INTO runs (category, label, level_id, polyline_json, cable_type, verlegeart, length_m) "
            "VALUES (?,?,?,?,?,?,?)",
            (cat, label, lvl, json.dumps(pts), cable, verlege, None))

    # Leitungen: vom Verteiler (9.6, 5.4) in die Räume (Länge rechnet der Server)
    run("electric", "Zum Wohnzimmer-Licht", eg,
        [[9.6, 5.4], [5.3, 5.4], [3.1, 5.4], [3.0, 2.5]], "NYM-J 3x1,5")
    run("electric", "Zur Küche (Steckdosen + Herd)", eg,
        [[9.6, 5.4], [9.6, 0.6], [7.0, 0.35]], "NYM-J 3x2,5")
    run("water", "Hauptleitung zur Küche", eg,
        [[9.5, 6.5], [9.7, 6.5], [9.7, 0.8]], "Cu 22 x 1", "im Fußboden")
    conn.commit()
    return {"ok": True, "hinweis": "Demo-Haus angelegt: 2 Etagen mit Grundriss-Zeichnung (8 Räume, Türen/Fenster), "
            "1 Verteiler mit Position, 4 Stromkreise, 15 Punkte, 3 Leitungen."}
