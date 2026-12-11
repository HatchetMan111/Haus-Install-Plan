import { useEffect, useState } from 'react'
import { api, j, today } from './api.js'

/**
 * Formular für einen Einbaupunkt (neu oder bestehend).
 * onSave(body) muss speichern; onDelete optional.
 * Bei bestehendem Punkt (initial.id) werden Fotos mitverwaltet.
 */
export default function PointForm({ initial, rooms, levels, circuits, boards, meta, einfach = false, onSave, onCancel, onDelete }) {
  const types = meta?.types || {}
  const categories = meta?.categories || {}
  const [f, setF] = useState(() => ({
    type: 'switch', category: 'elektro', label: '', room_id: '', level_id: '',
    x_m: '', y_m: '', mount_height_m: '', circuit_id: '', board_id: '',
    ha_entity_id: '', ha_device_id: '', variant: '', status: 'exists',
    verified_at: '', notizen: '', ...initial,
    room_id: initial?.room_id ?? '', level_id: initial?.level_id ?? '',
    circuit_id: initial?.circuit_id ?? '', board_id: initial?.board_id ?? '',
  }))
  const [hf, setHf] = useState(() => {
    const obj = j(initial?.hand_fields_json, {})
    return Object.entries(typeof obj === 'object' && obj ? obj : {}).map(([key, value]) => ({ key, value: String(value ?? '') }))
  })
  const [photos, setPhotos] = useState([])
  const [pendingPhotos, setPendingPhotos] = useState([]) // {file, url} – neue Punkte
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  const loadPhotos = () => {
    if (!initial?.id) return
    api.get(`/api/photos?owner_type=point&owner_id=${initial.id}`).then(setPhotos).catch(() => {})
  }
  useEffect(loadPhotos, [initial?.id])

  const set = (k, v) => setF((s) => ({ ...s, [k]: v }))
  const onType = (typ) => {
    const t = types[typ]
    setF((s) => ({ ...s, type: typ, category: t?.category || s.category, mount_height_m: s.mount_height_m === '' ? (t?.height ?? '') : s.mount_height_m }))
  }

  const typeDef = types[f.type] || {}
  const varianten = typeDef.varianten || []

  const uploadPhoto = async (file) => {
    if (!file || !initial?.id) return
    const fd = new FormData()
    fd.append('owner_type', 'point'); fd.append('owner_id', String(initial.id)); fd.append('file', file)
    try { await api.upload('/api/photos', fd); loadPhotos() } catch (e) { setErr(e.message) }
  }
  // Neue Punkte haben noch keine ID → Fotos erst sammeln (mit Vorschau),
  // nach dem Speichern mit hochladen. So geht Fotografieren ohne Umweg.
  const queuePhotos = (files) => {
    const arr = [...(files || [])]
    if (!arr.length) return
    if (initial?.id) { arr.forEach(uploadPhoto); return }
    setPendingPhotos((cur) => [...cur, ...arr.map((file) => ({ file, url: URL.createObjectURL(file) }))])
  }
  const dropPending = (i) => setPendingPhotos((cur) => cur.filter((_, x) => x !== i))
  const delPhoto = async (id) => {
    try { await api.del(`/api/photos/${id}`); loadPhotos() } catch (e) { setErr(e.message) }
  }

  const submit = async () => {
    setErr(''); setBusy(true)
    try {
      const hand = {}
      hf.forEach(({ key, value }) => { if (key.trim()) hand[key.trim()] = value })
      const body = { ...f, hand_fields_json: JSON.stringify(hand) }
      for (const k of ['room_id', 'level_id', 'circuit_id', 'board_id']) {
        body[k] = body[k] === '' || body[k] === null ? null : Number(body[k])
      }
      for (const k of ['x_m', 'y_m', 'mount_height_m']) {
        body[k] = body[k] === '' || body[k] === null ? null : Number(body[k])
      }
      const created = await onSave(body)
      const ownerId = created?.id || initial?.id
      if (ownerId && pendingPhotos.length) {
        for (const ph of pendingPhotos) {
          const fd = new FormData()
          fd.append('owner_type', 'point'); fd.append('owner_id', String(ownerId)); fd.append('file', ph.file)
          await api.upload('/api/photos', fd)
        }
      }
      onCancel()
    } catch (e) { setErr(e.message) } finally { setBusy(false) }
  }

  const levelRooms = f.level_id ? rooms.filter((r) => String(r.level_id) === String(f.level_id)) : rooms

  return (
    <div>
      {err && <div className="msg err">{err}</div>}
      <div className="fieldgrid">
        <div>
          <label>Was ist es? *</label>
          <select value={f.type} onChange={(e) => onType(e.target.value)}>
            {Object.entries(categories).map(([cat, cdef]) => (
              <optgroup key={cat} label={cdef.label}>
                {Object.entries(cdef.types).map(([typ, tdef]) => (
                  <option key={typ} value={typ}>{tdef.label}</option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>
        <div>
          <label>Bezeichnung</label>
          <input value={f.label || ''} onChange={(e) => set('label', e.target.value)} placeholder={typeDef.label || ''} />
        </div>
        <div>
          <label>Etage</label>
          <select value={f.level_id ?? ''} onChange={(e) => set('level_id', e.target.value)}>
            <option value="">– keine –</option>
            {levels.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        </div>
        <div>
          <label>Raum</label>
          <select value={f.room_id ?? ''} onChange={(e) => set('room_id', e.target.value)}>
            <option value="">– kein Raum –</option>
            {levelRooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        </div>
        <div>
          <label>Stromkreis (Sicherung)</label>
          <div className="muted" style={{ marginBottom: 4 }}>Steht im Sicherungskasten – leer lassen geht auch, nachtragen kannst du später.</div>
          <select value={f.circuit_id ?? ''} onChange={(e) => set('circuit_id', e.target.value)}>
            <option value="">– noch nicht zugeordnet –</option>
            {circuits.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
        </div>
        <div>
          <label>Verteiler (Wasser/Heizung direkt)</label>
          <select value={f.board_id ?? ''} onChange={(e) => set('board_id', e.target.value)}>
            <option value="">– keiner –</option>
            {boards.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </div>
        <div>
          <label>Variante</label>
          <input value={f.variant || ''} onChange={(e) => set('variant', e.target.value)} list="varianten" placeholder="z. B. Wechsler" />
          <datalist id="varianten">{varianten.map((v) => <option key={v} value={v} />)}</datalist>
        </div>
        <div>
          <label>Montagehöhe (m)</label>
          <input type="number" step="0.05" value={f.mount_height_m ?? ''} onChange={(e) => set('mount_height_m', e.target.value)} placeholder={typeDef.height ?? ''} />
        </div>
        <div>
          <label>Status</label>
          <select value={f.status} onChange={(e) => set('status', e.target.value)}>
            <option value="exists">Vorhanden</option>
            <option value="planned">Geplant</option>
            <option value="removed">Entfernt</option>
          </select>
        </div>
        <div>
          <label>Gesehen am</label>
          <div className="row">
            <input type="date" value={f.verified_at || ''} onChange={(e) => set('verified_at', e.target.value)} style={{ width: 160 }} />
            <button type="button" className="btn small" onClick={() => set('verified_at', today())}>Heute</button>
          </div>
        </div>
        {!einfach && <div>
          <label>Position auf Plan (m)</label>
          <div className="row">
            <input type="number" step="0.05" value={f.x_m ?? ''} onChange={(e) => set('x_m', e.target.value)} placeholder="x" style={{ width: 110 }} />
            <input type="number" step="0.05" value={f.y_m ?? ''} onChange={(e) => set('y_m', e.target.value)} placeholder="y" style={{ width: 110 }} />
          </div>
        </div>}
        {!einfach && <div>
          <label>Home-Assistant Entity-ID</label>
          <input value={f.ha_entity_id || ''} onChange={(e) => set('ha_entity_id', e.target.value)} placeholder="light.wohnen_decke" />
        </div>}
      </div>
      {!einfach && <>
        <label>HA Device-ID (optional)</label>
        <input value={f.ha_device_id || ''} onChange={(e) => set('ha_device_id', e.target.value)} placeholder="z. B. 64a1…" />
      </>}
      <label>Notizen</label>
      <textarea value={f.notizen || ''} onChange={(e) => set('notizen', e.target.value)} placeholder="Was hier sonst noch wichtig ist …" />

      <label>Freifelder (Handnotizen)</label>
      {hf.map((row, i) => (
        <div className="kvrow" key={i}>
          <input value={row.key} placeholder="Feldname" onChange={(e) => { const c = [...hf]; c[i] = { ...c[i], key: e.target.value }; setHf(c) }} />
          <input value={row.value} placeholder="Wert" onChange={(e) => { const c = [...hf]; c[i] = { ...c[i], value: e.target.value }; setHf(c) }} />
          <button type="button" className="btn small danger" onClick={() => setHf(hf.filter((_, x) => x !== i))}>×</button>
        </div>
      ))}
      <button type="button" className="btn small" style={{ marginTop: 8 }} onClick={() => setHf([...hf, { key: '', value: '' }])}>+ Freifeld</button>

      <>
          <label>📷 Fotos – gleich hier mitnehmen</label>
          <div className="muted">Am Handy kannst du direkt fotografieren. Ein Foto sagt der nächsten Generation mehr als zehn Worte.</div>
          <input type="file" accept="image/*" capture="environment" multiple
            onChange={(e) => { queuePhotos(e.target.files); e.target.value = '' }} />
          {pendingPhotos.length > 0 && (
            <div className="photos">
              {pendingPhotos.map((ph, i) => (
                <figure key={i}>
                  <img src={ph.url} alt="Wartendes Foto" />
                  <button type="button" className="btn small danger" onClick={() => dropPending(i)}>Entfernen</button>
                </figure>
              ))}
            </div>
          )}
          <div className="photos">
            {photos.map((p) => (
              <figure key={p.id}>
                <a href={`/api/files/${p.path}`} target="_blank" rel="noreferrer"><img src={`/api/files/${p.path}`} alt={p.filename} /></a>
                <button type="button" className="btn small danger" onClick={() => delPhoto(p.id)}>Löschen</button>
              </figure>
            ))}
          </div>
        </>

      <div className="row" style={{ marginTop: 16 }}>
        <button type="button" className="btn primary" disabled={busy} onClick={submit}>{busy ? 'Speichern …' : 'Speichern'}</button>
        <button type="button" className="btn" onClick={onCancel}>Abbrechen</button>
        {onDelete && <button type="button" className="btn danger" onClick={onDelete}>Löschen</button>}
      </div>
    </div>
  )
}
