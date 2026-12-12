"""Exporte: Obsidian-Markdown (ZIP), hausbauplan.json, CSVs, ha-house3d-JSON."""
from __future__ import annotations

import csv
import io
import json
import zipfile
from datetime import datetime
from pathlib import Path

from .. import db
from ..categories import flat_types
from ..config import UPLOAD_DIR
from .util import polyline_length, slugify

TYPES = flat_types()


def _rows(sql: str, params=()) -> list[dict]:
    return [dict(r) for r in db.query(sql, params)]


def fetch_all() -> dict:
    """Gesamter Datenbestand als dict-of-lists (Basis für alle Exporte)."""
    return {
        "format": "hausbauplan",
        "version": 1,
        "exportiert_am": datetime.now().strftime("%Y-%m-%d %H:%M"),
        "properties": _rows("SELECT * FROM properties ORDER BY sort_order, id"),
        "levels": _rows("SELECT * FROM levels ORDER BY sort_order, id"),
        "rooms": _rows("SELECT * FROM rooms ORDER BY name"),
        "boards": _rows("SELECT * FROM boards ORDER BY name"),
        "circuits": _rows("SELECT * FROM circuits ORDER BY board_id, sort_order, id"),
        "points": _rows("SELECT * FROM points ORDER BY level_id, room_id, id"),
        "runs": _rows("SELECT * FROM runs ORDER BY level_id, id"),
        "photos": _rows("SELECT * FROM photos ORDER BY id"),
        "settings": {r["schluessel"]: r["wert"] for r in _rows("SELECT * FROM settings")},
    }


def _jload(text, default):
    try:
        return json.loads(text) if text else default
    except (TypeError, ValueError):
        return default


def _fm(**kw) -> str:
    """YAML-Frontmatter (nur einfache key: wert-Zeilen, Obsidian-lesbar)."""
    lines = ["---"]
    for k, v in kw.items():
        if v in (None, ""):
            continue
        s = str(v).replace("\n", " ").strip()
        if any(c in s for c in ":#\"'"):
            s = '"' + s.replace('"', "'") + '"'
        lines.append(f"{k}: {s}")
    lines.append("---")
    return "\n".join(lines)


def _point_name(p: dict) -> str:
    t = TYPES.get(p.get("type") or "", {})
    return (p.get("label") or "").strip() or f"{t.get('label', p.get('type') or 'Punkt')} #{p['id']}"


def _point_file(p: dict) -> str:
    return slugify(_point_name(p)) + f"-{p['id']}"



def _level_file(lv: dict) -> str:
    return slugify(lv["name"]) + f"-{lv['id']}"


def _room_file(r: dict) -> str:
    return slugify(r["name"]) + f"-{r['id']}"


def _board_file(b: dict) -> str:
    return slugify(b["name"]) + f"-{b['id']}"


def _circuit_file(c: dict) -> str:
    return slugify(c["label"]) + f"-{c['id']}"


def _height(p: dict):
    """Montagehöhe mit Typ-Standard als Fallback (wie die UI es zeigt)."""
    if p.get("mount_height_m") is not None:
        return p["mount_height_m"]
    return TYPES.get(p.get("type") or "", {}).get("height", "")

def _photo_rel(photo: dict) -> str:
    return f"assets/fotos/{photo['filename']}"


def obsidian_zip() -> bytes:
    """Komplette HausDoku als ZIP: 1 Markdown-Datei je Objekt, [[Wikilinks]], Fotos als assets/."""
    data = fetch_all()
    levels = {l["id"]: l for l in data["levels"]}
    rooms = {r["id"]: r for r in data["rooms"]}
    boards = {b["id"]: b for b in data["boards"]}
    circuits = {c["id"]: c for c in data["circuits"]}
    photos_by_owner: dict[tuple, list] = {}
    for ph in data["photos"]:
        photos_by_owner.setdefault((ph["owner_type"], ph["owner_id"]), []).append(ph)

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        # Fotos + Etagen-Bilder als assets/
        for ph in data["photos"]:
            src = UPLOAD_DIR / ph["path"]
            if src.is_file():
                z.write(src, _photo_rel(ph))
        for lv in data["levels"]:
            if lv.get("image_path"):
                src = UPLOAD_DIR / lv["image_path"]
                if src.is_file():
                    z.write(src, f"assets/grundrisse/{Path(lv['image_path']).name}")

        def photos_md(owner_type, owner_id) -> str:
            out = []
            for ph in photos_by_owner.get((owner_type, owner_id), []):
                if (UPLOAD_DIR / ph["path"]).is_file():
                    out.append(f"![[{_photo_rel(ph)}]]")
            return "\n".join(out)

        # -- Übersicht -------------------------------------------------------
        haus = data["settings"].get("hausname", "Mein Haus")
        ov = [_fm(type="uebersicht", name=haus, exportiert=datetime.now().date().isoformat()), "",
              f"# {haus} – Bau- & Elektro-Doku", "",
              f"- Etagen: {len(data['levels'])} · Räume: {len(data['rooms'])} · "
              f"Verteiler: {len(data['boards'])} · Stromkreise: {len(data['circuits'])} · "
              f"Installationen: {len(data['points'])} · Leitungen: {len(data['runs'])}", "",
              ]
        props = {pr["id"]: pr for pr in data.get("properties", [])}
        ov += ["", "## Gebäude", ""]
        for pr in data.get("properties", []):
            nl = sum(1 for lv in data["levels"] if lv.get("property_id") == pr["id"])
            ov.append(f"- {pr['name']} ({pr.get('art') or 'Gebäude'}) – {nl} Etage(n)")
        ov += ["", "## Verteiler", ""]
        for b in data["boards"]:
            ov.append(f"- [[Verteiler/{_board_file(b)}|{b['name']}]]")
        ov += ["", "## Etagen", ""]
        for lv in data["levels"]:
            ov.append(f"- [[Etagen/{_level_file(lv)}|{lv['name']}]]")
        nf = _notfall_points(data)
        if nf:
            ov += ["", "## Notfall – wichtigste Stellen", ""]
            for p in nf:
                ov.append(f"- [[Installationen/{_point_file(p)}|{_point_name(p)}]]"
                          + (f" ({rooms[p['room_id']]['name']})" if p.get("room_id") in rooms else ""))
        z.writestr("HausDoku/00-Uebersicht.md", "\n".join(ov) + "\n")

        # -- Verteiler -------------------------------------------------------
        for b in data["boards"]:
            lines = [_fm(type="verteiler", name=b["name"],
                         raum=rooms.get(b.get("room_id") or 0, {}).get("name", ""),
                         position=b.get("position_note", ""), incoming=b.get("incoming", "")),
                     "", f"# Verteiler: {b['name']}", ""]
            if b.get("position_note"):
                lines.append(f"Standort: {b['position_note']}")
            if b.get("incoming"):
                lines.append(f"Zuleitung: {b['incoming']}")
            lines += ["", "## Stromkreise", "",
                      "| Kreis | FI | LS | Phase | Kabel | Installationen |",
                      "|---|---|---|---|---|---|"]
            for c in [x for x in data["circuits"] if x.get("board_id") == b["id"]]:
                n = sum(1 for p in data["points"] if p.get("circuit_id") == c["id"])
                lines.append(
                    f"| [[Stromkreise/{_circuit_file(c)}|{c['label']}]] | {c.get('fi_ref') or ''} "
                    f"| {c.get('ls_typ') or ''} | {c.get('phase') or ''} | {c.get('cable') or ''} | {n} |")
            pm = photos_md("board", b["id"])
            if pm:
                lines += ["", "## Fotos", "", pm]
            if b.get("notizen"):
                lines += ["", "## Notizen", "", b["notizen"]]
            z.writestr(f"HausDoku/Verteiler/{_board_file(b)}.md", "\n".join(lines) + "\n")

        # -- Stromkreise -----------------------------------------------------
        for c in data["circuits"]:
            b = boards.get(c.get("board_id") or 0, {})
            lines = [_fm(type="stromkreis", name=c["label"], verteiler=b.get("name", ""),
                         fi=c.get("fi_ref", ""), ls=c.get("ls_typ", ""), phase=c.get("phase", ""),
                         kabel=c.get("cable", "")),
                     "", f"# Stromkreis: {c['label']}", ""]
            if b:
                lines.append(f"Verteiler: [[Verteiler/{_board_file(b)}|{b['name']}]]")
            if c.get("consumers_note"):
                lines.append(f"Verbraucher: {c['consumers_note']}")
            lines += ["", "## Installationen an diesem Kreis", ""]
            for p in [x for x in data["points"] if x.get("circuit_id") == c["id"]]:
                rname = rooms.get(p.get("room_id") or 0, {}).get("name", "")
                lines.append(f"- [[Installationen/{_point_file(p)}|{_point_name(p)}]]"
                             + (f" ({rname})" if rname else ""))
            if c.get("notizen"):
                lines += ["", "## Notizen", "", c["notizen"]]
            z.writestr(f"HausDoku/Stromkreise/{_circuit_file(c)}.md", "\n".join(lines) + "\n")

        # -- Etagen ----------------------------------------------------------
        for lv in data["levels"]:
            pr_name = props.get(lv.get("property_id") or 0, {}).get("name", "")
            lines = [_fm(type="etage", name=lv["name"], gebaeude=pr_name, plan_mode=lv.get("plan_mode", "")), "",
                     f"# {lv['name']}", ""]
            if lv.get("image_path") and (UPLOAD_DIR / lv["image_path"]).is_file():
                lines.append(f"![[assets/grundrisse/{Path(lv['image_path']).name}]]")
                lines.append("")
            lines += ["## Räume", ""]
            for r in [x for x in data["rooms"] if x.get("level_id") == lv["id"]]:
                lines.append(f"- [[Raeume/{_room_file(r)}|{r['name']}]]"
                             + (f" ({r['area_m2']} m²)" if r.get("area_m2") else ""))
            lines += ["", "## Installationen", ""]
            for p in [x for x in data["points"] if x.get("level_id") == lv["id"]]:
                lines.append(f"- [[Installationen/{_point_file(p)}|{_point_name(p)}]]"
                             f" – {TYPES.get(p.get('type') or '', {}).get('label', p.get('type') or '')}")
            pm = photos_md("level", lv["id"])
            if pm:
                lines += ["", "## Fotos", "", pm]
            z.writestr(f"HausDoku/Etagen/{_level_file(lv)}.md", "\n".join(lines) + "\n")

        # -- Räume -----------------------------------------------------------
        for r in data["rooms"]:
            lv = levels.get(r.get("level_id") or 0, {})
            lines = [_fm(type="raum", name=r["name"], etage=lv.get("name", ""),
                         area_id=r.get("ha_area_id", ""), m2=r.get("area_m2") or ""),
                     "", f"# {r['name']}", ""]
            if lv:
                lines.append(f"Etage: [[Etagen/{_level_file(lv)}|{lv['name']}]]")
            if r.get("area_m2"):
                lines.append(f"Fläche: {r['area_m2']} m²")
            lines += ["", "## Installationen", "",
                      "| Objekt | Typ | Stromkreis | HA-Entity | Höhe |", "|---|---|---|---|---|"]
            for p in [x for x in data["points"] if x.get("room_id") == r["id"]]:
                circ = circuits.get(p.get("circuit_id") or 0, {})
                lines.append(
                    f"| [[Installationen/{_point_file(p)}|{_point_name(p)}]] "
                    f"| {TYPES.get(p.get('type') or '', {}).get('label', p.get('type') or '')} "
                    f"| {('[[Stromkreise/' + _circuit_file(circ) + '|' + circ['label'] + ']]') if circ else '–'} "
                    f"| {p.get('ha_entity_id') or ''} | {p.get('mount_height_m') if p.get('mount_height_m') is not None else ''} |")
            pm = photos_md("room", r["id"])
            if pm:
                lines += ["", "## Fotos", "", pm]
            if r.get("notizen"):
                lines += ["", "## Notizen", "", r["notizen"]]
            z.writestr(f"HausDoku/Raeume/{_room_file(r)}.md", "\n".join(lines) + "\n")

        # -- Installationen --------------------------------------------------
        for p in data["points"]:
            t = TYPES.get(p.get("type") or "", {})
            r = rooms.get(p.get("room_id") or 0, {})
            lv = levels.get(p.get("level_id") or (r.get("level_id") or 0), {})
            circ = circuits.get(p.get("circuit_id") or 0, {})
            bd = boards.get(p.get("board_id") or (circ.get("board_id") if circ else 0) or 0, {})
            hf = _jload(p.get("hand_fields_json"), {})
            lines = [_fm(type="installation", name=_point_name(p), kategorie=t.get("category", p.get("category", "")),
                         typ=p.get("type", ""), etage=lv.get("name", ""), raum=r.get("name", ""),
                         entity_id=p.get("ha_entity_id", ""), device_id=p.get("ha_device_id", ""),
                         stromkreis=circ.get("label", ""), verteiler=bd.get("name", ""),
                         hoehe_m=_height(p),
                         status=p.get("status", ""), verifiziert=p.get("verified_at", "")),
                     "", f"# {_point_name(p)}", "",
                     f"- Typ: {t.get('label', p.get('type') or '')}"
                     + (f" ({p['variant']})" if p.get("variant") else ""),
                     f"- Kategorie: {t.get('category_label', p.get('category', ''))}"]
            if r:
                lines.append(f"- Raum: [[Raeume/{_room_file(r)}|{r['name']}]]")
            if lv and not r:
                lines.append(f"- Etage: [[Etagen/{_level_file(lv)}|{lv['name']}]]")
            if circ:
                lines.append(f"- Stromkreis: [[Stromkreise/{_circuit_file(circ)}|{circ['label']}]]")
            if bd:
                lines.append(f"- Verteiler: [[Verteiler/{_board_file(bd)}|{bd['name']}]]")
            if p.get("ha_entity_id"):
                lines.append(f"- Home Assistant: `{p['ha_entity_id']}`")
            if p.get("mount_height_m") is not None:
                lines.append(f"- Montagehöhe: {p['mount_height_m']} m")
            if p.get("x_m") is not None:
                lines.append(f"- Position (Plan): x={p['x_m']} m, y={p['y_m']} m")
            lines.append(f"- Status: {p.get('status') or ''}"
                         + (f" · gesehen am {p['verified_at']}" if p.get("verified_at") else ""))
            if isinstance(hf, dict) and hf:
                lines += ["", "## Freifelder", ""]
                for k, v in hf.items():
                    if v not in (None, ""):
                        lines.append(f"- {k}: {v}")
            pm = photos_md("point", p["id"])
            if pm:
                lines += ["", "## Fotos", "", pm]
            if p.get("notizen"):
                lines += ["", "## Notizen", "", p["notizen"]]
            z.writestr(f"HausDoku/Installationen/{_point_file(p)}.md", "\n".join(lines) + "\n")

        # -- Maschinenlesbar -------------------------------------------------
        z.writestr("HausDoku/hausplan.json", json.dumps(data, ensure_ascii=False, indent=2))
        z.writestr("HausDoku/ha-house3d.json", json.dumps(ha_house3d(data), ensure_ascii=False, indent=2))
        z.writestr("HausDoku/stromkreise.csv", _csv(
            ["Label", "Verteiler", "FI", "LS", "Phase", "Kabel", "Verbraucher", "Notizen"],
            [[c["label"], boards.get(c.get("board_id") or 0, {}).get("name", ""), c.get("fi_ref", ""),
              c.get("ls_typ", ""), c.get("phase", ""), c.get("cable", ""), c.get("consumers_note", ""), c.get("notizen", "")]
             for c in data["circuits"]]))
        z.writestr("HausDoku/installationen.csv", _csv(
            ["Name", "Typ", "Kategorie", "Etage", "Raum", "Stromkreis", "HA-Entity", "Höhe_m", "Status", "Verifiziert"],
            [[_point_name(p), p.get("type", ""), p.get("category", ""),
              levels.get(p.get("level_id") or 0, {}).get("name", ""),
              rooms.get(p.get("room_id") or 0, {}).get("name", ""),
              circuits.get(p.get("circuit_id") or 0, {}).get("label", ""),
              p.get("ha_entity_id", ""), _height(p), p.get("status", ""), p.get("verified_at", "")]
             for p in data["points"]]))
    return buf.getvalue()


def _csv(header: list[str], rows: list[list]) -> str:
    out = io.StringIO()
    w = csv.writer(out, delimiter=";")
    w.writerow(header)
    w.writerows(rows)
    return out.getvalue()


def _notfall_points(data: dict) -> list[dict]:
    keys = {"shutoff", "meter", "boiler", "manifold"}
    out = [p for p in data["points"] if (p.get("type") or "") in keys]
    out.sort(key=lambda p: (0 if (p.get("type") == "shutoff" and "haupt" in (p.get("variant") or "").lower()) else 1, p["id"]))
    return out


def ha_house3d(data: dict) -> dict:
    """Rückexport ins ha-house3d-Planformat (3D-Dollhouse-Schnittstelle)."""
    levels, rooms, lights = [], [], []
    for lv in data["levels"]:
        levels.append({"id": slugify(lv["name"]), "name": lv["name"], "wallHeight": 2.5})
    lmap = {l["id"]: slugify(l["name"]) for l in data["levels"]}
    for r in data["rooms"]:
        rect = _jload(r.get("rect_json"), None)
        if not rect:
            continue
        rooms.append({"id": slugify(r["name"]), "name": r["name"], "level": lmap.get(r.get("level_id") or 0, ""),
                      "rect": [rect.get("x", 0), rect.get("y", 0), rect.get("w", 0), rect.get("h", 0)]})
    for p in data["points"]:
        if p.get("type") != "light" or p.get("x_m") is None:
            continue
        item = {"id": f"{slugify(p.get('label') or 'licht')}-{p['id']}", "name": _point_name(p),
                "type": "ceiling", "pos": [p["x_m"], p["y_m"]], "level": lmap.get(p.get("level_id") or 0, "")}
        if p.get("ha_entity_id"):
            item["link"] = {"service": "homeassistant", "id": p["ha_entity_id"]}
        lights.append(item)
    return {"version": 1, "name": data["settings"].get("hausname", "Haus"),
            "levels": levels, "rooms": rooms, "openings": [], "furniture": [], "lights": lights}
