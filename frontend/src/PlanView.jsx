import { useEffect, useMemo, useRef, useState } from 'react'
import { api, j, num } from './api.js'
import PointForm from './PointForm.jsx'

const RUN_LAYER = { electric: 'elektro', water: 'wasser', heating: 'heizung', network: 'netzwerk' }

/**
 * Planansicht je Etage: Bildmodus (mit Kalibrierung) ODER Zeichenmodus (Rechteck-Räume).
 * Positionen immer in Metern. Layer: Elektro/Wasser/Heizung/Netzwerk/SmartHome + Leitungen.
 */

/** Echtes Symbol statt Buchstabe: Heizkörper mit Lamellen, Licht mit Strahlen,
 *  Schalter-Platte, Steckdose, Absperrventil (Schmetterling) usw. */
function PointIcon({ type, symbol, x, y, r }) {
  const c = '#0b1220'
  const sw = Math.max(r * 0.16, 0.02)
  const st = { stroke: c, strokeWidth: sw, fill: 'none', strokeLinecap: 'round', strokeLinejoin: 'round' }
  switch (type) {
    case 'light':
      return (
        <g pointerEvents="none">
          {Array.from({ length: 8 }, (_, i) => {
            const a = (i * Math.PI) / 4
            return <line key={i} x1={x + Math.cos(a) * r * 0.5} y1={y + Math.sin(a) * r * 0.5}
              x2={x + Math.cos(a) * r * 0.84} y2={y + Math.sin(a) * r * 0.84} stroke={c} strokeWidth={sw} strokeLinecap="round" />
          })}
          <circle cx={x} cy={y} r={r * 0.3} fill={c} />
        </g>
      )
    case 'radiator':
      return (
        <g pointerEvents="none">
          <rect x={x - r * 0.8} y={y - r * 0.54} width={r * 1.6} height={r * 1.08} rx={r * 0.14} {...st} />
          {[-0.4, 0, 0.4].map((o) => (
            <line key={o} x1={x + o * r} y1={y - r * 0.54} x2={x + o * r} y2={y + r * 0.54} stroke={c} strokeWidth={sw} />
          ))}
          <line x1={x} y1={y + r * 0.54} x2={x} y2={y + r * 0.82} stroke={c} strokeWidth={sw} />
        </g>
      )
    case 'switch':
    case 'actuator_button':
      return (
        <g pointerEvents="none">
          <rect x={x - r * 0.58} y={y - r * 0.58} width={r * 1.16} height={r * 1.16} rx={r * 0.16} {...st} />
          <line x1={x - r * 0.3} y1={y + r * 0.3} x2={x + r * 0.3} y2={y - r * 0.3} {...st} />
        </g>
      )
    case 'outlet':
    case 'floor_outlet':
      return (
        <g pointerEvents="none">
          <circle cx={x} cy={y} r={r * 0.64} {...st} />
          <line x1={x - r * 0.22} y1={y - r * 0.34} x2={x - r * 0.22} y2={y - r * 0.02} {...st} />
          <line x1={x + r * 0.22} y1={y - r * 0.34} x2={x + r * 0.22} y2={y - r * 0.02} {...st} />
          <line x1={x - r * 0.3} y1={y + r * 0.3} x2={x + r * 0.3} y2={y + r * 0.3} {...st} />
        </g>
      )
    case 'shutoff':
      return (
        <g pointerEvents="none">
          <polygon points={`${x - r * 0.72},${y - r * 0.46} ${x},${y} ${x - r * 0.72},${y + r * 0.46}`} fill={c} />
          <polygon points={`${x + r * 0.72},${y - r * 0.46} ${x},${y} ${x + r * 0.72},${y + r * 0.46}`} fill={c} />
          <line x1={x} y1={y - r * 0.72} x2={x} y2={y} {...st} />
          <line x1={x - r * 0.5} y1={y - r * 0.72} x2={x + r * 0.5} y2={y - r * 0.72} {...st} />
        </g>
      )
    case 'thermostat':
      return (
        <g pointerEvents="none">
          <circle cx={x} cy={y} r={r * 0.62} {...st} />
          <line x1={x} y1={y} x2={x + r * 0.3} y2={y - r * 0.34} {...st} />
          <circle cx={x} cy={y} r={r * 0.11} fill={c} />
        </g>
      )
    case 'junction_box':
      return (
        <g pointerEvents="none">
          <rect x={x - r * 0.6} y={y - r * 0.6} width={r * 1.2} height={r * 1.2} rx={r * 0.14} {...st} strokeDasharray={`${r * 0.28} ${r * 0.18}`} />
          <circle cx={x} cy={y} r={r * 0.14} fill={c} />
        </g>
      )
    case 'sensor':
      return (
        <g pointerEvents="none">
          <circle cx={x} cy={y} r={r * 0.6} {...st} />
          <circle cx={x} cy={y} r={r * 0.22} fill={c} />
        </g>
      )
    case 'lan':
      return (
        <g pointerEvents="none">
          <rect x={x - r * 0.68} y={y - r * 0.48} width={r * 1.36} height={r * 0.96} rx={r * 0.12} {...st} />
          <line x1={x - r * 0.34} y1={y - r * 0.48} x2={x - r * 0.34} y2={y + r * 0.48} {...st} />
          <line x1={x} y1={y - r * 0.48} x2={x} y2={y + r * 0.48} {...st} />
          <line x1={x + r * 0.34} y1={y - r * 0.48} x2={x + r * 0.34} y2={y + r * 0.48} {...st} />
        </g>
      )
    default:
      return <text x={x} y={y + r * 0.38} textAnchor="middle" fontSize={r * 0.95} fontWeight="700" fill={c} pointerEvents="none">{symbol || '•'}</text>
  }
}

export default function PlanView({ levels, rooms, points, runs, boards, circuits, meta, reload, openPoint, einfach = false, buildingId = null, selectedId = null }) {
  const [levelId, setLevelId] = useState(levels[0]?.id || '')
  const [layers, setLayers] = useState({ elektro: true, wasser: true, heizung: true, netzwerk: true, smarthome: true, runs: true })
  const [tool, setTool] = useState('select') // select|point|run|room|polygon|calibrate
  const [pointType, setPointType] = useState('switch')
  const [runPts, setRunPts] = useState([])
  const [runLabel, setRunLabel] = useState('')
  const [runCat, setRunCat] = useState('electric')
  const [calibPts, setCalibPts] = useState([])
  const [calibDist, setCalibDist] = useState('')
  const [pending, setPending] = useState(null) // {x,y} neuer Punkt
  const [pendingRoom, setPendingRoom] = useState(null) // {type:'rect'|'polygon', ...}
  const [roomName, setRoomName] = useState('')
  const [msg, setMsg] = useState('')
  const [draftRect, setDraftRect] = useState(null)
  const [dragRoom, setDragRoom] = useState(null) // {id, dx, dy, rect}
  const [dragItem, setDragItem] = useState(null) // Punkt/Verteiler ziehen: {kind,id,sx,sy,dx,dy,ox,oy}
  const dragItemRef = useRef(null) // synchroner Zwilling – Events vor dem Re-Render sehen sonst noch null
  const dragMovedRef = useRef(false)
  const [polyPts, setPolyPts] = useState([])
  const [openPts, setOpenPts] = useState([])
  const [openType, setOpenType] = useState('door')
  const svgRef = useRef(null)

  // Etagen-Auswahl erhalten: nur (wieder) auf die erste Stufe springen, wenn
  // die gewählte nicht (mehr) existiert – kein Remount-Verlust bei jedem Reload.
  useEffect(() => {
    if (levels.length && !levels.some((l) => String(l.id) === String(levelId))) {
      setLevelId(levels[0].id)
    }
  }, [levels, levelId])

  const level = levels.find((l) => String(l.id) === String(levelId)) || levels[0]
  const levelRooms = level ? rooms.filter((r) => String(r.level_id) === String(level.id)) : []
  const levelPoints = level ? points.filter((p) => String(p.level_id) === String(level.id) && p.x_m != null && p.y_m != null) : []
  const levelRuns = level ? runs.filter((r) => String(r.level_id) === String(level.id)) : []
  const types = meta?.types || {}
  const calibrated = !!(level && level.px_per_m)

  const viewBox = useMemo(() => {
    if (!level) return { x: 0, y: 0, w: 12, h: 9 }
    if (level.plan_mode === 'image' && level.image_path) {
      if (calibrated) {
        const w = (level.image_w || 1000) / level.px_per_m
        const h = (level.image_h || 1000) / level.px_per_m
        return { x: (level.img_x_m || 0) - 1, y: (level.img_y_m || 0) - 1, w: w + 2, h: h + 2 }
      }
      return { x: 0, y: 0, w: level.image_w || 1000, h: level.image_h || 1000 }
    }
    let maxX = 12, maxY = 9, minX = 0, minY = 0
    levelRooms.forEach((r) => {
      const rect = j(r.rect_json, null)
      if (rect) { maxX = Math.max(maxX, rect.x + rect.w); maxY = Math.max(maxY, rect.y + rect.h) }
      const poly = j(r.polygon_json, null)
      if (Array.isArray(poly)) poly.forEach(([x, y]) => { maxX = Math.max(maxX, x); maxY = Math.max(maxY, y) })
    })
    levelPoints.forEach((p) => { maxX = Math.max(maxX, p.x_m); maxY = Math.max(maxY, p.y_m) })
    return { x: minX - 0.5, y: minY - 0.5, w: maxX + 1, h: maxY + 1 }
  }, [level, calibrated, levelRooms, levelPoints])

  const toSvg = (evt) => {
    const svg = svgRef.current
    if (!svg) return { x: 0, y: 0 }
    const pt = svg.createSVGPoint()
    pt.x = evt.clientX; pt.y = evt.clientY
    const inv = svg.getScreenCTM()?.inverse()
    if (!inv) return { x: 0, y: 0 }
    const p = pt.matrixTransform(inv)
    return { x: Math.round(p.x * 100) / 100, y: Math.round(p.y * 100) / 100 }
  }

  const toPx = (p) => {
    // aktuelle SVG-Koordinaten → Bildpixel (für Kalibrierung)
    if (calibrated) return [(p.x - (level.img_x_m || 0)) * level.px_per_m, (p.y - (level.img_y_m || 0)) * level.px_per_m]
    return [p.x, p.y]
  }

  const onSvgClick = (evt) => {
    const p = toSvg(evt)
    if (tool === 'point') {
      if (level.plan_mode === 'image' && !calibrated) { setMsg('⚠ Erst den Grundriss kalibrieren (2 Punkte + Abstand in Metern), dann Punkte setzen.'); return }
      setMsg('')
      setPending({ x_m: p.x, y_m: p.y })
    } else if (tool === 'run') {
      setRunPts((s) => [...s, [p.x, p.y]])
    } else if (tool === 'polygon') {
      setPolyPts((s) => [...s, [p.x, p.y]])
    } else if (tool === 'calibrate') {
      const px = toPx(p)
      // Nach 2 Punkten fängt der nächste Klick eine frische Kalibrierung an
      setCalibPts((s) => (s.length >= 2 ? [px] : [...s, px]))
    } else if (tool === 'opening') {
      setOpenPts((s) => (s.length >= 2 ? [[p.x, p.y]] : [...s, [p.x, p.y]]))
    }
  }

  const onPointerDown = (evt) => {
    // Capture: Zug endet auch dann sauber, wenn man außerhalb des Plans loslässt
    try { svgRef.current?.setPointerCapture(evt.pointerId) } catch { /* kein Capture möglich */ }
    if (tool !== 'room') return
    const p = toSvg(evt)
    setDraftRect({ x0: p.x, y0: p.y, x1: p.x, y1: p.y })
  }
  const onPointerMove = (evt) => {
    const p = toSvg(evt)
    if (draftRect) setDraftRect((s) => ({ ...s, x1: p.x, y1: p.y }))
    if (dragRoom) setDragRoom((s) => ({ ...s, dx: p.x - s.sx, dy: p.y - s.sy }))
    if (dragItemRef.current) {
      const dx = p.x - dragItemRef.current.sx
      const dy = p.y - dragItemRef.current.sy
      if (Math.hypot(dx, dy) > 0.08) dragMovedRef.current = true
      dragItemRef.current = { ...dragItemRef.current, dx, dy }
      setDragItem(dragItemRef.current)
    }
  }
  const effXY = (kind, id, ox, oy) => (dragItem && dragItem.kind === kind && dragItem.id === id
    ? [ox + dragItem.dx, oy + dragItem.dy] : [ox, oy])
  const startDragItem = (evt, kind, id, ox, oy) => {
    if (tool !== 'select') return
    evt.stopPropagation()
    const pt = toSvg(evt)
    dragMovedRef.current = false
    const item = { kind, id, sx: pt.x, sy: pt.y, dx: 0, dy: 0, ox, oy }
    dragItemRef.current = item
    setDragItem(item)
  }
  const onPointerUp = () => {
    if (dragItemRef.current) {
      const d = dragItemRef.current
      if (dragMovedRef.current) {
        const nx = Math.round((d.ox + d.dx) * 100) / 100
        const ny = Math.round((d.oy + d.dy) * 100) / 100
        if (d.kind === 'point') {
          const rm = levelRooms.find((rr) => {
            const rc = j(rr.rect_json, null)
            return rc && nx >= rc.x && nx <= rc.x + rc.w && ny >= rc.y && ny <= rc.y + rc.h
          })
          api.put(`/api/points/${d.id}`, { x_m: nx, y_m: ny, room_id: rm ? rm.id : null })
            .then(() => reload()).catch((e) => setMsg('⚠ ' + e.message))
        } else {
          api.put(`/api/boards/${d.id}`, { x_m: nx, y_m: ny })
            .then(() => reload()).catch((e) => setMsg('⚠ ' + e.message))
        }
      }
      dragItemRef.current = null
      setDragItem(null)
    }
    if (draftRect) {
      const x = Math.min(draftRect.x0, draftRect.x1), y = Math.min(draftRect.y0, draftRect.y1)
      const w = Math.abs(draftRect.x1 - draftRect.x0), h = Math.abs(draftRect.y1 - draftRect.y0)
      if (w < 0.3 || h < 0.3) {
        setMsg('⚠ Rechteck aufziehen: Maus gedrückt halten und ziehen (nicht nur klicken) – sonst wird der Raum zu klein.')
      } else {
        setPendingRoom({ kind: 'rect', rect: { x, y, w, h } })
      }
      setDraftRect(null)
    }
    if (dragRoom) {
      const r = dragRoom
      api.put(`/api/rooms/${r.id}`, { rect_json: JSON.stringify({ x: Math.round((r.rect.x + r.dx) * 100) / 100, y: Math.round((r.rect.y + r.dy) * 100) / 100, w: r.rect.w, h: r.rect.h }) })
        .then(() => reload()).catch((e) => setMsg('⚠ ' + e.message))
      setDragRoom(null)
    }
  }

  const saveCalibration = async () => {
    if (calibPts.length < 2 || !calibDist) { setMsg('⚠ Zwei Kalibrierpunkte anklicken und Abstand in Metern eingeben.'); return }
    try {
      await api.put(`/api/levels/${level.id}/calibration`, { p1: calibPts[0], p2: calibPts[1], dist_m: Number(calibDist) })
      setCalibPts([]); setCalibDist(''); setTool('select'); setMsg('✔ Kalibrierung gespeichert – Punkte werden jetzt in Metern abgelegt.')
      reload()
    } catch (e) { setMsg('⚠ ' + e.message) }
  }

  const saveRun = async () => {
    if (runPts.length < 2) { setMsg('⚠ Mindestens 2 Wegpunkte setzen.'); return }
    try {
      await api.post('/api/runs', {
        category: runCat, label: runLabel, level_id: level.id,
        polyline_json: JSON.stringify(runPts), cable_type: '', verlegeart: 'in Wand',
      })
      setRunPts([]); setRunLabel(''); setTool('select'); setMsg('✔ Leitung gespeichert.'); reload()
    } catch (e) { setMsg('⚠ ' + e.message) }
  }

  const saveOpening = async () => {
    if (openPts.length < 2) { setMsg('⚠ Zwei Punkte setzen (Anfang und Ende der Öffnung).'); return }
    try {
      const cur = j(level.drawing_json, {})
      const openings = [...(Array.isArray(cur.openings) ? cur.openings : []),
        { from: openPts[0], to: openPts[1], type: openType, level: level.name }]
      await api.put(`/api/levels/${level.id}`, { drawing_json: JSON.stringify({ ...cur, openings }) })
      setOpenPts([]); setTool('select'); setMsg('✔ Öffnung gespeichert.'); reload()
    } catch (e) { setMsg('⚠ ' + e.message) }
  }

  const deleteLevel = async () => {
    const nr = levelRooms.length
    const np = points.filter((p) => String(p.level_id) === String(level.id)).length
    if (!confirm(`Etage „${level.name}" löschen?\n${nr} Räume und ${np} Installationen verlieren ihre Etagen-Zuordnung (Datensätze bleiben erhalten).`)) return
    try { await api.del(`/api/levels/${level.id}`); setMsg('✔ Etage gelöscht.'); reload() }
    catch (e) { setMsg('⚠ ' + e.message) }
  }

  const deleteRun = async (rn) => {
    if (!confirm(`Leitung „${rn.label || rn.category}" (${num(rn.length_m)} m) löschen?`)) return
    try { await api.del(`/api/runs/${rn.id}`); reload() } catch (e) { setMsg('⚠ ' + e.message) }
  }

  const savePendingRoom = async () => {
    const name = roomName.trim() || 'Raum'
    try {
      if (pendingRoom.kind === 'rect') {
        await api.post('/api/rooms', { name, level_id: level.id, rect_json: JSON.stringify(pendingRoom.rect), area_m2: Math.round(pendingRoom.rect.w * pendingRoom.rect.h * 100) / 100 })
      } else {
        await api.post('/api/rooms', { name, level_id: level.id, polygon_json: JSON.stringify(polyPts) })
        setPolyPts([])
      }
      setPendingRoom(null); setRoomName(''); setTool('select'); setMsg('✔ Raum gespeichert.'); reload()
    } catch (e) { setMsg('⚠ ' + e.message) }
  }

  const uploadImage = async (file) => {
    if (!file) return
    const fd = new FormData(); fd.append('file', file)
    try { await api.upload(`/api/levels/${level.id}/image`, fd); setMsg('✔ Grundriss-Bild geladen – jetzt kalibrieren.'); reload() }
    catch (e) { setMsg('⚠ ' + e.message) }
  }

  const setMode = async (mode) => {
    try { await api.put(`/api/levels/${level.id}`, { plan_mode: mode }); reload() } catch (e) { setMsg('⚠ ' + e.message) }
  }

  const openings = j(level?.drawing_json, {}).openings || []
  const r = Math.max(viewBox.w, viewBox.h) * 0.022
  const font = Math.max(viewBox.w, viewBox.h) * 0.03

  // --- Beschriftungen kollisionsfrei platzieren -------------------------------
  // Raum-Namen werden zuerst reserviert; jeder Punkt bekommt die erste freie
  // Position um sein Symbol (oben/unten/links/rechts/…) – sonst gar kein Label
  // (Symbol bleibt anklickbar, Name steht im Drawer). Der angeklickte Punkt
  // wird immer zuerst beschriftet. Verhindert das Text-Chaos im Grundriss.
  const visiblePoints = level ? levelPoints.filter((p) => layers[p.category]) : []
  const labelFs = font * 0.58
  const placements = (() => {
    if (!level) return []
    const placed = []
    const overlaps = (b) => placed.some((o) => !(b.x2 < o.x1 || b.x1 > o.x2 || b.y2 < o.y1 || b.y1 > o.y2))
    const reserve = (cx, cy, w, h) => placed.push({ x1: cx - w / 2, x2: cx + w / 2, y1: cy - h / 2, y2: cy + h / 2 })
    // Raum-Namen zuerst reservieren (Zeichenmodus: Rechteck-Mitte)
    levelRooms.forEach((rm) => {
      const rect = j(rm.rect_json, null)
      if (rect) reserve(rect.x + rect.w / 2, rect.y + rect.h / 2, rm.name.length * font * 0.68, font * 1.3)
    })
    const out = []
    const place = (p, text) => {
      const [bx, by] = effXY('point', p.id, p.x_m, p.y_m)
      // Ehrliche Breiten-Schätzung: Systemschrift braucht ~0,72 em pro Zeichen –
      // mit 0,60 unterschätzt man die Renderbreite und die Labels überlappen wieder.
      const tw = text.length * labelFs * 0.72
      const th = labelFs * 1.45
      const gap = r * 1.1
      const centers = [
        [bx, by - gap - th / 2],
        [bx, by + gap + th / 2],
        [bx + gap + tw / 2, by],
        [bx - gap - tw / 2, by],
        [bx + tw / 4, by - gap - th / 2],
        [bx - tw / 4, by - gap - th / 2],
        [bx + tw / 4, by + gap + th / 2],
        [bx - tw / 4, by + gap + th / 2],
        [bx, by - gap * 2.4 - th / 2],
        [bx, by + gap * 2.6 + th / 2],
      ]
      for (const [cx, cy] of centers) {
        const box = { x1: cx - tw / 2, x2: cx + tw / 2, y1: cy - th / 2, y2: cy + th / 2 }
        if (!overlaps(box) || p.id === selectedId) {
          placed.push(box)
          out.push({ p, text, x: cx, y: cy + labelFs * 0.38 })
          return
        }
      }
    }
    const sorted = [...visiblePoints].sort((a, b2) => (b2.id === selectedId ? 1 : 0) - (a.id === selectedId ? 1 : 0))
    sorted.forEach((p) => {
      const noCircuit = p.category === 'elektro' && !p.circuit_id && p.type !== 'board'
      const text = (p.label || '').trim() || (noCircuit ? 'ohne Kreis' : '')
      if (text) place(p, text)
    })
    return out
  })()

  if (!level) {
    return <div className="card empty"><div className="big">🗺️</div><p>Noch keine Etage angelegt.<br />Lege im Tab „Räume“ oder hier unten eine Etage an.</p>
      <NewLevelForm onDone={reload} buildingId={buildingId} /></div>
  }

  return (
    <div>
      <div className="toolbar">
        <select value={level.id} onChange={(e) => { setLevelId(e.target.value); setTool('select'); setRunPts([]); setCalibPts([]) }} aria-label="Etage">
          {levels.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
        </select>
        <div className="seg" role="group" aria-label="Planmodus">
          <button className={level.plan_mode === 'drawing' ? 'on' : ''} onClick={() => setMode('drawing')}>✏️ Zeichnen</button>
          <button className={level.plan_mode === 'image' ? 'on' : ''} onClick={() => setMode('image')}>🖼️ Bild</button>
          <button className={level.plan_mode === 'none' ? 'on' : ''} onClick={() => setMode('none')}>☰ Liste</button>
        </div>
        {level.plan_mode === 'image' && (
          <>
            <label className="btn small" style={{ margin: 0 }}>📷 Grundriss-Bild
              <input type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => uploadImage(e.target.files?.[0])} />
            </label>
            <button className="btn small" onClick={() => { setTool(tool === 'calibrate' ? 'select' : 'calibrate'); setCalibPts([]) }}>
              📏 Kalibrieren{calibrated ? ` (${num(level.px_per_m, 1)} px/m)` : ' (fehlt!)'}
            </button>
            {calibrated && (
              <label style={{ display: 'inline-flex', gap: 6, alignItems: 'center', margin: 0 }}>Deckkraft
                <input type="range" min="0.15" max="1" step="0.05" value={level.img_opacity ?? 0.9} style={{ width: 110 }}
                  onChange={(e) => api.put(`/api/levels/${level.id}`, { img_opacity: Number(e.target.value) })} />
              </label>
            )}
          </>
        )}
      </div>

      <div className="toolbar">
        {[
          ['select', '👆 Auswahl'], ['point', '＋ Punkt setzen'], ['run', '〰 Leitung malen'],
          ...(level.plan_mode === 'drawing' ? [['room', '▭ Raum zeichnen'], ['opening', '🚪 Öffnung setzen']] : []),
          ...(level.plan_mode === 'image' ? [['polygon', '⬠ Raum umreißen']] : []),
        ].map(([key, label]) => (
          <button key={key} className={`btn small ${tool === key ? 'primary' : ''}`} onClick={() => { setTool(key); setMsg(''); if (key !== 'run') setRunPts([]); if (key !== 'opening') setOpenPts([]) }}>{label}</button>
        ))}
        <button className="btn small danger" onClick={deleteLevel} title="Etage löschen">🗑 Etage</button>
      </div>

      {tool === 'point' && (
        <div className="palette">
          {Object.entries(meta?.categories || {}).map(([cat, cdef]) => (
            <span key={cat} className="row" style={{ gap: 4 }}>
              {Object.entries(cdef.types).map(([typ, tdef]) => (
                <button key={typ} className={pointType === typ ? 'on' : ''} onClick={() => setPointType(typ)}
                  style={{ borderLeft: `4px solid ${cdef.farbe}` }}>{tdef.symbol} {tdef.label}</button>
              ))}
            </span>
          ))}
        </div>
      )}
      {tool === 'run' && (
        <div className="toolbar">
          <select value={runCat} onChange={(e) => setRunCat(e.target.value)} aria-label="Leitungskategorie">
            {Object.entries(meta?.run_categories || {}).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
          <input value={runLabel} onChange={(e) => setRunLabel(e.target.value)} placeholder="Bezeichnung (optional)" style={{ width: 200 }} />
          <span className="muted">{runPts.length} Punkte · {num(runPts.reduce((a, p, i) => i ? a + Math.hypot(p[0] - runPts[i - 1][0], p[1] - runPts[i - 1][1]) : a, 0))} m</span>
          <button className="btn small" onClick={() => setRunPts(runPts.slice(0, -1))}>↩ Punkt zurück</button>
          <button className="btn small primary" onClick={saveRun}>✔ Leitung speichern</button>
        </div>
      )}
      {tool === 'calibrate' && (
        <div className="toolbar">
          <span className="muted">{calibPts.length}/2 Punkte gesetzt{calibPts.length === 2 ? ' – Abstand unten eintragen:' : ' – zwei Punkte auf dem Bild anklicken (z. B. Raumecken).'}</span>
          {calibPts.length === 2 && <>
            <input type="number" step="0.1" value={calibDist} onChange={(e) => setCalibDist(e.target.value)} placeholder="Abstand in m" style={{ width: 130 }} />
            <button className="btn small primary" onClick={saveCalibration}>✔ Kalibrierung speichern</button>
          </>}
        </div>
      )}
      {tool === 'opening' && (
        <div className="toolbar">
          <span className="muted">{openPts.length}/2 Punkte – Anfang und Ende der Öffnung auf der Wand anklicken.</span>
          <select value={openType} onChange={(e) => setOpenType(e.target.value)} style={{ width: 150 }} aria-label="Öffnungsart">
            <option value="door">🚪 Tür</option>
            <option value="window">🪟 Fenster</option>
            <option value="open">⬜ Durchbruch</option>
          </select>
          <button className="btn small" onClick={() => setOpenPts(openPts.slice(0, -1))}>↩ zurück</button>
          <button className="btn small primary" disabled={openPts.length < 2} onClick={saveOpening}>✔ Öffnung speichern</button>
        </div>
      )}
      {tool === 'polygon' && (
        <div className="toolbar">
          <span className="muted">{polyPts.length} Ecken gesetzt – entlang der Wände klicken.</span>
          <button className="btn small" onClick={() => setPolyPts(polyPts.slice(0, -1))}>↩ zurück</button>
          <button className="btn small primary" disabled={polyPts.length < 3} onClick={() => setPendingRoom({ kind: 'polygon' })}>✔ Raum fertig</button>
        </div>
      )}

      <div className="layers toolbar">
        {Object.entries(meta?.categories || {}).map(([cat, cdef]) => (
          <label key={cat}><input type="checkbox" checked={!!layers[cat]} onChange={(e) => setLayers({ ...layers, [cat]: e.target.checked })} /> {cdef.label}</label>
        ))}
        <label><input type="checkbox" checked={layers.runs} onChange={(e) => setLayers({ ...layers, runs: e.target.checked })} /> Leitungen</label>
      </div>

      {msg && <div className="msg info">{msg}</div>}
      {level.plan_mode === 'image' && !level.image_path && <div className="msg info">Noch kein Grundriss-Bild für diese Etage – oben mit „📷 Grundriss-Bild“ hochladen, dann kalibrieren.</div>}
      {level.plan_mode === 'none' && <div className="msg info">Diese Etage hat keinen Plan – Punkte erfasst du im Rundgang oder in der Installations-Liste. Oder Modus auf „Zeichnen“/„Bild“ umschalten.</div>}

      <div className="planwrap">
        <svg ref={svgRef} viewBox={`${viewBox.x} ${viewBox.y} ${viewBox.w} ${viewBox.h}`}
          onClick={onSvgClick} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}
          style={{ cursor: tool === 'select' ? 'default' : 'crosshair' }}>
          {level.plan_mode === 'image' && level.image_path && (
            <image href={`/api/files/${level.image_path}`} opacity={level.img_opacity ?? 0.9}
              x={calibrated ? (level.img_x_m || 0) : 0} y={calibrated ? (level.img_y_m || 0) : 0}
              width={calibrated ? (level.image_w || 1000) / level.px_per_m : (level.image_w || 1000)}
              height={calibrated ? (level.image_h || 1000) / level.px_per_m : (level.image_h || 1000)} />
          )}
          {level.plan_mode === 'drawing' && (
            <g>
              {levelRooms.map((rm) => {
                const rect0 = j(rm.rect_json, null)
                if (!rect0) return null
                const rect = dragRoom && dragRoom.id === rm.id
                  ? { ...rect0, x: rect0.x + dragRoom.dx, y: rect0.y + dragRoom.dy } : rect0
                return (
                  <g key={rm.id}
                    onPointerDown={(e) => { if (tool === 'select') { e.stopPropagation(); const p = toSvg(e); setDragRoom({ id: rm.id, sx: p.x, sy: p.y, dx: 0, dy: 0, rect: rect0 }) } }}>
                    <rect x={rect.x} y={rect.y} width={rect.w} height={rect.h} fill="rgba(245,158,11,.10)" stroke="#f59e0b" strokeWidth={Math.max(viewBox.w, viewBox.h) * 0.004} />
                    <text x={rect.x + rect.w / 2} y={rect.y + rect.h / 2} textAnchor="middle" fill="#fde68a" fontSize={font * 0.85} pointerEvents="none" stroke="#0b1220" strokeWidth={font * 0.16} paintOrder="stroke" strokeLinejoin="round">{rm.name}</text>
                  </g>
                )
              })}
              {openings.map((o, i) => o.from && o.to && (
                <line key={i} x1={o.from[0]} y1={o.from[1]} x2={o.to[0]} y2={o.to[1]}
                  stroke={o.type === 'window' ? '#38bdf8' : '#e2e8f0'} strokeWidth={Math.max(viewBox.w, viewBox.h) * 0.008}
                  strokeDasharray={o.type === 'window' ? undefined : 'none'} />
              ))}
            </g>
          )}
          {level.plan_mode === 'image' && levelRooms.map((rm) => {
            const poly = j(rm.polygon_json, null)
            if (!Array.isArray(poly) || !poly.length) return null
            return <g key={rm.id}>
              <polygon points={poly.map((p) => `${p[0]},${p[1]}`).join(' ')} fill="rgba(245,158,11,.12)" stroke="#f59e0b" strokeWidth={Math.max(viewBox.w, viewBox.h) * 0.004} />
              <text x={poly[0][0]} y={poly[0][1]} fill="#fde68a" fontSize={font} pointerEvents="none">{rm.name}</text>
            </g>
          })}
          {layers.runs && levelRuns.map((rn) => {
            const pts = j(rn.polyline_json, [])
            if (!Array.isArray(pts) || pts.length < 2) return null
            const col = meta?.run_categories?.[rn.category]?.farbe || '#fff'
            if (!layers[RUN_LAYER[rn.category]]) return null
            return <polyline key={rn.id} points={pts.map((p) => `${p[0]},${p[1]}`).join(' ')} fill="none" stroke={col} strokeWidth={r * 0.35} strokeDasharray={`${r * 0.7} ${r * 0.4}`} pointerEvents="none" />
          })}
          {runPts.length > 0 && <polyline points={runPts.map((p) => `${p[0]},${p[1]}`).join(' ')} fill="none" stroke="#fff" strokeWidth={r * 0.4} pointerEvents="none" />}
          {polyPts.length > 0 && <polyline points={polyPts.map((p) => `${p[0]},${p[1]}`).join(' ')} fill="none" stroke="#f59e0b" strokeWidth={r * 0.4} pointerEvents="none" />}
          {openPts.length > 0 && <polyline points={openPts.map((p) => `${p[0]},${p[1]}`).join(' ')} fill="none" stroke="#38bdf8" strokeWidth={r * 0.7} pointerEvents="none" />}
          {calibPts.map((p, i) => <circle key={i} cx={calibrated ? (p[0] / level.px_per_m + (level.img_x_m || 0)) : p[0]} cy={calibrated ? (p[1] / level.px_per_m + (level.img_y_m || 0)) : p[1]} r={r * 1.4} fill="#38bdf8" pointerEvents="none" />)}
          {draftRect && <rect x={Math.min(draftRect.x0, draftRect.x1)} y={Math.min(draftRect.y0, draftRect.y1)} width={Math.abs(draftRect.x1 - draftRect.x0)} height={Math.abs(draftRect.y1 - draftRect.y0)} fill="rgba(245,158,11,.2)" stroke="#f59e0b" pointerEvents="none" />}

          {layers.elektro && boards.filter((b) => String(b.level_id) === String(level.id) && b.x_m != null).map((b) => {
            const [bx, by] = effXY('board', b.id, b.x_m, b.y_m)
            return (
              <g key={'b' + b.id} style={{ cursor: tool === 'select' ? 'grab' : 'default' }}
                onPointerDown={(e) => startDragItem(e, 'board', b.id, b.x_m, b.y_m)}>
                <rect x={bx - r} y={by - r} width={r * 2} height={r * 2} rx={r * 0.4} fill="#f59e0b" stroke="#fff" strokeWidth={r * 0.15} />
                <text x={bx} y={by + font * 0.35} textAnchor="middle" fontSize={font} fill="#1c1202" pointerEvents="none">⚡</text>
              </g>
            )
          })}

          {visiblePoints.map((p) => {
            const t = types[p.type] || {}
            const col = meta?.categories?.[p.category]?.farbe || '#fff'
            const noCircuit = p.category === 'elektro' && !p.circuit_id && p.type !== 'board'
            const [px, py] = effXY('point', p.id, p.x_m, p.y_m)
            return (
              <g key={p.id}
                onPointerDown={(e) => startDragItem(e, 'point', p.id, p.x_m, p.y_m)}
                onClick={(e) => {
                  e.stopPropagation()
                  if (dragMovedRef.current) { dragMovedRef.current = false; return }
                  openPoint(p)
                }}
                style={{ cursor: tool === 'select' ? 'grab' : 'pointer' }}>
                <circle cx={px} cy={py} r={r * (noCircuit ? 1.35 : 1.1)} fill={col} stroke={noCircuit ? '#ef4444' : '#0b1220'} strokeWidth={r * 0.22} />
                <PointIcon type={p.type} symbol={t.symbol} x={px} y={py} r={r} />
              </g>
            )
          })}
          {placements.map(({ p, text, x, y, anchor }) => (
            <text key={'l' + p.id} x={x} y={y} textAnchor="middle" fontSize={labelFs} fill="#e2e8f0" pointerEvents="none"
              stroke="#0b1220" strokeWidth={labelFs * 0.22} paintOrder="stroke" strokeLinejoin="round">{text}</text>
          ))}
        </svg>
      </div>
      <p className="muted" style={{ marginTop: 8 }}>
        {level.plan_mode === 'drawing' ? 'Tipp: Räume, Punkte und der ⚡-Verteiler lassen sich im Modus „👆 Auswahl“ mit der Maus/dem Finger ziehen. ' : ''}
        Rot umrandete Punkte ({levelPoints.filter((p) => p.category === 'elektro' && !p.circuit_id && p.type !== 'board').length}) sind Elektro-Punkte ohne Stromkreis.
        {calibrated ? ` Maßstab: 1 m = ${num(level.px_per_m, 0)} px.` : ''}
      </p>

      {levelRuns.length > 0 && (
        <div className="card" style={{ padding: 0, overflowX: 'auto', marginTop: 10 }}>
          <table>
            <thead><tr><th>Leitung ({level.name})</th><th>Kategorie</th><th>Länge</th><th>Verlegung</th><th /></tr></thead>
            <tbody>
              {levelRuns.map((rn) => (
                <tr key={rn.id}>
                  <td><span className="chip" style={{ background: meta?.run_categories?.[rn.category]?.farbe || '#888' }}>{meta?.run_categories?.[rn.category]?.label || rn.category}</span> {rn.label || ''} {rn.cable_type && <span className="muted">· {rn.cable_type}</span>}</td>
                  <td className="muted">{rn.category}</td>
                  <td>{num(rn.length_m)} m</td>
                  <td className="muted">{rn.verlegeart || ''}</td>
                  <td><button className="btn small danger" onClick={() => deleteRun(rn)}>Löschen</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <NewLevelForm onDone={reload} buildingId={buildingId} />

      {pending && (
        <div className="scrim" onClick={() => setPending(null)}>
          <div className="drawer" onClick={(e) => e.stopPropagation()}>
            <h3>Neuer Punkt: {types[pointType]?.label}</h3>
            <p className="muted">Position x={num(pending.x_m)} m · y={num(pending.y_m)} m auf {level.name}</p>
            <PointForm
              initial={{ type: pointType, level_id: level.id, x_m: pending.x_m, y_m: pending.y_m }}
              einfach={einfach}
              rooms={rooms} levels={levels} circuits={circuits} boards={boards} meta={meta}
              onCancel={() => setPending(null)}
              onSave={async (body) => {
                const created = await api.post('/api/points', body)
                setTool('select'); reload()
                return created
              }} />
          </div>
        </div>
      )}

      {pendingRoom && (
        <div className="card roomform-float">
          <h3 style={{ marginTop: 0 }}>{pendingRoom.kind === 'rect' ? 'Neuer Raum (Rechteck)' : 'Neuer Raum (Umriss)'}</h3>
          <p className="muted" style={{ marginTop: 0 }}>Gezeichnet! Jetzt nur noch einen Namen eintragen:</p>
          <div className="row">
            <input value={roomName} onChange={(e) => setRoomName(e.target.value)} placeholder="Raumname, z. B. Wohnen" style={{ maxWidth: 260 }} autoFocus />
            <button className="btn small primary" onClick={savePendingRoom}>Speichern</button>
            <button className="btn small" onClick={() => { setPendingRoom(null); setPolyPts([]) }}>Abbrechen</button>
          </div>
        </div>
      )}
    </div>
  )
}

function NewLevelForm({ onDone, buildingId = null }) {
  const [name, setName] = useState('')
  const [mode, setMode] = useState('drawing')
  const [err, setErr] = useState('')
  const create = async () => {
    if (!name.trim()) return
    try { await api.post('/api/levels', { name: name.trim(), plan_mode: mode, sort_order: 10, property_id: buildingId }); setName(''); onDone() }
    catch (e) { setErr(e.message) }
  }
  return (
    <div className="card" style={{ marginTop: 14 }}>
      <strong>Etage anlegen</strong>
      {err && <div className="msg err">{err}</div>}
      <div className="row" style={{ marginTop: 8 }}>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name, z. B. Erdgeschoss" style={{ maxWidth: 240 }} />
        <select value={mode} onChange={(e) => setMode(e.target.value)} style={{ width: 190 }}>
          <option value="drawing">✏️ Selbst zeichnen</option>
          <option value="image">🖼️ Grundriss-Bild</option>
          <option value="none">☰ Nur Liste (kein Plan)</option>
        </select>
        <button className="btn small primary" onClick={create}>Etage anlegen</button>
      </div>
    </div>
  )
}
