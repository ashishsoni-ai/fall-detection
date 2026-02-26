import { useState, useEffect, useCallback, useRef } from 'react'

// In dev (npm run dev), Vite proxies /api and /ws to localhost:8000.
// In production (npm run build), everything is served from the same origin.
const WS_BASE = `ws://${location.host}`

// ── REST ──────────────────────────────────────────────────────────────────────
export const api = {
  get:   (p)    => fetch(p).then(r => { if (!r.ok) throw new Error(r.statusText); return r.json() }),
  post:  (p, b) => fetch(p, { method: 'POST',  headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }).then(r => r.json()),
  patch: (p, b) => fetch(p, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }).then(r => r.json()),
}

// ── System status — polled every 2s ──────────────────────────────────────────
export function useStatus() {
  const [status, setStatus] = useState(null)
  const [error, setError]   = useState(false)

  useEffect(() => {
    const poll = () =>
      api.get('/api/status')
         .then(d => { setStatus(d); setError(false) })
         .catch(() => setError(true))
    poll()
    const t = setInterval(poll, 2000)
    return () => clearInterval(t)
  }, [])

  return { status, offline: error }
}

// ── Alert event stream (WebSocket) ────────────────────────────────────────────
export function useEvents() {
  const [alerts, setAlerts] = useState([])
  const ws = useRef(null)

  const ack = useCallback(async (id) => {
    await api.post(`/api/alerts/${id}/ack`, {})
    setAlerts(prev => prev.map(a => a.id === id ? { ...a, acknowledged: true } : a))
  }, [])

  useEffect(() => {
    let retryTimer

    function connect() {
      const sock = new WebSocket(`${WS_BASE}/ws/events`)
      ws.current = sock

      sock.onmessage = (e) => {
        const msg = JSON.parse(e.data)
        if (msg.type === 'history') {
          setAlerts(msg.alerts)
        } else if (msg.type === 'fall') {
          setAlerts(p => [msg.alert, ...p])
          _beep()
        } else if (msg.type === 'ack') {
          setAlerts(p => p.map(a => a.id === msg.alert_id ? { ...a, acknowledged: true } : a))
        }
      }

      sock.onclose = () => { retryTimer = setTimeout(connect, 3000) }

      // keep-alive
      const ping = setInterval(() => sock.readyState === WebSocket.OPEN && sock.send('ping'), 20000)
      sock.onopen = () => {}
      return () => clearInterval(ping)
    }

    connect()
    return () => { clearTimeout(retryTimer); ws.current?.close() }
  }, [])

  return { alerts, ack }
}

// Simple audio beep using Web Audio API
function _beep() {
  try {
    const ctx = new AudioContext()
    ;[880, 660].forEach((freq, i) => {
      const osc = ctx.createOscillator()
      const g   = ctx.createGain()
      osc.connect(g); g.connect(ctx.destination)
      osc.frequency.value = freq
      g.gain.setValueAtTime(0.25, ctx.currentTime + i * 0.18)
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.18 + 0.35)
      osc.start(ctx.currentTime + i * 0.18)
      osc.stop(ctx.currentTime + i * 0.18 + 0.35)
    })
  } catch {}
}

// ── Video stream (WebSocket → canvas) ────────────────────────────────────────
export function useVideoStream(canvasRef) {
  const [connected, setConnected] = useState(false)
  const ws = useRef(null)

  useEffect(() => {
    let retryTimer

    function connect() {
      const sock = new WebSocket(`${WS_BASE}/ws/stream`)
      ws.current = sock
      sock.binaryType = 'arraybuffer'

      sock.onopen  = () => { setConnected(true);  sock.send('ping') }
      sock.onclose = () => { setConnected(false);  retryTimer = setTimeout(connect, 3000) }

      sock.onmessage = (e) => {
        const blob = new Blob([e.data], { type: 'image/jpeg' })
        const url  = URL.createObjectURL(blob)
        const img  = new Image()
        img.onload = () => {
          const c = canvasRef.current
          if (!c) return
          c.width  = img.width
          c.height = img.height
          c.getContext('2d').drawImage(img, 0, 0)
          URL.revokeObjectURL(url)
        }
        img.src = url
      }
    }

    connect()
    return () => { clearTimeout(retryTimer); ws.current?.close() }
  }, [])

  return connected
}

// ── Settings ──────────────────────────────────────────────────────────────────
export function useSettings() {
  const [settings, setSettings] = useState(null)
  const refresh = useCallback(() => api.get('/api/settings').then(setSettings).catch(() => {}), [])
  const update  = useCallback(async (patch) => {
    const r = await api.patch('/api/settings', patch)
    if (r.ok) refresh()
    return r
  }, [refresh])

  useEffect(() => { refresh() }, [])
  return { settings, update, refresh }
}

// ── Browser Push registration ─────────────────────────────────────────────────
export async function registerPush(vapidPublicKey) {
  if (!('serviceWorker' in navigator && 'PushManager' in window)) {
    return { ok: false, error: 'Browser does not support push notifications' }
  }
  if (!vapidPublicKey) {
    return { ok: false, error: 'VAPID_PUBLIC_KEY not set in config/.env' }
  }
  try {
    const reg = await navigator.serviceWorker.ready
    const sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: _urlB64ToUint8(vapidPublicKey),
    })
    await api.post('/api/push/subscribe', { subscription: sub.toJSON() })
    return { ok: true }
  } catch (e) {
    return { ok: false, error: e.message }
  }
}

function _urlB64ToUint8(b64) {
  const pad = '='.repeat((4 - b64.length % 4) % 4)
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(raw, c => c.charCodeAt(0))
}
