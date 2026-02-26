import { useState, useRef } from 'react'
import {
  AlertTriangle, CheckCircle2, Activity, Users, Mail,
  Wifi, WifiOff, Settings, X, Eye, Clock,
  ShieldAlert, BarChart3, Zap, MailCheck, MailX
} from 'lucide-react'
import { formatDistanceToNow, format } from 'date-fns'
import { useStatus, useEvents, useVideoStream, useSettings } from './hooks/useApi'

// ─────────────────────────────────────────────────────────────────────────────
// Tiny shared components
// ─────────────────────────────────────────────────────────────────────────────

function Dot({ ok }) {
  return (
    <span
      className={`inline-block w-2 h-2 rounded-full flex-shrink-0 ${
        ok ? 'bg-green-400' : 'bg-red-500 animate-pulse'
      }`}
    />
  )
}

function Chip({ children, color = 'blue' }) {
  const palette = {
    blue:   { bg: 'rgba(79,195,247,0.08)',  border: 'rgba(79,195,247,0.25)',  text: '#4fc3f7' },
    green:  { bg: 'rgba(0,230,118,0.08)',   border: 'rgba(0,230,118,0.25)',   text: '#00e676' },
    red:    { bg: 'rgba(255,59,59,0.10)',   border: 'rgba(255,59,59,0.35)',   text: '#ff3b3b' },
    orange: { bg: 'rgba(255,140,0,0.10)',   border: 'rgba(255,140,0,0.30)',   text: '#ff8c00' },
    muted:  { bg: 'rgba(100,116,139,0.10)', border: 'rgba(100,116,139,0.2)', text: '#64748b' },
  }
  const s = palette[color] || palette.blue
  return (
    <span
      className="status-badge"
      style={{ background: s.bg, border: `1px solid ${s.border}`, color: s.text }}
    >
      {children}
    </span>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Stat card
// ─────────────────────────────────────────────────────────────────────────────

function StatCard({ icon: Icon, label, value, sub, accent = '#4fc3f7' }) {
  return (
    <div
      className="rounded-xl p-4 border flex flex-col gap-1"
      style={{ background: 'var(--surface-2)', borderColor: 'var(--border)' }}
    >
      <div className="flex items-center gap-2 mb-1">
        <Icon size={13} style={{ color: accent }} />
        <span
          className="text-xs uppercase tracking-widest"
          style={{ color: 'var(--muted)', fontFamily: 'var(--font-mono)' }}
        >
          {label}
        </span>
      </div>
      <span
        className="text-2xl font-bold leading-none"
        style={{ fontFamily: 'var(--font-display)', color: 'var(--text)' }}
      >
        {value ?? '—'}
      </span>
      {sub && (
        <span className="text-xs mt-0.5" style={{ color: 'var(--muted)' }}>
          {sub}
        </span>
      )}
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Alert card
// ─────────────────────────────────────────────────────────────────────────────

function AlertCard({ alert, onAck }) {
  const ts = new Date(alert.timestamp)
  const acked = alert.acknowledged

  return (
    <div
      className={`rounded-xl p-4 border transition-all duration-300 animate-fade-in ${acked ? 'opacity-45' : ''}`}
      style={{
        background:   acked ? 'var(--surface-1)' : 'rgba(255,59,59,0.055)',
        borderColor:  acked ? 'var(--border)'    : 'rgba(255,59,59,0.28)',
      }}
    >
      <div className="flex items-start justify-between gap-3">
        {/* Left: icon + info */}
        <div className="flex items-start gap-3 min-w-0">
          <div
            className={`mt-0.5 p-1.5 rounded-lg flex-shrink-0 ${acked ? '' : 'glow-red'}`}
            style={{
              background: acked ? 'var(--surface-3)' : 'rgba(255,59,59,0.14)',
            }}
          >
            <ShieldAlert size={15} style={{ color: acked ? 'var(--muted)' : '#ff3b3b' }} />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 mb-1">
              <span
                className="font-semibold text-sm"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Person ID {alert.track_id}
              </span>
              {!acked && <Chip color="red">UNACKNOWLEDGED</Chip>}
            </div>
            <div
              className="flex flex-wrap gap-3 text-xs"
              style={{ color: 'var(--muted)', fontFamily: 'var(--font-mono)' }}
            >
              <span className="flex items-center gap-1">
                <Clock size={10} />
                {format(ts, 'HH:mm:ss')} &middot; {formatDistanceToNow(ts, { addSuffix: true })}
              </span>
              <span style={{ color: '#ff8c00' }}>on floor {alert.elapsed}s</span>
            </div>
          </div>
        </div>

        {/* ACK button */}
        {!acked && (
          <button
            onClick={() => onAck(alert.id)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium
                       transition-all hover:opacity-75 flex-shrink-0"
            style={{
              background:   'rgba(0,230,118,0.10)',
              border:       '1px solid rgba(0,230,118,0.28)',
              color:        '#00e676',
              fontFamily:   'var(--font-mono)',
            }}
          >
            <CheckCircle2 size={12} /> ACK
          </button>
        )}
      </div>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Live video feed
// ─────────────────────────────────────────────────────────────────────────────

function VideoFeed({ hasAlerts }) {
  const canvasRef = useRef(null)
  const connected = useVideoStream(canvasRef)

  return (
    <div
      className="relative rounded-2xl overflow-hidden border transition-all duration-500"
      style={{
        background:   'var(--surface-1)',
        borderColor:  hasAlerts ? 'rgba(255,59,59,0.5)' : 'var(--border)',
        boxShadow:    hasAlerts ? '0 0 40px rgba(255,59,59,0.18)' : 'none',
      }}
    >
      {/* Toolbar */}
      <div
        className="flex items-center justify-between px-4 py-2.5 border-b"
        style={{ borderColor: 'var(--border)', background: 'var(--surface-2)' }}
      >
        <div className="flex items-center gap-2">
          <Eye size={13} style={{ color: '#4fc3f7' }} />
          <span
            className="text-xs uppercase tracking-widest"
            style={{ fontFamily: 'var(--font-mono)', color: 'var(--muted)' }}
          >
            Live Feed
          </span>
        </div>
        <div className="flex items-center gap-2">
          <Dot ok={connected} />
          <span
            className="text-xs"
            style={{ fontFamily: 'var(--font-mono)', color: 'var(--muted)' }}
          >
            {connected ? 'STREAMING' : 'CONNECTING…'}
          </span>
        </div>
      </div>

      {/* Canvas */}
      <div className="relative bg-black" style={{ minHeight: 360 }}>
        <canvas ref={canvasRef} className="w-full h-auto block" />

        {/* Connecting placeholder */}
        {!connected && (
          <div className="absolute inset-0 grid-bg scan-line flex flex-col items-center justify-center gap-3">
            <div
              className="rounded-full border-2 border-transparent animate-spin"
              style={{ width: 36, height: 36, borderTopColor: '#4fc3f7' }}
            />
            <span
              className="text-xs"
              style={{ fontFamily: 'var(--font-mono)', color: 'var(--muted)' }}
            >
              WAITING FOR STREAM…
            </span>
          </div>
        )}

        {/* CRT scan-line overlay */}
        <div className="scan-line absolute inset-0 pointer-events-none" />
      </div>

      {/* Active fall banner */}
      {hasAlerts && (
        <div className="absolute top-14 inset-x-0 flex justify-center pointer-events-none">
          <div
            className="animate-pulse-red px-5 py-2 rounded-full text-sm font-bold
                       flex items-center gap-2 shadow-lg"
            style={{
              background:  'rgba(220,20,20,0.92)',
              fontFamily:  'var(--font-display)',
              letterSpacing: '0.04em',
            }}
          >
            <AlertTriangle size={15} /> FALL DETECTED — CHECK IMMEDIATELY
          </div>
        </div>
      )}
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Settings panel (modal)
// ─────────────────────────────────────────────────────────────────────────────

const THRESHOLD_FIELDS = [
  { key: 'fall_confirm_seconds',   label: 'Fall Confirm Delay',       unit: 's',  min: 1,   max: 30,  step: 0.5 },
  { key: 'hip_drop_threshold',     label: 'Hip Drop Threshold',       unit: 'px', min: 10,  max: 150, step: 5   },
  { key: 'bbox_ratio_threshold',   label: 'Bounding-box Ratio',       unit: '',   min: 1.0, max: 3.0, step: 0.1 },
  { key: 'body_angle_threshold',   label: 'Body Angle from Vertical', unit: '°',  min: 30,  max: 85,  step: 5   },
  { key: 'alert_cooldown_seconds', label: 'Alert Cooldown',           unit: 's',  min: 10,  max: 300, step: 10  },
]

function SettingsPanel({ settings, onUpdate, onClose }) {
  const [local, setLocal] = useState({ ...settings })
  const [saving, setSaving] = useState(false)
  const [saved, setSaved]   = useState(false)

  async function handleSave() {
    setSaving(true)
    await onUpdate(local)
    setSaving(false)
    setSaved(true)
    setTimeout(() => { setSaved(false); onClose() }, 800)
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: 'rgba(0,0,0,0.72)', backdropFilter: 'blur(10px)' }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose() }}
    >
      <div
        className="w-full max-w-md rounded-2xl border p-6 animate-fade-in"
        style={{ background: 'var(--surface-2)', borderColor: 'var(--border)' }}
      >
        {/* Header */}
        <div className="flex items-center justify-between mb-6">
          <div>
            <h2
              className="text-base font-bold"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Detection Thresholds
            </h2>
            <p className="text-xs mt-0.5" style={{ color: 'var(--muted)' }}>
              Changes apply live without restarting
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg hover:opacity-60 transition-opacity"
            style={{ color: 'var(--muted)' }}
          >
            <X size={17} />
          </button>
        </div>

        {/* Sliders */}
        <div className="space-y-5">
          {THRESHOLD_FIELDS.map((f) => {
            const val = local[f.key] ?? settings?.[f.key] ?? f.min
            return (
              <div key={f.key}>
                <div className="flex justify-between items-center mb-1.5">
                  <label
                    className="text-xs"
                    style={{ color: 'var(--muted)', fontFamily: 'var(--font-mono)' }}
                  >
                    {f.label}
                  </label>
                  <span
                    className="text-xs font-bold tabular-nums"
                    style={{ fontFamily: 'var(--font-mono)', color: '#4fc3f7' }}
                  >
                    {val}{f.unit}
                  </span>
                </div>
                <input
                  type="range"
                  min={f.min} max={f.max} step={f.step}
                  value={val}
                  onChange={(e) =>
                    setLocal((l) => ({ ...l, [f.key]: parseFloat(e.target.value) }))
                  }
                  className="w-full accent-blue-400 h-1.5"
                />
              </div>
            )
          })}
        </div>

        {/* Email status (read-only info) */}
        <div
          className="mt-5 p-3 rounded-xl flex items-center gap-3 border"
          style={{
            background:   settings?.smtp_enabled
              ? 'rgba(0,230,118,0.06)'
              : 'rgba(100,116,139,0.08)',
            borderColor:  settings?.smtp_enabled
              ? 'rgba(0,230,118,0.2)'
              : 'rgba(100,116,139,0.15)',
          }}
        >
          {settings?.smtp_enabled
            ? <MailCheck size={15} style={{ color: '#00e676', flexShrink: 0 }} />
            : <MailX     size={15} style={{ color: 'var(--muted)', flexShrink: 0 }} />
          }
          <div>
            <p
              className="text-xs font-medium"
              style={{ color: settings?.smtp_enabled ? '#00e676' : 'var(--muted)' }}
            >
              Email alerts {settings?.smtp_enabled ? 'enabled' : 'disabled'}
            </p>
            {settings?.alert_email_to && (
              <p className="text-xs mt-0.5" style={{ color: 'var(--muted)' }}>
                → {settings.alert_email_to}
              </p>
            )}
          </div>
        </div>

        {/* Buttons */}
        <div className="flex gap-3 mt-5">
          <button
            onClick={onClose}
            className="flex-1 py-2.5 rounded-xl text-sm border transition-all hover:opacity-70"
            style={{ borderColor: 'var(--border)', color: 'var(--muted)' }}
          >
            Cancel
          </button>
          <button
            onClick={handleSave}
            disabled={saving || saved}
            className="flex-1 py-2.5 rounded-xl text-sm font-semibold transition-all hover:opacity-80"
            style={{
              background: saved ? '#00e676' : '#4fc3f7',
              color: '#000',
            }}
          >
            {saved ? '✓ Saved' : saving ? 'Applying…' : 'Apply Changes'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Root App
// ─────────────────────────────────────────────────────────────────────────────

export default function App() {
  const status               = useStatus()
  const { alerts, ack }      = useEvents()
  const { settings, update } = useSettings()
  const [showSettings, setShowSettings] = useState(false)

  const activeAlerts = alerts.filter((a) => !a.acknowledged)
  const hasAlerts    = activeAlerts.length > 0

  const uptime = status?.started_at
    ? formatDistanceToNow(new Date(status.started_at))
    : '—'

  return (
    <div className="min-h-screen" style={{ background: 'var(--bg)' }}>

      {/* ── Header ────────────────────────────────────────────────────────── */}
      <header
        className="sticky top-0 z-40 border-b px-5 py-3 flex items-center justify-between"
        style={{
          background:   'rgba(13,15,20,0.88)',
          borderColor:  'var(--border)',
          backdropFilter: 'blur(14px)',
        }}
      >
        {/* Brand */}
        <div className="flex items-center gap-3">
          <div
            className="p-2 rounded-xl"
            style={{
              background: 'rgba(255,59,59,0.10)',
              border:     '1px solid rgba(255,59,59,0.20)',
            }}
          >
            <Zap size={17} style={{ color: '#ff3b3b' }} />
          </div>
          <div>
            <h1
              className="text-sm font-bold leading-none tracking-tight"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              FALL DETECTION
            </h1>
            <span
              className="text-xs"
              style={{ color: 'var(--muted)', fontFamily: 'var(--font-mono)' }}
            >
              COMMAND CENTER v2.0
            </span>
          </div>
        </div>

        {/* Right side */}
        <div className="flex items-center gap-2.5">
          {/* Active alert indicator */}
          {hasAlerts && (
            <div
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-full animate-pulse-red"
              style={{
                background: 'rgba(255,59,59,0.12)',
                border:     '1px solid rgba(255,59,59,0.40)',
              }}
            >
              <AlertTriangle size={13} style={{ color: '#ff3b3b' }} />
              <span
                className="text-xs font-bold"
                style={{ color: '#ff3b3b', fontFamily: 'var(--font-mono)' }}
              >
                {activeAlerts.length} ACTIVE
              </span>
            </div>
          )}

          {/* FPS / camera status */}
          <div
            className="flex items-center gap-2 px-3 py-1.5 rounded-full border"
            style={{ borderColor: 'var(--border)', background: 'var(--surface-1)' }}
          >
            <Dot ok={status?.camera_ok} />
            <span
              className="text-xs tabular-nums"
              style={{ color: 'var(--muted)', fontFamily: 'var(--font-mono)' }}
            >
              {status?.fps ?? 0} FPS
            </span>
          </div>

          {/* Email status chip */}
          <div
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-full border"
            style={{
              borderColor: settings?.smtp_enabled
                ? 'rgba(0,230,118,0.25)'
                : 'var(--border)',
              background: settings?.smtp_enabled
                ? 'rgba(0,230,118,0.07)'
                : 'var(--surface-1)',
            }}
          >
            <Mail
              size={13}
              style={{ color: settings?.smtp_enabled ? '#00e676' : 'var(--muted)' }}
            />
            <span
              className="text-xs"
              style={{
                fontFamily: 'var(--font-mono)',
                color: settings?.smtp_enabled ? '#00e676' : 'var(--muted)',
              }}
            >
              EMAIL {settings?.smtp_enabled ? 'ON' : 'OFF'}
            </span>
          </div>

          {/* Settings cog */}
          <button
            onClick={() => setShowSettings(true)}
            className="p-2 rounded-xl border transition-all hover:opacity-70"
            style={{ borderColor: 'var(--border)', background: 'var(--surface-1)' }}
          >
            <Settings size={15} style={{ color: 'var(--muted)' }} />
          </button>
        </div>
      </header>

      {/* ── Main content ──────────────────────────────────────────────────── */}
      <main className="p-5 max-w-[1400px] mx-auto space-y-5">

        {/* Stats row */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <StatCard
            icon={Activity}
            label="System FPS"
            value={status?.fps ?? '—'}
            sub="frames per second"
            accent="#4fc3f7"
          />
          <StatCard
            icon={Users}
            label="Tracked Persons"
            value={status?.persons_tracked ?? 0}
            sub="in current frame"
            accent="#00e676"
          />
          <StatCard
            icon={ShieldAlert}
            label="Total Alerts"
            value={status?.alerts_total ?? 0}
            sub={`${activeAlerts.length} unacknowledged`}
            accent="#ff3b3b"
          />
          <StatCard
            icon={Clock}
            label="Uptime"
            value={uptime}
            sub={
              status?.started_at
                ? format(new Date(status.started_at), 'HH:mm:ss')
                : '—'
            }
            accent="#ff8c00"
          />
        </div>

        {/* Video + alert log grid */}
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">

          {/* Video — 3 cols */}
          <div className="lg:col-span-3">
            <VideoFeed hasAlerts={hasAlerts} />
          </div>

          {/* Alert log — 2 cols */}
          <div className="lg:col-span-2 flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <BarChart3 size={13} style={{ color: '#4fc3f7' }} />
                <span
                  className="text-xs uppercase tracking-widest font-medium"
                  style={{ fontFamily: 'var(--font-mono)', color: 'var(--muted)' }}
                >
                  Alert Log
                </span>
              </div>
              <span
                className="text-xs tabular-nums"
                style={{ fontFamily: 'var(--font-mono)', color: 'var(--muted)' }}
              >
                {alerts.length} total
              </span>
            </div>

            <div
              className="flex flex-col gap-3 overflow-y-auto pr-0.5"
              style={{ maxHeight: 520 }}
            >
              {alerts.length === 0 ? (
                <div
                  className="rounded-xl p-10 border text-center"
                  style={{ background: 'var(--surface-1)', borderColor: 'var(--border)' }}
                >
                  <CheckCircle2
                    size={30}
                    className="mx-auto mb-3"
                    style={{ color: '#00e676' }}
                  />
                  <p
                    className="text-sm font-semibold"
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    All Clear
                  </p>
                  <p className="text-xs mt-1" style={{ color: 'var(--muted)' }}>
                    No falls detected yet
                  </p>
                </div>
              ) : (
                alerts.map((a) => (
                  <AlertCard key={a.id} alert={a} onAck={ack} />
                ))
              )}
            </div>
          </div>
        </div>
      </main>

      {/* Settings modal */}
      {showSettings && settings && (
        <SettingsPanel
          settings={settings}
          onUpdate={update}
          onClose={() => setShowSettings(false)}
        />
      )}
    </div>
  )
}
