#!/bin/bash
# =============================================================================
#  HausBauPlan – Proxmox-Installer (Community-Scripts-Stil)
#
#  Erstellt einen unprivilegierten LXC (Debian 13) mit HausBauPlan:
#  lokale Bau-/Elektrik-Doku – Grundrisse (Bild oder selbst gezeichnet),
#  Verteiler/Stromkreise, Schalter/Steckdosen/Licht, Wasser/Heizung,
#  SmartHome-Verlinkung und Obsidian-Markdown-Export.
#  Frontend: React/Vite · Backend: Python/FastAPI · Web-UI: Port 8145
#
#  Einzeiler:
#    bash -c "$(wget -qLO - https://raw.githubusercontent.com/HatchetMan111/Haus-Install-Plan/main/install/hausbauplan.sh)"
#
#  Optionen:
#    --id <CTID>       Container-ID (Standard: nächste freie ID)
#    --storage <NAME>  Storage für die Root-Disk (Standard: meiste freie GB, sonst Auswahl-Menü)
#    --hostname <NAME> Container-Hostname (Standard: hausbauplan)
#    --cores <N>       vCPU-Kerne (Standard: 2)
#    --memory <MB>     RAM in MB (Standard: 2048)
#    --disk <GB>       Disk in GB (Standard: 8)
#    --update          Bestehende Installation aktualisieren (Code + Build)
#    --uninstall       Container löschen
#    --status          Status + URL anzeigen
#    --help            Hilfe anzeigen
# =============================================================================

set -Eeuo pipefail

# ----------------------------------------------------------------- Variablen
APP_ID="hausbauplan"
CT_HOSTNAME="hausbauplan"
REPO_RAW="https://raw.githubusercontent.com/HatchetMan111/Haus-Install-Plan"
REPO_URL="https://github.com/HatchetMan111/Haus-Install-Plan"
BRANCH="main"
WEB_PORT=8145
ONE_LINER='bash -c "$(wget -qLO - https://raw.githubusercontent.com/HatchetMan111/Haus-Install-Plan/main/install/hausbauplan.sh)"'

DEFAULT_CORES=2
DEFAULT_MEMORY=2048
DEFAULT_DISK=8

CORES="$DEFAULT_CORES"
MEMORY="$DEFAULT_MEMORY"
DISK="$DEFAULT_DISK"
FORCE_ID=""
FORCE_STORAGE=""
MODE="install"

# ----------------------------------------------------------------- Farben
if [ -t 1 ]; then
  C_RESET=$'\033[0m'; C_BOLD=$'\033[1m'; C_DIM=$'\033[2m'
  C_RED=$'\033[31m'; C_GREEN=$'\033[32m'; C_YELLOW=$'\033[33m'
  C_BLUE=$'\033[34m'
else
  C_RESET=""; C_BOLD=""; C_DIM=""; C_RED=""; C_GREEN=""; C_YELLOW=""; C_BLUE=""
fi

info()  { printf '%s[i]%s %s\n'   "$C_BLUE"   "$C_RESET" "$*"; }
ok()    { printf '%s[OK]%s %s\n'  "$C_GREEN"  "$C_RESET" "$*"; }
warn()  { printf '%s[!]%s %s\n'   "$C_YELLOW" "$C_RESET" "$*"; }
err()   { printf '%s[X]%s %s\n'   "$C_RED"    "$C_RESET" "$*" >&2; }
header(){ printf '\n%s%s%s\n' "$C_BOLD" "$*" "$C_RESET"; }

# Installations-Log mitschreiben (wird in on_error als Diagnose ausgegeben).
# stdbuf -oL: zeilen-gepuffert – sonst bleibt das Log im Block-Puffer des tee
# hängen und die Diagnose in on_error liest eine (fast) leere Datei.
LOG_FILE="/tmp/hausbauplan-install.log"
mkdir -p "$(dirname "$LOG_FILE")" 2>/dev/null || true
exec > >(stdbuf -oL -eL tee "$LOG_FILE") 2>&1

fetch_inner_script() {
  local ziel="$1" tmp
  tmp="$(mktemp)"
  local url_base="$REPO_RAW/$BRANCH/deploy/inner.sh"
  local sha_url=""

  for attempt in 1 2 3; do
    case "$attempt" in
      1) url="$url_base?cb=$(date +%s)-$$" ;;
      2)
        sha_url="$(curl -fsSL --max-time 20 "https://api.github.com/repos/HatchetMan111/Haus-Install-Plan/commits/$BRANCH" 2>/dev/null \
          | grep -o '"sha": *"[0-9a-f]\{40\}"' | head -n1 | grep -o '[0-9a-f]\{40\}' || true)"
        if [ -n "$sha_url" ]; then
          url="$REPO_RAW/$sha_url/deploy/inner.sh"
        else
          url="$url_base"
        fi
        ;;
      3) url="$url_base" ;;
    esac
    if curl -fsSL --max-time 60 "$url" -o "$tmp" 2>/dev/null && [ -s "$tmp" ]; then
      mv "$tmp" "$ziel"
      chmod +x "$ziel"
      ok "Inner-Skript geladen (Versuch $attempt)."
      return 0
    fi
    warn "Download von inner.sh fehlgeschlagen (Versuch $attempt)."
  done
  rm -f "$tmp"
  err "Konnte deploy/inner.sh nicht von GitHub laden."
  err "URL: $REPO_RAW/$BRANCH/deploy/inner.sh"
  err "Bitte Internet-/DNS-Verbindung des Proxmox-Hosts prüfen."
  exit 1
}

on_error() {
  local code=$? line=$1 cmd=${2:-}
  err "Abbruch in Zeile $line (Exit $code)${cmd:+: $cmd}."
  err "--- Diagnose (letzte 30 Zeilen) ---"
  tail -n 30 "$LOG_FILE" 2>/dev/null >&2 || true
  err "--- pct status ---"
  [ -n "${CTID:-}" ] && pct status "$CTID" >&2 2>/dev/null || true
  err "--- Vollständiges Log: $LOG_FILE"
  err "--- Tipp: mit 'bash -x' ausführen für ein komplettes Trace: $ONE_LINER"
  exit "$code"
}
trap 'on_error $? ${BASH_LINENO[0]:-0} "$BASH_COMMAND"' ERR

usage() {
  cat <<EOF
${C_BOLD}HausBauPlan – Proxmox-Installer${C_RESET}

${C_BOLD}Installation:${C_RESET}
  ${ONE_LINER}

${C_BOLD}Optionen:${C_RESET}
  --id <CTID>       Container-ID (Standard: nächste freie ID)
  --storage <NAME>  Storage für die Root-Disk (Standard: meiste freie GB, sonst Auswahl-Menü)
  --hostname <NAME> Hostname (Standard: hausbauplan)
  --cores <N>       vCPU-Kerne (Standard: $DEFAULT_CORES)
  --memory <MB>     RAM in MB (Standard: $DEFAULT_MEMORY)
  --disk <GB>       Disk in GB (Standard: $DEFAULT_DISK)
  --update          Bestehende Installation aktualisieren
  --uninstall       Container löschen
  --status          Status + URL anzeigen
  --help            Diese Hilfe

${C_BOLD}Nach der Installation:${C_RESET}
  Web-UI erreichbar unter http://<CONTAINER-IP>:$WEB_PORT
EOF
}

# ----------------------------------------------------------------- Argumente
# Grube (bekannt): `bash -c "$(wget -qLO - URL)" --id 105` belegt $0 statt $1.
# Daher: wenn $0 mit '-' beginnt, ist es der erste Parameter.
if [[ "${0:-}" == -* ]]; then
  set -- "$0" "$@"
fi

# Ein "nur "--"" wird aus der Dokumentation aehnlich `-- --update` entfernt,
# damit beide Varianten funktionieren (mit und ohne Trenner).
if [ "${1:-}" = "--" ]; then
  shift
fi

while [ $# -gt 0 ]; do
  case "$1" in
    --)          shift ;;
    --id)        FORCE_ID="$2"; shift 2 ;;
    --storage)   FORCE_STORAGE="$2"; shift 2 ;;
    --hostname)  CT_HOSTNAME="$2"; shift 2 ;;
    --cores)     CORES="$2"; shift 2 ;;
    --memory)    MEMORY="$2"; shift 2 ;;
    --disk)      DISK="$2"; shift 2 ;;
    --update)    MODE="update"; shift ;;
    --uninstall) MODE="uninstall"; shift ;;
    --status)    MODE="status"; shift ;;
    --help|-h)   usage; exit 0 ;;
    *)           warn "Unbekannte Option: $1"; usage; exit 1 ;;
  esac
done

# ----------------------------------------------------------------- Helfer
need_cmd() {
  command -v "$1" >/dev/null 2>&1 || { err "Benötigter Befehl fehlt: $1"; exit 1; }
}

find_free_id() {
  # VMs und LXCs teilen sich den ID-Raum (100-999): `pct list` sieht nur LXC,
  # eine vorhandene VM mit der Ziel-ID lässt pct create später scheitern
  # (Live-Grube ProxSmartHome: ID 100 war eine VM). Darum beide Listen vereinen.
  local used id
  used="$( { pct list 2>/dev/null | awk 'NR>1 {print $1}' || true; qm list 2>/dev/null | awk 'NR>1 {print $1}' || true; } | sort -u )"
  for id in $(seq 100 999); do
    if ! grep -qx "$id" <<<"$used"; then
      echo "$id"
      return 0
    fi
  done
  return 1
}

# Gehört die ID zu einer VM (QEMU)? (⟨qm status⟩ schlägt für fremde IDs fehl)
vm_exists() {
  command -v qm >/dev/null 2>&1 && qm status "$1" >/dev/null 2>&1
}

# Host-Architektur (WICHTIG: Template-Arch muss zum Host passen!)
host_arch() {
  local arch
  arch="$(dpkg --print-architecture 2>/dev/null || echo "")"
  case "$arch" in
    amd64|arm64) echo "$arch" ;;
    "") case "$(uname -m)" in
          x86_64) echo amd64 ;;
          aarch64|arm64) echo arm64 ;;
          *) echo amd64 ;;
        esac ;;
    *) echo "$arch" ;;
  esac
}

# Nächste freie CT-ID oder --id
CTID="$FORCE_ID"
if [ -z "$CTID" ]; then
  CTID="$(find_free_id)" || { err "Keine freie Container-ID im Bereich 100-999 gefunden."; exit 1; }
  info "Verwende nächste freie ID: $CTID"
fi

# ----------------------------------------------------------------- Status/Update/Uninstall
ensure_ct_running() {
  local id="$1"
  local status
  status="$(pct status "$id" 2>/dev/null | awk '{print $2}')"
  if [ "$status" != "running" ]; then
    info "Container $id ist '$status' – starte ihn ..."
    pct start "$id"
    local i
    for i in $(seq 1 60); do
      sleep 1
      if [ "$(pct status "$id" 2>/dev/null | awk '{print $2}')" = "running" ]; then
        ok "Container $id läuft."
        return 0
      fi
    done
    err "Container $id startet nicht (Timeout 60s)."
    return 1
  fi
  return 0
}

ct_ip() {
  # Grube (bekannt): pct exec Exit != 0 unter pipefail → || true IN die Substitution.
  local ip
  ip="$(pct exec "$1" -- hostname -I 2>/dev/null | tr ' ' '\n' | grep -v '^$' | grep -v '^127\.' | head -n1 || true)"
  echo "$ip"
}

# Große, sofort sichtbare Zugriffs-Info: fette URL + QR-Code zum Scannen
# (Handy draufhalten statt URL abtippen). qrencode ist optional – fehlt es,
# wird die Box einfach ohne QR gedruckt.
print_access_hint() {
  local ip="$1" url="http://${1}:${WEB_PORT}"
  printf '\n  %sDirekt loslegen:%s  %s%s%s\n' "$C_BOLD" "$C_RESET" "$C_GREEN" "$url" "$C_RESET"
  if command -v qrencode >/dev/null 2>&1; then
    printf '  %sHandy draufhalten – QR-Code scannen öffnet HausBauPlan direkt:%s\n\n' "$C_DIM" "$C_RESET"
    qrencode -t UTF8 -m 1 "$url" 2>/dev/null | sed 's/^/  /' || true
  fi
  return 0
}

if [ "$MODE" = "status" ]; then
  header "HausBauPlan – Status"
  FOUND=""
  if [ -n "$FORCE_ID" ]; then
    if pct status "$FORCE_ID" >/dev/null 2>&1; then FOUND="$FORCE_ID"; fi
  else
    while read -r id rest; do
      name="$(echo "$rest" | awk '{print $NF}')"
      if [ "$name" = "$CT_HOSTNAME" ] || [ "$name" = "$APP_ID" ]; then FOUND="$id"; break; fi
    done < <(pct list 2>/dev/null | tail -n +2)
  fi
  if [ -z "$FOUND" ]; then
    err "Kein HausBauPlan-Container gefunden."
    err "Vorhandene Container:"
    pct list >&2 || true
    exit 1
  fi
  ensure_ct_running "$FOUND"
  IP="$(ct_ip "$FOUND")"
  ok "Container: $FOUND ($CT_HOSTNAME)"
  ok "IP:        ${IP:-unbekannt}"
  ok "Web-UI:    http://${IP:-<IP>}:$WEB_PORT"
  pct exec "$FOUND" -- systemctl is-active hausbauplan nginx 2>/dev/null || true
  exit 0
fi

if [ "$MODE" = "uninstall" ]; then
  header "HausBauPlan – Deinstallieren"
  FOUND="$FORCE_ID"
  if [ -z "$FOUND" ]; then
    while read -r id rest; do
      name="$(echo "$rest" | awk '{print $NF}')"
      if [ "$name" = "$CT_HOSTNAME" ] || [ "$name" = "$APP_ID" ]; then FOUND="$id"; break; fi
    done < <(pct list 2>/dev/null | tail -n +2)
  fi
  if [ -z "$FOUND" ]; then
    err "Kein HausBauPlan-Container gefunden."
    exit 1
  fi
  warn "Lösche Container $FOUND (inkl. aller Daten) ..."
  pct stop "$FOUND" >/dev/null 2>&1 || true
  pct destroy "$FOUND" --purge 2>/dev/null || pct destroy "$FOUND" || { err "Container konnte nicht gelöscht werden."; exit 1; }
  ok "Container $FOUND wurde gelöscht."
  exit 0
fi

if [ "$MODE" = "update" ]; then
  header "HausBauPlan – Update"
  FOUND="$FORCE_ID"
  if [ -z "$FOUND" ]; then
    while read -r id rest; do
      name="$(echo "$rest" | awk '{print $NF}')"
      if [ "$name" = "$CT_HOSTNAME" ] || [ "$name" = "$APP_ID" ]; then FOUND="$id"; break; fi
    done < <(pct list 2>/dev/null | tail -n +2)
  fi
  if [ -z "$FOUND" ]; then
    err "Kein HausBauPlan-Container gefunden – bitte --id setzen oder neu installieren."
    exit 1
  fi
  ensure_ct_running "$FOUND"
  # DNS-Zustand prüfen (bekannte Grube: flaky resolv.conf im CT)
  if ! pct exec "$FOUND" -- getent hosts raw.githubusercontent.com >/dev/null 2>&1; then
    warn "DNS im Container defekt – setze Fallback-Nameserver ..."
    pct exec "$FOUND" -- bash -c 'printf "nameserver 1.1.1.1\nnameserver 8.8.8.8\n" > /etc/resolv.conf' || true
    pct exec "$FOUND" -- getent hosts raw.githubusercontent.com >/dev/null 2>&1 || warn "DNS weiterhin defekt – ggf. pct set $FOUND --nameserver 1.1.1.1 + Reboot."
  fi
  info "Aktualisiere Code + Build in Container $FOUND ..."
  # Inner-Skript frisch vom Repo ziehen und ausführen (rollenkonform, Grube 14: pipefail)
  fetch_inner_script /tmp/hausbauplan-inner.sh
  pct push "$FOUND" /tmp/hausbauplan-inner.sh /root/inner.sh
  pct exec "$FOUND" -- env PORT="$WEB_PORT" APP_DIR="/opt/hausbauplan" \
    REPO_URL="$REPO_URL" BRANCH="$BRANCH" \
    bash -c 'set -o pipefail; bash /root/inner.sh 2>&1 | tee -a /var/log/hausbauplan.log'
  IP="$(ct_ip "$FOUND")"
  header "Update abgeschlossen"
  ok "Web-UI: http://${IP:-<IP>}:$WEB_PORT"
  if [ -n "${IP:-}" ]; then print_access_hint "$IP"; fi
  exit 0
fi

# ----------------------------------------------------------------- Installation
header "HausBauPlan – Installation"

# Root-Prüfung
if [ "$(id -u)" -ne 0 ]; then
  err "Dieses Skript muss als root ausgeführt werden (Proxmox-Host)."
  exit 1
fi

# Basis-Abhängigkeiten
for cmd in pct pveam wget curl; do
  need_cmd "$cmd"
done

# ID-Kollision VORAB prüfen (Live-Grube ProxSmartHome: die automatisch gewählte
# ID 100 war eine VM – pct create scheiterte erst nach Template-Suche mit einem
# kryptischen ERR-Abbruch). Klare Meldung + Ausweg statt still durchzulaufen.
if vm_exists "$CTID"; then
  err "Container-ID $CTID ist bereits eine VM (qm status erfolgreich)."
  err "VMs und LXC teilen sich denselben ID-Raum – bitte andere ID wählen:"
  err "  $ONE_LINER --id 120"
  exit 1
fi
if pct status "$CTID" >/dev/null 2>&1; then
  if [ "$(pct status "$CTID" 2>/dev/null | awk '{print $2}')" = "running" ]; then
    err "Container $CTID existiert bereits und läuft."
    err "Andere ID wählen ($ONE_LINER --id 120) oder mit --uninstall erst entfernen."
    exit 1
  fi
  info "Container $CTID existiert (gestoppt) – wird bei der Installation ersetzt."
fi

# Template bereitstellen (arch-korrekt, Grube aus LastBook/Gladys)
ARCH="$(host_arch)"
# WICHTIG (Live auf ProxSmartHome): Debian-Templates tragen Versions-Suffixe,
# z. B. "debian-13-standard_13.6-1_amd64.tar.zst" (NICHT ohne Versionsnummer!).
# Darum: Template DYNAMISCH aus pveam available suchen (Pattern mit Wildcard).
TEMPLATE=""

template_suchen() {
  # Liefert den besten verfügbaren Debian-13/12-Template-Namen für die Host-Arch.
  # Sortiert nach Version (absteigend), neuestes zuerst.
  pveam available 2>/dev/null \
    | grep -E "debian-1[23]-standard[_-][0-9][^_]*_${ARCH}\.tar\.zst" \
    | sort -rV \
    | head -n1 \
    | awk '{print $2}'
}

# Schritt 1: Template-Download
info "Suche passendes Debian-Template für $ARCH ..."
pveam update >/dev/null 2>&1 || warn "pveam update fehlgeschlagen – fahre mit vorhandener Liste fort."

# Erst: ist bereits ein passendes Template im Cache?
# WICHTIG: pveam list liefert den vollen Pfad "local:vztmpl/NAME.tar.zst".
# pct create braucht NUR den Dateinamen nach "local:vztmpl/".
# Darum: Pfad auf basename reduzieren.
TEMPLATE="$(pveam list local 2>/dev/null \
  | grep -E "debian-1[23]-standard[_-][0-9][^_]*_${ARCH}\.tar\.zst" \
  | sort -rV | head -n1 | awk '{print $1}' | xargs -r basename 2>/dev/null || true)"
TEMPLATE="${TEMPLATE:-}"
if [ -n "$TEMPLATE" ]; then
  ok "Verwendbares Template bereits im Cache: $TEMPLATE"
else
  # Zweit: aus pveam available suchen und herunterladen
  TEMPLATE="$(template_suchen || true)"
  TEMPLATE="${TEMPLATE:-}"
  if [ -n "$TEMPLATE" ]; then
    info "Verfügbares Template: $TEMPLATE – lade herunter ..."
    if pveam download local "$TEMPLATE" 2>/dev/null; then
      ok "Template geladen: $TEMPLATE"
    else
      err "pveam download local $TEMPLATE ist fehlgeschlagen."
      err "Diagnose:"
      err "  Host-Architektur: $(uname -m)"
      err "  pveam available | grep debian:"
      pveam available 2>/dev/null | grep -i debian | head -5 >&2 || true
      err "  Vorhandene Templates:"
      pveam list local 2>/dev/null | head -5 >&2 || true
      err "Bitte prüfen: pveam update, Storage-Content 'vztmpl' aktiv?"
      exit 1
    fi
  else
    # Dritt: manueller Download von GitHub (Fallback, falls pveam-Index fehlt)
    warn "Kein Debian-Template in pveam available – versuche manuellen Download ..."
    GITHUB_URL="https://github.com/proxmox/container-templates/raw/master/debian-13-standard_${ARCH}.tar.zst"
    TEMPLATE="debian-13-standard_${ARCH}.tar.zst"
    mkdir -p /var/lib/vz/template/cache 2>/dev/null || true
    if curl -fsSL --max-time 180 "$GITHUB_URL" -o "/var/lib/vz/template/cache/$TEMPLATE" 2>/dev/null; then
      ok "Template manuell nach /var/lib/vz/template/cache geladen."
    else
      err "Kein Debian-Template für $ARCH verfügbar (pveam und manueller Download fehlgeschlagen)."
      err "Diagnose:"
      err "  Host-Architektur: $(uname -m)"
      err "  pveam available | grep debian:"
      pveam available 2>/dev/null | grep -i debian | head -5 >&2 || true
      err "  Vorhandene Templates:"
      pveam list local 2>/dev/null | head -5 >&2 || true
      err "Bitte prüfen: pveam update, Storage-Content 'vztmpl' aktiv?"
      exit 1
    fi
  fi
fi
ok "Template bereit: $TEMPLATE"

# ----------------------------------------------------------------- Storage wählen
# Die Root-Disk landet auf EINEM Storage. Live-Grube: 'local' war fast voll –
# der Installer nahm früher einfach den ersten aktiven Storage aus der Liste.
# Jetzt: --storage NAME gewinnt; sonst Auswahl-Menü (im Terminal) bzw.
# automatisch der Storage mit den meisten freien GB. Kandidaten sind nur
# aktive Container-Storages (dir/lvm/zfs/zfspool UND content rootdir/images).
storage_free_gb() {
  # Freier Platz in GB (ganzzahlig) für Storage $1 – pvesm gibt z. B. 90G/512M/2T aus.
  LC_ALL=C pvesm status 2>/dev/null | awk -v n="$1" '
    NR>1 && $1==n {
      v=$6; mult=1
      if (v ~ /T$/) mult=1024; else if (v ~ /M$/) mult=1/1024; else if (v ~ /K$/) mult=1/1048576
      sub(/[KMGT]$/, "", v); printf "%d", v*mult; exit
    }' || true
}
storage_candidates() {
  # Gibt "NAME FREI_GB" je Zeile aus (unsortiert).
  local _name _type _status _total _used _avail _content _free
  while read -r _name _type _status _total _used _avail; do
    [ "$_status" = "active" ] || continue
    case "$_type" in
      dir|lvm|zfs|zfspool) ;;
      *) continue ;;
    esac
    # Container-tauglich? (content rootdir/images in der storage.cfg)
    if [ -r /etc/pve/storage.cfg ]; then
      _content="$(LC_ALL=C awk -v n="$_name" '
        ($1=="dir" || $1=="lvm" || $1=="zfs" || $1=="zfspool") && $2==n {
          for (i=1; i<=NF; i++) if ($i=="content") { print $(i+1); exit }
        }' /etc/pve/storage.cfg)"
      case "$_content" in
        *rootdir*|*images*|"") ;;
        *) continue ;;
      esac
    fi
    _free="$(storage_free_gb "$_name")"
    printf '%s %s\n' "$_name" "${_free:-0}"
  done < <(LC_ALL=C pvesm status 2>/dev/null | tail -n +2 || true)
}
STORAGE_CANDIDATES="$(storage_candidates | sort -k2 -nr)"
STORAGE_FREE=""
if [ -n "$FORCE_STORAGE" ]; then
  STORAGE="$FORCE_STORAGE"
  STORAGE_FREE="$(printf '%s\n' "$STORAGE_CANDIDATES" | awk -v n="$STORAGE" '$1==n {print $2; exit}')"
  if [ -z "$STORAGE_FREE" ] && [ -n "$STORAGE_CANDIDATES" ]; then
    err "Storage '$STORAGE' ist nicht verfügbar oder kein Container-Storage."
    err "Verfügbare Container-Storages (Name, freie GB):"
    printf '%s\n' "$STORAGE_CANDIDATES" | while read -r _n _f; do err "  $_n ($_f GB frei)"; done
    err "Beispiel: $ONE_LINER --storage local-lvm"
    exit 1
  fi
elif [ -n "$STORAGE_CANDIDATES" ]; then
  STORAGE="$(printf '%s\n' "$STORAGE_CANDIDATES" | head -n1 | awk '{print $1}')"
  # Interaktives Menü nur im echten Terminal (Harness/Pipes laufen automatisch)
  _count="$(printf '%s\n' "$STORAGE_CANDIDATES" | grep -c . || true)"
  if [ "$_count" -gt 1 ] && [ -t 0 ] && [ -t 1 ]; then
    printf '\n%sWelcher Storage soll die Root-Disk (%s GB) bekommen?%s\n' "$C_BOLD" "$DISK" "$C_RESET"
    _i=0
    printf '%s\n' "$STORAGE_CANDIDATES" | while read -r _n _f; do
      _i=$((_i + 1)); printf '  %s) %s%s%s (%s GB frei)\n' "$_i" "$C_BOLD" "$_n" "$C_RESET" "$_f"
    done
    while true; do
      printf 'Zahl eingeben (Enter = [%s] mit meistem Platz): ' "$(printf '%s\n' "$STORAGE_CANDIDATES" | head -n1 | awk '{print $1}')"
      if ! read -r _choice < /dev/tty; then break; fi
      [ -z "$_choice" ] && break
      if printf '%s' "$_choice" | grep -qE '^[0-9]+$' && [ "$_choice" -ge 1 ] && [ "$_choice" -le "$_count" ]; then
        STORAGE="$(printf '%s\n' "$STORAGE_CANDIDATES" | sed -n "${_choice}p" | awk '{print $1}')"
        break
      fi
      warn "Bitte Zahl zwischen 1 und $_count eingeben."
    done
  fi
  STORAGE_FREE="$(printf '%s\n' "$STORAGE_CANDIDATES" | awk -v n="$STORAGE" '$1==n {print $2; exit}')"
else
  STORAGE="local-lvm"
  warn "Kein aktiver Container-Storage erkannt – verwende $STORAGE (bitte prüfen!)."
fi
# Platz-Prüfung: lieber laut abbrechen als einen CT anzulegen, der sofort vollläuft
if [ -n "$STORAGE_FREE" ]; then
  if [ "$STORAGE_FREE" -lt "$DISK" ]; then
    err "Storage '$STORAGE' hat nur $STORAGE_FREE GB frei – benötigt werden ${DISK} GB (Root-Disk)."
    err "Bitte anderen Storage wählen: $ONE_LINER --storage <NAME>"
    err "Verfügbare Container-Storages (freie GB):"
    printf '%s\n' "$STORAGE_CANDIDATES" | while read -r _n _f; do err "  $_n ($_f GB frei)"; done
    exit 1
  elif [ "$STORAGE_FREE" -lt $((DISK + 10)) ]; then
    warn "Achtung: Auf '$STORAGE' sind nur $STORAGE_FREE GB frei (Root-Disk braucht ${DISK} GB)."
  fi
  ok "Verwende Storage: $STORAGE ($STORAGE_FREE GB frei, Root-Disk ${DISK} GB)"
else
  ok "Verwende Storage: $STORAGE (freier Platz unbekannt)"
fi

# WICHTIG (Live auf ProxSmartHome): vztmpl muss NICHT aktiviert sein!
# pct download lädt das Template direkt in den lokalen Cache (/var/lib/vz/template/cache),
# und pct create nutzt den lokalen Pfad "local:vztmpl/...". Das funktioniert AUCH,
# wenn der Ziel-Storage (z. B. local-lvm) kein vztmpl unterstützt – die
# vztmpl-Beschränkung gilt NUR für den Storage, NICHT für den lokalen Template-Cache.

# CT anlegen (unprivileged, nesting, onboot)
info "Erstelle Container $CTID ($CT_HOSTNAME, ${CORES} vCPU, ${MEMORY} MB RAM, ${DISK} GB) ..."
if pct status "$CTID" >/dev/null 2>&1; then
  # CT existiert – vermutlich von fehlgeschlagenem Vorversuch.
  # Wenn er nicht läuft: sauber löschen und neu anlegen (idempotent).
  CT_STATUS="$(pct status "$CTID" 2>/dev/null | awk '{print $2}')"
  if [ "$CT_STATUS" != "running" ]; then
    warn "Container $CTID existiert bereits (Status: $CT_STATUS) – wird für saubere Neuinstallation gelöscht ..."
    pct stop "$CTID" >/dev/null 2>&1 || true
    pct destroy "$CTID" --purge 2>/dev/null || pct destroy "$CTID" 2>/dev/null || true
    ok "Alter Container $CTID entfernt."
  else
    err "Container $CTID existiert bereits und läuft. Andere ID mit --id wählen oder --uninstall."
    exit 1
  fi
fi
# Template aus dem lokalen Cache beziehen (local:vztmpl/...), nicht vom Ziel-Storage.
# WICHTIG (Live auf ProxSmartHome): pct create kennt KEIN --disk!
# Die Root-Disk wird über --rootfs <storage>:<größe> gesetzt (z. B. local-lvm:8).
# Fehler sauber abfangen (rc-Muster statt ERR-Kette): sonst zeigt die Diagnose
# auf eine falsche Zeile und der eigentliche Grund geht im Rauschen unter.
CREATE_RC=0
pct create "$CTID" "local:vztmpl/$TEMPLATE" \
  --hostname "$CT_HOSTNAME" \
  --cores "$CORES" \
  --memory "$MEMORY" \
  --rootfs "${STORAGE}:${DISK}" \
  --net0 "name=eth0,bridge=vmbr0,ip=dhcp" \
  --nameserver "1.1.1.1 8.8.8.8" \
  --onboot 1 \
  --features nesting=1 \
  --unprivileged 1 \
  --description "HausBauPlan (lokal, React + FastAPI) – Port $WEB_PORT" \
  --start 1 || CREATE_RC=$?
if [ "$CREATE_RC" -ne 0 ]; then
  err "Container $CTID konnte nicht erstellt werden (pct create, Exit $CREATE_RC)."
  if vm_exists "$CTID"; then
    err "Ursache: ID $CTID gehört zu einer VM. Andere ID wählen: $ONE_LINER --id 120"
  else
    err "Ursache vermutlich ID-Kollision oder Storage/Template – andere ID versuchen:"
    err "  $ONE_LINER --id 120"
  fi
  err "Vollständiges Log: $LOG_FILE"
  exit "$CREATE_RC"
fi
ok "Container $CTID erstellt."

# Grube (bekannt): pct create --start 1 liefert Exit 0, auch wenn der Spawn scheitert.
verify_ct_started() {
  local id="$1" status
  for i in $(seq 1 15); do
    sleep 1
    status="$(pct status "$id" 2>/dev/null | awk '{print $2}')"
    [ "$status" = "running" ] && { ok "Container $id läuft."; return 0; }
  done
  status="$(pct status "$id" 2>/dev/null | awk '{print $2}')"
  if [ "$status" = "running" ]; then return 0; fi
  err "Container $id läuft nicht (Status: ${status:-unbekannt})."
  if [ "$ARCH" != "$(uname -m | sed 's/x86_64/amd64/;s/aarch64/arm64/')" ]; then
    err "Architektur-Konflikt möglich (Host: $(uname -m), Template: $ARCH)."
  fi
  err "Diagnose: pct start $id; pct status $id"
  err "Deinstallieren: $ONE_LINER --uninstall --id $id"
  exit 1
}
verify_ct_started "$CTID"

# Auf Netz warten (DHCP-Race, nicht blind schlafen)
info "Warte auf Netz im Container ..."
for i in $(seq 1 90); do
  if [ -n "$(pct exec "$CTID" -- hostname -I 2>/dev/null | tr -d ' ' | grep -v '^$' | grep -v '^127\.' || true)" ]; then
    break
  fi
  sleep 1
  [ "$i" -eq 90 ] && { err "Container $CTID bekommt keine IP (DHCP-Timeout)."; exit 1; }
done
IP="$(ct_ip "$CTID")"
[ -n "$IP" ] || { err "Konnte Container-IP nicht ermitteln."; exit 1; }
ok "Container läuft unter $IP"

# DNS im Container prüfen (Grube: flaky resolv.conf)
if ! pct exec "$CTID" -- getent hosts raw.githubusercontent.com >/dev/null 2>&1; then
  warn "DNS im Container defekt – Fallback-Nameserver werden gesetzt ..."
  pct exec "$CTID" -- bash -c 'printf "nameserver 1.1.1.1\nnameserver 8.8.8.8\n" > /etc/resolv.conf' || true
  pct set "$CTID" --nameserver "1.1.1.1 8.8.8.8" 2>/dev/null || true
fi

# Inner-Setup-Skript laden – gegen GitHub-Raw-Lag gehärtet:
# 1. Versuch mit Cache-Buster (frisch), 2. Fallback auf den aktuellen Commit-SHA
#    (Raw nach SHA ist nicht vom main-Cache betroffen), 3. letzter Versuch ohne.
# Inner-Setup ausführen (Code + Build + nginx + systemd)
info "Führe In-Container-Setup aus ..."
fetch_inner_script /tmp/hausbauplan-inner.sh
pct push "$CTID" /tmp/hausbauplan-inner.sh /root/inner.sh
pct exec "$CTID" -- env PORT="$WEB_PORT" APP_DIR="/opt/hausbauplan" \
  REPO_URL="$REPO_URL" BRANCH="$BRANCH" \
  bash -c 'set -o pipefail; bash /root/inner.sh 2>&1 | tee -a /var/log/hausbauplan.log'

# ----------------------------------------------------------------- Verifikation
header "Verifikation"
VERIFY_OK=1

info "Prüfe systemd-Service ..."
if pct exec "$CTID" -- systemctl is-active hausbauplan >/dev/null 2>&1; then
  ok "hausbauplan.service ist aktiv."
else
  err "hausbauplan.service ist NICHT aktiv."
  pct exec "$CTID" -- journalctl -u hausbauplan -n 30 --no-pager >&2 || true
  VERIFY_OK=0
fi

info "Prüfe nginx ..."
if pct exec "$CTID" -- systemctl is-active nginx >/dev/null 2>&1; then
  ok "nginx ist aktiv."
else
  err "nginx ist NICHT aktiv."
  VERIFY_OK=0
fi

info "Prüfe Web-UI (localhost im Container, Port $WEB_PORT) ..."
CODE="$(pct exec "$CTID" -- curl -sL -o /dev/null -w '%{http_code}' "http://127.0.0.1:$WEB_PORT/" 2>/dev/null || true)"
if [ "$CODE" = "200" ]; then
  ok "Web-UI antwortet mit HTTP 200."
else
  err "Web-UI antwortet mit '$CODE' (erwartet 200)."
  pct exec "$CTID" -- journalctl -u hausbauplan -n 30 --no-pager >&2 || true
  VERIFY_OK=0
fi

info "Prüfe API-Endpoint ..."
ACODE="$(pct exec "$CTID" -- curl -sL -o /dev/null -w '%{http_code}' "http://127.0.0.1:$WEB_PORT/api/health" 2>/dev/null || true)"
if [ "$ACODE" = "200" ]; then
  ok "API /api/health antwortet mit HTTP 200."
else
  err "API /api/health antwortet mit '$ACODE'."
  VERIFY_OK=0
fi

# ----------------------------------------------------------------- Zusammenfassung
# Grafische Abschluss-Box: Rahmen-Breite richtet sich nach der längsten Zeile.
# Wichtig: KEINE Emojis/Farb-Codes innerhalb der Box-Zeilen – sonst stimmt
# die Ausrichtung (%-*s zählt Zeichen, keine Anzeige-Breite). Die URL steht
# zusätzlich fett UNTER der Box (grep-/copy-freundlich, bleibt im Log lesbar).
header "Installation abgeschlossen"
BOX_LINES=(
  "HausBauPlan ist bereit – dein Haus-Buch läuft!"
  ""
  "Container $CTID ($CT_HOSTNAME) · IP-Adresse $IP"
  "Storage: $STORAGE (Root-Disk ${DISK} GB)"
  "Web-UI:  http://$IP:$WEB_PORT"
  ""
  "Erste Schritte (ca. 5 Minuten):"
  "  1. Seite öffnen und \"Beispiel-Haus laden\" zum Ausprobieren klicken"
  "     – oder eigenen Grundriss zeichnen / als Bild importieren"
  "  2. Zimmer anlegen und im Zimmer-Rundgang abhaken (Foto direkt dazu!)"
  "  3. Sicherungskasten und Stromkreise eintragen"
  "  4. Familien-Buch drucken und an die nächste Generation"
  "     weitergeben – Notfall-Seite mit Wasserhahn & Sicherungen zuerst"
  ""
  "Tipp: Im Router eine feste IP (DHCP-Reservierung) für diesen Container"
  "vergeben, damit die Adresse stabil bleibt."
  ""
  "Deine Daten: /opt/hausbauplan/data (SQLite + Fotos)"
  "Sie bleiben bei Updates erhalten – nur der Code wird getauscht."
)
BOX_W=0
for _line in "${BOX_LINES[@]}"; do
  if [ "${#_line}" -gt "$BOX_W" ]; then BOX_W="${#_line}"; fi
done
BOX_BORDER="$(printf '─%.0s' $(seq 1 $((BOX_W + 2))))"
printf '\n%s┌%s┐%s\n' "$C_GREEN" "$BOX_BORDER" "$C_RESET"
for _line in "${BOX_LINES[@]}"; do
  printf '%s│%s %-*s %s│%s\n' "$C_GREEN" "$C_RESET" "$BOX_W" "$_line" "$C_GREEN" "$C_RESET"
done
printf '%s└%s┘%s\n' "$C_GREEN" "$BOX_BORDER" "$C_RESET"

print_access_hint "$IP"

printf '\n%sWartung – Befehle zum Kopieren:%s\n' "$C_BOLD" "$C_RESET"
printf '  %sUpdate:%s         %s --update\n' "$C_BOLD" "$C_RESET" "$ONE_LINER"
printf '  %sStatus:%s         %s --status\n' "$C_BOLD" "$C_RESET" "$ONE_LINER"
printf '  %sDeinstallieren:%s  %s --uninstall\n' "$C_BOLD" "$C_RESET" "$ONE_LINER"
printf '  %sLogs live:%s      pct exec %s -- journalctl -u hausbauplan -f\n' "$C_BOLD" "$C_RESET" "$CTID"
printf '  %sAPI-Doku (Profis):%s http://%s:%s/docs\n' "$C_BOLD" "$C_RESET" "$IP" "$WEB_PORT"

if [ "$VERIFY_OK" -eq 0 ]; then
  warn "Mindestens eine Verifikation ist fehlgeschlagen – Details oben."
  exit 1
fi
ok "Alle Verifikationen grün."