// src/views/FlowCreate.jsx
// Cinematic Sora-style full-screen creator — vertical stack, no sidebar.
import { useEffect, useRef, useState, useCallback, useMemo } from 'react'
import { Link } from 'react-router-dom'
import { Image, Video, Download, RotateCcw, AlertCircle, Wand2, Settings2, X, ChevronDown, Loader } from 'lucide-react'
import { generateImage, generateVideo, subscribeJobEvents, cancelJob, deleteJob, loadJobs, getProviderStatus } from '../lib/mediaGeneration.js'
import DaemonStatusPill from '../components/DaemonStatusPill.jsx'
import HowItWorks from '../components/ui/HowItWorks.jsx'
import { showToast } from '../notifications/toastStore.js'

// ── Thumbnail helpers (browser canvas utilities, not storage concerns) ─────────

function makeThumbnailFromImage(imageUrl) {
  return new Promise((resolve) => {
    const img = new window.Image()
    img.onload = () => {
      try {
        const c = document.createElement('canvas')
        c.width = 64; c.height = 64
        c.getContext('2d').drawImage(img, 0, 0, 64, 64)
        resolve(c.toDataURL('image/jpeg', 0.7))
      } catch { resolve(null) }
    }
    img.onerror = () => resolve(null)
    img.crossOrigin = 'anonymous'
    img.src = imageUrl
  })
}

function makeThumbnailFromVideo(videoUrl) {
  return new Promise((resolve) => {
    const video = document.createElement('video')
    video.muted = true
    video.onseeked = () => {
      try {
        const c = document.createElement('canvas')
        c.width = 64; c.height = 64
        c.getContext('2d').drawImage(video, 0, 0, 64, 64)
        resolve(c.toDataURL('image/jpeg', 0.7))
      } catch { resolve(null) }
    }
    video.onerror = () => resolve(null)
    video.onloadedmetadata = () => { video.currentTime = 0.1 }
    video.src = videoUrl
  })
}

// ── Thumbnail localStorage cache (client-side only, not stored in daemon) ─────

const THUMB_CACHE_KEY = 'flowagent.media.thumbnails'
const THUMB_CACHE_MAX = 200
function _thumbCache() { try { return JSON.parse(localStorage.getItem(THUMB_CACHE_KEY) || '{}') } catch { return {} } }
function saveThumb(id, dataUrl) {
  let c = _thumbCache()
  c[id] = dataUrl
  const keys = Object.keys(c)
  if (keys.length > THUMB_CACHE_MAX) {
    // Drop the oldest entries (first keys) to stay under the cap
    const toDelete = keys.slice(0, keys.length - THUMB_CACHE_MAX)
    for (const k of toDelete) delete c[k]
  }
  try { localStorage.setItem(THUMB_CACHE_KEY, JSON.stringify(c)) } catch { /* quota */ }
}
function getCachedThumb(id) { return _thumbCache()[id] ?? null }

// ── Constants ─────────────────────────────────────────────────────────────────

// ── Higgsfield models (real API model IDs) ────────────────────────────────────
const IMAGE_MODELS = [
  { id: 'higgsfield-ai/soul/standard', label: 'Soul',  sublabel: 'recommended', default: true },
  { id: 'reve/text-to-image',          label: 'Reve',  sublabel: 'versatile'                  },
]

// Higgsfield is image-to-video only — all models require image_url
const VIDEO_I2V_MODELS = [
  { id: 'higgsfield-ai/dop/lite',                   label: 'DoP Lite',     sublabel: 'fast',    default: true },
  { id: 'higgsfield-ai/dop/standard',               label: 'DoP Standard', sublabel: 'quality'               },
  { id: 'higgsfield-ai/dop/turbo',                  label: 'DoP Turbo',    sublabel: 'fastest'               },
  { id: 'bytedance/seedance/v1/pro/image-to-video', label: 'Seedance Pro', sublabel: 'premium'               },
  { id: 'kling-video/v2.1/pro/image-to-video',      label: 'Kling 2.1',   sublabel: 'cinema'                },
]

// No pure T2V on Higgsfield — kept as alias to i2v list so the mode toggle still works
// (VideoPanel hides T2V tab for Higgsfield)
const VIDEO_T2V_MODELS = VIDEO_I2V_MODELS

// ── Fal.ai models ─────────────────────────────────────────────────────────────
const FAL_IMAGE_MODELS = [
  { id: 'fal-ai/flux/schnell',   label: 'FLUX Schnell', sublabel: 'fast',    default: true },
  { id: 'fal-ai/flux/dev',       label: 'FLUX Dev',     sublabel: 'quality' },
  { id: 'fal-ai/flux-pro/v1.1',  label: 'FLUX Pro',     sublabel: 'premium' },
]

const FAL_VIDEO_I2V_MODELS = [
  { id: 'fal-ai/kling-video/v3/standard/image-to-video', label: 'Kling 3',     sublabel: 'recommended', default: true },
  { id: 'fal-ai/kling-video/v2.1/pro/image-to-video',    label: 'Kling 2.1',   sublabel: 'stable'                    },
]

const FAL_VIDEO_T2V_MODELS = [
  { id: 'fal-ai/kling-video/v3/standard/text-to-video', label: 'Kling 3',   sublabel: 'recommended', default: true },
  { id: 'fal-ai/wan/v2.1/1.3b/text-to-video',           label: 'Wan 1.3B',  sublabel: 'fast'                      },
]

const ASPECT_RATIOS = [
  { id: '1:1',  label: '1:1',  width: 1024, height: 1024 },
  { id: '16:9', label: '16:9', width: 1024, height: 576  },
  { id: '9:16', label: '9:16', width: 576,  height: 1024 },
]

// ── Shimmer — animated generation skeleton ─────────────────────────────────────

function Shimmer({ className = '' }) {
  return (
    <div
      className={`w-full h-full rounded-xl ${className}`}
      style={{
        background: `linear-gradient(
          105deg,
          rgba(15,12,30,0.9) 0%,
          rgba(30,20,60,0.6) 25%,
          rgba(80,50,160,0.18) 50%,
          rgba(30,20,60,0.6) 75%,
          rgba(15,12,30,0.9) 100%
        )`,
        backgroundSize: '300% 100%',
        animation: 'shimmerSlide 2.2s ease-in-out infinite',
      }}
    />
  )
}

// ── History strip ──────────────────────────────────────────────────────────────

function HistoryStrip({ jobs, activeJobId, onSelect, onDelete, type }) {
  if (jobs.length === 0) return null
  return (
    <div
      className="flex items-center gap-2 overflow-x-auto px-6 py-3 flex-shrink-0"
      style={{ scrollbarWidth: 'none' }}
    >
      <span className="text-[10px] text-white/20 uppercase tracking-widest mr-1 flex-shrink-0">History</span>
      {jobs.map(job => (
        <div
          key={job.id}
          className="flex-shrink-0 relative group"
          style={{ width: 56, height: 56 }}
        >
          <button
            onClick={() => onSelect(job)}
            className="w-full h-full rounded-lg overflow-hidden transition-all hover:scale-105 hover:opacity-90"
            style={{
              outline: job.id === activeJobId ? '2px solid rgba(139,92,246,0.75)' : '1px solid var(--color-bg-glass-strong)',
              outlineOffset: 2,
            }}
            title={job.prompt}
          >
            {job.thumbnailUrl ? (
              <img src={job.thumbnailUrl} alt="" className="w-full h-full object-cover" />
            ) : (
              <div className="w-full h-full flex items-center justify-center" style={{ background: 'var(--color-bg-glass)' }}>
                {type === 'video'
                  ? <Video size={16} className="text-white/20" />
                  : <Image size={16} className="text-white/20" />}
              </div>
            )}
            {type === 'video' && job.thumbnailUrl && (
              <div className="absolute inset-0 flex items-center justify-center bg-black/20">
                <div className="w-4 h-4 rounded-full bg-white/40 flex items-center justify-center">
                  <div style={{ width: 0, height: 0, borderStyle: 'solid', borderWidth: '4px 0 4px 7px', borderColor: 'transparent transparent transparent white', marginLeft: 1 }} />
                </div>
              </div>
            )}
            {job.status === 'error' && (
              <div className="absolute inset-0 bg-red-900/50 flex items-center justify-center">
                <AlertCircle size={14} className="text-red-400" />
              </div>
            )}
          </button>

          {/* Delete button — visible on hover; kept inside group boundary so
              group-hover stays active while the cursor moves to click it */}
          <button
            onClick={(e) => { e.stopPropagation(); onDelete(job.id) }}
            className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 hover:opacity-100 transition-opacity z-10"
            style={{ background: 'rgba(30,20,50,0.95)', border: '1px solid rgba(255,255,255,0.18)' }}
            title="Remove from history"
          >
            <X size={8} className="text-white/70" />
          </button>
        </div>
      ))}
    </div>
  )
}

// ── Pill toggle ────────────────────────────────────────────────────────────────

function PillGroup({ label, options, value, onChange, accent = 'violet' }) {
  const accentStyle = (active) => active ? {
    background: accent === 'amber'
      ? 'rgba(245,158,11,0.18)'
      : 'rgba(139,92,246,0.20)',
    border: `1px solid ${accent === 'amber' ? 'rgba(245,158,11,0.40)' : 'rgba(139,92,246,0.45)'}`,
    color: accent === 'amber' ? 'rgba(253,230,138,0.95)' : 'rgba(196,181,253,0.95)',
  } : {
    background: 'var(--color-bg-glass-strong)',
    border: '1px solid var(--color-border-subtle)',
    color: 'rgba(255,255,255,0.40)',
  }

  return (
    <div className="flex items-center gap-1.5 flex-shrink-0">
      {label && <span className="text-[10px] text-white/25 mr-0.5 flex-shrink-0">{label}</span>}
      {options.map(opt => (
        <button
          key={opt.id}
          onClick={() => onChange(opt.id)}
          className="px-3 py-1.5 rounded-full text-[11px] font-medium transition-all hover:opacity-90 flex-shrink-0"
          style={accentStyle(value === opt.id)}
        >
          {opt.label}
        </button>
      ))}
    </div>
  )
}

// ── Model pill selector (compact dropdown-like) ────────────────────────────────

function ModelPill({ models, value, onChange, accent = 'violet' }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  const current = models.find(m => m.id === value) ?? models[0]

  useEffect(() => {
    function onOutside(e) {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false)
    }
    if (open) document.addEventListener('mousedown', onOutside)
    return () => document.removeEventListener('mousedown', onOutside)
  }, [open])

  return (
    <div className="relative flex-shrink-0" ref={ref}>
      <button
        onClick={() => setOpen(v => !v)}
        className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-medium transition-all"
        style={{
          background: 'var(--color-bg-glass-strong)',
          border: '1px solid var(--color-border-subtle)',
          color: 'rgba(255,255,255,0.55)',
        }}
      >
        <span>{current.label}</span>
        {current.sublabel && (
          <span className="text-[9px] opacity-50">· {current.sublabel}</span>
        )}
        <ChevronDown size={10} className={`transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div
          className="absolute bottom-full mb-2 left-0 rounded-lg py-1 z-50 min-w-[160px]"
          style={{ background: '#141520', border: '1px solid var(--color-border-subtle)', boxShadow: '0 8px 32px rgba(0,0,0,0.6)' }}
        >
          {models.map(m => (
            <button
              key={m.id}
              onClick={() => { onChange(m.id); setOpen(false) }}
              className="w-full text-left px-3.5 py-2.5 text-[12px] flex items-center justify-between transition-colors hover:bg-white/[0.05]"
              style={{ color: m.id === value ? (accent === 'amber' ? 'rgba(253,230,138,0.9)' : 'rgba(196,181,253,0.9)') : 'rgba(255,255,255,0.55)' }}
            >
              <span>{m.label}</span>
              <span className="text-[10px] opacity-50 ml-2">{m.sublabel}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// ── No-key prompt ──────────────────────────────────────────────────────────────

function NoKeyPrompt({ provider }) {
  const isHiggsfield = provider !== 'falai'
  return (
    <div className="flex flex-col items-center justify-center flex-1 gap-5 text-center">
      <div
        className="w-16 h-16 rounded-xl flex items-center justify-center"
        style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid var(--color-bg-glass-strong)' }}
      >
        <Settings2 size={28} className="text-white/15" />
      </div>
      <div>
        <p className="text-[15px] text-white/50 font-medium">
          {isHiggsfield ? 'Higgsfield' : 'Fal.ai'} API key required
        </p>
        <p className="text-[13px] text-white/25 mt-2 leading-relaxed">
          Go to{' '}
          <Link to="/connections" className="text-violet-400/70 hover:text-violet-400 transition-colors underline underline-offset-2">
            Connections
          </Link>
          {isHiggsfield
            ? ' and add your Higgsfield Key ID and Key Secret.'
            : ' and add your Fal.ai API key.'}
        </p>
      </div>
    </div>
  )
}

// ── Image panel (Sora layout) ──────────────────────────────────────────────────

function ImagePanel({ provider = 'higgsfield', imageModels = IMAGE_MODELS }) {
  const [prompt,      setPrompt     ] = useState('')
  const [model,       setModel      ] = useState(imageModels[0].id)
  const [ratio,       setRatio      ] = useState(ASPECT_RATIOS[0].id)
  const [activeJobId, setActiveJobId] = useState(null)
  const [job,         setJob        ] = useState(null)
  const [generating,  setGenerating ] = useState(false)
  const [historyJobs, setHistoryJobs] = useState([])
  const [histVer,     setHistVer    ] = useState(0)
  const textareaRef = useRef(null)

  // Restore last job (active or done) on mount
  useEffect(() => {
    loadJobs(50).then(jobs => {
      const active = jobs.find(j => j.type === 'image' && (j.status === 'queued' || j.status === 'generating'))
      const last   = jobs.find(j => j.type === 'image' && j.status === 'done')
      const found  = active ?? last
      if (!found) return
      setPrompt(found.prompt ?? '')
      const m = imageModels.find(m => m.id === found.model) ? found.model : imageModels[0].id
      setModel(m)
      setActiveJobId(found.id)
      setJob({ ...found, thumbnailUrl: getCachedThumb(found.id) })
      // Show a cue only when the job finished while the page was closed (not if seen live)
      if (!active && last) {
        const lastSeen = localStorage.getItem('fm_fc_last_seen_image_job')
        if (lastSeen !== last.id) {
          showToast({ severity: 'success', title: 'Image ready', body: 'Your last generation finished — scroll down to see it.' })
        }
        localStorage.setItem('fm_fc_last_seen_image_job', last.id)
      }
    }).catch(() => {})
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Guard: if the stored model ID was removed from the list (e.g. after a code
  // change that hot-reloads without resetting useState), fall back to the first model.
  useEffect(() => {
    if (!imageModels.find(m => m.id === model)) setModel(imageModels[0].id)
  }, [imageModels, model])

  // Reload history whenever job status changes or an item is deleted
  useEffect(() => {
    loadJobs(50).then(jobs => {
      setHistoryJobs(
        jobs
          .filter(j => j.type === 'image' && (j.status === 'done' || j.status === 'error'))
          .slice(0, 30)
          .map(j => ({ ...j, thumbnailUrl: getCachedThumb(j.id) }))
      )
    }).catch(() => {})
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job?.status, histVer])

  async function handleDeleteHistory(jobId) {
    if (activeJobId === jobId) { setActiveJobId(null); setJob(null) }
    await deleteJob(jobId)
    setHistVer(v => v + 1)
  }

  const isActive = job?.status === 'queued' || job?.status === 'generating'
  const busy = isActive || generating

  const generateGate = useMemo(() => {
    if (!prompt.trim()) return { ok: false, reason: 'Enter a prompt to describe the image.' }
    return { ok: true, reason: null }
  }, [prompt])

  // Subscribe to live SSE updates while the job is active — replaces 2s polling.
  useEffect(() => {
    if (!isActive || !activeJobId) return
    const ctrl = new AbortController()
    let cleanup = () => {}
    subscribeJobEvents(activeJobId, (updated) => {
      if (updated) {
        setJob(updated)
        // Mark as seen-live so the mount effect doesn't re-toast on next visit
        if (updated.status === 'done') {
          localStorage.setItem('fm_fc_last_seen_image_job', activeJobId)
        }
      }
    }, ctrl.signal).then((c) => { cleanup = c })
    return () => { ctrl.abort(); cleanup() }
  }, [isActive, activeJobId])

  // Generate and cache thumbnail locally when image completes
  useEffect(() => {
    if (job?.status === 'done' && job.id && job.resultUrl && !getCachedThumb(job.id)) {
      makeThumbnailFromImage(job.resultUrl).then(thumb => {
        if (thumb) { saveThumb(job.id, thumb); setJob(j => j ? { ...j, thumbnailUrl: thumb } : j) }
      })
    }
  }, [job?.status, job?.resultUrl])

  // Auto-grow textarea
  useEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`
  }, [prompt])

  async function handleGenerate() {
    if (!generateGate.ok || busy) return
    const trimmed = prompt.trim()
    const { width, height } = ASPECT_RATIOS.find(r => r.id === ratio)
    setGenerating(true)
    try {
      const newJob = await generateImage({ prompt: trimmed, model, width, height, provider })
      setActiveJobId(newJob.id)
      setJob(newJob)
    } catch (err) {
      setJob({ status: 'error', error: err.message ?? 'Could not start generation.' })
    } finally {
      setGenerating(false)
    }
  }

  function handleSelectHistory(histJob) {
    setActiveJobId(histJob.id)
    setJob(histJob)
    if (histJob.prompt) setPrompt(histJob.prompt)
    if (histJob.model)  setModel(histJob.model)
  }

  function handleDownload() {
    if (!job?.resultUrl) return
    const a = document.createElement('a')
    a.href = job.resultUrl
    a.download = `flowcreate-${job.id.slice(0, 8)}.jpg`
    a.click()
  }

  return (
    <>
      {/* Output canvas — takes remaining vertical space */}
      <div className="flex-1 min-h-0 mx-6 relative">
        <div
          className="w-full h-full rounded-xl flex items-center justify-center overflow-hidden relative"
          style={{
            background: 'rgba(255,255,255,0.02)',
            border: '1px solid var(--color-bg-glass-strong)',
          }}
        >
          {isActive && <Shimmer />}

          {job?.status === 'done' && job.resultUrl && !isActive && (
            <>
              <img
                src={job.resultUrl}
                alt={job.prompt}
                className="w-full h-full object-contain rounded-xl"
              />
              {/* Floating action buttons */}
              <div className="absolute bottom-4 right-4 flex gap-2">
                <button
                  onClick={handleDownload}
                  className="flex items-center gap-2 px-3.5 py-2 rounded-lg text-[12px] text-white/70 hover:text-white transition-colors backdrop-blur-sm"
                  style={{ background: 'rgba(0,0,0,0.55)', border: '1px solid rgba(255,255,255,0.12)' }}
                >
                  <Download size={13} /> Download
                </button>
                <button
                  onClick={handleGenerate}
                  disabled={busy}
                  className="flex items-center gap-2 px-3.5 py-2 rounded-lg text-[12px] text-white/70 hover:text-white transition-colors backdrop-blur-sm disabled:opacity-40"
                  style={{ background: 'rgba(0,0,0,0.55)', border: '1px solid rgba(255,255,255,0.12)' }}
                >
                  <RotateCcw size={13} /> Retry
                </button>
              </div>
            </>
          )}

          {job?.status === 'done' && !job.resultUrl && !isActive && (
            <div className="flex flex-col items-center gap-4 text-center p-8">
              <p className="text-[13px] text-white/30">Image expired after reload</p>
              <button
                onClick={handleGenerate}
                disabled={busy}
                className="px-5 py-2.5 rounded-lg text-[12px] text-violet-300/80 transition-colors"
                style={{ background: 'rgba(139,92,246,0.10)', border: '1px solid rgba(139,92,246,0.25)' }}
              >
                Re-run this prompt
              </button>
            </div>
          )}

          {job?.status === 'error' && (
            <div className="flex flex-col items-center gap-3 p-8 max-w-sm text-center">
              <AlertCircle size={28} className="text-rose-400/70" />
              <div className="text-[14px] font-medium text-rose-200/85">Generation failed</div>
              <div className="text-[12px] text-white/50 leading-relaxed">{job.error}</div>
              <div className="flex gap-2 mt-2 flex-wrap justify-center">
                <button
                  onClick={handleGenerate}
                  disabled={busy}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-[12px] font-medium transition-colors"
                  style={{ background: 'rgba(139,92,246,0.18)', border: '1px solid rgba(139,92,246,0.35)', color: 'rgba(196,181,253,0.9)' }}
                >
                  Try again
                </button>
                <button
                  onClick={() => { if (job.prompt) { setPrompt(job.prompt) } setJob(null) }}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-[12px] font-medium transition-colors"
                  style={{ background: 'var(--color-bg-glass-strong)', border: '1px solid rgba(255,255,255,0.12)', color: 'rgba(255,255,255,0.7)' }}
                >
                  Edit prompt
                </button>
                <button
                  onClick={() => setJob(null)}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-[12px] font-medium transition-colors"
                  style={{ background: 'transparent', border: '1px solid var(--color-border-subtle)', color: 'rgba(255,255,255,0.4)' }}
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

          {!job && !generating && (
            <div className="flex flex-col items-center gap-4 text-center p-8 select-none">
              <div
                className="w-20 h-20 rounded-xl flex items-center justify-center"
                style={{ background: 'rgba(255,255,255,0.025)', border: '1px solid rgba(255,255,255,0.05)' }}
              >
                <Image size={32} className="text-white/10" />
              </div>
              <p className="text-[13px] text-white/15 leading-relaxed max-w-[200px]">
                Describe what to create and hit Generate
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Prompt zone */}
      <div className="flex-shrink-0 mx-6">
        <div
          className="rounded-xl px-4 pt-3 pb-3 transition-all"
          style={{
            background: 'rgba(255,255,255,0.035)',
            border: '1px solid var(--color-border-subtle)',
          }}
        >
          {/* Textarea */}
          <textarea
            ref={textareaRef}
            value={prompt}
            onChange={e => setPrompt(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) handleGenerate() }}
            placeholder="Describe the image you want to create…"
            rows={2}
            className="w-full resize-none bg-transparent text-[14px] text-white/80 placeholder:text-white/20 outline-none leading-relaxed"
            style={{ minHeight: 48, maxHeight: 140 }}
            onFocus={e => {
              e.target.closest('[data-prompt-box]')?.setAttribute('data-focused', 'true')
            }}
            onBlur={e => {
              e.target.closest('[data-prompt-box]')?.removeAttribute('data-focused')
            }}
            data-prompt-box
          />

          {/* Controls row */}
          <div className="flex items-center gap-2 mt-2.5 flex-wrap">
            {/* Aspect ratio pills */}
            <PillGroup
              label="Ratio"
              options={ASPECT_RATIOS}
              value={ratio}
              onChange={setRatio}
              accent="violet"
            />

            {/* Divider */}
            <div className="w-px h-4 mx-1 flex-shrink-0" style={{ background: 'var(--color-border-subtle)' }} />

            {/* Model pill */}
            <ModelPill models={imageModels} value={model} onChange={setModel} accent="violet" />

            {/* Spacer */}
            <div className="flex-1" />

            {/* Generate button */}
            <>
              <button
                onClick={handleGenerate}
                disabled={busy || !generateGate.ok}
                title={!generateGate.ok ? generateGate.reason : 'Generate'}
                className="flex items-center gap-2 px-5 py-2 rounded-full text-[13px] font-semibold transition-all disabled:opacity-35 flex-shrink-0"
                style={{
                  background: busy
                    ? 'rgba(139,92,246,0.15)'
                    : 'linear-gradient(135deg, #7c3aed, #4f46e5)',
                  color: 'white',
                  boxShadow: busy ? 'none' : '0 0 22px rgba(124,58,237,0.38)',
                }}
              >
                {busy ? (
                  <>
                    <div className="w-3.5 h-3.5 rounded-full border-2 border-white/30 border-t-white/90 animate-spin" />
                    Generating…
                  </>
                ) : (
                  <>
                    <Image size={14} />
                    Generate
                  </>
                )}
              </button>
              {!busy && !generateGate.ok && (
                <p className="text-[11px] text-white/40 mt-1.5 text-center w-full">{generateGate.reason}</p>
              )}
            </>
          </div>
        </div>
      </div>

      {/* History strip */}
      <HistoryStrip jobs={historyJobs} type="image" activeJobId={activeJobId} onSelect={handleSelectHistory} onDelete={handleDeleteHistory} />
    </>
  )
}

// ── Video panel (Sora layout) ──────────────────────────────────────────────────

function VideoPanel({ provider = 'higgsfield' }) {
  const i2vModels = provider === 'falai' ? FAL_VIDEO_I2V_MODELS : VIDEO_I2V_MODELS
  const t2vModels = provider === 'falai' ? FAL_VIDEO_T2V_MODELS : VIDEO_T2V_MODELS
  // Higgsfield has no T2V — all models need an image
  const supportsT2V = provider === 'falai'

  const [videoMode,    setVideoMode      ] = useState('i2v')
  const [prompt,       setPrompt         ] = useState('')
  const [sourceImage,  setSourceImage    ] = useState(null)
  const [i2vModel,     setI2vModel       ] = useState(i2vModels[0].id)
  const [t2vModel,     setT2vModel       ] = useState(t2vModels[0].id)
  const [activeJobId,  setActiveJobId    ] = useState(null)
  const [job,          setJob            ] = useState(null)
  const [startedAt,    setStartedAt      ] = useState(null)
  const [elapsed,      setElapsed        ] = useState(0)
  const [historyJobs,  setHistoryJobs    ] = useState([])
  const [histVer,      setHistVer        ] = useState(0)
  const [generating,   setGenerating     ] = useState(false)
  const dropRef = useRef(null)
  const textareaRef = useRef(null)

  const generateGate = useMemo(() => {
    if (videoMode === 'i2v' && !sourceImage)
      return { ok: false, reason: 'Drop a source image to start image-to-video.' }
    if (videoMode === 'ttv' && !prompt.trim())
      return { ok: false, reason: 'Enter a prompt to generate a video.' }
    return { ok: true, reason: null }
  }, [videoMode, sourceImage, prompt])

  // Reset to i2v if provider switches away from one that supports T2V
  useEffect(() => { if (!supportsT2V) setVideoMode('i2v') }, [supportsT2V])

  // Guard: reset model if stored ID is no longer in the current list
  // (handles hot-reload state preservation and stale history job model IDs)
  useEffect(() => {
    if (!i2vModels.find(m => m.id === i2vModel)) setI2vModel(i2vModels[0].id)
  }, [i2vModels, i2vModel])
  useEffect(() => {
    if (!t2vModels.find(m => m.id === t2vModel)) setT2vModel(t2vModels[0].id)
  }, [t2vModels, t2vModel])

  const isActive = job?.status === 'queued' || job?.status === 'generating'

  useEffect(() => {
    loadJobs(50).then(jobs => {
      const active = jobs.find(j => j.type === 'video' && (j.status === 'queued' || j.status === 'generating'))
      const last   = jobs.find(j => j.type === 'video' && j.status === 'done')
      const found  = active ?? last
      if (!found) return
      setActiveJobId(found.id)
      setJob({ ...found, thumbnailUrl: getCachedThumb(found.id) })
      if (found.prompt) setPrompt(found.prompt)
      if (found.status === 'queued' || found.status === 'generating') {
        setStartedAt(found.createdAt ? Date.parse(found.createdAt) : Date.now())
      }
      // Show a cue only when the job finished while the page was closed (not if seen live)
      if (!active && last) {
        const lastSeen = localStorage.getItem('fm_fc_last_seen_video_job')
        if (lastSeen !== last.id) {
          showToast({ severity: 'success', title: 'Video ready', body: 'Your last generation finished — scroll down to see it.' })
        }
        localStorage.setItem('fm_fc_last_seen_video_job', last.id)
      }
    }).catch(() => {})
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Subscribe to live SSE updates while the job is active — replaces 2s polling.
  useEffect(() => {
    if (!isActive || !activeJobId) return
    const ctrl = new AbortController()
    let cleanup = () => {}
    subscribeJobEvents(activeJobId, (updated) => {
      if (updated) {
        setJob(updated)
        // Mark as seen-live so the mount effect doesn't re-toast on next visit
        if (updated.status === 'done') {
          localStorage.setItem('fm_fc_last_seen_video_job', activeJobId)
        }
      }
    }, ctrl.signal).then((c) => { cleanup = c })
    return () => { ctrl.abort(); cleanup() }
  }, [isActive, activeJobId])

  useEffect(() => {
    if (!isActive) { setElapsed(0); return }
    if (!startedAt) return
    const id = setInterval(() => setElapsed(Math.floor((Date.now() - startedAt) / 1000)), 1000)
    return () => clearInterval(id)
  }, [isActive, startedAt])

  useEffect(() => {
    if (job?.status === 'done' && job.id && job.resultUrl && !getCachedThumb(job.id)) {
      makeThumbnailFromVideo(job.resultUrl).then(thumb => {
        if (thumb) { saveThumb(job.id, thumb); setJob(j => j ? { ...j, thumbnailUrl: thumb } : j) }
      })
    }
  }, [job?.status, job?.resultUrl])

  // Auto-grow textarea
  useEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`
  }, [prompt])

  useEffect(() => {
    loadJobs(50).then(jobs => {
      setHistoryJobs(
        jobs
          .filter(j => j.type === 'video' && (j.status === 'done' || j.status === 'error'))
          .slice(0, 30)
          .map(j => ({ ...j, thumbnailUrl: getCachedThumb(j.id) }))
      )
    }).catch(() => {})
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job?.status, histVer])

  async function handleDeleteHistory(jobId) {
    if (activeJobId === jobId) { setActiveJobId(null); setJob(null) }
    await deleteJob(jobId)
    setHistVer(v => v + 1)
  }

  function handleImageDrop(e) {
    e.preventDefault()
    const file = e.dataTransfer?.files?.[0] ?? e.target.files?.[0]
    if (!file || !file.type.startsWith('image/')) return
    const reader = new FileReader()
    reader.onload = () => setSourceImage({ dataUrl: reader.result, name: file.name })
    reader.readAsDataURL(file)
  }

  async function handleGenerate() {
    if (!generateGate.ok || isActive || generating) return
    const trimmed = prompt.trim()
    const mode    = videoMode === 'i2v' ? 'image-to-video' : 'text-to-video'
    const model   = videoMode === 'i2v' ? i2vModel : t2vModel
    setStartedAt(Date.now())
    setGenerating(true)
    try {
      const newJob = await generateVideo({
        prompt: trimmed,
        sourceImageUrl: sourceImage?.dataUrl ?? null,
        model,
        mode,
        provider,
      })
      setActiveJobId(newJob.id)
      setJob(newJob)
    } catch (err) {
      setJob({ status: 'error', error: err.message ?? 'Could not start generation.', prompt: trimmed })
    } finally {
      setGenerating(false)
    }
  }

  function handleSelectHistory(histJob) {
    setActiveJobId(histJob.id)
    setJob(histJob)
    if (histJob.prompt) setPrompt(histJob.prompt)
  }

  function handleDownload() {
    if (!job?.resultUrl) return
    const a = document.createElement('a')
    a.href = job.resultUrl
    a.download = `flowcreate-video-${job.id.slice(0, 8)}.mp4`
    a.click()
  }

  const fmtElapsed = (s) => {
    const m = Math.floor(s / 60), sec = s % 60
    return m > 0 ? `${m}m ${sec}s` : `${sec}s`
  }

  const currentModel  = videoMode === 'i2v' ? i2vModel  : t2vModel
  const currentModels = videoMode === 'i2v' ? i2vModels : t2vModels

  return (
    <>
      {/* Output canvas */}
      <div className="flex-1 min-h-0 mx-6 relative">
        <div
          className="w-full h-full rounded-xl flex items-center justify-center overflow-hidden relative"
          style={{
            background: 'rgba(255,255,255,0.02)',
            border: '1px solid var(--color-bg-glass-strong)',
          }}
        >
          {isActive && (
            <>
              <Shimmer />
              {/* Elapsed overlay */}
              <div className="absolute bottom-4 left-1/2 -translate-x-1/2 flex items-center gap-3 backdrop-blur-sm px-5 py-2.5 rounded-full"
                style={{ background: 'rgba(0,0,0,0.55)', border: '1px solid rgba(245,158,11,0.20)' }}>
                <div className="w-3 h-3 rounded-full border-2 border-amber-400/40 border-t-amber-400/90 animate-spin flex-shrink-0" />
                <span className="text-[12px] text-amber-300/80">Generating… {fmtElapsed(elapsed)}</span>
                <span className="text-[10px] text-amber-300/35">· 2–10 min</span>
                <button
                  onClick={() => {
                    if (!activeJobId) return
                    cancelJob(activeJobId)
                    setJob(j => j ? { ...j, status: 'cancelled' } : j)
                  }}
                  className="text-[11px] text-white/30 hover:text-white/70 transition-colors ml-1"
                >
                  Cancel
                </button>
              </div>
            </>
          )}

          {job?.status === 'done' && job.resultUrl && (
            <>
              <video
                src={job.resultUrl}
                controls
                loop
                muted
                className="w-full h-full rounded-xl"
                style={{ objectFit: 'contain' }}
              />
              <div className="absolute bottom-4 right-4 flex gap-2">
                <button
                  onClick={handleDownload}
                  className="flex items-center gap-2 px-3.5 py-2 rounded-lg text-[12px] text-white/70 hover:text-white transition-colors backdrop-blur-sm"
                  style={{ background: 'rgba(0,0,0,0.55)', border: '1px solid rgba(255,255,255,0.12)' }}
                >
                  <Download size={13} /> Download
                </button>
              </div>
            </>
          )}

          {job?.status === 'done' && !job.resultUrl && (
            <div className="flex flex-col items-center gap-4 text-center p-8">
              <p className="text-[13px] text-white/30">Clip expired after reload</p>
              {videoMode === 'i2v' && !sourceImage ? (
                <p className="text-[12px] text-white/20">Re-add a source image to re-run.</p>
              ) : (
                <button onClick={handleGenerate} className="text-[12px] text-amber-300/70 hover:text-amber-300 transition-colors">Re-run</button>
              )}
            </div>
          )}

          {job?.status === 'cancelled' && (
            <p className="text-[13px] text-white/25">Generation cancelled.</p>
          )}

          {job?.status === 'error' && (
            <div className="flex flex-col items-center gap-3 p-8 max-w-sm text-center">
              <AlertCircle size={28} className="text-rose-400/70" />
              <div className="text-[14px] font-medium text-rose-200/85">Generation failed</div>
              <div className="text-[12px] text-white/50">{job.error}</div>
              <div className="flex gap-2 mt-2 flex-wrap justify-center">
                <button
                  onClick={handleGenerate}
                  disabled={isActive || generating}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-[12px] font-medium transition-colors disabled:opacity-40"
                  style={{ background: 'rgba(139,92,246,0.18)', border: '1px solid rgba(139,92,246,0.35)', color: 'rgba(196,181,253,0.9)' }}
                >
                  Try again
                </button>
                <button
                  onClick={() => { if (job.prompt) { setPrompt(job.prompt) } setJob(null) }}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-[12px] font-medium transition-colors"
                  style={{ background: 'var(--color-bg-glass-strong)', border: '1px solid rgba(255,255,255,0.12)', color: 'rgba(255,255,255,0.7)' }}
                >
                  Edit prompt
                </button>
                <button
                  onClick={() => setJob(null)}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-[12px] font-medium transition-colors"
                  style={{ background: 'transparent', border: '1px solid var(--color-border-subtle)', color: 'rgba(255,255,255,0.4)' }}
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

          {!job && !isActive && (
            <div className="flex flex-col items-center gap-4 text-center p-8 select-none">
              {sourceImage ? (
                <div className="relative">
                  <img src={sourceImage.dataUrl} alt="" className="w-32 h-32 object-cover rounded-xl opacity-40" />
                  <div className="absolute inset-0 flex items-center justify-center">
                    <Video size={28} className="text-amber-300/50" />
                  </div>
                </div>
              ) : (
                <div
                  className="w-20 h-20 rounded-xl flex items-center justify-center"
                  style={{ background: 'rgba(255,255,255,0.025)', border: '1px solid rgba(255,255,255,0.05)' }}
                >
                  <Video size={32} className="text-white/10" />
                </div>
              )}
              <p className="text-[13px] text-white/15 leading-relaxed max-w-[220px]">
                {videoMode === 'i2v'
                  ? 'Drop a source image below to animate it'
                  : 'Describe a video clip to generate'}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Prompt zone */}
      <div className="flex-shrink-0 mx-6">
        <div
          className="rounded-xl px-4 pt-3 pb-3 transition-all"
          style={{
            background: 'rgba(255,255,255,0.035)',
            border: '1px solid var(--color-border-subtle)',
          }}
        >
          {/* I2V source image strip (when mode = i2v) */}
          {videoMode === 'i2v' && (
            <div className="mb-3">
              {sourceImage ? (
                <div className="flex items-center gap-3">
                  <img src={sourceImage.dataUrl} alt="" className="w-10 h-10 object-cover rounded-lg flex-shrink-0" style={{ border: '1px solid var(--color-border-subtle)' }} />
                  <span className="text-[12px] text-white/40 truncate flex-1">{sourceImage.name}</span>
                  <button
                    onClick={() => setSourceImage(null)}
                    className="p-1 rounded-lg text-white/25 hover:text-white/60 transition-colors flex-shrink-0"
                    style={{ background: 'rgba(255,255,255,0.05)' }}
                  >
                    <X size={12} />
                  </button>
                </div>
              ) : (
                <div
                  ref={dropRef}
                  onDragOver={e => e.preventDefault()}
                  onDrop={handleImageDrop}
                  onClick={() => dropRef.current?.querySelector('input')?.click()}
                  className="flex items-center gap-3 py-2.5 px-3 rounded-lg cursor-pointer transition-colors hover:border-violet-500/30"
                  style={{ background: 'rgba(255,255,255,0.02)', border: '1.5px dashed var(--color-border-subtle)' }}
                >
                  <input type="file" accept="image/*" className="hidden" onChange={handleImageDrop} />
                  <Image size={16} className="text-white/20 flex-shrink-0" />
                  <span className="text-[12px] text-white/25">Drop source image or click to choose</span>
                </div>
              )}
            </div>
          )}

          {/* Textarea */}
          <textarea
            ref={textareaRef}
            value={prompt}
            onChange={e => setPrompt(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) handleGenerate() }}
            placeholder={videoMode === 'i2v' ? 'Camera slowly zooms in, bokeh background…' : 'Describe the video clip…'}
            rows={2}
            className="w-full resize-none bg-transparent text-[14px] text-white/80 placeholder:text-white/20 outline-none leading-relaxed"
            style={{ minHeight: 48, maxHeight: 140 }}
          />

          {/* Controls row */}
          <div className="flex items-center gap-2 mt-2.5 flex-wrap">
            {/* Mode toggle pills */}
            <div className="flex items-center gap-1 flex-shrink-0">
              <button
                onClick={() => setVideoMode('i2v')}
                className="px-3 py-1.5 rounded-full text-[11px] font-medium transition-all"
                style={videoMode === 'i2v' ? {
                  background: 'rgba(245,158,11,0.18)',
                  border: '1px solid rgba(245,158,11,0.40)',
                  color: 'rgba(253,230,138,0.95)',
                } : {
                  background: 'var(--color-bg-glass-strong)',
                  border: '1px solid var(--color-border-subtle)',
                  color: 'rgba(255,255,255,0.40)',
                }}
              >
                Img → Video
              </button>
              {supportsT2V && (
                <button
                  onClick={() => setVideoMode('ttv')}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-medium transition-all"
                  style={videoMode === 'ttv' ? {
                    background: 'rgba(239,68,68,0.14)',
                    border: '1px solid rgba(239,68,68,0.35)',
                    color: 'rgba(252,165,165,0.95)',
                  } : {
                    background: 'var(--color-bg-glass-strong)',
                    border: '1px solid var(--color-border-subtle)',
                    color: 'rgba(255,255,255,0.40)',
                  }}
                >
                  Text → Clip
                  <span className="text-[9px] font-bold px-1 py-px rounded" style={{ background: 'rgba(239,68,68,0.18)', color: 'rgba(252,165,165,0.80)' }}>Exp</span>
                </button>
              )}
            </div>

            {/* Divider */}
            <div className="w-px h-4 mx-1 flex-shrink-0" style={{ background: 'var(--color-border-subtle)' }} />

            {/* Model pill */}
            <ModelPill
              models={currentModels}
              value={currentModel}
              onChange={videoMode === 'i2v' ? setI2vModel : setT2vModel}
              accent="amber"
            />

            {/* Spacer */}
            <div className="flex-1" />

            {/* Generate button */}
            {!isActive ? (
              <>
                <button
                  onClick={handleGenerate}
                  disabled={isActive || !generateGate.ok}
                  title={!generateGate.ok ? generateGate.reason : 'Generate'}
                  className="flex items-center gap-2 px-5 py-2 rounded-full text-[13px] font-semibold transition-all disabled:opacity-35 flex-shrink-0"
                  style={{
                    background: 'linear-gradient(135deg, #d97706, #dc2626)',
                    color: 'white',
                    boxShadow: '0 0 20px rgba(217,119,6,0.35)',
                  }}
                >
                  <Video size={14} />
                  Generate
                </button>
                {!generateGate.ok && (
                  <p className="text-[11px] text-amber-300/70 mt-1.5 text-center">{generateGate.reason}</p>
                )}
              </>
            ) : (
              <button
                onClick={() => {
                  if (!activeJobId) return
                  cancelJob(activeJobId)
                  setJob(j => j ? { ...j, status: 'cancelled' } : j)
                }}
                className="flex items-center gap-2 px-5 py-2 rounded-full text-[13px] font-semibold transition-all flex-shrink-0"
                style={{
                  background: 'rgba(239,68,68,0.12)',
                  border: '1px solid rgba(239,68,68,0.25)',
                  color: 'rgba(252,165,165,0.85)',
                }}
              >
                <div className="w-3.5 h-3.5 rounded-full border-2 border-amber-400/30 border-t-amber-400/90 animate-spin" />
                Cancel
              </button>
            )}
          </div>
        </div>
      </div>

      {/* History strip */}
      <HistoryStrip jobs={historyJobs} type="video" activeJobId={activeJobId} onSelect={handleSelectHistory} onDelete={handleDeleteHistory} />
    </>
  )
}

// ── Page root ──────────────────────────────────────────────────────────────────

export default function FlowCreate() {
  const [tab,      setTab     ] = useState('image')
  const [provider, setProvider] = useState('higgsfield')
  const [hasKey,   setHasKey  ] = useState(true)  // optimistic default

  const refreshKey = useCallback(() => {
    getProviderStatus().then(s => {
      setHasKey(provider === 'falai' ? s.falai : s.higgsfield)
    }).catch(() => {})
  }, [provider])

  useEffect(() => { refreshKey() }, [refreshKey])

  return (
    <div
      className="flex flex-col h-full gap-4 py-4"
      style={{
        background: '#080910',
        minHeight: 0,
      }}
    >
      {/* ── Thin header bar ── */}
      <div className="flex items-center justify-between px-6 flex-shrink-0">
        {/* Logo + provider switcher */}
        <div className="flex items-center gap-2.5">
          <Wand2 size={18} className="text-violet-400/80" />
          <span className="text-[15px] font-semibold tracking-tight text-white/85">Flow Create</span>
          {/* Provider toggle */}
          <div
            className="flex items-center gap-0.5 p-0.5 rounded-full ml-1"
            style={{ background: 'var(--color-bg-glass)', border: '1px solid var(--color-bg-glass-strong)' }}
          >
            {[
              { id: 'higgsfield', label: 'Higgsfield' },
              { id: 'falai',      label: 'Fal.ai'     },
            ].map(p => (
              <button
                key={p.id}
                onClick={() => setProvider(p.id)}
                className="px-2.5 py-1 rounded-full text-[10px] font-medium transition-all"
                style={provider === p.id ? {
                  background: 'rgba(139,92,246,0.22)',
                  border: '1px solid rgba(139,92,246,0.35)',
                  color: 'rgba(196,181,253,0.90)',
                } : {
                  color: 'rgba(255,255,255,0.30)',
                }}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        {/* Tab switcher */}
        <div
          className="flex items-center gap-1 p-1 rounded-full"
          style={{ background: 'var(--color-bg-glass)', border: '1px solid var(--color-bg-glass-strong)' }}
        >
          {[
            { id: 'image', label: 'Image', Icon: Image },
            { id: 'video', label: 'Video', Icon: Video, beta: true },
          ].map(({ id, label, Icon, beta }) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className="flex items-center gap-1.5 px-4 py-1.5 rounded-full text-[12px] font-medium transition-all"
              style={tab === id ? {
                background: 'rgba(255,255,255,0.09)',
                border: '1px solid rgba(255,255,255,0.12)',
                color: 'rgba(255,255,255,0.90)',
              } : {
                color: 'rgba(255,255,255,0.35)',
              }}
            >
              <Icon size={13} />
              {label}
              {beta && (
                <span
                  className="text-[8px] font-bold px-1.5 py-px rounded-full uppercase tracking-wide"
                  style={{ background: 'rgba(245,158,11,0.18)', border: '1px solid rgba(245,158,11,0.28)', color: 'rgba(253,230,138,0.75)' }}
                >
                  Beta
                </span>
              )}
            </button>
          ))}
        </div>
      </div>

      {/* ── Daemon status ── */}
      <div className="px-6 flex-shrink-0">
        <DaemonStatusPill feature="media generation" />
      </div>

      {/* ── How it works ── */}
      <div className="px-6 flex-shrink-0">
        <HowItWorks
          pageKey="flow-create"
          title="How Flow Create works"
          oneLiner="Generate images and video clips from a prompt — routed to Higgsfield or Fal.ai based on your provider selection."
          steps={[
            { icon: Settings2, title: 'Pick provider', body: 'Select Higgsfield (image-to-video) or Fal.ai (text-to-video or image generation) in the panel.' },
            { icon: Wand2,     title: 'Write prompt',  body: 'Describe what you want. For image-to-video, drop a source image first.' },
            { icon: Loader,    title: 'Render',        body: "Renders take 30s–5min. The result rehydrates if you reload the page — it won't be lost." },
            { icon: Download,  title: 'Save',          body: 'Download the clip or push it to My Documents for long-term storage.' },
          ]}
          caveats={[
            'Renders cost provider credits — check your API key balance before a long session.',
            'Output quality varies by prompt specificity and provider model version.',
          ]}
        />
      </div>

      {/* ── Content area ── */}
      {!hasKey ? (
        <div className="flex flex-col flex-1 min-h-0 px-6">
          <NoKeyPrompt provider={provider} />
        </div>
      ) : (
        <div className="flex flex-col flex-1 min-h-0 gap-4 overflow-hidden">
          {tab === 'image'
            ? <ImagePanel
                key={provider}
                provider={provider}
                imageModels={provider === 'falai' ? FAL_IMAGE_MODELS : IMAGE_MODELS}
              />
            : <VideoPanel key={provider} provider={provider} />}
        </div>
      )}

      {/* Shimmer keyframe */}
      <style>{`
        @keyframes shimmerSlide {
          0%   { background-position: 100% 0; }
          100% { background-position: -100% 0; }
        }
      `}</style>
    </div>
  )
}
