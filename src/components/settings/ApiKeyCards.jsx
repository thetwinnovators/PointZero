// src/components/settings/ApiKeyCards.jsx
// Individual cards for API key / credential connections shown on /connections.
import { useEffect, useState } from 'react'
import { Check, AlertCircle, ShieldCheck, TrendingUp, Video, AudioWaveform, Share2 } from 'lucide-react'
import { getProviderStatus } from '../../lib/mediaGeneration.js'
import { VT_CONFIG, setVtApiKey, onVtKeyChange } from '../../lib/virustotal.js'
import { ELEVEN_CONFIG, setElevenKey, onElevenKeyChange } from '../../lib/voice/elevenLabsConfig.js'
import { BUFFER_CONFIG, setBufferKey, onBufferKeyChange } from '../../lib/bufferConfig.js'
import { flowTradeApi } from '../../flow-trade/api.js'
import { saveConnectionToServer } from '../../lib/connectionsSync.js'
import { validateBeforeSave } from '../../lib/credentials/validateOnSave.js'

const ALPACA_LS_KEY = 'fm_alpaca_paper_creds'

// ── Shared card shell ─────────────────────────────────────────────────────────

function Card({ icon, name, description, connected, children }) {
  return (
    <div className="glass-panel p-4 rounded-xl flex flex-col gap-3">
      {/* Header row */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 flex-shrink-0 rounded-lg bg-white/[0.06] flex items-center justify-center">
            {icon}
          </div>
          <div>
            <div className="text-sm font-medium text-white/90">{name}</div>
            {description && (
              <div className="text-[11px] text-white/40 mt-0.5">{description}</div>
            )}
          </div>
        </div>
        <span
          className={`inline-flex items-center gap-1 text-[10px] font-semibold tracking-wide px-2 py-0.5 rounded-full border uppercase flex-shrink-0 ${
            connected
              ? 'text-emerald-300 bg-emerald-500/10 border-emerald-400/30'
              : 'text-white/35 bg-white/[0.04] border-white/10'
          }`}
        >
          {connected ? <Check size={8} strokeWidth={3} /> : null}
          {connected ? 'Connected' : 'Not connected'}
        </span>
      </div>

      {/* Inputs / actions */}
      {children}
    </div>
  )
}

// ── Shared save-button row ────────────────────────────────────────────────────

function SaveRow({ onSave, disabled, saved }) {
  return (
    <div className="flex items-center gap-3">
      <button
        onClick={onSave}
        disabled={disabled}
        className="px-3 py-1.5 rounded-lg text-[12px] font-medium bg-emerald-500/15 border border-emerald-500/30 text-emerald-300/90 hover:bg-emerald-500/25 disabled:opacity-40 transition-colors"
      >
        Save & connect
      </button>
      {saved && (
        <span className="inline-flex items-center gap-1 text-[11px] text-emerald-400">
          <Check size={11} />
          Saved!
        </span>
      )}
    </div>
  )
}

// ── Higgsfield AI ─────────────────────────────────────────────────────────────

function HiggsfieldIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="hfg" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#7C3AED"/>
          <stop offset="100%" stopColor="#EC4899"/>
        </linearGradient>
      </defs>
      <rect width="24" height="24" rx="6" fill="url(#hfg)"/>
      <path d="M7 17V7l10 5-10 5z" fill="#fff"/>
      <circle cx="18" cy="7" r="2.5" fill="#fff" opacity=".85"/>
    </svg>
  )
}

export function HiggsFieldCard() {
  const [keyId,      setKeyId     ] = useState('')
  const [keySecret,  setKeySecret ] = useState('')
  const [connected,  setConnected ] = useState(false)
  const [saveStatus, setSaveStatus] = useState(null)

  useEffect(() => {
    Promise.all([
      fetch('/api/connections').then(r => r.ok ? r.json() : {}).catch(() => ({})),
      getProviderStatus().catch(() => ({ higgsfield: false })),
    ]).then(([data, status]) => {
      if (data?.higgsfield?.keyId) setKeyId(data.higgsfield.keyId)
      if (data?.higgsfield?.keySecret) setKeySecret(data.higgsfield.keySecret)
      setConnected(status.higgsfield)
    })
  }, [])

  async function save() {
    const id  = keyId.trim()
    const sec = keySecret.trim()
    if (!id || !sec) return
    setSaveStatus({ pending: true, message: 'Verifying…' })
    const result = await validateBeforeSave('higgsfield', { keyId: id, keySecret: sec })
    if (!result.valid) {
      setSaveStatus({ ok: false, message: result.reason ?? 'Validation failed' })
      setTimeout(() => setSaveStatus(null), 4000)
      return
    }
    await saveConnectionToServer('higgsfield', { keyId: id, keySecret: sec })
    setTimeout(async () => {
      const status = await getProviderStatus().catch(() => ({ higgsfield: false }))
      setConnected(status.higgsfield)
    }, 300)
    setSaveStatus({ ok: true, message: result.detail ?? 'Saved!' })
    setTimeout(() => setSaveStatus(null), 2500)
  }

  const isConnected = connected

  return (
    <Card
      icon={<HiggsfieldIcon />}
      name="Higgsfield AI"
      description="Image & video generation — text-to-video, image-to-video"
      connected={isConnected}
    >
      <div className="flex flex-col gap-2">
        <input
          type="text"
          value={keyId}
          onChange={(e) => setKeyId(e.target.value)}
          placeholder="API Key ID (cf6e…)"
          className="w-full bg-white/[0.04] border border-white/[0.10] rounded-lg px-3 py-2 text-[12px] font-mono text-white/80 placeholder:text-white/25 outline-none focus:border-white/25 transition-colors"
        />
        <input
          type="password"
          value={keySecret}
          onChange={(e) => setKeySecret(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') save() }}
          placeholder="API Key Secret…"
          className="w-full bg-white/[0.04] border border-white/[0.10] rounded-lg px-3 py-2 text-[12px] text-white/80 placeholder:text-white/25 outline-none focus:border-white/25 transition-colors"
        />
        <div className="flex items-center gap-3">
          <button
            onClick={save}
            disabled={!keyId.trim() || !keySecret.trim() || saveStatus?.pending}
            className="px-3 py-1.5 rounded-lg text-[12px] font-medium bg-emerald-500/15 border border-emerald-500/30 text-emerald-300/90 hover:bg-emerald-500/25 disabled:opacity-40 transition-colors"
          >
            {saveStatus?.pending ? 'Verifying…' : 'Save & connect'}
          </button>
          {saveStatus && !saveStatus.pending && (
            <span className={`inline-flex items-center gap-1 text-[11px] ${saveStatus.ok ? 'text-emerald-400' : 'text-red-400'}`}>
              {saveStatus.ok ? <Check size={11} /> : <AlertCircle size={11} />}
              {saveStatus.message}
            </span>
          )}
        </div>
      </div>
      <p className="text-[11px] text-white/25">
        Create keys at{' '}
        <a
          href="https://higgsfield.ai"
          target="_blank"
          rel="noopener noreferrer"
          className="text-violet-400/60 hover:text-violet-400/90 transition-colors"
        >
          higgsfield.ai
        </a>
        . Paste both the Key ID and Key Secret.
      </p>
    </Card>
  )
}

// ── Fal.ai ────────────────────────────────────────────────────────────────────

export function FalAiCard() {
  const [value,      setValue     ] = useState('')
  const [connected,  setConnected ] = useState(false)
  const [saveStatus, setSaveStatus] = useState(null)

  useEffect(() => {
    // Load existing key (to pre-populate) and check connected status in parallel
    Promise.all([
      fetch('/api/connections').then(r => r.ok ? r.json() : {}).catch(() => ({})),
      getProviderStatus().catch(() => ({ falai: false })),
    ]).then(([data, status]) => {
      const existingKey = data?.falai?.key ?? data?.fal?.key ?? ''
      if (existingKey) setValue(existingKey)
      setConnected(status.falai)
    })
  }, [])

  async function save() {
    const trimmed = value.trim()
    if (!trimmed) return
    setSaveStatus({ pending: true, message: 'Verifying…' })
    const result = await validateBeforeSave('falai', { key: trimmed })
    if (!result.valid) {
      setSaveStatus({ ok: false, message: result.reason ?? 'Validation failed' })
      setTimeout(() => setSaveStatus(null), 4000)
      return
    }
    await saveConnectionToServer('falai', { key: trimmed })
    // Re-check after a short delay (daemon reads connections.json fresh on each call)
    setTimeout(async () => {
      const status = await getProviderStatus().catch(() => ({ falai: false }))
      setConnected(status.falai)
    }, 300)
    setSaveStatus({ ok: true, message: result.detail ?? 'Saved!' })
    setTimeout(() => setSaveStatus(null), 2500)
  }

  return (
    <Card
      icon={<Video size={16} className="text-white/50" />}
      name="Fal.ai"
      description="Video generation — Wan 2.1 image-to-video and text-to-video"
      connected={connected}
    >
      <input
        type="password"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') { save(); e.target.blur() } }}
        placeholder="fal_… API key"
        className="w-full bg-white/[0.04] border border-white/[0.10] rounded-lg px-3 py-2 text-[12px] text-white/80 placeholder:text-white/25 outline-none focus:border-white/25 transition-colors"
      />
      <div className="flex items-center gap-3">
        <button
          onClick={save}
          disabled={!value.trim() || saveStatus?.pending}
          className="px-3 py-1.5 rounded-lg text-[12px] font-medium bg-emerald-500/15 border border-emerald-500/30 text-emerald-300/90 hover:bg-emerald-500/25 disabled:opacity-40 transition-colors"
        >
          {saveStatus?.pending ? 'Verifying…' : 'Save & connect'}
        </button>
        {saveStatus && !saveStatus.pending && (
          <span className={`inline-flex items-center gap-1 text-[11px] ${saveStatus.ok ? 'text-emerald-400' : 'text-red-400'}`}>
            {saveStatus.ok ? <Check size={11} /> : <AlertCircle size={11} />}
            {saveStatus.message}
          </span>
        )}
      </div>
      <p className="text-[11px] text-white/25">
        Get a key at{' '}
        <a
          href="https://fal.ai/dashboard/keys"
          target="_blank"
          rel="noopener noreferrer"
          className="text-violet-400/60 hover:text-violet-400/90 transition-colors"
        >
          fal.ai/dashboard/keys
        </a>
        . Starts with free credits.
      </p>
    </Card>
  )
}

// ── VirusTotal ────────────────────────────────────────────────────────────────

export function VirusTotalCard() {
  const [value, setValue] = useState(() => VT_CONFIG.apiKey)
  const [saved, setSaved] = useState(false)

  useEffect(() => onVtKeyChange((key) => setValue(key)), [])

  function save() {
    const trimmed = value.trim()
    if (!trimmed) return
    setVtApiKey(trimmed)
    saveConnectionToServer('virustotal', { key: trimmed })
    setSaved(true)
    setTimeout(() => setSaved(false), 2500)
  }

  return (
    <Card
      icon={<ShieldCheck size={16} className="text-white/50" />}
      name="VirusTotal"
      description="URL and file threat intelligence scanning"
      connected={Boolean(VT_CONFIG.apiKey)}
    >
      <input
        type="password"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') { save(); e.target.blur() } }}
        placeholder="VirusTotal API key…"
        className="w-full bg-white/[0.04] border border-white/[0.10] rounded-lg px-3 py-2 text-[12px] text-white/80 placeholder:text-white/25 outline-none focus:border-white/25 transition-colors"
      />
      <SaveRow onSave={save} disabled={!value.trim()} saved={saved} />
      <p className="text-[11px] text-white/25">
        Free public API key available at{' '}
        <a
          href="https://www.virustotal.com/gui/my-apikey"
          target="_blank"
          rel="noopener noreferrer"
          className="text-violet-400/60 hover:text-violet-400/90 transition-colors"
        >
          virustotal.com
        </a>
        .
      </p>
    </Card>
  )
}

// ── ElevenLabs ────────────────────────────────────────────────────────────────

export function ElevenLabsCard() {
  const [value,      setValue     ] = useState(() => ELEVEN_CONFIG.key)
  const [saveStatus, setSaveStatus] = useState(null)

  useEffect(() => onElevenKeyChange((key) => setValue(key)), [])

  async function save() {
    const trimmed = value.trim()
    if (!trimmed) return
    setSaveStatus({ pending: true, message: 'Verifying…' })
    const result = await validateBeforeSave('elevenlabs', { key: trimmed })
    if (!result.valid) {
      setSaveStatus({ ok: false, message: result.reason ?? 'Validation failed' })
      setTimeout(() => setSaveStatus(null), 4000)
      return
    }
    setElevenKey(trimmed)
    await saveConnectionToServer('elevenlabs', { key: trimmed })
    setSaveStatus({ ok: true, message: result.detail ? `Connected — ${result.detail}` : 'Saved!' })
    setTimeout(() => setSaveStatus(null), 2500)
  }

  return (
    <Card
      icon={<AudioWaveform size={16} className="text-white/50" />}
      name="ElevenLabs"
      description="Voice responses — text-to-speech for Flow AI replies"
      connected={Boolean(ELEVEN_CONFIG.key)}
    >
      <input
        type="password"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') { save(); e.target.blur() } }}
        placeholder="sk_… API key"
        className="w-full bg-white/[0.04] border border-white/[0.10] rounded-lg px-3 py-2 text-[12px] text-white/80 placeholder:text-white/25 outline-none focus:border-white/25 transition-colors"
      />
      <div className="flex items-center gap-3">
        <button
          onClick={save}
          disabled={!value.trim() || saveStatus?.pending}
          className="px-3 py-1.5 rounded-lg text-[12px] font-medium bg-emerald-500/15 border border-emerald-500/30 text-emerald-300/90 hover:bg-emerald-500/25 disabled:opacity-40 transition-colors"
        >
          {saveStatus?.pending ? 'Verifying…' : 'Save & connect'}
        </button>
        {saveStatus && !saveStatus.pending && (
          <span className={`inline-flex items-center gap-1 text-[11px] ${saveStatus.ok ? 'text-emerald-400' : 'text-red-400'}`}>
            {saveStatus.ok ? <Check size={11} /> : <AlertCircle size={11} />}
            {saveStatus.message}
          </span>
        )}
      </div>
      <p className="text-[11px] text-white/25">
        Get a key at{' '}
        <a
          href="https://elevenlabs.io/app/settings/api-keys"
          target="_blank"
          rel="noopener noreferrer"
          className="text-violet-400/60 hover:text-violet-400/90 transition-colors"
        >
          elevenlabs.io
        </a>
        . Enables voice responses in chat — no server restart needed.
      </p>
    </Card>
  )
}

// ── Buffer ────────────────────────────────────────────────────────────────────

export function BufferCard() {
  const [value, setValue] = useState(() => BUFFER_CONFIG.key)
  const [saved, setSaved] = useState(false)

  useEffect(() => onBufferKeyChange((key) => setValue(key)), [])

  function save() {
    const trimmed = value.trim()
    if (!trimmed) return
    setBufferKey(trimmed)
    saveConnectionToServer('buffer', { key: trimmed })
    setSaved(true)
    setTimeout(() => setSaved(false), 2500)
  }

  return (
    <Card
      icon={<Share2 size={16} className="text-white/50" />}
      name="Buffer"
      description="Schedule and publish social posts from any workflow or Flow.AI chat"
      connected={Boolean(BUFFER_CONFIG.key)}
    >
      <input
        type="password"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') { save(); e.target.blur() } }}
        placeholder="Buffer access token…"
        className="w-full bg-white/[0.04] border border-white/[0.10] rounded-lg px-3 py-2 text-[12px] text-white/80 placeholder:text-white/25 outline-none focus:border-white/25 transition-colors"
      />
      <SaveRow onSave={save} disabled={!value.trim()} saved={saved} />
      <p className="text-[11px] text-white/25">
        Get your access token at{' '}
        <a
          href="https://publish.buffer.com/settings/api"
          target="_blank"
          rel="noopener noreferrer"
          className="text-violet-400/60 hover:text-violet-400/90 transition-colors"
        >
          publish.buffer.com/settings/api
        </a>
        . See{' '}
        <a
          href="https://developers.buffer.com/guides/getting-started.html"
          target="_blank"
          rel="noopener noreferrer"
          className="text-violet-400/60 hover:text-violet-400/90 transition-colors"
        >
          developer docs
        </a>
        {' '}for scopes.
      </p>
    </Card>
  )
}

// ── Alpaca Paper Trading ──────────────────────────────────────────────────────

export function AlpacaCard() {
  const [key,        setKey       ] = useState('')
  const [secret,     setSecret    ] = useState('')
  const [hint,       setHint      ] = useState(null)
  const [saving,     setSaving    ] = useState(false)
  const [saveStatus, setSaveStatus] = useState(null) // { ok, message }

  // Pre-fill from localStorage + load saved hint from daemon on mount
  useEffect(() => {
    try {
      const stored = localStorage.getItem(ALPACA_LS_KEY)
      const parsed = stored ? JSON.parse(stored) : null
      setKey(parsed?.key ?? '')
      setSecret(parsed?.secret ?? '')
    } catch { /* ignore */ }

    let cancelled = false
    flowTradeApi.getCredentials()
      .then((c) => { if (!cancelled) setHint(c?.keyHint ?? null) })
      .catch(() => {})
    return () => { cancelled = true }
  }, [])

  async function handleSave() {
    const k = key.trim()
    const s = secret.trim()
    if (!k || !s) return
    setSaving(true)
    setSaveStatus(null)
    try {
      // Try daemon first (live reconnect); fall back to direct file write when daemon is offline.
      let connected = false
      try {
        const result = await flowTradeApi.saveCredentials(k, s)
        connected = result?.connected ?? false
      } catch {
        const r = await fetch('/api/save-alpaca-creds', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ key: k, secret: s }),
        })
        if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? 'Save failed')
      }
      localStorage.setItem(ALPACA_LS_KEY, JSON.stringify({ key: k, secret: s }))
      setHint(k.slice(0, 4) + '…')
      setSaveStatus({ ok: true, message: connected ? 'Connected!' : 'Saved — start daemon to activate.' })
      setTimeout(() => setSaveStatus(null), 4000)
    } catch (err) {
      setSaveStatus({ ok: false, message: err?.message ?? 'Save failed' })
      setTimeout(() => setSaveStatus(null), 4000)
    } finally {
      setSaving(false)
    }
  }

  const isConnected = Boolean(hint)

  return (
    <Card
      icon={<TrendingUp size={16} className="text-white/50" />}
      name="Alpaca Paper Trading"
      description="Simulated stock trading — Flow Trade workspace"
      connected={isConnected}
    >
      <div className="flex flex-col gap-2">
        <input
          type="text"
          value={key}
          onChange={(e) => setKey(e.target.value)}
          placeholder="API Key (PK…)"
          className="w-full bg-white/[0.04] border border-white/[0.10] rounded-lg px-3 py-2 text-[12px] font-mono text-white/80 placeholder:text-white/25 outline-none focus:border-white/25 transition-colors"
        />
        <input
          type="password"
          value={secret}
          onChange={(e) => setSecret(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') handleSave() }}
          placeholder="Secret key…"
          className="w-full bg-white/[0.04] border border-white/[0.10] rounded-lg px-3 py-2 text-[12px] text-white/80 placeholder:text-white/25 outline-none focus:border-white/25 transition-colors"
        />
        <div className="flex items-center gap-3">
          <button
            onClick={handleSave}
            disabled={saving || !key.trim() || !secret.trim()}
            className="px-3 py-1.5 rounded-lg text-[12px] font-medium bg-emerald-500/15 border border-emerald-500/30 text-emerald-300/90 hover:bg-emerald-500/25 disabled:opacity-40 transition-colors"
          >
            {saving ? 'Saving…' : 'Save & connect'}
          </button>
          {saveStatus && (
            <span className={`inline-flex items-center gap-1 text-[11px] ${saveStatus.ok ? 'text-emerald-400' : 'text-red-400'}`}>
              {saveStatus.ok
                ? <Check size={11} />
                : <AlertCircle size={11} />}
              {saveStatus.message}
            </span>
          )}
          {!saveStatus && hint && (
            <span className="text-[11px] font-mono text-white/30">{hint}</span>
          )}
        </div>
      </div>
      <p className="text-[11px] text-white/25">
        Paper trading keys from{' '}
        <a
          href="https://alpaca.markets"
          target="_blank"
          rel="noopener noreferrer"
          className="text-violet-400/60 hover:text-violet-400/90 transition-colors"
        >
          alpaca.markets
        </a>
        . No real money — simulated trades only.
      </p>
    </Card>
  )
}
