// src/components/create/FlowCreatePanel.jsx
import { useEffect, useRef, useState, useMemo } from 'react'
import { createPortal } from 'react-dom'
import { X, Image, Video, Download, RotateCcw, AlertCircle, Settings2, Clock } from 'lucide-react'
import { generateImage as svcGenerateImage, getJobStatus } from '../../lib/mediaGeneration.js'
import { loadJobs, getLastDoneJob, makeThumbnailFromImage, updateJob } from '../../lib/generationHistory.js'
import { HF_CONFIG, onHfTokenChange } from '../../lib/hfConfig.js'

// ── Constants ─────────────────────────────────────────────────────────────────

const IMAGE_MODELS = [
  { id: 'black-forest-labs/FLUX.1-schnell', label: 'FLUX.1-schnell · fast',    default: true },
  { id: 'black-forest-labs/FLUX.1-dev',     label: 'FLUX.1-dev · best quality'               },
  { id: 'stabilityai/stable-diffusion-xl-base-1.0', label: 'Stable Diffusion XL'             },
]

const ASPECT_RATIOS = [
  { id: '1:1',  label: '1:1',  width: 1024, height: 1024 },
  { id: '16:9', label: '16:9', width: 1024, height: 576  },
  { id: '9:16', label: '9:16', width: 576,  height: 1024 },
]

// ── Shimmer skeleton ──────────────────────────────────────────────────────────

function Shimmer({ className = '' }) {
  return (
    <div
      className={`rounded-xl animate-pulse ${className}`}
      style={{ background: 'linear-gradient(90deg, rgba(255,255,255,0.04) 25%, rgba(255,255,255,0.07) 50%, rgba(255,255,255,0.04) 75%)', backgroundSize: '200% 100%' }}
    />
  )
}

// ── History strip ─────────────────────────────────────────────────────────────

function HistoryStrip({ jobs, activeJobId, onSelect, type }) {
  if (jobs.length === 0) return null

  return (
    <div className="flex-shrink-0 border-t border-white/[0.06] pt-2 pb-1">
      <p className="text-[9px] text-white/20 uppercase tracking-wide px-1 mb-1.5">History</p>
      <div className="flex gap-1.5 overflow-x-auto pb-1" style={{ scrollbarWidth: 'none' }}>
        {jobs.map(job => (
          <button
            key={job.id}
            onClick={() => onSelect(job)}
            className="flex-shrink-0 relative rounded-lg overflow-hidden transition-opacity"
            style={{
              width: 52, height: 52,
              outline: job.id === activeJobId ? '2px solid rgba(139,92,246,0.7)' : 'none',
              outlineOffset: 1,
            }}
            title={job.prompt}
          >
            {job.thumbnailUrl ? (
              <img src={job.thumbnailUrl} alt="" className="w-full h-full object-cover" />
            ) : (
              <div className="w-full h-full bg-white/[0.05] flex items-center justify-center">
                {type === 'video' ? <Video size={16} className="text-white/20" /> : <Image size={16} className="text-white/20" />}
              </div>
            )}
            {/* Video play overlay */}
            {type === 'video' && job.thumbnailUrl && (
              <div className="absolute inset-0 flex items-center justify-center bg-black/20">
                <div className="w-4 h-4 rounded-full bg-white/40 flex items-center justify-center">
                  <div style={{ width: 0, height: 0, borderStyle: 'solid', borderWidth: '4px 0 4px 7px', borderColor: 'transparent transparent transparent white', marginLeft: 1 }} />
                </div>
              </div>
            )}
            {job.status === 'error' && (
              <div className="absolute inset-0 bg-red-900/40 flex items-center justify-center">
                <AlertCircle size={14} className="text-red-400" />
              </div>
            )}
          </button>
        ))}
      </div>
    </div>
  )
}

// ── No-token prompt ───────────────────────────────────────────────────────────

function NoTokenPrompt() {
  return (
    <div className="flex flex-col items-center justify-center flex-1 gap-3 text-center px-6">
      <Settings2 size={24} className="text-white/15" />
      <div>
        <p className="text-[12px] text-white/50 font-medium">HuggingFace token required</p>
        <p className="text-[11px] text-white/25 mt-1 leading-relaxed">
          Open <span className="text-white/45">Settings ⚙</span> and paste your{' '}
          <code className="font-mono text-white/40">hf_…</code> READ token.
        </p>
      </div>
    </div>
  )
}

// ── Image Tab ─────────────────────────────────────────────────────────────────

function ImageTab() {
  const [_initJob]                    = useState(() => getLastDoneJob('image'))
  const [prompt,      setPrompt     ] = useState(() => _initJob?.prompt ?? '')
  const [model,       setModel      ] = useState(() => _initJob?.model || IMAGE_MODELS[0].id)
  const [ratio,       setRatio      ] = useState(ASPECT_RATIOS[0].id)
  const [activeJobId, setActiveJobId] = useState(() => _initJob?.id ?? null)
  const [job,         setJob        ] = useState(() => _initJob?.id ? getJobStatus(_initJob.id) : null)
  const [generating,  setGenerating ] = useState(false)

  const historyJobs = useMemo(
    () => loadJobs()
      .filter(j => j.type === 'image' && (j.status === 'done' || j.status === 'error'))
      .reverse()
      .slice(0, 20),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [job?.status]  // recompute when active job transitions state
  )

  const isActive = job?.status === 'queued' || job?.status === 'generating'

  // Poll while active
  useEffect(() => {
    if (!isActive || !activeJobId) return
    const id = setInterval(() => {
      const updated = getJobStatus(activeJobId)
      if (updated) setJob(updated)
    }, 2000)
    return () => clearInterval(id)
  }, [isActive, activeJobId])

  // Generate thumbnail once job is done
  useEffect(() => {
    if (job?.status === 'done' && job.id && job.resultUrl && !job.thumbnailUrl) {
      makeThumbnailFromImage(job.resultUrl).then(thumb => {
        if (thumb) updateJob(job.id, { thumbnailUrl: thumb })
      })
    }
  }, [job?.status, job?.resultUrl])

  async function handleGenerate() {
    const trimmed = prompt.trim()
    if (!trimmed || generating) return
    const { width, height } = ASPECT_RATIOS.find(r => r.id === ratio)
    setGenerating(true)
    try {
      const newJob = await svcGenerateImage({ prompt: trimmed, model, width, height })
      setActiveJobId(newJob.id)
      setJob(newJob)
    } catch (err) {
      // busy or no_token — show inline
      setJob({ status: 'error', error: err.message ?? 'Could not start generation.' })
    } finally {
      setGenerating(false)
    }
  }

  function handleSelectHistory(histJob) {
    setActiveJobId(histJob.id)
    setJob(histJob)
    if (histJob.prompt) setPrompt(histJob.prompt)
    if (histJob.model) setModel(histJob.model)
  }

  function handleDownload() {
    if (!job?.resultUrl) return
    const a = document.createElement('a')
    a.href = job.resultUrl
    a.download = `flowcreate-${job.id.slice(0, 8)}.jpg`
    a.click()
  }

  function handleRetry() {
    handleGenerate()
  }

  const busy = isActive || generating

  return (
    <div className="flex flex-col h-full gap-3">
      {/* Prompt */}
      <textarea
        value={prompt}
        onChange={e => setPrompt(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) handleGenerate() }}
        placeholder="Describe the image… (Ctrl+Enter to generate)"
        rows={3}
        className="w-full resize-none rounded-xl px-3 py-2.5 text-[12px] text-white/80 placeholder:text-white/20 outline-none transition-colors"
        style={{
          background: 'rgba(255,255,255,0.04)',
          border: '1px solid rgba(255,255,255,0.09)',
        }}
        onFocus={e => { e.target.style.borderColor = 'rgba(139,92,246,0.4)' }}
        onBlur={e => { e.target.style.borderColor = 'rgba(255,255,255,0.09)' }}
      />

      {/* Model picker */}
      <select
        value={model}
        onChange={e => setModel(e.target.value)}
        className="w-full rounded-lg px-2.5 py-1.5 text-[11px] text-white/70 outline-none"
        style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.09)' }}
      >
        {IMAGE_MODELS.map(m => (
          <option key={m.id} value={m.id} style={{ background: '#0a0c18' }}>{m.label}</option>
        ))}
      </select>

      {/* Aspect ratio */}
      <div className="flex gap-1.5">
        {ASPECT_RATIOS.map(r => (
          <button
            key={r.id}
            onClick={() => setRatio(r.id)}
            className={`flex-1 py-1.5 rounded-lg text-[10px] font-medium transition-colors border ${
              ratio === r.id
                ? 'text-violet-300/90 border-violet-500/40 bg-violet-500/12'
                : 'text-white/30 border-white/[0.08] hover:text-white/55'
            }`}
          >
            {r.label}
          </button>
        ))}
      </div>

      {/* Generate button */}
      <button
        onClick={handleGenerate}
        disabled={busy || !prompt.trim()}
        className="w-full py-2 rounded-xl text-[12px] font-semibold transition-all disabled:opacity-40 flex items-center justify-center gap-2"
        style={{
          background: busy ? 'rgba(139,92,246,0.1)' : 'linear-gradient(135deg, rgba(139,92,246,0.28), rgba(99,102,241,0.22))',
          border: '1px solid rgba(139,92,246,0.35)',
          color: 'rgba(196,181,253,0.9)',
          boxShadow: busy ? 'none' : '0 0 16px rgba(139,92,246,0.15)',
        }}
      >
        {busy ? (
          <>
            <div className="w-3 h-3 rounded-full border-2 border-violet-400/40 border-t-violet-400/90 animate-spin" />
            Generating…
          </>
        ) : (
          <>
            <Image size={13} />
            Generate Image
          </>
        )}
      </button>

      {/* Result area */}
      <div className="flex-1 min-h-0 flex flex-col gap-2">
        {isActive && (
          <Shimmer className="flex-1 min-h-[200px]" />
        )}

        {job?.status === 'done' && job.resultUrl && !isActive && (
          <>
            <div className="rounded-xl overflow-hidden border border-white/[0.07]" style={{ background: 'rgba(255,255,255,0.02)' }}>
              <img
                src={job.resultUrl}
                alt={job.prompt}
                className="w-full h-auto block"
                style={{ maxHeight: 280, objectFit: 'contain' }}
              />
            </div>
            <p className="text-[10px] text-white/25 px-0.5 leading-relaxed line-clamp-2">{job.prompt}</p>
            <div className="flex gap-2">
              <button
                onClick={handleDownload}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] text-white/60 hover:text-white/90 bg-white/[0.05] hover:bg-white/[0.09] transition-colors border border-white/[0.08]"
              >
                <Download size={11} /> Download
              </button>
              <button
                onClick={handleRetry}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] text-white/60 hover:text-white/90 bg-white/[0.05] hover:bg-white/[0.09] transition-colors border border-white/[0.08]"
              >
                <RotateCcw size={11} /> Retry
              </button>
            </div>
          </>
        )}

        {/* Expired — resultUrl is null after reload */}
        {job?.status === 'done' && !job.resultUrl && !isActive && (
          <div className="rounded-xl border border-white/[0.07] p-4 flex flex-col items-center gap-3 text-center" style={{ background: 'rgba(255,255,255,0.02)' }}>
            <Clock size={20} className="text-white/15" />
            <div>
              <p className="text-[11px] text-white/40">Image expired after reload</p>
              <p className="text-[10px] text-white/20 mt-0.5 leading-relaxed line-clamp-2">{job.prompt}</p>
            </div>
            <button
              onClick={handleRetry}
              className="px-3 py-1.5 rounded-lg text-[11px] text-violet-300/80 bg-violet-500/10 border border-violet-500/25 hover:bg-violet-500/18 transition-colors"
            >
              Re-run this prompt
            </button>
          </div>
        )}

        {job?.status === 'error' && (
          <div className="flex items-start gap-2 rounded-xl px-3 py-2.5 text-[11px] text-rose-300/80 border border-rose-500/20 bg-rose-500/[0.07]">
            <AlertCircle size={12} className="flex-shrink-0 mt-0.5" />
            <span className="leading-relaxed">{job.error}</span>
          </div>
        )}

        {!job && !generating && (
          <div className="flex-1 flex flex-col items-center justify-center gap-2 text-center py-8">
            <Image size={24} className="text-white/10" />
            <p className="text-[11px] text-white/20 leading-relaxed">
              Enter a prompt and hit Generate.<br />FLUX.1-schnell produces results in ~5–10 seconds.
            </p>
          </div>
        )}
      </div>

      {/* History strip */}
      <HistoryStrip jobs={historyJobs} type="image" activeJobId={activeJobId} onSelect={handleSelectHistory} />
    </div>
  )
}

// ── Main panel ────────────────────────────────────────────────────────────────

export default function FlowCreatePanel({ open, onClose, tab, onTabChange }) {
  const panelRef = useRef(null)

  useEffect(() => {
    if (!open) return
    function onKey(e) { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  const [hasToken, setHasToken] = useState(() => Boolean(HF_CONFIG.token))
  useEffect(() => {
    return onHfTokenChange(token => setHasToken(Boolean(token)))
  }, [])

  return createPortal(
    <>
      {open && <div className="fixed inset-0 z-[79] bg-black/30" onClick={onClose} />}

      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label="Flow Create"
        className={`fixed inset-y-0 right-0 z-[80] flex flex-col w-full sm:w-[380px] transition-transform duration-300 ease-out ${
          open ? 'translate-x-0' : 'translate-x-full'
        }`}
        style={{
          background: 'linear-gradient(160deg, rgba(12,14,26,0.98) 0%, rgba(6,8,16,0.99) 100%)',
          backdropFilter: 'blur(40px) saturate(160%)',
          WebkitBackdropFilter: 'blur(40px) saturate(160%)',
          borderLeft: '1px solid rgba(255,255,255,0.08)',
          boxShadow: '-8px 0 32px rgba(0,0,0,0.50)',
        }}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-white/[0.07] flex-shrink-0">
          <span className="text-[13px] font-semibold text-white/80 tracking-tight">Flow Create</span>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-white/30 hover:text-white/70 hover:bg-white/[0.06] transition-colors"
          >
            <X size={14} />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-white/[0.07] flex-shrink-0">
          {[
            { id: 'image', label: 'Image', Icon: Image, beta: false },
            { id: 'video', label: 'Video', Icon: Video, beta: true  },
          ].map(({ id, label, Icon, beta }) => (
            <button
              key={id}
              onClick={() => onTabChange(id)}
              className={`flex-1 flex items-center justify-center gap-1.5 py-2.5 text-[11px] font-medium transition-colors border-b-2 ${
                tab === id
                  ? 'border-violet-500 text-white/80'
                  : 'border-transparent text-white/30 hover:text-white/55'
              }`}
            >
              <Icon size={12} />
              {label}
              {beta && (
                <span className="text-[9px] font-bold px-1 py-px rounded bg-amber-500/20 border border-amber-400/30 text-amber-300/80 uppercase tracking-wide">
                  Beta
                </span>
              )}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto flex flex-col min-h-0 p-3">
          {!hasToken ? (
            <NoTokenPrompt />
          ) : tab === 'image' ? (
            <ImageTab />
          ) : (
            <div className="flex flex-col items-center justify-center flex-1 gap-2 text-center">
              <Video size={22} className="text-white/15" />
              <p className="text-[11px] text-white/25">Video generation coming in the next task.</p>
            </div>
          )}
        </div>
      </div>
    </>,
    document.body
  )
}
