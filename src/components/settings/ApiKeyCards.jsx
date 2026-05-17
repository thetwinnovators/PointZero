// src/components/settings/ApiKeyCards.jsx
// Individual cards for API key / credential connections shown on /connections.
import { useEffect, useState } from 'react'
import { Check, AlertCircle, Cpu, ShieldCheck, TrendingUp, Video, AudioWaveform } from 'lucide-react'
import { HF_CONFIG, setHfToken } from '../../lib/hfConfig.js'
import { FAL_CONFIG, setFalKey } from '../../lib/falConfig.js'
import { VT_CONFIG, setVtApiKey } from '../../lib/virustotal.js'
import { ELEVEN_CONFIG, setElevenKey } from '../../lib/voice/elevenLabsConfig.js'
import { flowTradeApi } from '../../flow-trade/api.js'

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

// ── HuggingFace ───────────────────────────────────────────────────────────────

export function HuggingFaceCard() {
  const [value, setValue] = useState(() => HF_CONFIG.token)
  const [saved, setSaved] = useState(false)

  function save() {
    const trimmed = value.trim()
    if (!trimmed) return
    setHfToken(trimmed)
    setSaved(true)
    setTimeout(() => setSaved(false), 2500)
  }

  return (
    <Card
      icon={<Cpu size={16} className="text-white/50" />}
      name="HuggingFace"
      description="Image generation — FLUX.1-schnell, FLUX.1-dev, Stable Diffusion XL"
      connected={Boolean(HF_CONFIG.token)}
    >
      <input
        type="password"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') { save(); e.target.blur() } }}
        placeholder="hf_… READ token"
        className="w-full bg-white/[0.04] border border-white/[0.10] rounded-lg px-3 py-2 text-[12px] text-white/80 placeholder:text-white/25 outline-none focus:border-white/25 transition-colors"
      />
      <SaveRow onSave={save} disabled={!value.trim()} saved={saved} />
      <p className="text-[11px] text-white/25">
        Paste a HuggingFace READ token. Free tier — no billing required.
      </p>
    </Card>
  )
}

// ── Fal.ai ────────────────────────────────────────────────────────────────────

export function FalAiCard() {
  const [value, setValue] = useState(() => FAL_CONFIG.key)
  const [saved, setSaved] = useState(false)

  function save() {
    const trimmed = value.trim()
    if (!trimmed) return
    setFalKey(trimmed)
    setSaved(true)
    setTimeout(() => setSaved(false), 2500)
  }

  return (
    <Card
      icon={<Video size={16} className="text-white/50" />}
      name="Fal.ai"
      description="Video generation — Wan 2.1 image-to-video and text-to-video"
      connected={Boolean(FAL_CONFIG.key)}
    >
      <input
        type="password"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') { save(); e.target.blur() } }}
        placeholder="fal_… API key"
        className="w-full bg-white/[0.04] border border-white/[0.10] rounded-lg px-3 py-2 text-[12px] text-white/80 placeholder:text-white/25 outline-none focus:border-white/25 transition-colors"
      />
      <SaveRow onSave={save} disabled={!value.trim()} saved={saved} />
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

  function save() {
    const trimmed = value.trim()
    if (!trimmed) return
    setVtApiKey(trimmed)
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
  const [value, setValue] = useState(() => ELEVEN_CONFIG.key)
  const [saved, setSaved] = useState(false)

  function save() {
    const trimmed = value.trim()
    if (!trimmed) return
    setElevenKey(trimmed)
    setSaved(true)
    setTimeout(() => setSaved(false), 2500)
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
      <SaveRow onSave={save} disabled={!value.trim()} saved={saved} />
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
      const result = await flowTradeApi.saveCredentials(k, s)
      localStorage.setItem(ALPACA_LS_KEY, JSON.stringify({ key: k, secret: s }))
      setHint(k.slice(0, 4) + '…')
      setSaveStatus({ ok: true, message: result?.connected ? 'Connected!' : 'Saved.' })
      setTimeout(() => setSaveStatus(null), 3000)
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
