"""Einbaupunkt-Kategorien und -Typen (Elektro/Wasser/Heizung/Netzwerk/SmartHome).

Eine gemeinsame `points`-Tabelle mit Kategorie+Typ statt vieler Tabellen:
neue Geräteart = neuer Eintrag hier + Frontend-Symbol, kein Umbau.
`height` = Standard-Montagehöhe über Fußboden in Metern (None = keine Angabe).
`symbol` = Kurzzeichen für den Plan (wird im SVG als Text gerendert).
"""
from __future__ import annotations

# category -> {label, farbe, types: {type: {label, symbol, height, varianten}}}
CATEGORIES: dict[str, dict] = {
    "elektro": {
        "label": "Elektro",
        "farbe": "#f59e0b",
        "types": {
            "switch": {"label": "Schalter", "symbol": "S", "height": 1.05,
                       "varianten": ["Ein/Aus", "Wechsler", "Serien", "Dimmer", "Taster", "Bewegungsmelder", "Jalousie"]},
            "outlet": {"label": "Steckdose", "symbol": "⏚", "height": 0.3,
                       "varianten": ["Einfach", "Doppelt", "Mit Schalter", "FI-gesichert", "Außen/IP44", "Boden"]},
            "light": {"label": "Lichtauslass", "symbol": "○", "height": 2.4,
                      "varianten": ["Deckenlicht", "Wandleuchte", "Spots", "LED-Streifen"]},
            "junction_box": {"label": "Abzweigdose", "symbol": "D", "height": 2.1, "varianten": []},
            "floor_outlet": {"label": "Bodensteckdose", "symbol": "⌗", "height": 0.0, "varianten": []},
            "consumer": {"label": "Verbraucher", "symbol": "V", "height": None,
                         "varianten": ["Herd", "Wallbox", "PV-Wechselrichter", "Wärmepumpe", "Sonstiges"]},
        },
    },
    "wasser": {
        "label": "Wasser",
        "farbe": "#3b82f6",
        "types": {
            "shutoff": {"label": "Absperrventil", "symbol": "W", "height": None,
                        "varianten": ["Hauptabsperrung", "Etage", "Raum", "Gerät"]},
            "water_outlet": {"label": "Wasseranschluss", "symbol": "💧", "height": 0.6, "varianten": ["Kalt", "Warm", "Kalt+Warm"]},
            "drain": {"label": "Ablauf", "symbol": "A", "height": 0.0, "varianten": []},
            "meter": {"label": "Zähler", "symbol": "Z", "height": 1.5, "varianten": ["Wasserzähler", "Stromzähler"]},
        },
    },
    "heizung": {
        "label": "Heizung",
        "farbe": "#ef4444",
        "types": {
            "radiator": {"label": "Heizkörper", "symbol": "H", "height": 0.6, "varianten": []},
            "thermostat": {"label": "Thermostat", "symbol": "T", "height": 1.5, "varianten": ["Raumthermostat HAN", "Raumthermostat smart"]},
            "manifold": {"label": "Heizkreisverteiler", "symbol": "K", "height": 0.5, "varianten": []},
            "boiler": {"label": "Wärmeerzeuger", "symbol": "🔥", "height": None,
                       "varianten": ["Gastherme", "Wärmepumpe", "Öl", "Pellet", "Durchlauferhitzer"]},
        },
    },
    "netzwerk": {
        "label": "Netzwerk",
        "farbe": "#8b5cf6",
        "types": {
            "lan": {"label": "LAN-Dose", "symbol": "≋", "height": 0.3, "varianten": ["CAT6", "CAT6A", "CAT7"]},
            "patch": {"label": "Patchfeld/Switch", "symbol": "⛓", "height": None, "varianten": []},
        },
    },
    "smarthome": {
        "label": "SmartHome",
        "farbe": "#10b981",
        "types": {
            "sensor": {"label": "Sensor", "symbol": "◎", "height": None,
                       "varianten": ["Temperatur", "Feuchte", "Bewegung", "Fenster/Tür", "Wassermelder", "Rauch"]},
            "actor": {"label": "Aktor", "symbol": "⚙", "height": None,
                      "varianten": ["Relais", "Dimmer", "Rolladen", "Heizungsaktor"]},
            "actuator_button": {"label": "Taster/Schalter smart", "symbol": "✦", "height": 1.05, "varianten": []},
        },
    },
}

RUN_CATEGORIES = {
    "electric": {"label": "Elektroleitung", "farbe": "#f59e0b"},
    "water": {"label": "Wasserleitung", "farbe": "#3b82f6"},
    "heating": {"label": "Heizungsleitung", "farbe": "#ef4444"},
    "network": {"label": "Netzwerkkabel", "farbe": "#8b5cf6"},
}


def flat_types() -> dict[str, dict]:
    """{type: {label, category, symbol, height, varianten}} – bequem für Validierung/UI."""
    out: dict[str, dict] = {}
    for cat, cdef in CATEGORIES.items():
        for typ, tdef in cdef["types"].items():
            out[typ] = {**tdef, "category": cat, "category_label": cdef["label"], "farbe": cdef["farbe"]}
    return out


def default_height(typ: str):
    return flat_types().get(typ, {}).get("height")
