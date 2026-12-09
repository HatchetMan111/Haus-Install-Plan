"""Kleine Hilfen: Dateinamen-Slug (DE), Polyline-Länge, Bildmaße ohne PIL."""
from __future__ import annotations

import math
import re
import struct


def slugify(text: str, fallback: str = "objekt") -> str:
    """Deutschen Text in einen datei-/URL-sicheren Slug wandeln (ä→ae …)."""
    s = (text or "").strip().lower()
    for src, dst in (("ä", "ae"), ("ö", "oe"), ("ü", "ue"), ("ß", "ss")):
        s = s.replace(src, dst)
    s = re.sub(r"[^a-z0-9]+", "-", s).strip("-")
    s = re.sub(r"-{2,}", "-", s)
    return s[:60] or fallback


def polyline_length(points) -> float:
    """Gesamtlänge einer [[x,y],…]-Polyline in Metern (auf 2 Stellen)."""
    try:
        pts = [(float(p[0]), float(p[1])) for p in points]
    except (TypeError, ValueError, IndexError):
        return 0.0
    total = 0.0
    for (x1, y1), (x2, y2) in zip(pts, pts[1:]):
        total += math.hypot(x2 - x1, y2 - y1)
    return round(total, 2)


def image_size(data: bytes) -> tuple[int, int]:
    """Bildmaße aus PNG/JPEG/GIF/WebP-Header lesen ((0,0) wenn unbekannt)."""
    try:
        if data[:8] == b"\x89PNG\r\n\x1a\n" and len(data) >= 24:
            w, h = struct.unpack(">II", data[16:24])
            return int(w), int(h)
        if data[:3] == b"\xff\xd8\xff":
            i = 2
            while i + 9 < len(data):
                if data[i] != 0xFF:
                    break
                marker = data[i + 1]
                if marker in (0xC0, 0xC1, 0xC2):  # SOF0/1/2
                    h, w = struct.unpack(">HH", data[i + 5:i + 9])
                    return int(w), int(h)
                seglen = struct.unpack(">H", data[i + 2:i + 4])[0]
                i += 2 + seglen
            return (0, 0)
        if data[:6] in (b"GIF87a", b"GIF89a") and len(data) >= 10:
            w, h = struct.unpack("<HH", data[6:10])
            return int(w), int(h)
        if data[:4] == b"RIFF" and data[8:12] == b"WEBP" and len(data) >= 30:
            if data[12:16] == b"VP8X":
                w = int.from_bytes(data[24:27], "little") + 1
                h = int.from_bytes(data[27:30], "little") + 1
                return w, h
            if data[12:16] == b"VP8 " and len(data) >= 30:
                w = struct.unpack("<H", data[26:28])[0] & 0x3FFF
                h = struct.unpack("<H", data[28:30])[0] & 0x3FFF
                return int(w), int(h)
    except (struct.error, IndexError):
        return (0, 0)
    return (0, 0)
