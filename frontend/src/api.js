async function req(method, url, body) {
  const opts = { method, headers: {} }
  if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json'
    opts.body = JSON.stringify(body)
  }
  const res = await fetch(url, opts)
  const text = await res.text()
  let data = null
  try { data = text ? JSON.parse(text) : null } catch { data = text }
  if (!res.ok) {
    const msg = (data && (data.detail || data.message)) || `HTTP ${res.status}`
    throw new Error(typeof msg === 'string' ? msg : JSON.stringify(msg))
  }
  return data
}

export const api = {
  get: (url) => req('GET', url),
  post: (url, body = {}) => req('POST', url, body),
  put: (url, body = {}) => req('PUT', url, body),
  del: (url) => req('DELETE', url),
  upload: async (url, formData) => {
    const res = await fetch(url, { method: 'POST', body: formData })
    const text = await res.text()
    let data = null
    try { data = text ? JSON.parse(text) : null } catch { data = text }
    if (!res.ok) throw new Error((data && data.detail) || `HTTP ${res.status}`)
    return data
  },
}

export const j = (text, fallback) => {
  if (!text) return fallback
  if (typeof text !== 'string') return text
  try { return JSON.parse(text) } catch { return fallback }
}

export const today = () => new Date().toISOString().slice(0, 10)
export const num = (v, d = 2) => (v === null || v === undefined || v === '' ? '–' : Number(v).toFixed(d).replace('.', ','))
