import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import { Download, Upload, Database, Globe, Sparkles, Check, AlertCircle, Sun, Moon, RefreshCw, Volume2, Plug, Key, Eye, EyeOff } from 'lucide-react'
import { downloadSnapshot, readSnapshotFile, validateSnapshot, summarizeSnapshot, importSnapshotReplace } from '../../lib/snapshot.js'
import { SEARCH_CONFIG, setSearxngEnabled, getJinaKey, setJinaKey } from '../../lib/search/searchConfig.js'
import { benched, clearBenches } from '../../lib/search/politeness.js'
import { OLLAMA_CONFIG, setOllamaEnabled, setOllamaModel } from '../../lib/llm/ollamaConfig.js'
import { VOICE_CONFIG, VOICE_PRESETS, setVoiceEnabled, setVoiceId, setSttMode, setSilenceMs } from '../../lib/voice/voiceConfig.js'
import { stopVoice } from '../../lib/voice/player.js'
import { ELEVEN_CONFIG } from '../../lib/voice/elevenLabsConfig.js'
import { getTheme, setTheme } from '../../lib/theme.js'
import { syncState, subscribeSyncStatus, pullSyncedState } from '../../store/useStore.js'
import { startOllama, enableOllamaAutoRestart } from '../../lib/daemon/systemApi.js'
import { useConfirm } from '../ui/ConfirmProvider.jsx'
import LocalOperatorPanel from '../settings/LocalOperatorPanel.jsx'

const LIQUID_GLASS = {
  background: 'linear-gradient(160deg, rgba(15,17,28,0.96) 0%, rgba(8,10,18,0.98) 100%)',
  backdropFilter: 'blur(40px) saturate(180%)',
  WebkitBackdropFilter: 'blur(40px) saturate(180%)',
  border: '1px solid rgba(255,255,255,0.12)',
  boxShadow:
    '0 24px 48px rgba(0,0,0,0.55),' +
    '0 8px 16px rgba(0,0,0,0.40),' +
    'inset 0 1px 0 var(--color-border-subtle)',
}

export default function SettingsMenu({ anchorRef, open, onClose }) {
  const fileInputRef = useRef(null)
  const menuRef = useRef(null)
  const confirm = useConfirm()
  const [status, setStatus] = useState(null) // { kind: 'ok' | 'error', message: string }
  const [searxngEnabled, setSearxngEnabledState] = useState(SEARCH_CONFIG.searxngEnabled)
  // The key itself, the reveal toggle, and whether it has been saved since it
  // was last edited — so the field can say "saved" rather than leaving somebody
  // wondering whether typing was enough.
  const [jinaKey, setJinaKeyState] = useState(() => getJinaKey())
  const [jinaVisible, setJinaVisible] = useState(false)
  const [jinaSaved, setJinaSaved] = useState(false)
  const [blocked, setBlocked] = useState(() => benched())
  const [ollamaEnabled, setOllamaEnabledState] = useState(OLLAMA_CONFIG.enabled)
  const [voiceEnabled,   setVoiceEnabledState]  = useState(VOICE_CONFIG.enabled)
  const [voicePresetId,  setVoicePresetIdState] = useState(VOICE_CONFIG.voiceId)
  const [sttMode,        setSttModeState]        = useState(VOICE_CONFIG.sttMode)
  const [silenceMs,      setSilenceMsState]      = useState(VOICE_CONFIG.silenceMs)
  const [theme, setThemeState] = useState(getTheme())
  const [sync, setSync] = useState({ ...syncState })
  const [model, setModelState] = useState(OLLAMA_CONFIG.model)
  const [availableModels, setAvailableModels] = useState([])
  // null = checking, true = reachable, false = unreachable
  const [ollamaReachable, setOllamaReachable] = useState(null)
  const [ollamaStarting, setOllamaStarting] = useState(false)
  const [ollamaAutoRestartDone, setOllamaAutoRestartDone] = useState(false)

  // Subscribe to live sync status updates so the menu's pip reflects pushes/pulls.
  useEffect(() => {
    const unsub = subscribeSyncStatus(() => setSync({ ...syncState }))
    return unsub
  }, [])

  // Stay in sync with QuickChatLauncher (and any other component) that calls
  // setVoiceEnabled() — the setter fires fm-voice-enabled-change so both controls
  // always agree without needing a shared context or store.
  useEffect(() => {
    function onVoiceChange(e) { setVoiceEnabledState(Boolean(e.detail)) }
    window.addEventListener('fm-voice-enabled-change', onVoiceChange)
    return () => window.removeEventListener('fm-voice-enabled-change', onVoiceChange)
  }, [])

  // Reset transient status when reopening
  useEffect(() => {
    if (!open) return
    setStatus(null)
    setSearxngEnabledState(SEARCH_CONFIG.searxngEnabled)
    setJinaKeyState(getJinaKey())
    setJinaSaved(false)
    setBlocked(benched())
    setOllamaEnabledState(OLLAMA_CONFIG.enabled)
    setVoiceEnabledState(VOICE_CONFIG.enabled)
    setVoicePresetIdState(VOICE_CONFIG.voiceId)
    setSttModeState(VOICE_CONFIG.sttMode)
    setSilenceMsState(VOICE_CONFIG.silenceMs)
    setThemeState(getTheme())
    setOllamaStarting(false)
    setOllamaAutoRestartDone(false)
  }, [open])

  // Live Ollama reachability check — pings /api/ollama/api/tags (fast, no model load)
  // each time the menu opens so the dot always reflects the current state.
  useEffect(() => {
    if (!open || !ollamaEnabled) { setOllamaReachable(null); return }
    setOllamaReachable(null)
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), 3000)
    fetch('/api/ollama/api/tags', { signal: ctrl.signal })
      .then(r => r.ok ? r.json() : Promise.reject(new Error('not ok')))
      .then(data => {
        clearTimeout(timer)
        setOllamaReachable(true)
        if (Array.isArray(data?.models)) {
          setAvailableModels(data.models.map(m => m.name).filter(Boolean))
        }
      })
      .catch(() => {
        clearTimeout(timer)
        setOllamaReachable(false)
      })
    return () => { clearTimeout(timer); ctrl.abort() }
  }, [open, ollamaEnabled])

  // Close on outside click + Escape
  useEffect(() => {
    if (!open) return
    function onKey(e) { if (e.key === 'Escape') onClose() }
    function onClick(e) {
      if (menuRef.current?.contains(e.target)) return
      if (anchorRef?.current?.contains(e.target)) return
      onClose()
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('mousedown', onClick)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('mousedown', onClick)
    }
  }, [open, onClose, anchorRef])

  if (!open) return null

  const anchorRect = anchorRef?.current?.getBoundingClientRect()
  if (!anchorRect) return null

  // Anchor below the gear, right-aligned to the gear's right edge
  const top = anchorRect.bottom + 8
  const right = window.innerWidth - anchorRect.right

  function onExport() {
    try {
      const env = downloadSnapshot()
      const s = summarizeSnapshot(env)
      setStatus({ kind: 'ok', message: `Exported ${s.saves} saves, ${s.userTopics} topics, ${s.manualContent} URLs.` })
    } catch (err) {
      setStatus({ kind: 'error', message: err?.message || 'Export failed.' })
    }
  }

  async function onFileChosen(e) {
    const file = e.target.files?.[0]
    if (!file) return
    try {
      const parsed = await readSnapshotFile(file)
      const v = validateSnapshot(parsed)
      if (!v.ok) { setStatus({ kind: 'error', message: v.error }); return }
      const s = summarizeSnapshot(parsed)
      const proceed = await confirm({
        title: `Replace local data with "${file.name}"?`,
        message:
          `Snapshot contains: ${s.saves} saved items, ${s.userTopics} user topics, ${s.manualContent} added URLs, ${s.memoryEntries} memory entries. ` +
          `Your current state will be overwritten and the page will reload.`,
        confirmLabel: 'Replace and reload',
        danger: true,
      })
      if (!proceed) return
      importSnapshotReplace(parsed)
      setStatus({ kind: 'ok', message: 'Imported. Reloading…' })
      setTimeout(() => window.location.reload(), 600)
    } catch (err) {
      setStatus({ kind: 'error', message: err?.message || 'Failed to read file.' })
    } finally {
      e.target.value = ''
    }
  }

  function onSaveJinaKey() {
    setJinaKey(jinaKey)
    setJinaSaved(true)
    // A key that has just been entered is a reason to let the benched sources
    // try again now rather than waiting out a backoff earned without it.
    clearBenches()
    setBlocked([])
  }

  function onToggleSearxng() {
    const next = !searxngEnabled
    setSearxngEnabled(next)
    setSearxngEnabledState(next)
  }

  function onToggleOllama() {
    const next = !ollamaEnabled
    setOllamaEnabled(next)
    setOllamaEnabledState(next)
  }

  function onToggleVoice() {
    const next = !voiceEnabled
    setVoiceEnabled(next)
    setVoiceEnabledState(next)
    // Stop anything currently speaking when the user disables the feature.
    if (!next) stopVoice()
  }

  function onPickTheme(next) {
    setTheme(next)
    setThemeState(next)
  }

  async function onStartOllama() {
    setOllamaStarting(true)
    try {
      await startOllama()
      // Give the container a few seconds to initialise before re-pinging
      setTimeout(() => {
        setOllamaStarting(false)
        setOllamaReachable(null) // triggers the health-check effect
      }, 4000)
    } catch {
      setOllamaStarting(false)
      setStatus({ kind: 'error', message: 'Could not start Ollama — is the daemon running?' })
    }
  }

  async function onEnableAutoRestart() {
    try {
      await enableOllamaAutoRestart()
      setOllamaAutoRestartDone(true)
    } catch {
      setStatus({ kind: 'error', message: 'Could not set auto-restart — is the daemon running?' })
    }
  }

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      aria-label="Settings"
      className="fixed z-[90] w-[280px] rounded-xl overflow-hidden"
      style={{ top, right, ...LIQUID_GLASS }}
    >
      <div className="absolute top-0 left-[20%] right-[20%] h-px bg-gradient-to-r from-transparent via-white/30 to-transparent pointer-events-none" />

      <div className="p-1.5">
        <button
          onClick={onExport}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm text-white/90 hover:bg-white/[0.06] transition-colors"
        >
          <Download size={14} className="text-[color:var(--color-text-tertiary)]" />
          Export snapshot
        </button>

        <button
          onClick={() => fileInputRef.current?.click()}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm text-white/90 hover:bg-white/[0.06] transition-colors"
        >
          <Upload size={14} className="text-[color:var(--color-text-tertiary)]" />
          Import snapshot
        </button>
        <input ref={fileInputRef} type="file" accept="application/json,.json" className="hidden" onChange={onFileChosen} />

        <div className="my-1.5 border-t border-white/[0.08]" />

        <button
          onClick={onToggleSearxng}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm text-white/90 hover:bg-white/[0.06] transition-colors"
        >
          <Globe size={14} className="text-[color:var(--color-text-tertiary)]" />
          <span className="flex-1 text-left">SearXNG broad-web</span>
          <span
            className={`text-[10px] uppercase tracking-wide font-medium px-1.5 py-0.5 rounded border ${
              searxngEnabled
                ? 'text-emerald-300 border-emerald-400/40 bg-emerald-500/10'
                : 'text-[color:var(--color-text-tertiary)] border-white/15 bg-white/[0.04]'
            }`}
          >
            {searxngEnabled ? 'on' : 'off'}
          </span>
        </button>


        {/* ── Jina key ──
            Two of Jina's endpoints are load-bearing and neither is visible from
            the UI: s.jina.ai is the "Web" source in search, r.jina.ai is what
            turns an article into readable text behind the Read button. Both
            worked anonymously until they stopped, and a person whose search and
            Read button had gone quiet had nowhere to go. This is that place. */}
        <div className="px-3 py-2">
          <div className="flex items-center gap-2.5 text-sm text-white/90">
            <Key size={14} className="text-[color:var(--color-text-tertiary)]" />
            <span className="flex-1">Jina key</span>
            {jinaSaved && (
              <span className="flex items-center gap-1 text-[10px] uppercase tracking-wide
                font-medium text-emerald-300">
                <Check size={10} /> saved
              </span>
            )}
          </div>

          <div className="mt-1.5 flex items-center gap-1.5">
            <input
              type={jinaVisible ? 'text' : 'password'}
              value={jinaKey}
              onChange={(e) => { setJinaKeyState(e.target.value); setJinaSaved(false) }}
              onKeyDown={(e) => { if (e.key === 'Enter') onSaveJinaKey() }}
              placeholder="jina_…"
              spellCheck={false}
              autoComplete="off"
              className="min-w-0 flex-1 rounded-lg border border-white/10 bg-white/[0.05] px-2 py-1
                font-mono text-[11px] text-white/85 placeholder:text-white/25
                focus:border-white/25 focus:outline-none"
            />
            <button
              onClick={() => setJinaVisible((v) => !v)}
              aria-label={jinaVisible ? 'Hide the key' : 'Show the key'}
              title={jinaVisible ? 'Hide the key' : 'Show the key'}
              className="rounded-lg p-1.5 text-[color:var(--color-text-tertiary)]
                transition-colors hover:bg-white/[0.06] hover:text-white"
            >
              {jinaVisible ? <EyeOff size={13} /> : <Eye size={13} />}
            </button>
            <button
              onClick={onSaveJinaKey}
              className="rounded-lg px-2 py-1 text-[11px] font-semibold text-white/85
                transition-colors hover:bg-white/[0.08]"
              style={{ background: 'rgba(99,102,241,0.16)', border: '1px solid rgba(99,102,241,0.35)' }}
            >
              Save
            </button>
          </div>

          <p className="mt-1.5 text-[10.5px] leading-relaxed text-[color:var(--color-text-tertiary)]">
            Optional. Without it, web search and the Read button use Jina anonymously — which
            stops working once a network is rate-limited. With it, your search queries and the
            URLs you read are sent to Jina with your account attached.{' '}
            <a
              href="https://jina.ai"
              target="_blank"
              rel="noopener noreferrer"
              className="underline decoration-white/25 underline-offset-2 hover:text-white/70"
            >
              jina.ai
            </a>
          </p>

          {/* Shown only when something is actually benched, because a permanent
              health panel for a thing that is usually fine is furniture. */}
          {blocked.length > 0 && (
            <div className="mt-2 rounded-lg bg-white/[0.04] px-2 py-1.5">
              <p className="text-[10.5px] leading-relaxed text-amber-200/80">
                {blocked.length === 1 ? 'One source is' : `${blocked.length} sources are`} paused
                after refusing requests: {blocked.map((b) => b.source).join(', ')}.
              </p>
              <button
                onClick={() => { clearBenches(); setBlocked([]) }}
                className="mt-1 text-[10.5px] underline decoration-white/25 underline-offset-2
                  text-[color:var(--color-text-tertiary)] hover:text-white"
              >
                Try them again now
              </button>
            </div>
          )}
        </div>

        <div className="my-1.5 border-t border-white/[0.08]" />
        <button
          onClick={onToggleOllama}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm text-white/90 hover:bg-white/[0.06] transition-colors"
          title={ollamaEnabled
            ? ollamaReachable === null ? 'Checking Ollama…'
            : ollamaReachable ? 'Ollama is running and reachable'
            : 'Ollama is enabled but not reachable — is Docker running?'
            : 'Ollama is disabled'}
        >
          <Sparkles size={14} className="text-[color:var(--color-text-tertiary)]" />
          <span className="flex-1 text-left">Ollama AI summaries</span>
          <span
            className={`flex items-center gap-1.5 text-[10px] uppercase tracking-wide font-medium px-1.5 py-0.5 rounded border ${
              ollamaEnabled
                ? ollamaReachable === false
                  ? 'text-amber-300 border-amber-400/40 bg-amber-500/10'
                  : 'text-emerald-300 border-emerald-400/40 bg-emerald-500/10'
                : 'text-[color:var(--color-text-tertiary)] border-white/15 bg-white/[0.04]'
            }`}
          >
            {ollamaEnabled && (
              <span className={`inline-block w-1.5 h-1.5 rounded-full flex-shrink-0 ${
                ollamaReachable === null  ? 'bg-white/40 animate-pulse' :
                ollamaReachable          ? 'bg-emerald-400' :
                                           'bg-amber-400'
              }`} />
            )}
            {ollamaEnabled ? 'on' : 'off'}
          </span>
        </button>

        {/* Ollama recovery actions — only shown when enabled but unreachable */}
        {ollamaEnabled && ollamaReachable === false && (
          <div className="mx-2 mb-1 px-3 py-2 rounded-lg flex items-center gap-2" style={{ background: 'rgba(251,191,36,0.06)', border: '1px solid rgba(251,191,36,0.15)' }}>
            <span className="flex-1 text-[11px] text-amber-300/80">Docker container stopped</span>
            <button
              onClick={onStartOllama}
              disabled={ollamaStarting}
              className="text-[11px] font-medium px-2 py-1 rounded-md transition-colors disabled:opacity-50"
              style={{ color: 'var(--color-warning)', background: 'rgba(251,191,36,0.12)' }}
            >
              {ollamaStarting ? 'Starting…' : 'Start'}
            </button>
            <button
              onClick={onEnableAutoRestart}
              disabled={ollamaAutoRestartDone}
              className="text-[11px] font-medium px-2 py-1 rounded-md transition-colors disabled:opacity-50"
              style={{ color: 'rgba(255,255,255,0.45)', background: 'var(--color-bg-glass-strong)' }}
              title="Run 'docker update --restart=always ollama' so the container starts automatically with Docker"
            >
              {ollamaAutoRestartDone ? '✓ Auto-restart set' : 'Always run'}
            </button>
          </div>
        )}

        <LocalOperatorPanel />

        {/* ── Voice section ─────────────────────────────────────── */}
        <button
          onClick={onToggleVoice}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm text-white/90 hover:bg-white/[0.06] transition-colors"
          title="Speak assistant replies aloud via ElevenLabs TTS. Set your API key on the Connections page."
        >
          <Volume2 size={14} className="text-[color:var(--color-text-tertiary)]" />
          <span className="flex-1 text-left">Voice responses</span>
          <span
            className={`text-[10px] uppercase tracking-wide font-medium px-1.5 py-0.5 rounded border ${
              voiceEnabled
                ? 'text-emerald-300 border-emerald-400/40 bg-emerald-500/10'
                : 'text-[color:var(--color-text-tertiary)] border-white/15 bg-white/[0.04]'
            }`}
          >
            {voiceEnabled ? 'on' : 'off'}
          </span>
        </button>
        {voiceEnabled && !ELEVEN_CONFIG.key && (
          <Link
            to="/connections"
            onClick={onClose}
            className="flex items-center gap-1.5 mx-3 mb-1 text-[11px] text-amber-300/70 hover:text-amber-300 transition-colors"
          >
            <AlertCircle size={10} />
            No ElevenLabs key — add one in Connections
          </Link>
        )}
        {/* Voice preset picker */}
        {voiceEnabled && (
          <div className="mx-3 mb-1 space-y-2.5">
            <div>
              <p className="text-[10px] text-white/30 mb-1 pl-0.5">Voice preset</p>
              <div className="flex flex-wrap gap-1">
                {VOICE_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => { setVoiceId(p.id); setVoicePresetIdState(p.id) }}
                    title={p.desc}
                    className={`text-[10px] px-2 py-0.5 rounded-full transition-colors ${
                      voicePresetId === p.id
                        ? 'bg-emerald-500/25 text-emerald-300 font-semibold'
                        : 'bg-white/[0.06] text-white/45 hover:bg-white/[0.12] hover:text-white/70'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <p className="text-[10px] text-white/30 mb-1 pl-0.5">STT quality</p>
              <div className="flex gap-1">
                {[{ id: 'interactive', label: 'Fast' }, { id: 'accurate', label: 'Accurate' }].map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => { setSttMode(m.id); setSttModeState(m.id) }}
                    className={`flex-1 text-[10px] py-1 rounded-md transition-colors ${
                      sttMode === m.id
                        ? 'bg-indigo-500/25 text-indigo-300 font-semibold'
                        : 'bg-white/[0.06] text-white/40 hover:bg-white/[0.10] hover:text-white/65'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <div className="flex items-center justify-between pl-0.5 mb-1">
                <p className="text-[10px] text-white/30">Auto-send pause</p>
                <span className="text-[10px] text-white/40 tabular-nums">{silenceMs} ms</span>
              </div>
              <input
                type="range"
                min={300}
                max={2000}
                step={100}
                value={silenceMs}
                onChange={(e) => { const v = Number(e.target.value); setSilenceMsState(v); setSilenceMs(v) }}
                className="w-full h-1 accent-emerald-400 cursor-pointer"
              />
              <div className="flex justify-between text-[10px] text-white/20 mt-0.5">
                <span>300 ms</span><span>2 s</span>
              </div>
            </div>
          </div>
        )}

        <div className="my-1.5 border-t border-white/[0.08]" />

        {/* API Keys & Connections shortcut */}
        <Link
          to="/connections"
          onClick={onClose}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm text-white/90 hover:bg-white/[0.06] transition-colors"
        >
          <Plug size={14} className="text-[color:var(--color-text-tertiary)]" />
          API Keys & Connections
        </Link>

        {/* Cross-browser sync status — clicking forces a fresh pull from disk. */}
        <button
          onClick={() => pullSyncedState()}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm text-white/90 hover:bg-white/[0.06] transition-colors"
          title={sync.error || 'Click to re-sync'}
        >
          <RefreshCw
            size={14}
            className={`text-[color:var(--color-text-tertiary)] ${sync.status === 'pulling' || sync.status === 'pushing' ? 'animate-spin' : ''}`}
          />
          <span className="flex-1 text-left">Local sync</span>
          <span
            className={`text-[10px] uppercase tracking-wide font-medium px-1.5 py-0.5 rounded border ${
              sync.status === 'synced'
                ? 'text-emerald-300 border-emerald-400/40 bg-emerald-500/10'
                : sync.status === 'offline'
                  ? 'text-amber-300 border-amber-400/40 bg-amber-500/10'
                  : 'text-[color:var(--color-text-tertiary)] border-white/15 bg-white/[0.04]'
            }`}
          >
            {sync.status === 'synced' ? 'synced' : sync.status === 'offline' ? 'offline' : sync.status}
          </span>
        </button>

        <Link
          to="/memory"
          onClick={onClose}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm text-white/90 hover:bg-white/[0.06] transition-colors"
        >
          <Database size={14} className="text-[color:var(--color-text-tertiary)]" />
          Manage memory & data
        </Link>

        {status ? (
          <div
            className={`mt-1.5 mx-1 px-2.5 py-1.5 rounded-md border text-[11px] inline-flex items-start gap-1.5 ${
              status.kind === 'ok'
                ? 'border-emerald-500/30 bg-emerald-500/5 text-emerald-200/90'
                : 'border-amber-500/30 bg-amber-500/5 text-amber-200/90'
            }`}
          >
            {status.kind === 'ok' ? <Check size={11} className="flex-shrink-0 mt-0.5" /> : <AlertCircle size={11} className="flex-shrink-0 mt-0.5" />}
            <span>{status.message}</span>
          </div>
        ) : null}
      </div>
    </div>,
    document.body
  )
}
