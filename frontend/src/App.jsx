import { useCallback, useEffect, useMemo, useState } from 'react'
import { api, j, num, today } from './api.js'
import PointForm from './PointForm.jsx'
import PlanView from './PlanView.jsx'

const TABS = [
  ['start', '🏠 Mein Haus'], ['plan', '🗺️ Grundriss'], ['verteiler', '⚡ Sicherungskasten'],
  ['punkte', '🔌 Alles im Haus'], ['raeume', '🚪 Zimmer'], ['rundgang', '📋 Zimmer-Rundgang'],
  ['familie', '📖 Familien-Buch'], ['notfall', '🚨 Notfall-Hilfe'], ['daten', '💾 Weitergeben & Teilen'],
]

export default function App() {
  const [tab, setTab] = useState('start')
  const [data, setData] = useState({ properties: [], levels: [], rooms: [], boards: [], circuits: [], points: [], runs: [], meta: null, stats: null, settings: {} })
  const [err, setErr] = useState('')
  const [msg, setMsg] = useState('')
  const [editingPoint, setEditingPoint] = useState(null) // Punkt-Objekt oder {neu:true, preset}
  const [pointFilter, setPointFilter] = useState({})
  const [buildingSel, setBuildingSel] = useState(() => localStorage.getItem('hausbauplan_gebaeude') || 'all')
  const chooseBuilding = (v) => { setBuildingSel(v); localStorage.setItem('hausbauplan_gebaeude', v) }

  // Alle Tabs sehen nur das gewählte Gebäude – "Alle" zeigt alles zusammen.
  const view = useMemo(() => {
    if (buildingSel === 'all' || !data.properties?.length) return data
    const levelIds = new Set(data.levels.filter((l) => String(l.property_id ?? '') === String(buildingSel)).map((l) => l.id))
    const levels = data.levels.filter((l) => levelIds.has(l.id))
    const rooms = data.rooms.filter((r) => levelIds.has(r.level_id))
    const roomIds = new Set(rooms.map((r) => r.id))
    const boards = data.boards.filter((b) => levelIds.has(b.level_id) || roomIds.has(b.room_id))
    const boardIds = new Set(boards.map((b) => b.id))
    return {
      ...data, levels, rooms, boards,
      circuits: data.circuits.filter((c) => boardIds.has(c.board_id)),
      points: data.points.filter((x) => levelIds.has(x.level_id) || roomIds.has(x.room_id)),
      runs: data.runs.filter((r) => levelIds.has(r.level_id)),
    }
  }, [data, buildingSel])

  const reload = useCallback(async () => {
    try {
      const [properties, levels, rooms, boards, circuits, points, runs, meta, stats, settings] = await Promise.all([
        api.get('/api/properties'), api.get('/api/levels'), api.get('/api/rooms'), api.get('/api/boards'), api.get('/api/circuits'),
        api.get('/api/points'), api.get('/api/runs'), api.get('/api/meta'), api.get('/api/stats'), api.get('/api/settings'),
      ])
      setData({ properties, levels, rooms, boards, circuits, points, runs, meta, stats, settings })
      setErr('')
    } catch (e) { setErr(e.message) }
  }, [])
  useEffect(() => { reload() }, [reload])

  const flash = (m) => { setMsg(m); setTimeout(() => setMsg(''), 4000) }
  const openPoint = (p) => setEditingPoint(p)
  const jumpPoints = (filter) => { setPointFilter(filter); setTab('punkte') }

  if (err && !data.levels.length) {
    return <div style={{ padding: 24 }}><div className="msg err">Backend nicht erreichbar: {err}<br /><span className="muted">API läuft? (HAUSBAUPLAN_PORT, Default 8146)</span></div></div>
  }

  return (
    <div>
      <header className="app">
        <h1>🏠 HausBauPlan</h1>
        <div className="sub">{data.settings?.hausname || 'Mein Haus'} · Strom, Wasser &amp; Heizung – für die Familie festgehalten · bleibt privat auf eurem Server</div>
        <div className="row" style={{ marginBottom: 8 }}>
          <span className="muted">🏘️ Gebäude:</span>
          <select value={buildingSel} onChange={(e) => chooseBuilding(e.target.value)} style={{ width: 'auto', minWidth: 190 }} aria-label="Gebäude wählen">
            <option value="all">Alle Gebäude (gesamt)</option>
            {(data.properties || []).map((pr) => <option key={pr.id} value={pr.id}>{pr.name} ({pr.art || 'Gebäude'})</option>)}
          </select>
          <button className="btn small" onClick={() => setTab('daten')}>+ Gebäude anlegen / zusammenführen</button>
        </div>
        <nav className="tabs">
          {TABS.map(([k, label]) => (
            <button key={k} className={tab === k ? 'active' : ''} onClick={() => setTab(k)}>{label}</button>
          ))}
        </nav>
      </header>
      <main>
        {msg && <div className="msg ok">{msg}</div>}
        {err && <div className="msg err">{err}</div>}
        {tab === 'start' && <StartTab data={view} globalEmpty={data.levels.length === 0} reload={reload} flash={flash} jumpPoints={jumpPoints} setTab={setTab} />}
        {tab === 'plan' && <PlanView {...view} buildingId={buildingSel === 'all' ? null : Number(buildingSel)} reload={reload} openPoint={openPoint} einfach={data.settings?.ui_einfach === '1'} selectedId={editingPoint?.id || null} />}
        {tab === 'verteiler' && <BoardsTab data={view} reload={reload} flash={flash} openPoint={openPoint} />}
        {tab === 'punkte' && <PointsTab data={view} filter={pointFilter} setFilter={setPointFilter} openPoint={openPoint} flash={flash} />}
        {tab === 'raeume' && <RoomsTab data={view} reload={reload} flash={flash} />}
        {tab === 'rundgang' && <WalkTab data={view} openPoint={openPoint} />}
        {tab === 'familie' && <FamilyBookTab data={view} />}
        {tab === 'notfall' && <EmergencyTab data={view} openPoint={openPoint} setTab={setTab} />}
        {tab === 'daten' && <DataTab data={data} reload={reload} flash={flash} setTab={setTab} />}
      </main>

      {editingPoint && (
        <div className="scrim" onClick={() => setEditingPoint(null)}>
          <div className="drawer" onClick={(e) => e.stopPropagation()}>
            <h3>{editingPoint.id ? 'Installation bearbeiten' : 'Neue Installation'}</h3>
            <p className="muted">{editingPoint.id ? `#${editingPoint.id} · ${data.meta?.types?.[editingPoint.type]?.label || editingPoint.type}` : 'Punkt anlegen (auch ohne Plan-Position möglich)'}</p>
            <PointForm
              initial={editingPoint.id ? editingPoint : editingPoint.preset}
              einfach={data.settings?.ui_einfach === '1'}
              rooms={data.rooms} levels={data.levels} circuits={data.circuits} boards={data.boards} meta={data.meta}
              onCancel={() => setEditingPoint(null)}
              onDelete={editingPoint.id ? async () => {
                if (!confirm('Installation wirklich löschen?')) return
                await api.del(`/api/points/${editingPoint.id}`); setEditingPoint(null); reload(); flash('Gelöscht.')
              } : null}
              onSave={async (body) => {
                const res = editingPoint.id
                  ? await api.put(`/api/points/${editingPoint.id}`, body)
                  : await api.post('/api/points', body)
                reload(); flash('Gespeichert. Danke!')
                return res
              }} />
          </div>
        </div>
      )}
    </div>
  )
}

// ------------------------------------------------------------------ Übersicht
function StartTab({ data, reload, flash, jumpPoints, setTab, globalEmpty = false }) {
  const s = data.stats
  if (!s) return <p className="muted">Lade …</p>
  // Zähler aus der aktuellen Gebäude-Ansicht (data ist ggf. gefiltert)
  const empty = data.levels.length === 0
  const offen = {
    ohne_stromkreis: data.points.filter((x) => x.category === 'elektro' && !x.circuit_id && x.type !== 'board').length,
    ohne_foto: data.points.filter((x) => !x.has_photo).length,
    unverifiziert: data.points.filter((x) => !x.verified_at).length,
  }
  const zuletzt = [...data.points].sort((a, b2) => String(b2.updated_at || '').localeCompare(String(a.updated_at || ''))).slice(0, 8)
  return (
    <div>
      {empty && !globalEmpty && (
        <div className="card empty">
          <div className="big">🏘️</div>
          <p><strong>Dieses Gebäude ist noch leer.</strong><br />Lege hier eine Etage an (Zeichnung oder Grundriss-Bild) – dann geht es wie im Haupthaus weiter.</p>
          <div className="row" style={{ justifyContent: 'center' }}>
            <button className="btn primary" onClick={() => setTab('plan')}>Etage anlegen</button>
            <button className="btn" onClick={() => setTab('daten')}>Gebäude verwalten</button>
          </div>
        </div>
      )}
      {empty && globalEmpty && (
        <div className="card empty">
          <div className="big">🏠</div>
          <p><strong>Willkommen in deinem Haus-Buch!</strong><br />
          Hier hältst du fest, wo alles ist: Stromkreise, Schalter, Wasserhähne &amp; Heizung –
          damit Kinder und Enkel später nicht raten müssen. Alles bleibt privat auf deinem Server.</p>
          <div className="row" style={{ justifyContent: 'center' }}>
            <button className="btn primary" onClick={async () => { const r = await api.post('/api/demo'); reload(); flash(r.hinweis || 'Demo angelegt.') }}>Beispiel-Haus laden</button>
            <button className="btn" onClick={() => setTab('daten')}>Grundriss importieren</button>
            <button className="btn" onClick={() => setTab('plan')}>Etage selbst zeichnen</button>
          </div>
        </div>
      )}
      <div className="grid">
        {[['Etagen', data.levels.length], ['Zimmer', data.rooms.length], ['Sicherungskästen', data.boards.length], ['Stromkreise', data.circuits.length], ['Installationen', data.points.length], ['Leitungen', data.runs.length], ['Fotos', data.points.filter((x) => x.has_photo).length]]
          .map(([lbl, n]) => <div className="tile" key={lbl}><div className="num">{n}</div><div className="lbl">{lbl}</div></div>)}
      </div>

      <details className="card" open={empty}>
        <summary><strong>👋 So funktioniert's – in 3 Schritten</strong></summary>
        <ol style={{ lineHeight: 1.7, marginBottom: 6 }}>
          <li><strong>Zimmer anlegen</strong> (Tab 🚪 Zimmer) – z. B. Wohnzimmer, Küche, Bad.</li>
          <li><strong>Zimmer für Zimmer durchgehen</strong> (Tab 📋 Zimmer-Rundgang): antippen, was du siehst, Foto dazu – dauert ca. 2 Minuten pro Zimmer.</li>
          <li><strong>Sicherungskasten eintragen</strong> (Tab ⚡): welcher Schalter zu welchem Zimmer gehört.</li>
        </ol>
        <p className="muted">Fertig? Im Tab 📖 Familien-Buch kannst du alles als Heft drucken und weitergeben. Der 🧱-Modus für Technik-Fans (Entity-IDs etc.) lässt sich unter 💾 Weitergeben &amp; Teilen abschalten („Einfach-Modus“).</p>
      </details>

      <h2>⚠ Noch offen</h2>
      <div className="grid">
        <button className="tile warn_tile" onClick={() => jumpPoints({ ohneKreis: true })}>
          <div className="num" style={{ color: '#fbbf24' }}>{offen.ohne_stromkreis}</div>
          <div className="lbl">Elektro-Punkte ohne Stromkreis</div>
        </button>
        <button className="tile" onClick={() => jumpPoints({ ohneFoto: true })}>
          <div className="num">{offen.ohne_foto}</div><div className="lbl">Punkte ohne Foto</div>
        </button>
        <button className="tile" onClick={() => jumpPoints({ unverifiziert: true })}>
          <div className="num">{offen.unverifiziert}</div><div className="lbl">Punkte nie „gesehen“ markiert</div>
        </button>
      </div>

      {!empty && <ActionCards data={data} setTab={setTab} />}

      <h2>Zuletzt erfasst</h2>
      <div className="card">
        {zuletzt.length === 0 ? <p className="muted">Noch nichts erfasst.</p> : (
          <table><tbody>{zuletzt.map((p) => (
            <tr key={p.id}><td>{data.meta?.types?.[p.type]?.symbol} {p.label || data.meta?.types?.[p.type]?.label}</td>
              <td className="muted">{p.room_name || ''}</td><td className="muted">{(p.updated_at || '').slice(0, 16)}</td></tr>
          ))}</tbody></table>)}
      </div>
    </div>
  )
}

function ActionCards({ data, setTab }) {
  return (
    <>
      <h2>Verteiler</h2>
      {data.boards.map((b) => {
        const cs = data.circuits.filter((c) => c.board_id === b.id)
        return (
          <div className="card" key={b.id}>
            <div className="row spread"><strong>⚡ {b.name}</strong><span className="muted">{cs.length} Stromkreise</span></div>
            {b.position_note && <p className="muted" style={{ margin: '4px 0' }}>{b.position_note}</p>}
            <div className="row">{cs.map((c) => <span className="chip" key={c.id} style={{ background: '#f59e0b' }}>{c.label}</span>)}</div>
          </div>
        )
      })}
      <div className="row" style={{ marginTop: 10 }}>
        <button className="btn" onClick={() => setTab('rundgang')}>📋 Rundgang starten</button>
        <button className="btn" onClick={() => setTab('notfall')}>🚨 Notfall-Infos</button>
        <button className="btn" onClick={() => setTab('plan')}>🗺️ Zum Plan</button>
      </div>
    </>
  )
}

// ------------------------------------------------------------------ Verteiler
function BoardsTab({ data, reload, flash, openPoint }) {
  const [openCircuit, setOpenCircuit] = useState(null)
  const [boardForm, setBoardForm] = useState(null)
  const [circuitForm, setCircuitForm] = useState(null)
  const roomName = (id) => data.rooms.find((r) => r.id === id)?.name || ''

  const saveBoard = async (b) => { boardForm?.id ? await api.put(`/api/boards/${boardForm.id}`, b) : await api.post('/api/boards', b); setBoardForm(null); reload(); flash('Verteiler gespeichert.') }
  const saveCircuit = async (b) => { circuitForm?.id ? await api.put(`/api/circuits/${circuitForm.id}`, b) : await api.post('/api/circuits', b); setCircuitForm(null); reload(); flash('Stromkreis gespeichert.') }

  return (
    <div>
      <details className="card">
        <summary><strong>💡 Was bedeuten FI und LS? (Klick zum Aufklappen)</strong></summary>
        <p className="muted" style={{ lineHeight: 1.65 }}>
          <strong>FI-Schutzschalter</strong> (auch RCD): schaltet den Strom ab, wenn irgendwo Strom „entweicht“ –
          lebenswichtig bei Wasser im Spiel. <strong>LS-Schalter</strong> (Sicherung, z. B. B16): schützt die Leitung,
          wenn zu viel Strom fließt, und löst dann aus. Im Kasten steht auf jedem Schalter, was er ist –
          einfach abschreiben, fertig. Welches Zimmer an welchem Kreis hängt, trägst du bei den Punkten
          (🔌 Alles im Haus) ein.</p>
      </details>
      <div className="row spread"><h2 style={{ margin: 0 }}>⚡ Sicherungskasten &amp; Stromkreise</h2>
        <button className="btn small primary" onClick={() => setBoardForm({})}>+ Verteiler</button></div>
      {data.boards.length === 0 && <p className="muted">Noch keine Verteiler angelegt – z. B. „Hauptverteiler EG“ im Flur.</p>}
      {data.boards.map((b) => {
        const cs = data.circuits.filter((c) => c.board_id === b.id)
        return (
          <div className="card" key={b.id}>
            <div className="row spread">
              <strong>⚡ {b.name}</strong>
              <span className="row">
                <button className="btn small" onClick={() => setBoardForm(b)}>Bearbeiten</button>
                <button className="btn small primary" onClick={() => setCircuitForm({ board_id: b.id })}>+ Stromkreis</button>
              </span>
            </div>
            <p className="muted" style={{ margin: '6px 0' }}>
              {roomName(b.room_id) && `Standort: ${roomName(b.room_id)}`}
              {b.position_note && ` · ${b.position_note}`}
              {b.incoming && ` · Zuleitung: ${b.incoming}`}
            </p>
            <table>
              <thead><tr><th>Kreis</th><th>FI</th><th>LS</th><th>Phase</th><th>Kabel</th><th>Punkte</th><th /></tr></thead>
              <tbody>
                {cs.map((c) => (
                  <tr key={c.id} className="clickable" onClick={() => setOpenCircuit(openCircuit === c.id ? null : c.id)}>
                    <td><strong>{c.label}</strong>{c.consumers_note && <div className="muted">{c.consumers_note}</div>}</td>
                    <td>{c.fi_ref || '–'}</td><td>{c.ls_typ || '–'}</td><td>{c.phase || '–'}</td><td>{c.cable || '–'}</td>
                    <td>{c.point_count ?? data.points.filter((p) => p.circuit_id === c.id).length}</td>
                    <td><button className="btn small" onClick={(e) => { e.stopPropagation(); setCircuitForm(c) }}>✏️</button></td>
                  </tr>
                ))}
                {cs.length === 0 && <tr><td colSpan={7} className="muted">Keine Stromkreise – mit „+ Stromkreis“ anlegen (z. B. B10 EG Licht).</td></tr>}
              </tbody>
            </table>
            {openCircuit && (
              <div style={{ marginTop: 10 }}>
                {data.points.filter((p) => p.circuit_id === openCircuit).map((p) => (
                  <div className="row" key={p.id} style={{ marginBottom: 4 }}>
                    <span className="chip" style={{ background: data.meta?.categories?.[p.category]?.farbe }}>{data.meta?.types?.[p.type]?.symbol} {data.meta?.types?.[p.type]?.label}</span>
                    <button className="btn small" onClick={() => openPoint(p)}>{p.label || data.meta?.types?.[p.type]?.label} ({roomName(p.room_id)})</button>
                  </div>
                ))}
                {data.points.filter((p) => p.circuit_id === openCircuit).length === 0 && <p className="muted">An diesem Kreis hängt noch kein Punkt – Punkte im Plan oder in der Liste zuweisen.</p>}
              </div>
            )}
          </div>
        )
      })}
      {boardForm && <BoardForm initial={boardForm} data={data} onSave={saveBoard} onCancel={() => setBoardForm(null)}
        onDelete={boardForm.id ? async () => { if (confirm('Verteiler löschen? Stromkreise bleiben ohne Verteiler.')) { await api.del(`/api/boards/${boardForm.id}`); setBoardForm(null); reload() } } : null} />}
      {circuitForm && <CircuitForm initial={circuitForm} data={data} onSave={saveCircuit} onCancel={() => setCircuitForm(null)}
        onDelete={circuitForm.id ? async () => { if (confirm('Stromkreis löschen? Punkte verlieren die Zuordnung.')) { await api.del(`/api/circuits/${circuitForm.id}`); setCircuitForm(null); reload() } } : null} />}
    </div>
  )
}

function BoardForm({ initial, data, onSave, onCancel, onDelete }) {
  const [f, setF] = useState({ name: '', room_id: '', level_id: '', x_m: '', y_m: '', position_note: '', incoming: '', ha_device_id: '', notizen: '', ...initial })
  const set = (k, v) => setF({ ...f, [k]: v })
  return <FormCard title={initial.id ? 'Verteiler bearbeiten' : 'Neuer Verteiler'} onCancel={onCancel}>
    <Field label="Name *"><input value={f.name} onChange={(e) => set('name', e.target.value)} placeholder="Hauptverteiler EG" /></Field>
    <div className="fieldgrid">
      <Field label="Etage"><Select value={f.level_id} onChange={(v) => set('level_id', v)} options={data.levels} /></Field>
      <Field label="Raum"><Select value={f.room_id} onChange={(v) => set('room_id', v)} options={data.rooms} /></Field>
      <Field label="Standort-Notiz"><input value={f.position_note || ''} onChange={(e) => set('position_note', e.target.value)} placeholder="Flur, rechte Wand" /></Field>
      <Field label="Zuleitung / FI-Vorlage"><input value={f.incoming || ''} onChange={(e) => set('incoming', e.target.value)} placeholder="FI EG 30 mA" /></Field>
      <Field label="Position auf Plan x (m, optional)"><input type="number" step="0.05" value={f.x_m ?? ''} onChange={(e) => set('x_m', e.target.value)} placeholder="für ⚡-Symbol" /></Field>
      <Field label="Position auf Plan y (m, optional)"><input type="number" step="0.05" value={f.y_m ?? ''} onChange={(e) => set('y_m', e.target.value)} placeholder="für ⚡-Symbol" /></Field>
    </div>
    <Field label="Notizen"><textarea value={f.notizen || ''} onChange={(e) => set('notizen', e.target.value)} /></Field>
    <FormButtons onSave={() => onSave({ ...f, room_id: emptyNull(f.room_id), level_id: emptyNull(f.level_id), x_m: emptyNull(f.x_m), y_m: emptyNull(f.y_m) })} onCancel={onCancel} onDelete={onDelete} />
  </FormCard>
}

function CircuitForm({ initial, data, onSave, onCancel, onDelete }) {
  const [f, setF] = useState({ label: '', board_id: '', fi_ref: '', ls_typ: '', pole: '1-polig', phase: 'L1', cable: 'NYM-J 3x1,5', consumers_note: '', notizen: '', ...initial })
  const set = (k, v) => setF({ ...f, [k]: v })
  return <FormCard title={initial.id ? 'Stromkreis bearbeiten' : 'Neuer Stromkreis'} onCancel={onCancel}>
    <div className="fieldgrid">
      <Field label="Bezeichnung *"><input value={f.label} onChange={(e) => set('label', e.target.value)} placeholder="B10 EG Licht" /></Field>
      <Field label="Verteiler"><Select value={f.board_id} onChange={(v) => set('board_id', v)} options={data.boards} /></Field>
      <Field label="FI-Gruppe"><input value={f.fi_ref || ''} onChange={(e) => set('fi_ref', e.target.value)} placeholder="FI EG" /></Field>
      <Field label="LS-Typ"><input value={f.ls_typ || ''} onChange={(e) => set('ls_typ', e.target.value)} placeholder="B16" /></Field>
      <Field label="Polig"><select value={f.pole} onChange={(e) => set('pole', e.target.value)}><option>1-polig</option><option>2-polig</option><option>3-polig</option></select></Field>
      <Field label="Phase"><select value={f.phase} onChange={(e) => set('phase', e.target.value)}><option>L1</option><option>L2</option><option>L3</option><option>L1-L3</option></select></Field>
      <Field label="Kabel"><input value={f.cable || ''} onChange={(e) => set('cable', e.target.value)} placeholder="NYM-J 5x2,5" /></Field>
      <Field label="Verbraucher-Hinweis"><input value={f.consumers_note || ''} onChange={(e) => set('consumers_note', e.target.value)} placeholder="Herd, Wallbox …" /></Field>
    </div>
    <Field label="Notizen"><textarea value={f.notizen || ''} onChange={(e) => set('notizen', e.target.value)} /></Field>
    <FormButtons onSave={() => onSave({ ...f, board_id: emptyNull(f.board_id) })} onCancel={onCancel} onDelete={onDelete} />
  </FormCard>
}

// ------------------------------------------------------------------ Installationen
function PointsTab({ data, filter, setFilter, openPoint, flash }) {
  const [q, setQ] = useState('')
  const types = data.meta?.types || {}
  const filtered = useMemo(() => data.points.filter((p) => {
    if (filter.kategorie && p.category !== filter.kategorie) return false
    if (filter.typ && p.type !== filter.typ) return false
    if (filter.raum && String(p.room_id) !== String(filter.raum)) return false
    if (filter.kreis && String(p.circuit_id) !== String(filter.kreis)) return false
    if (filter.status && p.status !== filter.status) return false
    if (filter.ohneKreis && !(p.category === 'elektro' && !p.circuit_id && p.type !== 'board')) return false
    if (filter.ohneFoto && p.has_photo) return false
    if (filter.unverifiziert && p.verified_at) return false
    if (q && !(p.label || '').toLowerCase().includes(q.toLowerCase()) && !(p.ha_entity_id || '').toLowerCase().includes(q.toLowerCase())) return false
    return true
  }), [data.points, filter, q])

  const set = (k, v) => setFilter({ ...filter, [k]: v })
  return (
    <div>
      <div className="row spread">
        <h2 style={{ margin: 0 }}>🔌 Installationen ({filtered.length})</h2>
        <button className="btn small primary" onClick={() => openPoint({ preset: { type: 'switch', verified_at: '' } })}>+ Neuer Punkt</button>
      </div>
      <div className="toolbar" style={{ marginTop: 10 }}>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Suche (Name, Entity-ID …)" style={{ maxWidth: 240 }} />
        <select value={filter.kategorie || ''} onChange={(e) => set('kategorie', e.target.value)} style={{ width: 150 }}>
          <option value="">Alle Kategorien</option>
          {Object.entries(data.meta?.categories || {}).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
        </select>
        <select value={filter.raum || ''} onChange={(e) => set('raum', e.target.value)} style={{ width: 170 }}>
          <option value="">Alle Räume</option>
          {data.rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
        </select>
        <select value={filter.kreis || ''} onChange={(e) => set('kreis', e.target.value)} style={{ width: 190 }}>
          <option value="">Alle Stromkreise</option>
          {data.circuits.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
        </select>
        <label style={{ margin: 0 }}><input type="checkbox" checked={!!filter.ohneKreis} onChange={(e) => set('ohneKreis', e.target.checked)} /> nur ohne Kreis</label>
        <label style={{ margin: 0 }}><input type="checkbox" checked={!!filter.ohneFoto} onChange={(e) => set('ohneFoto', e.target.checked)} /> nur ohne Foto</label>
        <label style={{ margin: 0 }}><input type="checkbox" checked={!!filter.unverifiziert} onChange={(e) => set('unverifiziert', e.target.checked)} /> nur unverifiziert</label>
        {(filter.ohneKreis || filter.ohneFoto || filter.unverifiziert || filter.raum || filter.kreis || filter.kategorie) &&
          <button className="btn small" onClick={() => setFilter({})}>Filter zurücksetzen</button>}
      </div>
      <div className="card" style={{ padding: 0, overflowX: 'auto' }}>
        <table>
          <thead><tr><th /><th>Name / Typ</th><th>Raum</th><th>Stromkreis</th><th>HA-Entity</th><th>Status</th></tr></thead>
          <tbody>
            {filtered.map((p) => (
              <tr key={p.id} className="clickable" onClick={() => openPoint(p)}>
                <td><span className="chip" style={{ background: data.meta?.categories?.[p.category]?.farbe }}>{types[p.type]?.symbol || '•'}</span></td>
                <td><strong>{p.label || types[p.type]?.label}</strong><div className="muted">{types[p.type]?.label}{p.variant ? ` · ${p.variant}` : ''}{p.mount_height_m != null ? ` · ${num(p.mount_height_m)} m hoch` : ''}</div></td>
                <td>{p.room_name || '–'}<div className="muted">{p.level_name}</div></td>
                <td>{p.circuit_label ? <span className="chip plain">{p.circuit_label}</span>
                  : (p.category === 'elektro' ? <span className="chip warn">⚠ ohne Kreis</span> : <span className="muted">–</span>)}</td>
                <td><code style={{ fontSize: '.82rem' }}>{p.ha_entity_id || ''}</code></td>
                <td>{p.status === 'planned' ? <span className="chip plain">geplant</span> : p.status === 'removed' ? <span className="chip warn">entfernt</span> : <span className="muted">vorhanden</span>}
                  <div className="muted">{p.has_photo ? '📷 Foto ' : ''}{p.verified_at ? `gesehen ${p.verified_at}` : 'nicht verifiziert'}</div></td>
              </tr>
            ))}
            {filtered.length === 0 && <tr><td colSpan={6} className="muted">Keine Punkte für diese Filter.</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="muted">Tipp: Punkte ohne Plan-Position legst du per Rundgang an; mit Position im Plan ({'🗺️'}) per Klick.</p>
    </div>
  )
}

// ------------------------------------------------------------------ Räume
function RoomsTab({ data, reload, flash }) {
  const [form, setForm] = useState(null)
  const save = async (body) => {
    form?.id ? await api.put(`/api/rooms/${form.id}`, body) : await api.post('/api/rooms', body)
    setForm(null); reload(); flash('Raum gespeichert.')
  }
  return (
    <div>
      <div className="row spread"><h2 style={{ margin: 0 }}>🚪 Räume ({data.rooms.length})</h2>
        <button className="btn small primary" onClick={() => setForm({})}>+ Raum</button></div>
      <p className="muted">Im Zeichenmodus kannst du die Rechteck-Geometrie (x/y/Breite/Höhe in m) hier fein einstellen; im Plan ({'🗺️'}) lassen sich Räume auch ziehen.</p>
      {data.rooms.map((r) => {
        const rect = j(r.rect_json, null)
        const cnt = data.points.filter((p) => p.room_id === r.id).length
        return (
          <div className="card row spread" key={r.id}>
            <div>
              <strong>{r.icon ? r.icon + ' ' : ''}{r.name}</strong>
              <div className="muted">
                {data.levels.find((l) => l.id === r.level_id)?.name || 'keine Etage'}
                {r.area_m2 ? ` · ${num(r.area_m2)} m²` : ''} · {cnt} Installationen
                {r.ha_area_id ? ` · HA-Area: ${r.ha_area_id}` : ''}
                {rect ? ` · rect ${num(rect.x, 1)}/${num(rect.y, 1)} ${num(rect.w, 1)}×${num(rect.h, 1)} m` : ''}
              </div>
            </div>
            <button className="btn small" onClick={() => setForm(r)}>Bearbeiten</button>
          </div>
        )
      })}
      {form && <RoomForm initial={form} data={data} onSave={save} onCancel={() => setForm(null)}
        onDelete={form.id ? async () => { if (confirm('Raum löschen? Punkte bleiben ohne Raum.')) { await api.del(`/api/rooms/${form.id}`); setForm(null); reload() } } : null} />}
    </div>
  )
}

function RoomForm({ initial, data, onSave, onCancel, onDelete }) {
  const rect0 = j(initial.rect_json, { x: 0, y: 0, w: '', h: '' })
  const [f, setF] = useState({ name: '', level_id: '', ha_area_id: '', icon: '', area_m2: '', notizen: '', rect_json: initial.rect_json || '', polygon_json: initial.polygon_json || '', ...initial })
  const [rect, setRect] = useState({ x: rect0.x ?? 0, y: rect0.y ?? 0, w: rect0.w ?? '', h: rect0.h ?? '' })
  const set = (k, v) => setF({ ...f, [k]: v })
  const setR = (k, v) => setRect({ ...rect, [k]: v })
  return <FormCard title={initial.id ? 'Raum bearbeiten' : 'Neuer Raum'} onCancel={onCancel}>
    <div className="fieldgrid">
      <Field label="Name *"><input value={f.name} onChange={(e) => set('name', e.target.value)} placeholder="Wohnen" /></Field>
      <Field label="Etage"><Select value={f.level_id} onChange={(v) => set('level_id', v)} options={data.levels} /></Field>
      <Field label="HA-Area-ID"><input value={f.ha_area_id || ''} onChange={(e) => set('ha_area_id', e.target.value)} placeholder="living_room" /></Field>
      <Field label="Icon"><input value={f.icon || ''} onChange={(e) => set('icon', e.target.value)} placeholder="🛋️" /></Field>
      <Field label="Fläche m² (leer = aus Rechteck)"><input type="number" step="0.1" value={f.area_m2 ?? ''} onChange={(e) => set('area_m2', e.target.value)} /></Field>
    </div>
    <h3 style={{ marginBottom: 2 }}>Geometrie (Zeichenmodus, Meter)</h3>
    <div className="fieldgrid">
      <Field label="x"><input type="number" step="0.1" value={rect.x} onChange={(e) => setR('x', e.target.value)} /></Field>
      <Field label="y"><input type="number" step="0.1" value={rect.y} onChange={(e) => setR('y', e.target.value)} /></Field>
      <Field label="Breite"><input type="number" step="0.1" value={rect.w} onChange={(e) => setR('w', e.target.value)} /></Field>
      <Field label="Höhe"><input type="number" step="0.1" value={rect.h} onChange={(e) => setR('h', e.target.value)} /></Field>
    </div>
    {f.polygon_json && <p className="muted">Umriss (Bildmodus) ist gesetzt und bleibt erhalten.</p>}
    <Field label="Notizen"><textarea value={f.notizen || ''} onChange={(e) => set('notizen', e.target.value)} /></Field>
    <FormButtons onSave={() => {
      const hasRect = rect.w !== '' && rect.h !== ''
      onSave({
        name: f.name, level_id: emptyNull(f.level_id), ha_area_id: f.ha_area_id || '', icon: f.icon || '',
        area_m2: f.area_m2 === '' || f.area_m2 == null ? (hasRect ? Math.round(Number(rect.w) * Number(rect.h) * 100) / 100 : null) : Number(f.area_m2),
        rect_json: hasRect ? JSON.stringify({ x: Number(rect.x || 0), y: Number(rect.y || 0), w: Number(rect.w), h: Number(rect.h) }) : (f.rect_json || null),
        polygon_json: f.polygon_json || null, notizen: f.notizen || '',
      })
    }} onCancel={onCancel} onDelete={onDelete} />
  </FormCard>
}

// ------------------------------------------------------------------ Rundgang
function WalkTab({ data, openPoint }) {
  const [roomId, setRoomId] = useState(data.rooms[0]?.id || '')
  const room = data.rooms.find((r) => String(r.id) === String(roomId))
  const types = data.meta?.types || {}
  const roomPoints = room ? data.points.filter((p) => p.room_id === room.id) : []
  return (
    <div>
      <h2>📋 Rundgang – Raum für Raum erfassen</h2>
      <div className="card">
        <label>Raum wählen</label>
        <select value={roomId} onChange={(e) => setRoomId(e.target.value)} style={{ maxWidth: 320 }}>
          {data.rooms.map((r) => <option key={r.id} value={r.id}>{r.name} ({data.levels.find((l) => l.id === r.level_id)?.name || ''})</option>)}
        </select>
        {!room && <p className="muted">Noch keine Räume – zuerst unter „Räume“ anlegen.</p>}
        {room && (
          <>
            <p className="muted">Tippe ein Symbol an, wenn du es im Raum siehst – Foto &amp; Kreiszuordnung kommen im Formular. Verifiziert wird automatisch auf heute gesetzt (über „Heute“-Button prüfen).</p>
            {Object.entries(data.meta?.categories || {}).map(([cat, cdef]) => (
              <div key={cat} style={{ marginBottom: 8 }}>
                <div className="muted" style={{ fontWeight: 600 }}>{cdef.label}</div>
                <div className="palette" style={{ margin: '4px 0' }}>
                  {Object.entries(cdef.types).map(([typ, tdef]) => (
                    <button key={typ} onClick={() => openPoint({ preset: { type: typ, room_id: room.id, level_id: room.level_id, verified_at: today() } })}
                      style={{ borderLeft: `4px solid ${cdef.farbe}` }}>＋ {tdef.symbol} {tdef.label}</button>
                  ))}
                </div>
              </div>
            ))}
          </>
        )}
      </div>
      {room && (
        <div className="card">
          <strong>Schon erfasst in „{room.name}“ ({roomPoints.length})</strong>
          {roomPoints.map((p) => (
            <div className="row" key={p.id} style={{ marginTop: 6 }}>
              <span className="chip" style={{ background: data.meta?.categories?.[p.category]?.farbe }}>{types[p.type]?.symbol} {types[p.type]?.label}</span>
              <span>{p.label || ''}</span>
              <span className="muted">{p.circuit_label || (p.category === 'elektro' ? '⚠ ohne Kreis' : '')}</span>
              <button className="btn small" onClick={() => openPoint(p)}>Bearbeiten</button>
            </div>
          ))}
          {roomPoints.length === 0 && <p className="muted">Noch nichts in diesem Raum.</p>}
        </div>
      )}
    </div>
  )
}

// ------------------------------------------------------------------ Notfall & Suche
function EmergencyTab({ data, openPoint, setTab }) {
  const [nf, setNf] = useState(null)
  const [q, setQ] = useState('')
  const [results, setResults] = useState(null)
  useEffect(() => { api.get('/api/notfall').then(setNf).catch(() => {}) }, [])
  useEffect(() => {
    if (q.trim().length < 2) { setResults(null); return }
    const t = setTimeout(() => api.get(`/api/suche?q=${encodeURIComponent(q)}`).then(setResults).catch(() => {}), 250)
    return () => clearTimeout(t)
  }, [q])

  return (
    <div>
      <h2>🚨 Notfall – die wichtigsten Stellen</h2>
      <p className="muted">Wasser abstellen, Verteiler, Heizung: hier findest du sie mit Raum &amp; Foto, ohne zu suchen.</p>
      {(nf?.punkte || []).map((p) => (
        <div className="card row spread" key={p.id}>
          <div>
            <strong>{data.meta?.types?.[p.type]?.symbol} {p.label || data.meta?.types?.[p.type]?.label}</strong>
            <div className="muted">{data.meta?.types?.[p.type]?.label}{p.variant ? ` · ${p.variant}` : ''} · {p.room_name || ''} {p.level_name ? `(${p.level_name})` : ''}{p.verified_at ? ` · gesehen ${p.verified_at}` : ' · ⚠ nie verifiziert'}</div>
            {p.notizen && <div className="muted">{p.notizen}</div>}
          </div>
          <button className="btn small" onClick={() => openPoint(data.points.find((x) => x.id === p.id) || p)}>Details &amp; Foto</button>
        </div>
      ))}
      {(nf?.punkte || []).length === 0 && <div className="card"><p className="muted">Noch keine Notfall-Punkte (Absperrventil, Zähler, Heizung) erfasst. Lege sie im Rundgang an – Typ „Absperrventil“ mit Variante „Hauptabsperrung“.</p></div>}
      <h3>Verteiler</h3>
      {(nf?.verteiler || []).map((b) => (
        <div className="card" key={b.id}><strong>⚡ {b.name}</strong>
          <div className="muted">{b.position_note}{b.incoming ? ` · ${b.incoming}` : ''}</div></div>
      ))}

      <h2>🔎 Suche</h2>
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="z. B. Herd, light.wohnen, B10 …" />
      {results && (
        <div className="card">
          {results.punkte.map((p) => (
            <div className="row" key={p.id} style={{ marginBottom: 6 }}>
              <span className="chip plain">{data.meta?.types?.[p.type]?.label || p.type}</span>
              <button className="btn small" onClick={() => { const full = data.points.find((x) => x.id === p.id); if (full) openPoint(full); else setTab('punkte') }}>{p.label || p.ha_entity_id || `Punkt #${p.id}`}</button>
              <span className="muted">{p.room_name || ''}</span>
            </div>
          ))}
          {results.raeume.map((r) => <div className="row" key={'r' + r.id} style={{ marginBottom: 6 }}><span className="chip plain">Raum</span><span>{r.name}</span><span className="muted">{r.ha_area_id}</span></div>)}
          {results.verteiler.map((b) => <div className="row" key={'b' + b.id} style={{ marginBottom: 6 }}><span className="chip plain">Verteiler</span><span>{b.name}</span></div>)}
          {results.kreise.map((c) => <div className="row" key={'c' + c.id} style={{ marginBottom: 6 }}><span className="chip plain">Stromkreis</span><span>{c.label}</span></div>)}
          {results.punkte.length + results.raeume.length + results.verteiler.length + results.kreise.length === 0 && <p className="muted">Nichts gefunden für „{q}“.</p>}
        </div>
      )}
    </div>
  )
}


// ------------------------------------------------------------------ Familien-Buch
function FamilyBookTab({ data }) {
  const [photos, setPhotos] = useState([])
  useEffect(() => { api.get('/api/photos').then(setPhotos).catch(() => {}) }, [])
  const types = data.meta?.types || {}
  const byPoint = {}
  photos.filter((ph) => ph.owner_type === 'point').forEach((ph) => { (byPoint[ph.owner_id] = byPoint[ph.owner_id] || []).push(ph) })
  const roomOf = (id) => data.rooms.find((r) => r.id === id)
  const circuitOf = (id) => data.circuits.find((c) => c.id === id)
  const notfall = data.points.filter((x) => ['shutoff', 'meter', 'boiler', 'manifold'].includes(x.type))
  const noRoom = data.points.filter((x) => !x.room_id)
  const haus = data.settings?.hausname || 'Mein Haus'
  const stand = new Date().toLocaleDateString('de-DE', { day: '2-digit', month: 'long', year: 'numeric' })

  const pointLine = (x) => (
    <li key={x.id}>
      <strong>{types[x.type]?.symbol} {x.label || types[x.type]?.label}</strong>
      <span className="muted"> – {types[x.type]?.label}{x.variant ? ` (${x.variant})` : ''}
        {x.mount_height_m != null ? `, ${num(x.mount_height_m)} m hoch` : ''}
        {x.circuit_id && circuitOf(x.circuit_id) ? `, Stromkreis: ${circuitOf(x.circuit_id).label}` : ''}
        {x.verified_at ? `, gesehen am ${x.verified_at}` : ''}</span>
      {x.notizen && <div>{x.notizen}</div>}
      {(byPoint[x.id] || []).map((ph) => <img key={ph.id} className="buch-foto" src={`/api/files/${ph.path}`} alt="" />)}
    </li>
  )

  return (
    <div className="buch">
      <div className="card no-print">
        <div className="row spread">
          <strong>📖 Das Familien-Buch – zum Drucken &amp; Weitergeben</strong>
          <span className="row">
            <button className="btn primary" onClick={() => window.print()}>🖨️ Drucken / PDF speichern</button>
            <a className="btn" href="/api/export/obsidian.zip">🔗 Obsidian-Paket</a>
          </span>
        </div>
        <p className="muted" style={{ marginBottom: 0 }}>Dieses Heft kannst du ausdrucken und der nächsten Generation in die Hand geben –
        oder als PDF weglegen. Es wird aus deinen Einträgen erstellt und ist immer auf dem neuesten Stand.</p>
      </div>

      <h2 style={{ fontSize: '1.5rem' }}>📖 Unser Haus-Buch: {haus}</h2>
      <p>Stand: {stand} · Festgehalten mit HausBauPlan – alles Wissen über Strom, Wasser und Heizung an einem Ort.</p>

      <div className="card buch-notfall">
        <h3 style={{ marginTop: 0 }}>🚨 Im Notfall – das Wichtigste zuerst</h3>
        {data.boards.map((b) => (
          <p key={b.id}><strong>⚡ Sicherungskasten „{b.name}“</strong>
            {roomOf(b.room_id) ? ` im ${roomOf(b.room_id).name}` : ''}{b.position_note ? ` – ${b.position_note}` : ''}</p>
        ))}
        {notfall.map((x) => (
          <p key={x.id}><strong>{types[x.type]?.symbol} {x.label || types[x.type]?.label}</strong>
            <span className="muted"> – {roomOf(x.room_id)?.name || ''}{x.variant ? ` (${x.variant})` : ''}</span></p>
        ))}
        {data.boards.length === 0 && notfall.length === 0 && <p className="muted">Noch nichts eingetragen – trage Sicherungskasten und Wasser-Hauptabsperrung zuerst ein (📋 Zimmer-Rundgang).</p>}
      </div>

      {data.boards.map((b) => (
        <div className="card" key={b.id}>
          <h3 style={{ marginTop: 0 }}>⚡ {b.name}</h3>
          <p className="muted">{b.position_note}{b.incoming ? ` · Zuleitung: ${b.incoming}` : ''}</p>
          <table>
            <thead><tr><th>Stromkreis</th><th>Schutz (FI / Sicherung)</th><th>Kabel</th><th>Wofür</th></tr></thead>
            <tbody>
              {data.circuits.filter((c) => c.board_id === b.id).map((c) => (
                <tr key={c.id}><td><strong>{c.label}</strong></td>
                  <td>{[c.fi_ref, c.ls_typ].filter(Boolean).join(' · ') || '–'}</td>
                  <td>{c.cable || '–'}</td><td>{c.consumers_note || '–'}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}

      {(() => {
        const renderLevel = (lv) => (
          <div key={lv.id}>
            <h3>{lv.name}</h3>
            {data.rooms.filter((r) => r.level_id === lv.id).map((r) => {
              const pts = data.points.filter((x) => x.room_id === r.id)
              return (
                <div className="card" key={r.id}>
                  <h4 style={{ marginTop: 0 }}>🚪 {r.name}{r.area_m2 ? <span className="muted"> ({num(r.area_m2)} m²)</span> : ''}</h4>
                  {pts.length ? <ul style={{ lineHeight: 1.6, paddingLeft: 18 }}>{pts.map(pointLine)}</ul>
                    : <p className="muted">Hier ist noch nichts erfasst.</p>}
                  {r.notizen && <p className="muted">{r.notizen}</p>}
                </div>
              )
            })}
          </div>
        )
        const mitGebaeude = new Set()
        const blocks = (data.properties || []).map((pr) => {
          const lvs = data.levels.filter((l) => l.property_id === pr.id)
          lvs.forEach((l) => mitGebaeude.add(l.id))
          if (!lvs.length) return null
          return (
            <div key={pr.id}>
              <h2>🏘️ {pr.name} <span className="muted">({pr.art || 'Gebäude'})</span></h2>
              {lvs.map(renderLevel)}
            </div>
          )
        })
        const ohne = data.levels.filter((l) => !mitGebaeude.has(l.id))
        if (ohne.length) blocks.push(<div key="ohne"><h2>🏘️ Ohne Gebäude-Zuordnung</h2>{ohne.map(renderLevel)}</div>)
        return blocks
      })()}

      {noRoom.length > 0 && (
        <div className="card">
          <h4 style={{ marginTop: 0 }}>Ohne Zimmer-Zuordnung</h4>
          <ul style={{ lineHeight: 1.6, paddingLeft: 18 }}>{noRoom.map(pointLine)}</ul>
        </div>
      )}

      <p className="muted">Erstellt am {stand} mit HausBauPlan. Alle Angaben ohne Gewähr – im Zweifel trägt die nächste Generation einfach ein „gesehen am“-Datum nach.</p>
    </div>
  )
}

// ------------------------------------------------------------------ Daten
function DataTab({ data, reload, flash, setTab }) {
  const [gebName, setGebName] = useState('')
  const [gebArt, setGebArt] = useState('Scheune')
  const [mergeTarget, setMergeTarget] = useState({})
  const [hausname, setHausname] = useState(data.settings?.hausname || '')
  const [importResult, setImportResult] = useState('')
  useEffect(() => { setHausname(data.settings?.hausname || '') }, [data.settings?.hausname])

  const doImport = async (file) => {
    if (!file) return
    const fd = new FormData(); fd.append('file', file)
    try {
      const r = await api.upload('/api/import', fd)
      setImportResult(`Importiert (${r.format}): ${r.properties ? `${r.properties} Gebäude, ` : ''}${r.levels} Etagen, ${r.rooms} Räume, ${r.points} Punkte${r.circuits != null ? `, ${r.circuits} Stromkreise` : ''}.`)
      reload()
    } catch (e) { setImportResult('⚠ ' + e.message) }
  }

  const link = (href, title, desc) => (
    <a className="tile" href={href} style={{ textDecoration: 'none' }}>
      <div style={{ fontSize: '1.3rem' }}>{title.split(' ')[0]}</div>
      <strong>{title.slice(title.indexOf(' ') + 1)}</strong>
      <div className="lbl">{desc}</div>
    </a>
  )

  return (
    <div>
      <h2>💾 Exporte</h2>
      <div className="grid">
        {link('/api/export/obsidian.zip', '🔗 Obsidian-Paket (ZIP)', 'HausDoku/: 1 .md je Objekt, [[Wikilinks]], Fotos, Plan-Bilder')}
        {link('/api/export/hausbauplan.json', '🧱 hausbauplan.json', 'Vollständiger Datenbestand (Wieder-Import möglich)')}
        {link('/api/export/ha-house3d.json', '🏠 ha-house3d.json', 'Grundriss fürs 3D-Puppenhaus (Räume + Lichter)')}
        {link('/api/export/stromkreise.csv', '⚡ stromkreise.csv', 'Verteilerliste als Tabelle (Excel)')}
        {link('/api/export/installationen.csv', '🔌 installationen.csv', 'Alle Punkte als Tabelle (Excel)')}
      </div>
      <p className="muted">Obsidian-Tipp: ZIP entpacken und den Ordner <code>HausDoku/</code> in deinen Vault ziehen – [[Links]] und <code>![[Bilder]]</code> funktionieren dort direkt.</p>

      <h2>📥 Import</h2>
      <div className="card">
        <p className="muted" style={{ marginTop: 0 }}>Erkannte Formate: <strong>hausbauplan.json</strong> (eigener Export) und <strong>ha-house3d-Pläne</strong> (levels/rooms/lights, z. B. aus Sweet Home 3D konvertiert). Import legt neue Datensätze an, nichts wird überschrieben.</p>
        <input type="file" accept=".json,application/json" onChange={(e) => doImport(e.target.files?.[0])} />
        {importResult && <div className="msg info" style={{ marginTop: 10 }}>{importResult}</div>}
      </div>

      <h2>🏘️ Häuser &amp; Gebäude</h2>
      <div className="card">
        <p className="muted" style={{ marginTop: 0 }}>Mehrere Gebäude dokumentieren (Haupthaus, Scheune, Garage …) und am Ende zu einem Anwesen <strong>zusammenführen</strong>:
        Die Etagen des Quell-Gebäudes wechseln in das Ziel-Gebäude – alle Zimmer, Punkte und Fotos bleiben erhalten, nur das leere Quell-Gebäude wird gelöscht.</p>
        {(data.properties || []).map((pr) => (
          <div className="row spread" key={pr.id} style={{ borderTop: '1px solid var(--line)', padding: '8px 0' }}>
            <div>
              <strong>🏠 {pr.name}</strong> <span className="muted">({pr.art || 'Gebäude'}) · {pr.level_count ?? data.levels.filter((l) => l.property_id === pr.id).length} Etage(n)</span>
              {pr.notizen && <div className="muted">{pr.notizen}</div>}
            </div>
            <span className="row">
              <select value={mergeTarget[pr.id] || ''} onChange={(e) => setMergeTarget({ ...mergeTarget, [pr.id]: e.target.value })} style={{ width: 190 }} aria-label="Ziel-Gebäude">
                <option value="">→ zusammenführen mit …</option>
                {(data.properties || []).filter((x) => x.id !== pr.id).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              </select>
              <button className="btn small primary" disabled={!mergeTarget[pr.id]}
                onClick={async () => {
                  const target = (data.properties || []).find((x) => String(x.id) === String(mergeTarget[pr.id]))
                  if (!target) return
                  if (!confirm(`„${pr.name}" mit „${target.name}" zusammenführen?\nAlle Etagen von „${pr.name}" wechseln zu „${target.name}".`)) return
                  try {
                    const r = await api.post('/api/properties/merge', { target_id: Number(mergeTarget[pr.id]), source_id: pr.id })
                    flash(`Zusammengeführt: ${r.levels_moved} Etage(n) nach „${target.name}" übernommen.`)
                    reload()
                  } catch (e) { flash('⚠ ' + e.message) }
                }}>Zusammenführen</button>
              <button className="btn small danger"
                onClick={async () => {
                  if (!confirm(`Gebäude „${pr.name}" löschen?\nSeine Etagen bleiben erhalten (ohne Gebäude-Zuordnung) und erscheinen unter „Alle Gebäude".`)) return
                  await api.del(`/api/properties/${pr.id}`); reload(); flash('Gebäude gelöscht.')
                }}>Löschen</button>
            </span>
          </div>
        ))}
        <div className="row" style={{ marginTop: 12 }}>
          <input value={gebName} onChange={(e) => setGebName(e.target.value)} placeholder="Name, z. B. Scheune" style={{ maxWidth: 220 }} />
          <select value={gebArt} onChange={(e) => setGebArt(e.target.value)} style={{ width: 180 }}>
            {['Wohnhaus', 'Scheune', 'Garage', 'Büro', 'Werkstatt', 'Sonstiges'].map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
          <button className="btn small primary" disabled={!gebName.trim()}
            onClick={async () => {
              const created = await api.post('/api/properties', { name: gebName.trim(), art: gebArt })
              setGebName(''); reload(); flash(`Gebäude „${created.name}" angelegt – oben im Kopfbereich auswählen.`)
            }}>+ Gebäude anlegen</button>
        </div>
      </div>

      <h2>📖 Für die Familie</h2>
      <div className="card">
        <label style={{ display: 'flex', gap: 10, alignItems: 'center', color: 'var(--text)', fontSize: '1rem', marginTop: 0 }}>
          <input type="checkbox" checked={data.settings?.ui_einfach === '1'}
            onChange={async (e) => { await api.put('/api/settings', { ui_einfach: e.target.checked ? '1' : '0' }); reload(); flash(e.target.checked ? 'Einfach-Modus an: Technik-Felder sind versteckt.' : 'Einfach-Modus aus: alle Felder sichtbar.') }} />
          <span><strong>Einfach-Modus</strong> – versteckt Technik-Felder (Home-Assistant-IDs, Plan-Koordinaten). Ideal, wenn die Familie das Haus-Buch weiterpflegt.</span>
        </label>
        <div className="row" style={{ marginTop: 10 }}>
          <button className="btn primary" onClick={() => setTab('familie')}>📖 Familien-Buch öffnen &amp; drucken</button>
        </div>
      </div>

      <h2>⚙️ Einstellungen</h2>
      <div className="card">
        <label>Hausname</label>
        <div className="row">
          <input value={hausname} onChange={(e) => setHausname(e.target.value)} style={{ maxWidth: 300 }} />
          <button className="btn small primary" onClick={async () => { await api.put('/api/settings', { hausname }); reload(); flash('Gespeichert.') }}>Speichern</button>
        </div>
        <label>Home-Assistant Basis-URL (nur Doku, kein Live-Abgleich in v1)</label>
        <input defaultValue={data.settings?.ha_basis_url || ''} placeholder="http://homeassistant:8123"
          onBlur={async (e) => { await api.put('/api/settings', { ha_basis_url: e.target.value }); flash('Gespeichert.') }} />
      </div>

      {data.stats?.levels === 0 && (
        <div className="card">
          <strong>Erste Schritte</strong>
          <div className="row" style={{ marginTop: 8 }}>
            <button className="btn primary" onClick={async () => { const r = await api.post('/api/demo'); reload(); flash(r.hinweis || 'Demo angelegt.') }}>Beispiel-Haus laden</button>
          </div>
        </div>
      )}
    </div>
  )
}

// ------------------------------------------------------------------ Kleinigkeiten
const emptyNull = (v) => (v === '' || v === null || v === undefined ? null : Number(v))

function Field({ label, children }) {
  return <div><label>{label}</label>{children}</div>
}
function Select({ value, onChange, options }) {
  return (
    <select value={value ?? ''} onChange={(e) => onChange(e.target.value)}>
      <option value="">– keiner –</option>
      {options.map((o) => <option key={o.id} value={o.id}>{o.name || o.label}</option>)}
    </select>
  )
}
function FormCard({ title, children, onCancel }) {
  return (
    <div className="card" style={{ borderColor: 'var(--amber)' }}>
      <div className="row spread"><h3 style={{ margin: 0 }}>{title}</h3>
        <button className="btn small" onClick={onCancel}>Abbrechen</button></div>
      {children}
    </div>
  )
}
function FormButtons({ onSave, onCancel, onDelete }) {
  return (
    <div className="row" style={{ marginTop: 14 }}>
      <button className="btn primary" onClick={onSave}>Speichern</button>
      <button className="btn" onClick={onCancel}>Abbrechen</button>
      {onDelete && <button className="btn danger" onClick={onDelete}>Löschen</button>}
    </div>
  )
}
