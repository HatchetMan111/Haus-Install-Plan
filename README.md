# HausBauPlan (Proxmox-LXC)

Lokale Bau- & Elektro-Dokumentation für dein physisches Haus – vollständig offline,
ohne Cloud, ohne Konto. Grundriss als Bild importieren **oder** selbst zeichnen,
dann per Klick dokumentieren: Verteiler & Stromkreise, Schalter, Steckdosen, Licht,
Wasser-Absperrung, Heizung – und SmartHome-Geräte verlinken (Home-Assistant-Entity-ID).
Export als Obsidian-Markdown-Paket (1 Datei je Objekt, mit `[[Links]]`).

Frontend: **React + Vite** · Backend: **Python/FastAPI + SQLite**
· Web-UI: **http://<LXC-IP>:8145** · Basis: Debian 13 LXC (unprivilegiert, 2 vCPU / 2 GB / 8 GB)

> **Repository:** [github.com/HatchetMan111/Haus-Install-Plan](https://github.com/HatchetMan111/Haus-Install-Plan) · Version **v1.2.0** · Lizenz MIT (siehe §6)

> Hintergrund: Kein vorhandenes Tool dokumentiert Verdrahtung, Sicherungskasten oder
> Schalter-Positionen. HausBauPlan schließt genau diese Lücke und ist bewusst als
> **Doku-Werkzeug** gebaut (kein 3D, keine Simulation) – gedacht für den Rundgang
> mit dem Handy: Raum wählen, sehen, antippen, Foto dazu, fertig.
> Das Datenmodell ist integrationsfähig: Obsidian-Export, ha-house3d-Pläne
> (3D-Puppenhaus) und Home-Assistant-Entity-IDs sind von Anfang an vorgesehen.

---

## 1. Installation (Einzeiler auf dem Proxmox-Host)

```bash
bash -c "$(wget -qLO - https://raw.githubusercontent.com/HatchetMan111/Haus-Install-Plan/main/install/hausbauplan.sh)"
```

> **CDN-Hinweis:** GitHub Raw kann nach einem Push einige Minuten veraltet sein.
> Wenn der Einzeiler oben noch eine alte Version lädt, nimm den Stand des
> aktuellen Commits (funktioniert sofort, kein Cache):
>
> ```bash
> bash -c "$(wget -qLO - https://raw.githubusercontent.com/HatchetMan111/Haus-Install-Plan/6401e65fbd10d28db35d3b02718ed687670b72b2/install/hausbauplan.sh)"
> ```

Das Skript erstellt selbstständig einen LXC (nächste freie CT-ID, Debian 13,
unprivilegiert, nesting, `onboot=1`), installiert Node 22 + Python-Abhängigkeiten,
baut das React-Frontend, richtet nginx (Port 8145) + systemd-Service ein und
verifiziert am Ende Service, Web-UI und API.

### Optionen

```bash
# Eigene Container-ID / Ressourcen
bash -c "$(wget -qLO - .../install/hausbauplan.sh)" -- --id 120 --cores 2 --memory 2048 --disk 8

# Root-Disk gezielt auf einen Storage legen (z. B. wenn 'local' fast voll ist)
bash -c "$(wget -qLO - .../install/hausbauplan.sh)" -- --storage local-lvm

# Aktuellen Stand aktualisieren (Code + Build, DB + Fotos bleiben erhalten)
bash -c "$(wget -qLO - .../install/hausbauplan.sh)" -- --update

# Status / Deinstallation
bash -c "$(wget -qLO - .../install/hausbauplan.sh)" -- --status
bash -c "$(wget -qLO - .../install/hausbauplan.sh)" -- --uninstall
```

> **Storage-Auswahl:** Ohne `--storage` zeigt der Installer im Terminal ein
> Auswahl-Menü aller Container-Storages mit freiem Platz (Enter = meiste freie GB);
> nicht-interaktiv wird automatisch der Storage mit den meisten freien GB gewählt.
> Ist der gewählte Storage zu klein für die Root-Disk, bricht der Installer mit
> einer Liste aller Alternativen ab statt einen CT anzulegen, der sofort vollläuft.

> **Aufruf-Kuriosum:** `bash -c "$(wget …)" --update` schickt `--update` in `$0`.
> Das Skript fängt das ab (`$0`-Fallback) – **beide** Varianten funktionieren:
> `… --update` und `… -- --update`. Der `--`-Trenner wird dabei entfernt.
> Beispiel: `bash -c "$(wget -qLO - <URL>)" -- --update --id 120`

---

## 2. Funktionen

| Bereich | Was es tut |
|---|---|
| **Übersicht** | Zähler, Verteiler-Übersicht, Zuletzt erfasst, **Offene Baustellen** (Punkte ohne Stromkreis / ohne Foto / nie verifiziert) |
| **Plan je Etage** | Zwei Modi, eine Koordinatenwelt (Meter): **Bild** (Grundriss hochladen, mit 2-Punkt-Kalibrierung auf echten Maßstab bringen, Punkte draufsetzen) oder **Zeichnen** (Rechteck-Räume ziehen, Türen/Fenster setzen). Echte Symbole statt Buchstaben (Heizkörper mit Lamellen, Licht mit Strahlen, Schalter-Platte, Steckdose, Absperrventil …), **Punkte & Verteiler per Drag & Drop verschieben**, Beschriftungen werden kollisionsfrei platziert. Layer für Elektro/Wasser/Heizung/Netzwerk/SmartHome/Leitungen |
| **Verteiler** | Sicherungskasten-Ansicht: Verteiler anlegen, Stromkreise mit FI-Gruppe, LS-Typ, Phase, Kabel – Punkte pro Kreis auflisten |
| **Alles im Haus** | Alle Einbaupunkte mit Kategorie/Typ (Schalter, Steckdose, Licht, Abzweigdose, Absperrventil, Heizkörper, LAN, Sensor …), Montagehöhe, Variante, Status, „gesehen am“, Foto, Home-Assistant-Entity-ID, Freifeldern (Handnotizen) |
| **Mehrere Gebäude** 🏘️ | Haupthaus, Scheune, Garage & Co. getrennt dokumentieren (Auswahl oben im Kopfbereich), am Ende per „Zusammenführen“ zu einem Anwesen verschmelzen – Etagen wechseln ins Ziel-Gebäude, nichts geht verloren |
| **Rundgang** | Zimmer wählen → Symbol antippen, wenn du es siehst → Foto direkt mitnehmen (Handy-Kamera) → fertig. Der schnellste Weg, ein Zimmer in Minuten zu dokumentieren |
| **Familien-Buch** 📖 | Das Übergabe-Heft: Notfall-Seite zuerst, dann Sicherungskasten, Zimmer für Zimmer mit Fotos – **druckbar** (Browser-Drucken → PDF/Papier) für die nächste Generation |
| **Einfach-Modus** | Schalter unter 💾 Weitergeben & Teilen: versteckt Technik-Felder (Home-Assistant-IDs, Plan-Koordinaten), damit die Familie ohne Fachjargon weiterpflegen kann |
| **Notfall-Hilfe & Suche** | „Wo ist was?“: Haupt-Wasserabsperrung, Zähler, Verteiler, Heizung mit Raum, Foto und Verifizierungs-Datum – plus Volltextsuche über alles |
| **Räume** | Räume je Etage, Fläche, HA-Area-ID, Rechteck-Geometrie fein einstellen |
| **Leitungen** | Leitungswege als Polyline auf dem Plan malen (Elektro/Wasser/Heizung/Netzwerk), Länge wird aus dem Maßstab berechnet |
| **Daten & Export** | **Obsidian-Paket (ZIP)**: `HausDoku/` mit 1 Markdown-Datei je Objekt (Frontmatter + `[[Wikilinks]]` + eingebettete Fotos/Pläne), dazu `hausbauplan.json`, `ha-house3d.json`, CSVs. Import von hausbauplan.json und ha-house3d-Plänen (z. B. aus Sweet Home 3D) |

**So funktioniert die Kalibrierung (Bildmodus):** Zwei bekannte Punkte auf dem
Grundriss anklicken (z. B. zwei Raumecken), echte Distanz in Metern eintragen –
ab da liegen alle Punkte und Leitungslängen in echten Metern und sind mit dem
Zeichenmodus (z. B. importierten ha-house3d-Plänen) kompatibel.

**Beispiel-Haus:** Bei leerer Datenbank (Übersicht oder Daten-Tab) mit einem Klick
Demo-Daten laden – ein komplettes Haus mit **Grundriss-Zeichnung** (EG + OG,
Räume, Türen/Fenster, Verteiler-Position, Leitungen), 4 Stromkreise, 15 Punkte –
ideal zum Ausprobieren, danach einfach die echten Daten aufnehmen.

---

## 3. Architektur (Container)

```
Browser ──► nginx :8145 ──► FastAPI :8146 (127.0.0.1)
                 │
                 └─ statisches React-Build (/opt/hausbauplan/static)
Daten:  /opt/hausbauplan/data/hausbauplan.db (SQLite, WAL)
        /opt/hausbauplan/data/uploads/ (Grundriss-Bilder, Fotos)
Logs:   /var/log/hausbauplan.log + journalctl -u hausbauplan
```

| Datei | Zweck |
|---|---|
| `install/hausbauplan.sh` | Host-Installer (Proxmox): CT erstellen, Setup, Verifikation |
| `deploy/inner.sh` | In-Container-Setup: Pakete, Node, App-Code, Build, nginx, systemd |
| `deploy/hausbauplan.service` | systemd-Unit (Referenz; wird von `inner.sh` geschrieben) |
| `backend/app/` | FastAPI-App: `db.py` (Schema v1), `categories.py` (Punkt-Typen), `routers/` (CRUD, System, Transfers), `services/` (Obsidian-/CSV-/JSON-Export, Plan-Import) |
| `frontend/src/` | React-SPA: `App.jsx` (Tabs), `PlanView.jsx` (SVG-Planeditor), `PointForm.jsx` (Punkt-Formular mit Fotos/Freifildern) |
| `harness/run.sh` | Mock-Harness für den Installer (pveam/pct-Mocks, 8 Fälle) |
| `tests/test_api.py` | pytest: CRUD, Kalibrierung, Exporte, Importe |

### Verifikation (automatisch am Ende der Installation)

- `systemctl is-active hausbauplan` und `nginx`
- `curl -L http://127.0.0.1:8145/` → **HTTP 200**
- `curl -L http://127.0.0.1:8145/api/health` → **HTTP 200** (JSON)

Ausgabe am Ende zeigt eine grafische Abschluss-Box mit den ersten Schritten
(Zimmer-Rundgang, Sicherungskasten, Familien-Buch drucken), DHCP-Tipp und –
falls `qrencode` auf dem Host installiert ist – einem QR-Code zum Scannen
(Handy draufhalten statt URL abtippen; optional: `apt install qrencode`).

### Datenmodell (Kurzform)

Etagen (`levels`, Modus bild/zeichnen/liste + Kalibrierung) → Räume (`rooms`,
Rechteck/Umriss in Metern, HA-Area) · Verteiler (`boards`) → Stromkreise
(`circuits`, FI/LS/Phase/Kabel) · Einbaupunkte (`points`, eine Tabelle für alle
Kategorien Elektro/Wasser/Heizung/Netzwerk/SmartHome, mit Stromkreis-,
HA-Entity- und Foto-Bezug) · Leitungen (`runs`, Polylines) · Fotos (`photos`).

---

## 4. Bedienung (Browser)

1. **Start:** Übersicht → „Beispiel-Haus laden“ *oder* direkt loslegen.
2. **Etage anlegen** (Plan-Tab oder Räume-Tab): Modus **Zeichnen** (Räume als
   Rechtecke), **Bild** (Grundriss hochladen + kalibrieren) oder **Liste**.
3. **Verteiler anlegen** (Tab ⚡): z. B. „Hauptverteiler EG“, dann Stromkreise
   (B10 EG Licht, FI EG, NYM-J 3x1,5 …).
4. **Erfassen:** Im **Rundgang** Raum wählen und der Reihe nach antippen, was du
   siehst (mit Foto & „Heute gesehen“), oder im **Plan** Punkte per Klick setzen
   und Stromkreis zuweisen. Rot markierte Punkte = ohne Stromkreis.
5. **Notfall-Tab** zeigt Absperrventil/Zähler/Verteiler auf einen Blick.
6. **Obsidian:** Tab 💾 → „Obsidian-Paket (ZIP)“ herunterladen, `HausDoku/` in
   deinen Vault legen – `[[Links]]` und `![[Bilder]]` funktionieren direkt.
7. **Update:** Einzeiler mit `--update` (Daten + Fotos bleiben erhalten).

---

## 5. Update / Deinstallation / Wartung

```bash
# Update (Code + Build; DB + Uploads bleiben erhalten)
bash -c "$(wget -qLO - https://raw.githubusercontent.com/HatchetMan111/Haus-Install-Plan/main/install/hausbauplan.sh)" -- --update

# Status inkl. URL
bash -c "$(wget -qLO - .../install/hausbauplan.sh)" -- --status

# Logs
pct exec <CTID> -- journalctl -u hausbauplan -n 100 --no-pager
pct exec <CTID> -- tail -f /var/log/hausbauplan.log
```

### Bekannte Stolperfallen (aus anderen Installern gelernt)

- **Arch-Filter**: `pveam`-Cache enthält oft amd64 UND arm64 – der Installer wählt
  das Template passend zur Host-Architektur (`dpkg --print-architecture`), sonst
  bootet der CT nicht.
- **Parallele Schreib-Probe (`config.ensure_dirs`):** Eine feste Probe-Datei
  kollidierte bei parallelen Requests (die App lädt 9 Endpunkte gleichzeitig)
  → intermittente 500er. Probe jetzt eindeutig pro Aufruf (UUID) + `missing_ok`.
- **`warn` vs. `c_warn` in `inner.sh`:** Die Farb-Helfer heißen `c_info/c_ok/
  c_warn/c_err` – ein nacktes `warn` (fremde Vorlage) ist „command not found“
  und killt das Setup mitten im Lauf, sobald der nodesource-Fallback feuert.
- **VM- statt LXC-ID (Live-Grube ProxSmartHome):** VMs und LXC teilen sich den
  ID-Raum 100–999, aber `pct list` sieht nur LXC. War die automatisch gewählte
  ID 100 eine VM, scheiterte `pct create` erst mitten im Lauf. Die Auto-ID
  überspringt jetzt auch belegte VM-IDs (`qm list`), und eine explizite
  `--id` auf einer VM meldet klar „bereits eine VM“ mit Ausweg (`--id 120`).
- **`pct create --start 1` meldet Exit 0**, auch wenn der Spawn scheitert – deshalb
  prüft der Installer den Status aktiv (`verify_ct_started`) und gibt bei Misserfolg
  den Deinstallations-Befehl aus.
- **DNS im CT** kann nach DHCP-Lease-Erneuerung flaky sein – der Installer prüft
  `getent hosts` und setzt Fallback-Nameserver.
- **Bekannter Bash-Eigenbau**: `bash -c "$(...)" --update` schluckt Optionen;
  das Skript hat einen `$0`-Fallback eingebaut.

Roadmap (bewusst nicht in v1): Live-Abgleich mit der Home-Assistant-Registry
(Areas/Geräte/Entities vorschlagen), PDF-Grundriss-Import, gedruckter
Notfallordner-PDF aus den Markdown-Dateien, AnwesenTwin-Bezug (Lageplan).

---

## 6. Lizenz

Projektlizenz: MIT (siehe `LICENSE`). Alle Daten bleiben zu 100 % lokal im Container
(SQLite + Uploads im CT-Datenverzeichnis).
