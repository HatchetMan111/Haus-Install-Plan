"""Tests für HausBauPlan-API: CRUD, Kalibrierung, Exporte, Importe, Suche."""
from __future__ import annotations

import io
import json
import os
import struct
import tempfile
import zipfile

_TMP = tempfile.mkdtemp(prefix="hausbauplan-test-")
os.environ["HAUSBAUPLAN_APP_DIR"] = _TMP
os.environ["HAUSBAUPLAN_DATA_DIR"] = os.path.join(_TMP, "data")
os.environ["HAUSBAUPLAN_DB"] = os.path.join(_TMP, "test.db")

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402


def png_bytes(w: int = 1000, h: int = 800) -> bytes:
    """Minimaler PNG-Header mit IHDR (für image_size + Uploads ausreichend)."""
    ihdr = struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)
    chunk = b"\x00\x00\x00\x0dIHDR" + ihdr + b"\x00\x00\x00\x00"
    return b"\x89PNG\r\n\x1a\n" + chunk + b"\x00" * 32


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c


@pytest.fixture(scope="module")
def seeded(client):
    r = client.post("/api/demo")
    assert r.status_code == 200, r.text
    return client


def test_health(client):
    r = client.get("/api/health")
    assert r.status_code == 200 and r.json()["status"] == "ok"


def test_stats_empty_then_demo(seeded):
    s = seeded.get("/api/stats").json()
    assert s["levels"] == 2 and s["rooms"] == 8 and s["boards"] == 1 and s["circuits"] == 4
    assert s["points"] == 15 and s["runs"] == 3
    # Demo-Energie-Zuordnung: alle Elektro-Punkte haben einen Kreis, keiner verifiziert-fehlt
    assert s["offen"]["ohne_stromkreis"] == 0
    assert s["offen"]["unverifiziert"] == 0


def test_meta_categories(seeded):
    m = seeded.get("/api/meta").json()
    for cat in ("elektro", "wasser", "heizung", "netzwerk", "smarthome"):
        assert cat in m["categories"]
    assert m["types"]["switch"]["height"] == 1.05
    assert m["types"]["shutoff"]["category"] == "wasser"


def test_point_crud_and_room_autodetect(seeded):
    levels = seeded.get("/api/levels").json()
    eg = levels[0]["id"]
    # Position (x=1,y=1) liegt im Wohnen-Rechteck der Demo (0,0,6,5) → Room-Autodetect
    r = seeded.post("/api/points", json={"type": "outlet", "label": "Test-Steckdose",
                                    "level_id": eg, "x_m": 1.0, "y_m": 1.0})
    assert r.status_code == 201, r.text
    p = r.json()
    assert p["category"] == "elektro" and p["mount_height_m"] == 0.3 and p["room_id"] is not None
    r = seeded.put(f"/api/points/{p['id']}", json={"ha_entity_id": "switch.test"})
    assert r.json()["ha_entity_id"] == "switch.test"
    r = seeded.delete(f"/api/points/{p['id']}")
    assert r.status_code == 200


def test_point_unknown_type_rejected(seeded):
    r = seeded.post("/api/points", json={"type": "gibtsnicht"})
    assert r.status_code == 400


def test_circuit_fk_rejected(seeded):
    r = seeded.post("/api/points", json={"type": "switch", "circuit_id": 99999})
    assert r.status_code == 400


def test_run_length_auto(seeded):
    levels = seeded.get("/api/levels").json()
    r = seeded.post("/api/runs", json={"category": "electric", "level_id": levels[0]["id"],
                                  "polyline_json": json.dumps([[0, 0], [3, 0], [3, 4]])})
    assert r.status_code == 201, r.text
    assert r.json()["length_m"] == 7.0


def test_level_image_and_calibration(seeded):
    r = seeded.post("/api/levels", json={"name": "Test-Etage", "plan_mode": "image"})
    lid = r.json()["id"]
    r = seeded.post(f"/api/levels/{lid}/image", files={"file": ("plan.png", png_bytes(1000, 800), "image/png")})
    assert r.status_code == 200, r.text
    assert r.json()["image_w"] == 1000 and r.json()["plan_mode"] == "image"
    # Kalibrierung: 500 px ≙ 5 m → 100 px/m
    r = seeded.put(f"/api/levels/{lid}/calibration", json={"p1": [0, 0], "p2": [300, 400], "dist_m": 5})
    assert r.status_code == 200 and r.json()["px_per_m"] == 100.0, r.text
    r = seeded.put(f"/api/levels/{lid}/calibration", json={"dist_m": 3})
    assert r.status_code == 400


def test_photo_upload_and_list(seeded):
    pts = seeded.get("/api/points").json()
    pid = pts[0]["id"]
    r = seeded.post("/api/photos", data={"owner_type": "point", "owner_id": str(pid)},
                    files={"file": ("foto.png", png_bytes(10, 10), "image/png")})
    assert r.status_code == 201, r.text
    ph = r.json()
    lst = seeded.get("/api/photos", params={"owner_type": "point", "owner_id": pid}).json()
    assert len(lst) == 1 and lst[0]["id"] == ph["id"]
    f = seeded.get(f"/api/files/{ph['path']}")
    assert f.status_code == 200 and f.content[:8] == b"\x89PNG\r\n\x1a\n"
    # Pfad-Ausbruch muss blockiert sein
    bad = seeded.get("/api/files/../test.db")
    assert bad.status_code in (403, 404)


def test_obsidian_export_structure(seeded):
    r = seeded.get("/api/export/obsidian.zip")
    assert r.status_code == 200
    z = zipfile.ZipFile(io.BytesIO(r.content))
    names = z.namelist()
    assert "HausDoku/00-Uebersicht.md" in names
    assert any(n.startswith("HausDoku/Verteiler/") for n in names)
    assert any(n.startswith("HausDoku/Stromkreise/b10") for n in names)
    assert any(n.startswith("HausDoku/Raeume/wohnen") for n in names)
    assert "HausDoku/hausplan.json" in names and "HausDoku/stromkreise.csv" in names
    ov = z.read("HausDoku/00-Uebersicht.md").decode()
    assert "[[Verteiler/" in ov
    room = [n for n in names if "/wohnen-" in n and n.endswith(".md")][0]
    assert "[[Installationen/" in z.read(room).decode()


def test_json_roundtrip_export(seeded):
    d = seeded.get("/api/export/hausbauplan.json").json()
    assert d["format"] == "hausbauplan" and d["circuits"] and d["points"]
    h = seeded.get("/api/export/ha-house3d.json").json()
    assert h["levels"] and h["rooms"]  # Demo-Räume haben Rechtecke


def test_import_h3d(seeded):
    plan = {
        "levels": [{"id": "eg", "name": "Erdgeschoss", "wallHeight": 2.5}],
        "rooms": [{"id": "living", "name": "Wohnzimmer (Test)", "level": "eg", "rect": [0, 0, 5, 4]}],
        "openings": [{"from": [5, 1], "to": [5, 2], "type": "door", "level": "eg"}],
        "lights": [{"id": "living.lamp", "name": "Wohnzimmerlicht (Test)", "room": "living",
                    "type": "ceiling", "pos": [2.5, 2.0], "level": "eg",
                    "link": {"service": "homeassistant", "id": "light.test_living"}}],
    }
    r = seeded.post("/api/import", files={"file": ("plan.json", json.dumps(plan), "application/json")})
    assert r.status_code == 200, r.text
    res = r.json()
    assert res["format"] == "ha-house3d" and res["rooms"] == 1 and res["points"] == 1
    pts = seeded.get("/api/points", params={"q": "light.test_living"}).json()
    assert len(pts) == 1 and pts[0]["type"] == "light" and pts[0]["status"] == "planned"


def test_suche_und_notfall(seeded):
    s = seeded.get("/api/suche", params={"q": "light.wohnen"}).json()
    assert len(s["punkte"]) >= 1
    nf = seeded.get("/api/notfall").json()
    assert any(p["type"] == "shutoff" for p in nf["punkte"])
    assert len(nf["verteiler"]) >= 1


def test_settings(seeded):
    seeded.put("/api/settings", json={"hausname": "Testhaus"})
    assert seeded.get("/api/settings").json()["hausname"] == "Testhaus"


# ---------------------------------------------------------------- v1.0.2-Fixes
def test_settings_not_polluted(seeded):
    keys = seeded.get("/api/settings").json().keys()
    assert "schema_version" not in keys


def test_import_h3d_light_level_from_room(seeded):
    # levels vorhanden, Licht OHNE level-Feld (wie das ha-house3d-Demo)
    plan = {
        "levels": [{"id": "eg2", "name": "Erdgeschoss II", "wallHeight": 2.5}],
        "rooms": [{"id": "studio", "name": "Studio (Test)", "level": "eg2", "rect": [0, 0, 4, 4]}],
        "lights": [{"id": "studio.l", "name": "Studio-Licht", "room": "studio",
                    "type": "ceiling", "pos": [2, 2],
                    "link": {"service": "homeassistant", "id": "light.studio_test"}}],
    }
    r = seeded.post("/api/import", files={"file": ("p.json", json.dumps(plan), "application/json")})
    assert r.status_code == 200, r.text
    pts = seeded.get("/api/points", params={"q": "light.studio_test"}).json()
    assert len(pts) == 1 and pts[0]["level_id"] is not None, pts
    room = [x for x in seeded.get("/api/rooms").json() if x["name"] == "Studio (Test)"][0]
    assert pts[0]["level_id"] == room["level_id"]


def test_photo_owner_must_exist(seeded):
    r = seeded.post("/api/photos", data={"owner_type": "point", "owner_id": "99999"},
                    files={"file": ("x.png", png_bytes(10, 10), "image/png")})
    assert r.status_code == 400


def test_photo_reupload_after_delete_does_not_overwrite(seeded):
    pts = seeded.get("/api/points").json()
    pid = pts[0]["id"]
    a = png_bytes(11, 11) + b"A" * 17
    b = png_bytes(22, 22) + b"B" * 33
    c = png_bytes(33, 33) + b"C" * 49
    pa = seeded.post("/api/photos", data={"owner_type": "point", "owner_id": str(pid)},
                     files={"file": ("same.png", a, "image/png")}).json()
    pb = seeded.post("/api/photos", data={"owner_type": "point", "owner_id": str(pid)},
                     files={"file": ("same.png", b, "image/png")}).json()
    seeded.delete(f"/api/photos/{pa['id']}")
    pc = seeded.post("/api/photos", data={"owner_type": "point", "owner_id": str(pid)},
                     files={"file": ("same.png", c, "image/png")}).json()
    assert pc["path"] != pb["path"]
    got_b = seeded.get(f"/api/files/{pb['path']}")
    assert got_b.content == b, "Zweites Foto wurde durch Re-Upload überschrieben!"


def test_point_has_photo_flag(seeded):
    p = seeded.post("/api/points", json={"type": "sensor", "label": "Flag-Test"}).json()
    assert p["has_photo"] in (0, False)
    seeded.post("/api/photos", data={"owner_type": "point", "owner_id": str(p["id"])},
                files={"file": ("f.png", png_bytes(9, 9), "image/png")})
    got = seeded.get(f"/api/points/{p['id']}").json()
    assert got["has_photo"] in (1, True)


def test_export_duplicate_room_names(seeded):
    levels = seeded.get("/api/levels").json()
    for _ in range(2):
        seeded.post("/api/rooms", json={"name": "Doppelraum", "level_id": levels[0]["id"]})
    z = zipfile.ZipFile(io.BytesIO(seeded.get("/api/export/obsidian.zip").content))
    names = [n for n in z.namelist() if "/doppelraum-" in n]
    assert len(names) == 2, names


def test_einfach_mode_setting(seeded):
    r = seeded.put("/api/settings", json={"ui_einfach": "1"})
    assert r.status_code == 200 and r.json()["ui_einfach"] == "1"
    seeded.put("/api/settings", json={"ui_einfach": "0"})
    assert seeded.get("/api/settings").json()["ui_einfach"] == "0"


def test_ensure_dirs_parallel_safe(seeded):
    # Regression: parallele Requests dürfen sich nicht gegenseitig die
    # Schreib-Probe löschen (Live-Fund: intermittente 500er auf /api/runs).
    from concurrent.futures import ThreadPoolExecutor

    from app.config import ensure_dirs

    def run(_):
        for _i in range(30):
            ensure_dirs()
        return True

    with ThreadPoolExecutor(max_workers=8) as ex:
        assert all(ex.map(run, range(8)))


# ---------------------------------------------------------------- v1.1.0 Gebäude
def test_properties_default_and_crud(seeded):
    props = seeded.get("/api/properties").json()
    assert any(pr["name"] == "Mein Haus" for pr in props)
    default = [pr for pr in props if pr["name"] == "Mein Haus"][0]
    assert default["level_count"] >= 2  # Demo-Etagen sind zugeordnet (Backfill)
    r = seeded.post("/api/properties", json={"name": "Scheune (Test)", "art": "Scheune"})
    assert r.status_code == 201, r.text
    sid = r.json()["id"]
    assert r.json()["level_count"] == 0
    r = seeded.put(f"/api/properties/{sid}", json={"art": "Werkstatt"})
    assert r.json()["art"] == "Werkstatt"


def test_property_merge_moves_levels(seeded):
    props = seeded.get("/api/properties").json()
    default_id = [pr for pr in props if pr["name"] == "Mein Haus"][0]["id"]
    src = seeded.post("/api/properties", json={"name": "Garage (Merge-Test)", "art": "Garage"}).json()
    lv = seeded.post("/api/levels", json={"name": "Garagen-Etage (Merge-Test)",
                                          "property_id": src["id"], "plan_mode": "drawing"}).json()
    r = seeded.post("/api/properties/merge", json={"target_id": default_id, "source_id": src["id"]})
    assert r.status_code == 200, r.text
    assert r.json()["levels_moved"] == 1
    assert seeded.get(f"/api/properties/{src['id']}").status_code == 404
    lv2 = seeded.get(f"/api/levels/{lv['id']}").json()
    assert lv2["property_id"] == default_id
    # Gleiches Gebäude ist kein gültiges Merge-Ziel
    bad = seeded.post("/api/properties/merge", json={"target_id": default_id, "source_id": default_id})
    assert bad.status_code == 400


def test_demo_has_drawing_openings_board_and_runs(seeded):
    levels = seeded.get("/api/levels").json()
    eg = None
    for cand in [l for l in levels if l["name"] == "Erdgeschoss"]:
        rs = seeded.get("/api/rooms", params={"level_id": cand["id"]}).json()
        if {r["name"] for r in rs} == {"Wohnen", "Küche", "Flur"}:
            eg, rooms = cand, rs
            break
    assert eg is not None, "Demo-Erdgeschoss mit Wohnen/Küche/Flur nicht gefunden"
    assert eg["plan_mode"] == "drawing" and eg["property_id"] is not None
    assert all(r["rect_json"] for r in rooms)
    draw = json.loads(eg["drawing_json"] or "{}")
    assert len(draw.get("openings", [])) >= 5
    boards = seeded.get("/api/boards").json()
    assert any(b["x_m"] == 9.6 and b["y_m"] == 5.4 for b in boards)
    runs = seeded.get("/api/runs", params={"level_id": eg["id"]}).json()
    assert len(runs) >= 3 and all((r["length_m"] or 0) > 0 for r in runs)


def test_export_includes_properties(seeded):
    d = seeded.get("/api/export/hausbauplan.json").json()
    assert len(d["properties"]) >= 1
    assert any(lv.get("property_id") for lv in d["levels"])
