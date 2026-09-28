import { useState, useEffect, useRef } from 'react'
import {
  Server, Activity, Database, Play, Square, RotateCcw,
  PauseCircle, PlayCircle, Terminal, AlertCircle, Bell,
  FolderOpen, Plus, X, ShieldCheck, ChevronRight,
} from 'lucide-react'
import { useDaemonStatus } from '../hooks/useDaemonStatus.js'
import { daemonApi } from '../mcp/services/daemonApi.js'
import { getMeasures, getAvg, getAllMetricNames } from '../lib/perf.js'
import HowItWorks from '../components/ui/HowItWorks.jsx'
import { LoadingSpinner } from '../components/ui/Loading.jsx'
import { getVoiceMetrics, resetVoiceMetrics } from '../lib/voice/voiceMetrics.js'
import { VT_CONFIG } from '../lib/virustotal.js'
import { ELEVEN_CONFIG } from '../lib/voice/elevenLabsConfig.js'
import { BUFFER_CONFIG } from '../lib/bufferConfig.js'
import { flowTradeApi } from '../flow-trade/api.js'
import { useMCPIntegrations } from '../mcp/hooks/useMCPIntegrations.js'
import { all as allConnectionProviders } from '../lib/connections/registry.js'
import { useConnections } from '../lib/connections/connectionsStore.js'
import { startHealthLoop } from '../lib/connections/healthLoop.js'
import SearchHealthPanel from './SearchHealthPanel.jsx'

// ── Helpers ────────────────────────────────────────────────────────────────────

// ── Sub-components ─────────────────────────────────────────────────────────────

function StatusPill({ state }) {
  const map = {
    offline:  { cls: 'text-white/40 border-white/15 bg-white/[0.04]',            dot: 'bg-white/20',                     label: 'Offline'    },
    starting: { cls: 'text-amber-300 border-amber-400/40 bg-amber-500/10',        dot: 'bg-amber-400 animate-pulse',      label: 'Starting…'  },
    online:   { cls: 'text-emerald-300 border-emerald-400/40 bg-emerald-500/10',  dot: 'bg-emerald-400',                  label: 'Online'     },
    degraded: { cls: 'text-amber-300 border-amber-400/40 bg-amber-500/10',        dot: 'bg-amber-400',                    label: 'Degraded'   },
    paused:   { cls: 'text-sky-300 border-sky-400/40 bg-sky-500/10',              dot: 'bg-sky-400',                      label: 'Paused'     },
    stopping: { cls: 'text-orange-300 border-orange-400/40 bg-orange-500/10',     dot: 'bg-orange-400 animate-pulse',     label: 'Stopping…'  },
    error:    { cls: 'text-rose-300 border-rose-400/40 bg-rose-500/10',           dot: 'bg-rose-400',                     label: 'Error'      },
  }
  const s = map[state] ?? map.offline
  return (
    <span className={`inline-flex items-center gap-1.5 text-[12px] font-medium px-2.5 py-1 rounded-full border ${s.cls}`}>
      <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${s.dot}`} />
      {s.label}
    </span>
  )
}

// ── Uptime live clock ─────────────────────────────────────────────────────────

function UptimeClock({ uptimeSec }) {
  const [offset, setOffset] = useState(0)
  const mountedAt = useRef(Date.now())

  useEffect(() => {
    if (uptimeSec == null) return
    mountedAt.current = Date.now()
    setOffset(0)
    const id = setInterval(
      () => setOffset(Math.floor((Date.now() - mountedAt.current) / 1000)),
      1000,
    )
    return () => clearInterval(id)
  }, [uptimeSec])

  if (uptimeSec == null) {
    return <span className="text-[22px] font-semibold text-white/20 tabular-nums leading-none">—</span>
  }

  const total = uptimeSec + offset
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60

  return (
    <div className="flex items-baseline gap-[2px] tabular-nums leading-none">
      {h > 0 && (
        <>
          <span className="text-[22px] font-semibold text-emerald-300/90">{h}</span>
          <span className="text-[11px] font-normal text-white/30 mr-0.5">h</span>
        </>
      )}
      {(h > 0 || m > 0) && (
        <>
          <span className="text-[22px] font-semibold text-emerald-300/90">
            {h > 0 ? String(m).padStart(2, '0') : m}
          </span>
          <span className="text-[11px] font-normal text-white/30 mr-0.5">m</span>
        </>
      )}
      <span className={`text-[22px] font-semibold ${
        h > 0 ? 'text-emerald-300/38' : m > 0 ? 'text-emerald-300/62' : 'text-emerald-300/90'
      }`}>
        {String(s).padStart(2, '0')}
      </span>
      <span className="text-[11px] font-normal text-white/30">s</span>
    </div>
  )
}

// ── Mini fill bar ─────────────────────────────────────────────────────────────

function MiniBar({ value, max = 10, activeColor = 'bg-teal-400/60' }) {
  const pct = value > 0 ? Math.max(Math.min((value / max) * 100, 100), 10) : 0
  return (
    <div className="h-[3px] rounded-full bg-white/[0.06] overflow-hidden">
      <div
        className={`h-full rounded-full transition-all duration-700 ${value > 0 ? activeColor : ''}`}
        style={{ width: `${pct}%` }}
      />
    </div>
  )
}

// ── Subsystem card ────────────────────────────────────────────────────────────

function SubsystemCard({ Icon, label, status, detail }) {
  const isOk      = status === 'online'   || status === 'running'
  const isPaused  = status === 'paused'
  const isWarn    = status === 'degraded'
  const isErr     = status === 'error'

  const leftBorder =
    isOk     ? 'border-l-emerald-500/55' :
    isPaused ? 'border-l-sky-500/55'     :
    isWarn   ? 'border-l-amber-500/55'   :
    isErr    ? 'border-l-rose-500/55'    :
    'border-l-white/[0.10]'

  const dotColor =
    isOk     ? 'bg-emerald-400'               :
    isPaused ? 'bg-sky-400'                   :
    isWarn   ? 'bg-amber-400 animate-pulse'   :
    isErr    ? 'bg-rose-400 animate-pulse'    :
    status   ? 'bg-white/25'                  : 'bg-white/10'

  return (
    <div
      className={`rounded-lg pl-3 pr-3 py-3 flex flex-col gap-1.5 border border-white/[0.07] border-l-2 ${leftBorder}`}
      style={{ background: 'rgba(255,255,255,0.025)' }}
    >
      <div className="flex items-center gap-1.5 min-w-0">
        <Icon size={12} className="text-white/30 flex-shrink-0" />
        <span className="text-[11px] text-white/55 font-medium truncate flex-1 min-w-0">{label}</span>
        <div className="flex-shrink-0 flex items-center gap-1">
          {status && <span className={`w-1.5 h-1.5 rounded-full ${dotColor}`} />}
          <span className="text-[10px] text-white/35 capitalize whitespace-nowrap">{status ?? '—'}</span>
        </div>
      </div>
      {detail && <p className="text-[10px] text-white/25 leading-relaxed pl-[17px] truncate">{detail}</p>}
    </div>
  )
}

function ConfirmInline({ message, onConfirm, onCancel }) {
  return (
    <span className="text-[12px] text-amber-300/80 flex items-center gap-2">
      {message}
      <button onClick={onConfirm} className="text-rose-400/80 hover:text-rose-400 underline">Confirm</button>
      <button onClick={onCancel}  className="text-white/40 hover:text-white/60">Cancel</button>
    </span>
  )
}

// ── Latency card ───────────────────────────────────────────────────────────────

function useLatencyData() {
  const [data, setData] = useState({})
  useEffect(() => {
    function refresh() {
      const result = {}
      for (const name of getAllMetricNames()) {
        const samples = getMeasures(name)
        result[name] = {
          avg: getAvg(name, 5),
          last: samples.at(-1)?.durationMs ?? null,
          count: samples.length,
        }
      }
      setData(result)
    }
    refresh()
    const id = setInterval(refresh, 2000)
    return () => clearInterval(id)
  }, [])
  return data
}

// Target thresholds for pass/fail coloring
const LATENCY_TARGETS = {
  'llm.first_token':    2000,
  'stt.duration':       1000,
  'tts.playback_start': 1000,
}

function LatencyCard() {
  const data = useLatencyData()
  const metrics = Object.entries(data)

  if (!metrics.length) {
    return (
      <div className="rounded-lg border border-white/10 p-4 bg-white/[0.02]">
        <h3 className="text-xs font-semibold text-white/50 uppercase tracking-wider mb-2">Latency</h3>
        <p className="text-xs text-white/30">No samples yet — use Chat or FlowTask to capture metrics.</p>
      </div>
    )
  }

  return (
    <div className="rounded-lg border border-white/10 p-4 bg-white/[0.02]">
      <h3 className="text-xs font-semibold text-white/50 uppercase tracking-wider mb-3">Latency (last 5 samples)</h3>
      <div className="grid gap-2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))' }}>
        {metrics.map(([name, { avg, last, count }]) => {
          const target = LATENCY_TARGETS[name]
          const ok = target ? (avg ?? 0) <= target : true
          return (
            <div key={name} className="rounded-md border border-white/[0.06] bg-white/[0.03] px-2.5 py-2">
              <div className="truncate font-mono text-[11px] text-white/55" title={name}>{name}</div>
              <div className="mt-1 flex items-baseline justify-between gap-2">
                <div className="flex items-baseline gap-1.5">
                  <span className={`font-mono text-sm font-medium ${ok ? 'text-teal-400' : 'text-red-400'}`}>
                    {avg != null ? `${avg}ms` : '—'}
                  </span>
                  <span className="text-[10px] text-white/30">avg</span>
                </div>
                <div className="flex items-center gap-2 text-[10px] text-white/30">
                  <span>{count} sample{count !== 1 ? 's' : ''}</span>
                  {last != null && avg !== last && (
                    <span className="font-mono text-white/40">last {last}ms</span>
                  )}
                </div>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ── Voice usage counters ───────────────────────────────────────────────────────

function fmtDate(iso) {
  if (!iso) return '—'
  try {
    return new Date(iso).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' })
  } catch { return iso }
}

function VoiceUsageCard() {
  const [metrics, setMetrics] = useState(() => getVoiceMetrics())
  // Refresh on focus (metrics update in other tabs/windows; also refreshes after
  // a transcription or TTS play while the panel is open).
  useEffect(() => {
    function refresh() { setMetrics(getVoiceMetrics()) }
    window.addEventListener('focus', refresh)
    const id = setInterval(refresh, 5000)
    return () => { window.removeEventListener('focus', refresh); clearInterval(id) }
  }, [])

  function handleReset() {
    resetVoiceMetrics()
    setMetrics(getVoiceMetrics())
  }

  const hasAny = metrics.sttSuccess > 0 || metrics.ttsSuccess > 0

  return (
    <div className="rounded-lg border border-white/10 p-4 bg-white/[0.02]">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-xs font-semibold text-white/50 uppercase tracking-wider">Voice usage</h3>
        {hasAny && (
          <button
            onClick={handleReset}
            className="text-[10px] text-white/25 hover:text-white/60 transition-colors px-1.5 py-0.5 rounded hover:bg-white/[0.06]"
            title="Reset counters"
          >
            Clear
          </button>
        )}
      </div>
      {!hasAny ? (
        <p className="text-xs text-white/30">No voice activity yet — use mic transcription or voice replies to populate.</p>
      ) : (
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="text-white/60 font-mono">stt.success</span>
            <div className="flex items-center gap-3">
              <span className="text-white/30 text-[10px]">last: {fmtDate(metrics.sttLastDate)}</span>
              <span className="font-mono font-medium text-teal-400">{metrics.sttSuccess}</span>
            </div>
          </div>
          <div className="flex items-center justify-between text-xs">
            <span className="text-white/60 font-mono">tts.success</span>
            <div className="flex items-center gap-3">
              <span className="text-white/30 text-[10px]">last: {fmtDate(metrics.ttsLastDate)}</span>
              <span className="font-mono font-medium text-teal-400">{metrics.ttsSuccess}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// ── Environment + credentials ───────────────────────────────────────────────────

const ENV_VARS = [
  { key: 'VITE_SHARE_WORKER_URL', label: 'Share worker URL', secret: false },
  { key: 'VITE_SHARE_SECRET', label: 'Share secret', secret: true },
  { key: 'VITE_INSTANCE_ID', label: 'Instance ID', secret: false },
  { key: 'VITE_PROJECT_ROOT', label: 'Project root', secret: false },
  { key: 'VITE_YOUTUBE_API_KEY', label: 'YouTube API key', secret: true },
]

function envDisplay(raw, secret) {
  if (secret) return '••••••'
  return raw.length > 40 ? `${raw.slice(0, 38)}…` : raw
}

function credView(status) {
  if (status === 'set') return { dot: 'bg-emerald-400', text: 'set', good: true }
  if (status === 'checking') return { dot: 'bg-white/20 animate-pulse', text: 'checking…', good: false }
  if (status === 'unknown') return { dot: 'bg-white/20', text: 'unknown', good: false }
  return { dot: 'bg-white/20', text: 'missing', good: false }
}

// Map a §1.5 connection status to a dot + label.
function connView(status) {
  switch (status) {
    case 'connected': return { dot: 'bg-emerald-400', text: 'connected', good: true }
    case 'configured_offline': return { dot: 'bg-amber-400', text: 'offline', good: false }
    case 'needs_reauth': return { dot: 'bg-purple-400', text: 'needs reconnect', good: false }
    case 'not_configured': return { dot: 'bg-white/20', text: 'not set up', good: false }
    case 'error': return { dot: 'bg-rose-400', text: 'error', good: false }
    default: return { dot: 'bg-white/20 animate-pulse', text: 'checking…', good: false }
  }
}

function CredRow({ label, sub, dot, text, good, i = 0 }) {
  return (
    <div className={`flex items-center justify-between gap-3 rounded px-2 py-1 text-xs ${i % 2 === 1 ? 'bg-white/[0.04]' : ''}`}>
      <span className="flex min-w-0 items-center gap-2">
        <span className={`h-1.5 w-1.5 flex-shrink-0 rounded-full ${dot}`} />
        <span className="whitespace-nowrap text-white/60">{label}</span>
        {sub ? <span className="truncate font-mono text-[10px] text-white/25">{sub}</span> : null}
      </span>
      <span className={`max-w-[42%] truncate text-right font-mono text-[11px] ${good ? 'text-white/45' : 'text-white/25'}`}>
        {text}
      </span>
    </div>
  )
}

function GroupHeading({ children, className = '' }) {
  return <p className={`text-[10px] uppercase tracking-wide text-white/30 ${className}`}>{children}</p>
}

function EnvironmentCard() {
  const env = import.meta.env
  const [remote, setRemote] = useState(undefined) // undefined = loading, null = unreachable, object = ok
  const [alpaca, setAlpaca] = useState(undefined) // Alpaca creds live daemon-side only (alpaca-paper.json), never localStorage
  const [envKeys, setEnvKeys] = useState({}) // server-side .env key presence (/api/env-keys)
  const conns = useConnections() // §1.5 Flow.AI connection statuses
  const { integrations } = useMCPIntegrations() // MCP integrations

  useEffect(() => {
    const stopHealth = startHealthLoop() // keep Flow.AI statuses fresh while this page is open
    let cancelled = false
    fetch('/api/connections')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('bad status'))))
      .then((d) => { if (!cancelled) setRemote(d || {}) })
      .catch(() => { if (!cancelled) setRemote(null) })
    flowTradeApi.getCredentials()
      .then((c) => { if (!cancelled) setAlpaca(Boolean(c?.keyHint)) })
      .catch(() => { if (!cancelled) setAlpaca(false) })
    fetch('/api/env-keys')
      .then((r) => (r.ok ? r.json() : {}))
      .then((d) => { if (!cancelled) setEnvKeys(d || {}) })
      .catch(() => {})
    return () => { cancelled = true; stopHealth() }
  }, [])

  const remoteStatus = (present) => (remote === undefined ? 'checking' : remote === null ? 'unknown' : present ? 'set' : 'missing')

  const envRows = ENV_VARS.map((e) => {
    const raw = env[e.key]
    const set = typeof raw === 'string' && raw.length > 0
    return { key: e.key, label: e.label, sub: e.key, dot: set ? 'bg-emerald-400' : 'bg-white/20', text: set ? envDisplay(raw, e.secret) : 'missing', good: set, missing: !set }
  })

  // A credential is "set" if it's in .env (server-side, via /api/env-keys) OR in
  // the durable Connections store (~/.flowagent) / daemon. .env is the primary path.
  const keyRows = [
    { id: 'higgsfield', label: 'Higgsfield AI', status: envKeys.higgsfield ? 'set' : remoteStatus(Boolean(remote?.higgsfield?.keyId && remote?.higgsfield?.keySecret)) },
    { id: 'elevenlabs', label: 'ElevenLabs', status: (envKeys.elevenlabs || ELEVEN_CONFIG.key) ? 'set' : 'missing' },
    { id: 'buffer', label: 'Buffer', status: (envKeys.buffer || BUFFER_CONFIG.key) ? 'set' : 'missing' },
    { id: 'virustotal', label: 'VirusTotal', status: (envKeys.virustotal || VT_CONFIG.apiKey) ? 'set' : 'missing' },
    { id: 'alpaca', label: 'Alpaca (paper)', status: envKeys.alpaca ? 'set' : (alpaca === undefined ? 'checking' : alpaca ? 'set' : 'missing') },
    { id: 'gmail_imap', label: 'Gmail (IMAP)', status: (envKeys.gmail_imap || remote?.gmail_imap?.user) ? 'set' : remoteStatus(Boolean(remote?.gmail_imap?.user)) },
  ].map((k) => ({ ...k, ...credView(k.status), missing: k.status === 'missing' }))

  const flowRows = allConnectionProviders().map((p) => ({ id: p.id, label: p.label, ...connView(conns[p.id]?.status) }))

  const mcpRows = (integrations || []).map((i) =>
    i.status === 'connected'
      ? { id: i.id, label: i.name, dot: 'bg-emerald-400', text: 'connected', good: true }
      : { id: i.id, label: i.name, dot: 'bg-white/20', text: 'not connected', good: false },
  )

  const missing = [...envRows, ...keyRows].filter((r) => r.missing).length
  const connRows = [...flowRows, ...mcpRows]
  const connected = connRows.filter((r) => r.text === 'connected').length

  return (
    <div className="rounded-lg border border-white/10 p-4 bg-white/[0.02]">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-xs font-semibold text-white/50 uppercase tracking-wider">Environment &amp; connections</h3>
        <span className="flex items-center gap-2.5">
          <span className="text-[10px] text-emerald-300/70">{connected}/{connRows.length} connected</span>
          <span className={`text-[10px] ${missing ? 'text-amber-300/70' : 'text-emerald-300/70'}`}>
            {missing ? `${missing} missing` : 'all set'}
          </span>
        </span>
      </div>

      <GroupHeading className="mb-2">Build env vars</GroupHeading>
      <div className="space-y-0.5">
        {envRows.map((r, i) => (
          <CredRow key={r.key} i={i} label={r.label} sub={r.sub} dot={r.dot} text={r.text} good={r.good} />
        ))}
      </div>

      <GroupHeading className="mb-2 mt-4">API keys &amp; credentials</GroupHeading>
      <div className="space-y-0.5">
        {keyRows.map((r, i) => (
          <CredRow key={r.id} i={i} label={r.label} dot={r.dot} text={r.text} good={r.good} />
        ))}
      </div>

      <GroupHeading className="mb-2 mt-4">Flow.AI</GroupHeading>
      <div className="space-y-0.5">
        {flowRows.map((r, i) => (
          <CredRow key={r.id} i={i} label={r.label} dot={r.dot} text={r.text} good={r.good} />
        ))}
      </div>

      {mcpRows.length ? (
        <>
          <GroupHeading className="mb-2 mt-4">Integrations</GroupHeading>
          <div className="space-y-0.5">
            {mcpRows.map((r, i) => (
              <CredRow key={r.id} i={i} label={r.label} dot={r.dot} text={r.text} good={r.good} />
            ))}
          </div>
        </>
      ) : null}

      <p className="mt-3 text-[10px] leading-relaxed text-white/25">
        Env vars load once at dev-server startup (edit .env.local + restart to apply). API keys, Flow.AI, and integrations
        update live and need no restart.
      </p>
    </div>
  )
}

// ── Main page ─────────────────────────────────────────────────────────────────

export default function SystemPanel() {
  const { state, health, lastError, start, stop, restart, pause, resume, getLogs } = useDaemonStatus()

  const [logLines,        setLogLines       ] = useState([])
  const [logsExpanded,    setLogsExpanded   ] = useState(false)
  const [confirmStop,     setConfirmStop    ] = useState(false)
  const [confirmRestart,  setConfirmRestart ] = useState(false)
  const [busy,            setBusy           ] = useState(null)

  // Workspace roots
  const [roots,       setRoots      ] = useState([])
  const [rootsError,  setRootsError ] = useState(null)
  const [addingRoot,  setAddingRoot ] = useState(false)
  const [newRootPath, setNewRootPath] = useState('')
  const [rootBusy,    setRootBusy   ] = useState(false)
  const newRootRef = useRef(null)

  const isUp      = state === 'online' || state === 'degraded' || state === 'paused'
  const isPaused  = state === 'paused' || health?.execution?.paused === true
  const activeRuns = health?.execution?.activeRuns ?? 0

  // Load logs on mount
  useEffect(() => {
    getLogs().then((r) => setLogLines(Array.isArray(r?.logs) ? r.logs : r ?? [])).catch(() => {})
  }, [getLogs])

  // Load workspace roots when daemon is up
  useEffect(() => {
    if (!isUp) return
    daemonApi.listWorkspaceRoots()
      .then(setRoots)
      .catch((e) => setRootsError(e?.message ?? 'Failed to load allowed directories'))
  }, [isUp])

  async function handleAddRoot() {
    const p = newRootPath.trim()
    if (!p) return
    setRootBusy(true)
    try {
      const updated = await daemonApi.addWorkspaceRoot(p)
      setRoots(updated)
      setNewRootPath('')
      setAddingRoot(false)
      setRootsError(null)
    } catch (e) {
      setRootsError(e?.message ?? 'Failed to add directory')
    } finally {
      setRootBusy(false)
    }
  }

  async function handleRemoveRoot(path) {
    setRootBusy(true)
    try {
      const updated = await daemonApi.removeWorkspaceRoot(path)
      setRoots(updated)
      setRootsError(null)
    } catch (e) {
      setRootsError(e?.message ?? 'Failed to remove directory')
    } finally {
      setRootBusy(false)
    }
  }

  async function doAction(fn, key) {
    setBusy(key)
    try { await fn() } finally { setBusy(null) }
  }

  async function handleStop() {
    if (activeRuns > 0 && !confirmStop) { setConfirmStop(true); return }
    setConfirmStop(false)
    await doAction(stop, 'stop')
  }

  async function handleRestart() {
    if (activeRuns > 0 && !confirmRestart) { setConfirmRestart(true); return }
    setConfirmRestart(false)
    await doAction(restart, 'restart')
  }

  return (
    <div className="p-4 sm:p-6 flex flex-col gap-5">
      {/* Header */}
      <div>
        <div className="flex items-center gap-3 flex-wrap">
          <Server size={18} className="text-violet-400/70" />
          <h1 className="text-2xl font-semibold tracking-tight">System</h1>
          <StatusPill state={state} />
          <div className="ml-auto">
            <HowItWorks
              pageKey="system"
              title="How System Panel works"
              oneLiner="Real-time health of every FlowAgent subsystem — daemon, providers, models, and storage."
              steps={[
                { icon: Activity, title: 'Check status',  body: "Each card shows a subsystem's current state: Online, Degraded, or Offline." },
                { icon: Play,     title: 'Start daemon',  body: 'If the daemon is offline, click Start to launch it. The daemon powers Operator, file ops, and scheduled runs.' },
                { icon: Server,   title: 'Drill down',    body: 'Click any subsystem card to see latency history, error counts, and recent log lines.' },
              ]}
              caveats={[
                'Latency spikes can be transient — wait for the 5-second graph to settle before alarming.',
                'Restarting the daemon clears its in-memory state but not SQLite-backed data.',
              ]}
            />
          </div>
        </div>
        <p className="text-[12px] text-white/35 mt-1.5 leading-relaxed">
          FlowAgent daemon — manages scheduled tasks, operator tools, and background processing.
        </p>
      </div>

      <div className="grid gap-5 lg:grid-cols-[340px_340px_minmax(0,1fr)] lg:items-start">
      {/* LEFT column: the daemon itself — is it up, what is it running, and the controls for it. */}
      <div className="flex flex-col gap-5 lg:col-span-1">

      {/* Metrics + Subsystem — glass panel matching PipelineStrip */}
      <div
        className="glass-panel overflow-hidden border-white/[0.09]"
        style={{
          background: 'linear-gradient(160deg, #0d0f1c 0%, #07090f 100%)',
          boxShadow: '0 10px 28px rgba(0,0,0,0.38), 0 3px 8px rgba(0,0,0,0.22), inset 0 1px 0 var(--color-border-subtle)',
        }}
      >
        {/* Panel header */}
        <div className="px-5 py-2.5 border-b border-[color:var(--color-border-subtle)] flex items-center justify-between">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[color:var(--color-text-tertiary)]">System Health</p>
          <div className="flex items-center gap-1.5">
            <span className={`w-1.5 h-1.5 rounded-full ${
              state === 'online'   ? 'bg-emerald-500 animate-pulse' :
              state === 'starting' ? 'bg-amber-400 animate-pulse'   :
              state === 'paused'   ? 'bg-sky-400'                   :
              state === 'degraded' ? 'bg-amber-400'                 :
              state === 'error'    ? 'bg-rose-400 animate-pulse'    :
              'bg-white/20'
            }`} />
            <span className="text-[10px] text-[color:var(--color-text-tertiary)] capitalize">
              {state === 'online' ? 'daemon running' : state}
            </span>
          </div>
        </div>

        {/* Metrics grid */}
        <div className="grid grid-cols-2 gap-2 p-3">

          {/* Uptime — live ticking clock */}
          <div
            className="rounded-xl p-3 flex flex-col gap-2 border border-emerald-500/[0.14]"
            style={{ background: 'linear-gradient(135deg, rgba(16,185,129,0.07) 0%, rgba(255,255,255,0.02) 100%)' }}
          >
            <div className="flex items-center justify-between">
              <p className="text-[10px] text-white/30 uppercase tracking-wide font-medium">Uptime</p>
              {health && (
                <span className="flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  <span className="text-[10px] text-emerald-400/55 uppercase tracking-wider">live</span>
                </span>
              )}
            </div>
            <UptimeClock uptimeSec={health?.uptimeSec} />
          </div>

          {/* Version */}
          <div
            className="rounded-xl p-3 flex flex-col gap-2 border border-violet-500/[0.13]"
            style={{ background: 'linear-gradient(135deg, rgba(139,92,246,0.07) 0%, rgba(255,255,255,0.02) 100%)' }}
          >
            <p className="text-[10px] text-white/30 uppercase tracking-wide font-medium">Version</p>
            <div className="flex items-baseline gap-0.5 leading-none">
              <span className="text-[13px] font-normal text-violet-300/45">v</span>
              <span className="text-[22px] font-semibold text-violet-300/80 tabular-nums">
                {health?.version ?? '—'}
              </span>
            </div>
          </div>

          {/* Active Jobs — amber when busy */}
          {(() => {
            const n = health?.execution?.activeRuns ?? 0
            const active = n > 0
            return (
              <div
                className={`rounded-xl p-3 flex flex-col gap-2 border ${active ? 'border-amber-500/[0.18]' : 'border-white/[0.07]'}`}
                style={{ background: active
                  ? 'linear-gradient(135deg, rgba(245,158,11,0.08) 0%, rgba(255,255,255,0.02) 100%)'
                  : 'rgba(255,255,255,0.02)' }}
              >
                <p className="text-[10px] text-white/30 uppercase tracking-wide font-medium">Active jobs</p>
                <div className="flex items-baseline leading-none">
                  <span className={`text-[22px] font-semibold tabular-nums ${active ? 'text-amber-300/85' : 'text-white/30'}`}>{n}</span>
                </div>
                <MiniBar value={n} max={8} activeColor="bg-amber-400/65" />
              </div>
            )
          })()}

          {/* Queue Depth — sky when non-zero */}
          {(() => {
            const d = health?.scheduler?.queueDepth ?? 0
            const busy = d > 0
            return (
              <div
                className={`rounded-xl p-3 flex flex-col gap-2 border ${busy ? 'border-sky-500/[0.16]' : 'border-white/[0.07]'}`}
                style={{ background: busy
                  ? 'linear-gradient(135deg, rgba(56,189,248,0.07) 0%, rgba(255,255,255,0.02) 100%)'
                  : 'rgba(255,255,255,0.02)' }}
              >
                <p className="text-[10px] text-white/30 uppercase tracking-wide font-medium">Queue depth</p>
                <div className="flex items-baseline leading-none">
                  <span className={`text-[22px] font-semibold tabular-nums ${busy ? 'text-sky-300/85' : 'text-white/30'}`}>{d}</span>
                </div>
                <MiniBar value={d} max={20} activeColor="bg-sky-400/60" />
              </div>
            )
          })()}

        </div>

        {/* Divider */}
        <div className="mx-4 h-px bg-white/[0.05]" />

        {/* Subsystem cards */}
        <div className="grid grid-cols-2 gap-2 p-3">
          <SubsystemCard
            Icon={Activity}
            label="Scheduler"
            status={health?.scheduler?.status ?? (isUp ? 'unknown' : null)}
            detail={health ? `${health.scheduler?.queueDepth ?? 0} jobs queued` : undefined}
          />
          <SubsystemCard
            Icon={PlayCircle}
            label="Execution"
            status={health?.execution?.paused ? 'paused' : (health?.execution?.status ?? (isUp ? 'unknown' : null))}
            detail={health ? `${health.execution?.activeRuns ?? 0} active runs` : undefined}
          />
          <SubsystemCard
            Icon={Database}
            label="Database"
            status={health?.database?.status ?? (isUp ? 'unknown' : null)}
            detail={health?.database?.engine ?? undefined}
          />
          <SubsystemCard
            Icon={Bell}
            label="Notifications"
            status={health?.notifications?.status ?? (isUp ? 'unknown' : null)}
            detail={health?.notifications
              ? [
                  health.notifications.telegram && 'Telegram',
                  health.notifications.email    && 'Email',
                  health.notifications.inApp    && 'In-app',
                ].filter(Boolean).join(' · ') || 'No channels active'
              : undefined}
          />
        </div>

        {/* Launcher logs */}
        <div className="mt-4 rounded-b-lg border border-white/[0.08] overflow-hidden" style={{ background: 'rgba(0,0,0,0.45)' }}>
          <button
            onClick={() => setLogsExpanded((v) => !v)}
            className="w-full px-3 py-2 flex items-center gap-2 hover:bg-white/[0.03] transition-colors"
            style={{ borderBottom: logsExpanded ? '1px solid rgba(255,255,255,0.07)' : 'none' }}
          >
            <Terminal size={11} className="text-white/25" />
            <span className="text-[10px] text-white/25 uppercase tracking-wide">Launcher logs</span>
            <ChevronRight
              size={12}
              className="ml-auto text-white/20 transition-transform duration-150"
              style={{ transform: logsExpanded ? 'rotate(90deg)' : 'rotate(0deg)' }}
            />
          </button>
          {logsExpanded && (
            <div className="p-3 max-h-72 overflow-y-auto font-mono text-[10px] text-green-400/60 leading-5 space-y-px">
              {logLines.length === 0 ? (
                <p className="text-white/20 italic">No logs yet.</p>
              ) : (
                logLines.map((line, i) => <div key={i}>{line}</div>)
              )}
            </div>
          )}
        </div>
      </div>

      {/* Error banner */}
      {(state === 'error' || lastError) && (
        <div className="flex items-start gap-2 px-1 text-[12px] text-rose-300/60">
          <AlertCircle size={13} className="flex-shrink-0 mt-0.5" />
          <span className="leading-relaxed">{lastError ?? 'Daemon encountered an error.'}</span>
        </div>
      )}

      {/* Transitional status */}
      {(state === 'starting' || state === 'stopping') && (
        <div className="flex items-center gap-2 text-[12px] text-amber-300/70">
          <LoadingSpinner size="sm" />
          {state === 'starting' ? 'Starting daemon — polling health…' : 'Stopping daemon…'}
        </div>
      )}

      {/* Controls */}
      <div data-fm-landmark="daemon-controls" className="rounded-lg border border-white/10 p-4 bg-white/[0.02]">
        <h3 className="text-xs font-semibold text-white/50 uppercase tracking-wider mb-3">Daemon controls</h3>
        <div className="flex flex-col gap-2">
        {/* Start */}
        {!isUp && state !== 'starting' && state !== 'stopping' && (
          <button
            onClick={() => doAction(start, 'start')}
            disabled={busy === 'start'}
            className="flex w-full items-center justify-center gap-2 px-4 py-2 rounded-lg text-[13px] font-medium transition-all disabled:opacity-50"
            style={{ background: 'rgba(139,92,246,0.18)', border: '1px solid rgba(139,92,246,0.35)', color: 'rgba(196,181,253,0.9)' }}
          >
            {busy === 'start' ? <LoadingSpinner size="sm" /> : <Play size={13} />}
            Start daemon
          </button>
        )}

        {/* Stop */}
        {(isUp || state === 'starting') && state !== 'stopping' && (
          confirmStop ? (
            <ConfirmInline
              message={`${activeRuns} active run${activeRuns !== 1 ? 's' : ''}. Stop anyway?`}
              onConfirm={() => { setConfirmStop(false); doAction(stop, 'stop') }}
              onCancel={() => setConfirmStop(false)}
            />
          ) : (
            <button
              onClick={handleStop}
              disabled={busy === 'stop'}
              className="flex w-full items-center justify-center gap-2 px-4 py-2 rounded-lg text-[13px] font-medium transition-all disabled:opacity-50 border border-rose-500/30 text-rose-400/70 hover:text-rose-300 hover:bg-rose-500/10"
            >
              {busy === 'stop' ? <LoadingSpinner size="sm" /> : <Square size={13} />}
              Stop daemon
            </button>
          )
        )}

        {/* Restart */}
        {isUp && state !== 'stopping' && (
          confirmRestart ? (
            <ConfirmInline
              message={`${activeRuns} active run${activeRuns !== 1 ? 's' : ''}. Restart anyway?`}
              onConfirm={() => { setConfirmRestart(false); doAction(restart, 'restart') }}
              onCancel={() => setConfirmRestart(false)}
            />
          ) : (
            <button
              onClick={handleRestart}
              disabled={busy === 'restart'}
              className="flex w-full items-center justify-center gap-2 px-4 py-2 rounded-lg text-[13px] font-medium transition-all disabled:opacity-50 border border-white/[0.10] text-white/55 hover:text-white/80 hover:bg-white/[0.06]"
            >
              {busy === 'restart' ? <LoadingSpinner size="sm" /> : <RotateCcw size={13} />}
              Restart daemon
            </button>
          )
        )}

        {/* Pause / Resume */}
        {isUp && (
          <button
            onClick={() => isPaused ? doAction(resume, 'resume') : doAction(pause, 'pause')}
            disabled={busy === 'pause' || busy === 'resume'}
            className="flex w-full items-center justify-center gap-2 px-4 py-2 rounded-lg text-[13px] font-medium transition-all disabled:opacity-50 border border-white/[0.10] text-white/55 hover:text-white/80 hover:bg-white/[0.06]"
          >
            {(busy === 'pause' || busy === 'resume')
              ? <LoadingSpinner size="sm" />
              : isPaused ? <PlayCircle size={13} /> : <PauseCircle size={13} />}
            {isPaused ? 'Resume' : 'Pause'} scheduler
          </button>
        )}
        </div>
      </div>

      {/* Voice usage counters */}
      <VoiceUsageCard />

      {/* Latency */}
      <LatencyCard />
      </div>

      {/* MIDDLE column: what FlowAgent reaches out to, and how it is behaving.
          Search engines lead it because they are the subsystem most likely to
          be the answer when a reading list or a topic cover comes back empty —
          and until this panel existed, the only way to see that was to read a
          console warning. */}
      <div className="flex flex-col gap-5 lg:col-span-1">

      <SearchHealthPanel />

      </div>

      {/* RIGHT column: environment + allowed directories */}
      <div className="flex flex-col gap-5 lg:col-span-1">

      {/* Environment + connections */}
      <EnvironmentCard />

      {/* Allowed Directories (workspace roots) */}
      {isUp && (
        <div className="flex flex-col gap-3 rounded-lg border border-white/10 p-4 bg-white/[0.02]">
          <div className="flex items-center gap-2">
            <ShieldCheck size={14} className="text-white/30 flex-shrink-0" />
            <span className="text-[13px] font-medium text-white/60">Allowed Directories</span>
            <span className="text-[11px] text-white/25 ml-1">Desktop Commander can only access these paths</span>
            <button
              onClick={() => { setAddingRoot(true); setTimeout(() => newRootRef.current?.focus(), 50) }}
              className="ml-auto flex items-center gap-1 text-[11px] px-2 py-1 rounded-lg transition-colors text-white/35 hover:text-white/60 hover:bg-white/[0.05] border border-white/[0.07]"
            >
              <Plus size={11} /> Add path
            </button>
          </div>

          {rootsError && (
            <p className="text-[11px] text-rose-300/70 flex items-center gap-1.5">
              <AlertCircle size={11} /> {rootsError}
            </p>
          )}

          <div className="flex flex-col gap-1.5">
            {roots.length === 0 && !addingRoot && (
              <p className="text-[11px] text-white/20 italic px-1">
                No directories configured — Desktop Commander has no file access until at least one is added.
              </p>
            )}
            {roots.map((root) => (
              <div
                key={root}
                className="flex items-center gap-2 px-3 py-2 rounded-lg border border-white/[0.06] group"
                style={{ background: 'rgba(255,255,255,0.025)' }}
              >
                <FolderOpen size={12} className="text-white/25 flex-shrink-0" />
                <span className="flex-1 min-w-0 text-[12px] font-mono text-white/55 truncate">{root}</span>
                <button
                  onClick={() => handleRemoveRoot(root)}
                  disabled={rootBusy}
                  className="opacity-0 group-hover:opacity-100 transition-opacity text-white/25 hover:text-rose-400 disabled:opacity-30"
                  title="Remove"
                >
                  <X size={12} />
                </button>
              </div>
            ))}

            {addingRoot && (
              <div className="flex items-center gap-2">
                <FolderOpen size={12} className="text-white/25 flex-shrink-0" />
                <input
                  ref={newRootRef}
                  type="text"
                  value={newRootPath}
                  onChange={(e) => setNewRootPath(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleAddRoot()
                    if (e.key === 'Escape') { setAddingRoot(false); setNewRootPath('') }
                  }}
                  placeholder="C:\Users\you\projects\my-project"
                  className="flex-1 min-w-0 text-[12px] font-mono bg-transparent border-b border-white/20 focus:border-white/40 outline-none text-white/70 placeholder-white/20 py-1"
                />
                <button
                  onClick={handleAddRoot}
                  disabled={rootBusy || !newRootPath.trim()}
                  className="text-[11px] px-2.5 py-1 rounded-lg disabled:opacity-40 transition-colors"
                  style={{ background: 'rgba(139,92,246,0.18)', border: '1px solid rgba(139,92,246,0.35)', color: 'rgba(196,181,253,0.9)' }}
                >
                  {rootBusy ? <LoadingSpinner size="sm" /> : 'Add'}
                </button>
                <button aria-label="Cancel adding a path"
                  onClick={() => { setAddingRoot(false); setNewRootPath('') }}
                  className="text-white/25 hover:text-white/50 transition-colors"
                >
                  <X size={12} />
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      </div>
      </div>
    </div>
  )
}
