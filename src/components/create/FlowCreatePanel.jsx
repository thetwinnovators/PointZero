// src/components/create/FlowCreatePanel.jsx
import { useEffect, useRef, useState, useMemo } from 'react'
import { createPortal } from 'react-dom'
import { X, Image, Video, Download, RotateCcw, AlertCircle, Settings2, Clock } from 'lucide-react'
import { generateImage as svcGenerateImage, generateVideo as svcGenerateVideo, getJobStatus, cancelJob } from '../../lib/mediaGeneration.js'
import { loadJobs, getLastDoneJob, getActiveJob, makeThumbnailFromImage, makeThumbnailFromVideo, updateJob } from '../../lib/generationHistory.js'
import { HF_CONFIG, onHfTokenChange } from '../../lib/hfConfig.js'
import { FAL_CONFIG, onFalKeyChange } from '../../lib/falConfig.js'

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

// Fal.ai model IDs — video generation routes through Fal.ai (not HuggingFace).
// The 1.3B variants are fast and cheap; 14B is higher quality but slower/costlier.
const VIDEO_I2V_MODELS = [
  { id: 'fal-ai/wan/v2.1/1.3b/image-to-video', label: 'Wan 2.1 I2V · fast'    },
  { id: 'fal-ai/wan/v2.1/14b/image-to-video',  label: 'Wan 2.1 I2V · quality' },
]

const VIDEO_T2V_MODELS = [
  { id: 'fal-ai/wan/v2.1/1.3b/text-to-video', label: 'Wan 2.1 T2V · fast' },
  { id: 'fal-ai/wan/v2.1/14b/text-to-video',  label: 'Wan 2.1 T2V · quality' },
]

function fmtElapsed(s) {
  const m = Math.floor(s / 60), sec = s % 60
  return m > 0 ? `${m}m ${sec}s` : `${sec}s`
}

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

function NoFalKeyPrompt() {
  return (
    <div className="flex flex-col items-center justify-center flex-1 gap-3 text-center px-6">
      <Settings2 size={24} className="text-white/15" />
      <div>
        <p className="text-[12px] text-white/50 font-medium">Fal.ai key required for video</p>
        <p className="text-[11px] text-white/25 mt-1 leading-relaxed">
          Open <span className="text-white/45">Settings ⚙</span> and paste your{' '}
          <code className="font-mono text-white/40">fal_…</code> API key.{' '}
          <a
            href="https://fal.ai/dashboard/keys"
            target="_blank"
            rel="noopener noreferrer"
            className="text-violet-400/60 hover:text-violet-400/90 transition-colors"
          >
            Get one free →
          </a>
        </p>
      </div>
    </div>
  )
}

// ── Image Tab ─────────────────────────────────────────────────────────────────

function ImageTab({ focusJobId, focusNonce }) {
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

  // Focus an externally-specified job (from chat command or GenerationCard)
  useEffect(() => {
    if (!focusJobId) return
    const j = getJobStatus(focusJobId)
    if (j) {
      setActiveJobId(j.id)
      setJob(j)
      if (j.prompt) setPrompt(j.prompt)
      if (j.model)  setModel(j.model)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusNonce])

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

// ── Video Tab ─────────────────────────────────────────────────────────────────

function VideoTab({ focusJobId, focusNonce }) {
  const [_initVideoJob]                   = useState(() => getActiveJob('video') ?? getLastDoneJob('video'))
  const [videoMode,    setVideoMode     ] = useState('i2v') // 'i2v' | 'ttv'
  const [showExp,      setShowExp       ] = useState(false)
  const [prompt,       setPrompt        ] = useState(() => _initVideoJob?.prompt ?? '')
  const [sourceImage,  setSourceImage   ] = useState(null)  // { dataUrl, name }
  const [i2vModel,     setI2vModel      ] = useState(VIDEO_I2V_MODELS[0].id)
  const [t2vModel,     setT2vModel      ] = useState(VIDEO_T2V_MODELS[0].id)
  const [activeJobId,  setActiveJobId   ] = useState(() => _initVideoJob?.id ?? null)
  const [job,          setJob           ] = useState(() => _initVideoJob?.id ? getJobStatus(_initVideoJob.id) : null)
  const [startedAt,    setStartedAt     ] = useState(() => {
    const v = getActiveJob('video')
    return v ? v.createdAt : null
  })
  const [elapsed,      setElapsed       ] = useState(0)
  const dropRef = useRef(null)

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

  // Elapsed timer
  useEffect(() => {
    if (!isActive) { setElapsed(0); return }
    if (!startedAt) return
    const id = setInterval(() => setElapsed(Math.floor((Date.now() - startedAt) / 1000)), 1000)
    return () => clearInterval(id)
  }, [isActive, startedAt])

  // Generate thumbnail once video job is done
  useEffect(() => {
    if (job?.status === 'done' && job.id && job.resultUrl && !job.thumbnailUrl) {
      makeThumbnailFromVideo(job.resultUrl).then(thumb => {
        if (thumb) updateJob(job.id, { thumbnailUrl: thumb })
      })
    }
  }, [job?.status, job?.resultUrl])

  // Memoize history jobs
  const historyJobs = useMemo(
    () => loadJobs()
      .filter(j => j.type === 'video' && (j.status === 'done' || j.status === 'error'))
      .reverse()
      .slice(0, 20),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [job?.status]
  )

  // Focus an externally-specified job (from chat command or GenerationCard)
  useEffect(() => {
    if (!focusJobId) return
    const j = getJobStatus(focusJobId)
    if (j) {
      setActiveJobId(j.id)
      setJob(j)
      if (j.prompt) setPrompt(j.prompt)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusNonce])

  function handleImageDrop(e) {
    e.preventDefault()
    const file = e.dataTransfer?.files?.[0] ?? e.target.files?.[0]
    if (!file || !file.type.startsWith('image/')) return
    const reader = new FileReader()
    reader.onload = () => setSourceImage({ dataUrl: reader.result, name: file.name })
    reader.readAsDataURL(file)
  }

  async function handleGenerate() {
    const trimmed = prompt.trim()
    const mode    = videoMode === 'i2v' ? 'image-to-video' : 'text-to-video'
    const model   = videoMode === 'i2v' ? i2vModel : t2vModel

    if (videoMode === 'i2v' && !sourceImage) return
    if (!trimmed && videoMode === 'ttv') return

    setStartedAt(Date.now())
    try {
      const newJob = await svcGenerateVideo({
        prompt: trimmed || '.',
        sourceImageUrl: sourceImage?.dataUrl ?? null,
        model,
        mode,
      })
      setActiveJobId(newJob.id)
      setJob(newJob)
    } catch (err) {
      setJob({ status: 'error', error: err.message ?? 'Could not start generation.' })
    }
  }

  function handleSelectHistory(histJob) {
    setActiveJobId(histJob.id)
    setJob(histJob)
    if (histJob.prompt) setPrompt(histJob.prompt)
  }

  function handleCancel() {
    if (!activeJobId) return
    cancelJob(activeJobId)
    setJob(j => j ? { ...j, status: 'cancelled' } : j)
  }

  function handleDownload() {
    if (!job?.resultUrl) return
    const a = document.createElement('a')
    a.href = job.resultUrl
    a.download = `flowcreate-video-${job.id.slice(0, 8)}.mp4`
    a.click()
  }

  return (
    <div className="flex flex-col h-full gap-3">
      {/* Beta subtitle */}
      <p className="text-[10px] text-amber-300/50 italic px-0.5">
        Short clips · image-to-video · experimental · 2–10 min
      </p>

      {/* Mode toggle */}
      <div className="flex gap-1.5 p-1 rounded-xl" style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.07)' }}>
        <button
          onClick={() => setVideoMode('i2v')}
          className={`flex-1 py-1.5 rounded-lg text-[11px] font-medium transition-colors ${
            videoMode === 'i2v'
              ? 'bg-amber-500/15 border border-amber-500/30 text-amber-300/90'
              : 'text-white/30 hover:text-white/55'
          }`}
        >
          Image → Video
        </button>
        {showExp && (
          <button
            onClick={() => setVideoMode('ttv')}
            className={`flex-1 py-1.5 rounded-lg text-[11px] font-medium transition-colors ${
              videoMode === 'ttv'
                ? 'bg-red-500/10 border border-red-400/25 text-red-300/80'
                : 'text-white/30 hover:text-white/55'
            }`}
          >
            Text → Clip
            <span className="ml-1.5 text-[8px] font-bold px-1 py-px rounded bg-red-500/15 text-red-300/70 uppercase">Exp</span>
          </button>
        )}
      </div>

      {/* Image → Video: source image drop zone */}
      {videoMode === 'i2v' && (
        <div
          ref={dropRef}
          onDragOver={e => e.preventDefault()}
          onDrop={handleImageDrop}
          onClick={() => dropRef.current?.querySelector('input')?.click()}
          className="rounded-xl border-2 border-dashed border-white/[0.10] hover:border-violet-500/35 transition-colors cursor-pointer flex flex-col items-center justify-center gap-2 py-4"
          style={{ background: 'rgba(255,255,255,0.02)' }}
        >
          <input type="file" accept="image/*" className="hidden" onChange={handleImageDrop} />
          {sourceImage ? (
            <>
              <img src={sourceImage.dataUrl} alt="" className="w-20 h-20 object-cover rounded-lg" />
              <p className="text-[10px] text-white/35 max-w-[180px] truncate">{sourceImage.name}</p>
              <button
                onClick={e => { e.stopPropagation(); setSourceImage(null) }}
                className="text-[10px] text-white/25 hover:text-white/55"
              >
                Remove
              </button>
            </>
          ) : (
            <>
              <Image size={20} className="text-white/15" />
              <p className="text-[11px] text-white/25">Drop an image or click to choose</p>
            </>
          )}
        </div>
      )}

      {/* Motion / text prompt */}
      <textarea
        value={prompt}
        onChange={e => setPrompt(e.target.value)}
        placeholder={videoMode === 'i2v' ? 'Motion prompt — e.g. "camera slowly zooms in"' : 'Describe the clip…'}
        rows={2}
        className="w-full resize-none rounded-xl px-3 py-2.5 text-[12px] text-white/80 placeholder:text-white/20 outline-none transition-colors"
        style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.09)' }}
        onFocus={e => { e.target.style.borderColor = 'rgba(245,158,11,0.35)' }}
        onBlur={e => { e.target.style.borderColor = 'rgba(255,255,255,0.09)' }}
      />

      {/* Model */}
      <select
        value={videoMode === 'i2v' ? i2vModel : t2vModel}
        onChange={e => videoMode === 'i2v' ? setI2vModel(e.target.value) : setT2vModel(e.target.value)}
        className="w-full rounded-lg px-2 py-1.5 text-[10px] text-white/65 outline-none"
        style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.09)' }}
      >
        {(videoMode === 'i2v' ? VIDEO_I2V_MODELS : VIDEO_T2V_MODELS).map(m => (
          <option key={m.id} value={m.id} style={{ background: '#0a0c18' }}>{m.label}</option>
        ))}
      </select>

      {/* Active status bar */}
      {isActive && (
        <div className="rounded-xl px-3 py-2.5 flex items-center gap-2" style={{ background: 'rgba(245,158,11,0.07)', border: '1px solid rgba(245,158,11,0.18)' }}>
          <div className="w-3 h-3 rounded-full border-2 border-amber-400/40 border-t-amber-400/90 animate-spin flex-shrink-0" />
          <div className="flex-1 min-w-0">
            <p className="text-[11px] text-amber-300/80">Generating video… {fmtElapsed(elapsed)}</p>
            <p className="text-[9px] text-amber-300/40 mt-0.5">Typical wait: 2–10 min</p>
          </div>
          <button onClick={handleCancel} className="text-[10px] text-white/30 hover:text-white/60 flex-shrink-0">Cancel</button>
        </div>
      )}

      {/* Generate / disabled-while-active button */}
      {!isActive && (
        <button
          onClick={handleGenerate}
          disabled={videoMode === 'i2v' ? !sourceImage : !prompt.trim()}
          className="w-full py-2 rounded-xl text-[12px] font-semibold transition-all disabled:opacity-40 flex items-center justify-center gap-2"
          style={{
            background: 'linear-gradient(135deg, rgba(245,158,11,0.22), rgba(239,68,68,0.16))',
            border: '1px solid rgba(245,158,11,0.35)',
            color: 'rgba(253,230,138,0.9)',
            boxShadow: '0 0 14px rgba(245,158,11,0.12)',
          }}
        >
          <Video size={13} />
          Generate Clip
        </button>
      )}

      {/* Result area */}
      <div className="flex-1 min-h-0 flex flex-col gap-2">
        {job?.status === 'done' && job.resultUrl && (
          <>
            <video
              src={job.resultUrl}
              controls
              loop
              muted
              className="w-full rounded-xl border border-white/[0.07]"
              style={{ maxHeight: 220 }}
            />
            <div className="flex gap-2">
              <button
                onClick={handleDownload}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] text-white/60 hover:text-white/90 bg-white/[0.05] hover:bg-white/[0.09] transition-colors border border-white/[0.08]"
              >
                <Download size={11} /> Download
              </button>
            </div>
          </>
        )}

        {job?.status === 'done' && !job.resultUrl && (
          <div className="rounded-xl border border-white/[0.07] p-4 flex flex-col items-center gap-2 text-center" style={{ background: 'rgba(255,255,255,0.02)' }}>
            <Clock size={18} className="text-white/15" />
            <p className="text-[11px] text-white/35">Clip expired after reload</p>
            {job.mode === 'image-to-video' && !sourceImage ? (
              <p className="text-[10px] text-white/20 leading-relaxed">Re-add a source image above to re-run this clip.</p>
            ) : (
              <button onClick={handleGenerate} className="text-[11px] text-amber-300/70 hover:text-amber-300/90">Re-run</button>
            )}
          </div>
        )}

        {job?.status === 'cancelled' && (
          <p className="text-[11px] text-white/25 text-center">Generation cancelled.</p>
        )}

        {job?.status === 'error' && (
          <div className="flex items-start gap-2 rounded-xl px-3 py-2.5 text-[11px] text-rose-300/80 border border-rose-500/20 bg-rose-500/[0.07]">
            <AlertCircle size={12} className="flex-shrink-0 mt-0.5" />
            <span className="leading-relaxed">{job.error}</span>
          </div>
        )}

        {!job && !isActive && (
          <div className="flex-1 flex flex-col items-center justify-center gap-2 text-center py-6">
            <Video size={22} className="text-white/10" />
            <p className="text-[11px] text-white/20 leading-relaxed">
              Drop a source image, add a motion prompt,<br />and hit Generate Clip.
            </p>
          </div>
        )}
      </div>

      {/* History strip */}
      <HistoryStrip jobs={historyJobs} type="video" activeJobId={activeJobId} onSelect={handleSelectHistory} />

      {/* Experimental toggle — tucked at the bottom */}
      <button
        onClick={() => setShowExp(v => !v)}
        className="text-[9px] text-white/15 hover:text-white/35 transition-colors self-start mt-auto"
      >
        {showExp ? '▾ Hide experimental modes' : '▸ Show experimental modes'}
      </button>
    </div>
  )
}

// ── Main panel ────────────────────────────────────────────────────────────────

export default function FlowCreatePanel({ open, onClose, tab, onTabChange, focusJob }) {
  const panelRef   = useRef(null)
  const dragStateRef = useRef(null)
  const [pos, setPos] = useState(() => ({ x: Math.max(0, window.innerWidth - 400), y: 70 }))
  const [dragging, setDragging] = useState(false)

  useEffect(() => {
    if (!open) return
    function onKey(e) { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  // Auto-switch tab when focusJob arrives
  useEffect(() => {
    if (focusJob?.tab && focusJob.tab !== tab) onTabChange(focusJob.tab)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusJob?.nonce])

  const [hasToken,  setHasToken ] = useState(() => Boolean(HF_CONFIG.token))
  const [hasFalKey, setHasFalKey] = useState(() => Boolean(FAL_CONFIG.key))
  useEffect(() => {
    const unsubHf  = onHfTokenChange(token => setHasToken(Boolean(token)))
    const unsubFal = onFalKeyChange(key    => setHasFalKey(Boolean(key)))
    return () => { unsubHf(); unsubFal() }
  }, [])

  function onHeaderMouseDown(e) {
    if (e.button !== 0) return
    e.preventDefault()
    dragStateRef.current = { startX: e.clientX - pos.x, startY: e.clientY - pos.y }
    setDragging(true)

    function onMouseMove(ev) {
      if (!dragStateRef.current) return
      setPos({
        x: Math.max(0, Math.min(window.innerWidth  - 380, ev.clientX - dragStateRef.current.startX)),
        y: Math.max(0, Math.min(window.innerHeight -  60, ev.clientY - dragStateRef.current.startY)),
      })
    }

    function onMouseUp() {
      dragStateRef.current = null
      setDragging(false)
      window.removeEventListener('mousemove', onMouseMove)
      window.removeEventListener('mouseup',   onMouseUp)
    }

    window.addEventListener('mousemove', onMouseMove)
    window.addEventListener('mouseup',   onMouseUp)
  }

  return createPortal(
    <div
      ref={panelRef}
      role="dialog"
      aria-modal="true"
      aria-label="Flow Create"
      style={{
        position: 'fixed',
        left: pos.x,
        top:  pos.y,
        width: 380,
        maxHeight: `calc(100vh - ${pos.y + 20}px)`,
        zIndex: 80,
        display: 'flex',
        flexDirection: 'column',
        background: 'linear-gradient(160deg, rgba(12,14,26,0.98) 0%, rgba(6,8,16,0.99) 100%)',
        backdropFilter: 'blur(40px) saturate(160%)',
        WebkitBackdropFilter: 'blur(40px) saturate(160%)',
        border: '1px solid rgba(255,255,255,0.10)',
        borderRadius: 16,
        boxShadow: '0 8px 40px rgba(0,0,0,0.60), 0 0 0 1px rgba(255,255,255,0.04)',
        opacity: open ? 1 : 0,
        transform: open ? 'scale(1)' : 'scale(0.95)',
        pointerEvents: open ? 'auto' : 'none',
        transition: 'opacity 0.2s ease, transform 0.2s ease',
        overflow: 'hidden',
      }}
    >
      {/* Header — drag handle */}
      <div
        onMouseDown={onHeaderMouseDown}
        className="flex items-center justify-between px-4 py-3 border-b border-white/[0.07] flex-shrink-0"
        style={{ cursor: dragging ? 'grabbing' : 'grab', userSelect: 'none' }}
      >
        <span className="text-[13px] font-semibold text-white/80 tracking-tight">Flow Create</span>
        <button
          onMouseDown={e => e.stopPropagation()}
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
        {tab === 'image' ? (
          !hasToken ? <NoTokenPrompt /> : (
            <ImageTab
              focusJobId={focusJob?.tab === 'image' ? focusJob?.id : null}
              focusNonce={focusJob?.nonce}
            />
          )
        ) : (
          !hasFalKey ? <NoFalKeyPrompt /> : (
            <VideoTab
              focusJobId={focusJob?.tab === 'video' ? focusJob?.id : null}
              focusNonce={focusJob?.nonce}
            />
          )
        )}
      </div>
    </div>,
    document.body
  )
}
