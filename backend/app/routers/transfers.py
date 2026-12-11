"""Transfers: Grundriss-Bild-Upload, Kalibrierung, Fotos, Import, Exporte."""
from __future__ import annotations

import json
import mimetypes
import re
import uuid
from pathlib import Path

from fastapi import APIRouter, Body, File, Form, HTTPException, UploadFile
from fastapi.responses import Response

from .. import db
from ..config import UPLOAD_DIR
from ..db import execute, get_conn, query_one
from ..services import export as export_svc
from ..services import planimport
from ..services.util import image_size, slugify
from ._crud import crud_get, crud_update

router = APIRouter()

IMG_EXTS = {".png", ".jpg", ".jpeg", ".webp"}
PHOTO_OWNERS = {"point", "room", "board", "level", "circuit"}


def _save_upload(data: bytes, subdir: str, stem: str) -> str:
    """Datei unter uploads/<subdir>/<stem><ext> speichern, relativen Pfad zurückgeben."""
    ext = ".png"
    if data[:3] == b"\xff\xd8\xff":
        ext = ".jpg"
    elif data[:4] == b"RIFF":
        ext = ".webp"
    elif data[:6] in (b"GIF87a", b"GIF89a"):
        ext = ".gif"
    folder = UPLOAD_DIR / subdir
    folder.mkdir(parents=True, exist_ok=True)
    rel = f"{subdir}/{stem}{ext}"
    (UPLOAD_DIR / rel).write_bytes(data)
    return rel


# ---------------------------------------------------------------- Grundriss-Bild
@router.post("/api/levels/{rid}/image")
async def upload_level_image(rid: int, file: UploadFile = File(...)):
    lv = crud_get("levels", rid)
    data = await file.read()
    if not data:
        raise HTTPException(400, "Leere Datei.")
    w, h = image_size(data)
    if (w, h) == (0, 0):
        raise HTTPException(400, "Kein lesbares Bild (PNG/JPG/WebP erwartet).")
    if lv.get("image_path"):
        old = UPLOAD_DIR / lv["image_path"]
        if old.is_file():
            old.unlink(missing_ok=True)
    rel = _save_upload(data, "grundrisse", f"level-{rid}")
    return crud_update("levels", rid, {
        "image_path": rel, "image_w": w, "image_h": h, "plan_mode": "image", "px_per_m": None,
    })


@router.put("/api/levels/{rid}/calibration")
def set_calibration(rid: int, body: dict = Body(...)):
    """Kalibrierung: zwei Bildpunkte (Pixel) + Abstand (m) → px_per_m. Ausweichend:
    direkt {px_per_m} setzen ist ebenfalls erlaubt."""
    lv = crud_get("levels", rid)
    px_per_m = body.get("px_per_m")
    if px_per_m in (None, ""):
        p1, p2, dist = body.get("p1"), body.get("p2"), body.get("dist_m")
        if not (p1 and p2 and dist):
            raise HTTPException(400, "Kalibrierung braucht p1, p2 und dist_m (oder px_per_m direkt).")
        try:
            dx = float(p2[0]) - float(p1[0]); dy = float(p2[1]) - float(p1[1])
            dist_px = (dx * dx + dy * dy) ** 0.5
            px_per_m = dist_px / float(dist)
        except (TypeError, ValueError, IndexError) as exc:
            raise HTTPException(400, "Kalibrierwerte ungültig.") from exc
    if not px_per_m or float(px_per_m) <= 0:
        raise HTTPException(400, "px_per_m muss positiv sein.")
    upd = {"px_per_m": float(px_per_m)}
    for k in ("img_x_m", "img_y_m", "img_opacity"):
        if body.get(k) not in (None, ""):
            upd[k] = float(body[k])
    return crud_update("levels", rid, upd)


@router.get("/api/files/{full_path:path}")
def serve_file(full_path: str):
    """Uploads ausliefern (nur unter uploads/, kein Pfad-Ausbruch)."""
    rel = Path(full_path)
    target = (UPLOAD_DIR / rel).resolve()
    if UPLOAD_DIR.resolve() not in target.parents and target != UPLOAD_DIR.resolve():
        raise HTTPException(403, "Zugriff verweigert.")
    if not target.is_file():
        raise HTTPException(404, "Datei nicht gefunden.")
    media, _ = mimetypes.guess_type(str(target))
    return Response(target.read_bytes(), media_type=media or "application/octet-stream")


# ---------------------------------------------------------------- Fotos
@router.post("/api/photos", status_code=201)
async def upload_photo(owner_type: str = Form(...), owner_id: int = Form(...),
                       caption: str = Form(""), file: UploadFile = File(...)):
    if owner_type not in PHOTO_OWNERS:
        raise HTTPException(400, f"owner_type muss eines von {sorted(PHOTO_OWNERS)} sein.")
    # Owner muss existieren – sonst entstehen verwaiste Fotos ohne Bezug
    owner_table = {"point": "points", "room": "rooms", "board": "boards",
                   "level": "levels", "circuit": "circuits"}[owner_type]
    if query_one(f"SELECT id FROM {owner_table} WHERE id=?", (owner_id,)) is None:
        raise HTTPException(400, f"Zu {owner_type} gibt es keine ID {owner_id}.")
    data = await file.read()
    if not data:
        raise HTTPException(400, "Leere Datei.")
    if image_size(data) == (0, 0):
        raise HTTPException(400, "Kein lesbares Bild (PNG/JPG/WebP erwartet).")
    # Eindeutiger Dateiname (Zufalls-Suffix): ein Zähler kollidiert nach dem
    # Löschen eines Fotos mit dem nächsten Upload und überschriebe eine Datei.
    stem = f"{owner_type}-{owner_id}-{slugify(Path(file.filename or 'foto').stem)}-{uuid.uuid4().hex[:8]}"
    sub = f"fotos/{owner_type}-{owner_id}"
    rel = _save_upload(data, sub, stem)
    cur = get_conn().execute(
        "INSERT INTO photos (owner_type, owner_id, path, filename, caption) VALUES (?,?,?,?,?)",
        (owner_type, owner_id, rel, Path(rel).name, caption))
    row = query_one("SELECT * FROM photos WHERE id=?", (int(cur.lastrowid),))
    return dict(row)


@router.get("/api/photos")
def list_photos(owner_type: str | None = None, owner_id: int | None = None):
    if owner_type and owner_id is not None:
        return [dict(r) for r in db.query(
            "SELECT * FROM photos WHERE owner_type=? AND owner_id=? ORDER BY id", (owner_type, owner_id))]
    return [dict(r) for r in db.query("SELECT * FROM photos ORDER BY id")]


@router.delete("/api/photos/{rid}")
def delete_photo(rid: int):
    row = query_one("SELECT * FROM photos WHERE id=?", (rid,))
    if row is None:
        raise HTTPException(404, "Foto nicht gefunden.")
    p = UPLOAD_DIR / row["path"]
    if p.is_file():
        p.unlink(missing_ok=True)
    execute("DELETE FROM photos WHERE id=?", (rid,))
    return {"ok": True}


# ---------------------------------------------------------------- Import / Export
@router.post("/api/import")
async def import_plan(file: UploadFile = File(...)):
    data_raw = await file.read()
    try:
        payload = json.loads(data_raw.decode("utf-8"))
    except (UnicodeDecodeError, ValueError) as exc:
        raise HTTPException(400, "Kein gültiges JSON.") from exc
    try:
        return planimport.import_any(payload)
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc


@router.get("/api/export/hausbauplan.json")
def export_json():
    body = json.dumps(export_svc.fetch_all(), ensure_ascii=False, indent=2).encode("utf-8")
    return Response(body, media_type="application/json",
                    headers={"Content-Disposition": 'attachment; filename="hausbauplan.json"'})


@router.get("/api/export/ha-house3d.json")
def export_h3d():
    body = json.dumps(export_svc.ha_house3d(export_svc.fetch_all()), ensure_ascii=False, indent=2).encode("utf-8")
    return Response(body, media_type="application/json",
                    headers={"Content-Disposition": 'attachment; filename="haus-plan.json"'})


@router.get("/api/export/obsidian.zip")
def export_obsidian():
    blob = export_svc.obsidian_zip()
    return Response(blob, media_type="application/zip",
                    headers={"Content-Disposition": 'attachment; filename="HausDoku-Obsidian.zip"'})


@router.get("/api/export/{name}.csv")
def export_csv(name: str):
    kind = re.sub(r"[^a-z]", "", name.lower())
    blob = export_svc.obsidian_zip()  # CSVs stehen im ZIP; hier einzeln anbieten:
    import io as _io
    import zipfile as _zip
    with _zip.ZipFile(_io.BytesIO(blob)) as z:
        key = "HausDoku/stromkreise.csv" if kind.startswith("strom") else "HausDoku/installationen.csv"
        data = z.read(key)
    return Response(data, media_type="text/csv",
                    headers={"Content-Disposition": f'attachment; filename="{key.split("/")[-1]}"'})
