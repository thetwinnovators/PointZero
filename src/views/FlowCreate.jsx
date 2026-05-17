// src/views/FlowCreate.jsx
// Dedicated full-page Flow Create experience — two-column desktop layout.
import { useEffect, useRef, useState, useMemo } from 'react'
import { Image, Video, Download, RotateCcw, AlertCircle, Wand2 } from 'lucide-react'
import { generateImage, generateVideo, getJobStatus, cancelJob } from '../lib/mediaGeneration.js'
import { loadJobs, getLastDoneJob, getActiveJob, makeThumbnailFromImage, makeThumbnailFromVideo, updateJob } from '../lib/generationHistory.js'
import { HF_CONFIG, onHfTokenChange } from '../lib/hfConfig.js'
import { FAL_CONFIG, onFalKeyChange } from '../lib/falConfig.js'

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

const VIDEO_I2V_MODELS = [
  { id: 'fal-ai/wan/v2.1/1.3b/image-to-video', label: 'Wan 2.1 I2V · fast'    },
  { id: 'fal-ai/wan/v2.1/14b/image-to-video',  label: 'Wan 2.1 I2V · quality' },
]

const VIDEO_T2V_MODELS = [
  { id: 'fal-ai/wan/v2.1/1.3b/text-to-video', label: 'Wan 2.1 T2V · fast'    },
  { id: 'fal-ai/wan/v2.1/14b/text-to-video',  label: 'Wan 2.1 T2V · quality' },
]

// ── Shimmer skeleton ──────────────────────────────────────────────────────────

function Shimmer({ className = '' }) {
  return (
    <div
      className={`rounded-2xl animate-pulse ${className}`}
      style={{
        background: 'linear-gradient(90deg, rgba(255,255,255,0.04) 25%, rgba(255,255,255,0.07) 50%, rgba(255,255,255,0.04) 75%)',
        backgroundSize: '200% 100%',
      }}
    />
  )
}

// ── History strip ─────────────────────────────────────────────────────────────

function HistoryStrip({ jobs, activeJobId, onSelect, type }) {
  if (jobs.length === 0) return null
  return (
    <div className="border-t border-white/[0.06] pt-3 pb-2">
      <p className="text-[10px] text-white/20 uppercase tracking-wide mb-2">History</p>
      <div className="flex gap-2 overflow-x-auto pb-1" style={{ scrollbarWidth: 'none' }}>
        {jobs.map(job => (
          <button
            key={job.id}
            onClick={() => onSelect(job)}
            className="flex-shrink-0 relative rounded-xl overflow-hidden transition-opacity hover:opacity-80"
            style={{
              width: 64, height: 64,
              outline: job.id === activeJobId ? '2px solid rgba(139,92,246,0.7)' : 'none',
              outlineOffset: 2,
            }}
            title={job.prompt}
          >
            {job.thumbnailUrl ? (
              <img src={job.thumbnailUrl} alt="" className="w-full h-full object-cover" />
            ) : (
              <div className="w-full h-full flex items-center justify-center" style={{ background: 'rgba(255,255,255,0.05)' }}>
                {type === 'video' ? <Video size={18} className="text-white/20" /> : <Image size={18} className="text-white/20" />}
              </div>
            )}
            {type === 'video' && job.thumbnailUrl && (
              <div className="absolute inset-0 flex items-center justify-center bg-black/20">
                <div className="w-5 h-5 rounded-full bg-white/40 flex items-center justify-center">
                  <div style={{ width: 0, height: 0, borderStyle: 'solid', borderWidth: '5px 0 5px 9px', borderColor: 'transparent transparent transparent white', marginLeft: 1 }} />
                </div>
              </div>
            )}
            {job.status === 'error' && (
              <div className="absolute inset-0 bg-red-900/40 flex items-center justify-center">
                <AlertCircle size={16} className="text-red-400" />
              </div>
            )}
          </button>
        ))}
      </div>
    </div>
  )
}

// ── No-token prompts ──────────────────────────────────────────────────────────

function NoTokenPrompt() {
  return (
    <div className="flex flex-col items-center justify-center flex-1 gap-4 text-center py-16">
      <Wand2 size={32} className="text-white/10" />
      <div>
        <p className="text-[14px] text-white/50 font-medium">HuggingFace token required</p>
        <p className="text-[13px] text-white/30 mt-1.5 leading-relaxed">
          Open <span className="text-white/50">Settings ⚙</span> and paste your{' '}
          <code className="font-mono text-white/40">hf_…</code> READ token.
        </p>
      </div>
    </div>
  )
}

function NoFalKeyPrompt() {
  return (
    <div className="flex flex-col items-center justify-center flex-1 gap-4 text-center py-16">
      <Wand2 size={32} className="text-white/10" />
      <div>
        <p className="text-[14px] text-white/50 font-medium">Fal.ai key required for video</p>
        <p className="text-[13px] text-white/30 mt-1.5 leading-relaxed">
          Open <span className="text-white/50">Settings ⚙</span> and paste your{' '}
          <code className="font-mono text-white/40">fal_…</code> API key.{' '}
          <a
            href="https://fal.ai/dashboard/keys"
            target="_blank"
            rel="noopener noreferrer"
            className="text-violet-400/70 hover:text-violet-400 transition-colors"
          >
            Get one free →
          </a>
        </p>
      </div>
    </div>
  )
}

// ── Image panel ───────────────────────────────────────────────────────────────

function ImagePanel() {
  const [initJob]                     = useState(() => getLastDoneJob('image'))
  const [prompt,      setPrompt     ] = useState(() => initJob?.prompt ?? '')
  const [model,       setModel      ] = useState(() => initJob?.model || IMAGE_MODELS[0].id)
  const [ratio,       setRatio      ] = useState(ASPECT_RATIOS[0].id)
  const [activeJobId, setActiveJobId] = useState(() => initJob?.id ?? null)
  const [job,         setJob        ] = useState(() => initJob?.id ? getJobStatus(initJob.id) : null)
  const [generating,  setGenerating ] = useState(false)
  const textareaRef = useRef(null)

  const historyJobs = useMemo(
    () => loadJobs()
      .filter(j => j.type === 'image' && (j.status === 'done' || j.status === 'error'))
      .reverse()
      .slice(0, 30),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [job?.status]
  )

  const isActive = job?.status === 'queued' || job?.status === 'generating'
  const busy = isActive || generating

  // Poll while active
  useEffect(() => {
    if (!isActive || !activeJobId) return
    const id = setInterval(() => {
      const updated = getJobStatus(activeJobId)
      if (updated) setJob(updated)
    }, 2000)
    return () => clearInterval(id)
  }, [isActive, activeJobId])

  // Thumbnail
  useEffect(() => {
    if (job?.status === 'done' && job.id && job.resultUrl && !job.thumbnailUrl) {
      makeThumbnailFromImage(job.resultUrl).then(thumb => {
        if (thumb) updateJob(job.id, { thumbnailUrl: thumb })
      })
    }
  }, [job?.status, job?.resultUrl])

  // Auto-grow textarea
  useEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [prompt])

  async function handleGenerate() {
    const trimmed = prompt.trim()
    if (!trimmed || busy) return
    const { width, height } = ASPECT_RATIOS.find(r => r.id === ratio)
    setGenerating(true)
    try {
      const newJob = await generateImage({ prompt: trimmed, model, width, height })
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
    <div className="flex flex-col lg:flex-row gap-6 flex-1 min-h-0">
      {/* LEFT — controls */}
      <div className="flex flex-col gap-4 lg:w-[340px] flex-shrink-0">
        {/* Prompt */}
        <div>
          <label className="block text-[11px] text-white/40 uppercase tracking-wide mb-1.5">Prompt</label>
          <textarea
            ref={textareaRef}
            value={prompt}
            onChange={e => setPrompt(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) handleGenerate() }}
            placeholder="Describe the image you want to generate…"
            rows={4}
            className="w-full resize-none rounded-xl px-4 py-3 text-sm text-white/80 placeholder:text-white/20 outline-none transition-colors overflow-hidden"
            style={{
              background: 'rgba(255,255,255,0.04)',
              border: '1px solid rgba(255,255,255,0.09)',
              minHeight: 100,
            }}
            onFocus={e  => { e.target.style.borderColor = 'rgba(139,92,246,0.5)' }}
            onBlur={e   => { e.target.style.borderColor = 'rgba(255,255,255,0.09)' }}
          />
        </div>

        {/* Model */}
        <div>
          <label className="block text-[11px] text-white/40 uppercase tracking-wide mb-1.5">Model</label>
          <select
            value={model}
            onChange={e => setModel(e.target.value)}
            className="w-full rounded-xl px-3 py-2.5 text-[13px] text-white/70 outline-none"
            style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.09)' }}
          >
            {IMAGE_MODELS.map(m => (
              <option key={m.id} value={m.id} style={{ background: '#0a0c18' }}>{m.label}</option>
            ))}
          </select>
        </div>

        {/* Aspect ratio */}
        <div>
          <label className="block text-[11px] text-white/40 uppercase tracking-wide mb-1.5">Aspect Ratio</label>
          <div className="flex gap-2">
            {ASPECT_RATIOS.map(r => (
              <button
                key={r.id}
                onClick={() => setRatio(r.id)}
                className={`flex-1 py-2 rounded-xl text-[12px] font-medium transition-colors border ${
                  ratio === r.id
                    ? 'text-violet-300 border-violet-500/50 bg-violet-500/12'
                    : 'text-white/35 border-white/[0.09] hover:text-white/60 hover:border-white/20'
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>

        {/* Generate button */}
        <button
          onClick={handleGenerate}
          disabled={busy || !prompt.trim()}
          className="w-full py-3 rounded-xl text-[13px] font-semibold transition-all disabled:opacity-40 flex items-center justify-center gap-2"
          style={{
            background: busy ? 'rgba(139,92,246,0.1)' : 'linear-gradient(135deg, rgba(139,92,246,0.32), rgba(99,102,241,0.26))',
            border: '1px solid rgba(139,92,246,0.40)',
            color: 'rgba(196,181,253,0.9)',
            boxShadow: busy ? 'none' : '0 0 20px rgba(139,92,246,0.18)',
          }}
        >
          {busy ? (
            <>
              <div className="w-4 h-4 rounded-full border-2 border-violet-400/40 border-t-violet-400/90 animate-spin" />
              Generating…
            </>
          ) : (
            <>
              <Image size={15} />
              Generate Image
            </>
          )}
        </button>
      </div>

      {/* RIGHT — result */}
      <div className="flex flex-col flex-1 min-w-0 gap-3">
        <div
          className="flex-1 rounded-2xl flex items-center justify-center overflow-hidden"
          style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.07)', minHeight: 320 }}
        >
          {isActive && <Shimmer className="w-full h-full min-h-[320px]" />}

          {job?.status === 'done' && job.resultUrl && !isActive && (
            <img
              src={job.resultUrl}
              alt={job.prompt}
              className="w-full h-full object-contain rounded-2xl"
            />
          )}

          {job?.status === 'done' && !job.resultUrl && !isActive && (
            <div className="flex flex-col items-center gap-3 text-center p-8">
              <p className="text-[13px] text-white/30">Image expired after reload</p>
              <button
                onClick={handleGenerate}
                className="px-4 py-2 rounded-xl text-[12px] text-violet-300/80 bg-violet-500/10 border border-violet-500/25 hover:bg-violet-500/18 transition-colors"
              >
                Re-run this prompt
              </button>
            </div>
          )}

          {job?.status === 'error' && (
            <div className="flex flex-col items-center gap-3 p-8 text-center">
              <AlertCircle size={24} className="text-rose-400/60" />
              <p className="text-[13px] text-rose-300/70 leading-relaxed max-w-sm">{job.error}</p>
            </div>
          )}

          {!job && !generating && (
            <div className="flex flex-col items-center gap-3 text-center p-8">
              <Image size={36} className="text-white/8" />
              <p className="text-[13px] text-white/20 leading-relaxed max-w-xs">
                Enter a prompt and hit Generate.<br />
                FLUX.1-schnell produces results in ~5–10 seconds.
              </p>
            </div>
          )}
        </div>

        {/* Download + prompt echo */}
        {job?.status === 'done' && job.resultUrl && (
          <div className="flex items-center gap-3">
            <button
              onClick={handleDownload}
              className="flex items-center gap-2 px-4 py-2 rounded-xl text-[12px] text-white/60 hover:text-white/90 bg-white/[0.05] hover:bg-white/[0.09] transition-colors border border-white/[0.09]"
            >
              <Download size={13} /> Download
            </button>
            <button
              onClick={handleGenerate}
              disabled={busy}
              className="flex items-center gap-2 px-4 py-2 rounded-xl text-[12px] text-white/60 hover:text-white/90 bg-white/[0.05] hover:bg-white/[0.09] transition-colors border border-white/[0.09] disabled:opacity-40"
            >
              <RotateCcw size={13} /> Retry
            </button>
            <p className="text-[11px] text-white/25 truncate flex-1">{job.prompt}</p>
          </div>
        )}
      </div>

      {/* History strip — spans full width on the right side */}
      <div className="lg:col-span-2 w-full">
        <HistoryStrip jobs={historyJobs} type="image" activeJobId={activeJobId} onSelect={handleSelectHistory} />
      </div>
    </div>
  )
}

// ── Video panel ───────────────────────────────────────────────────────────────

function VideoPanel() {
  const [initJob]                         = useState(() => getActiveJob('video') ?? getLastDoneJob('video'))
  const [videoMode,    setVideoMode      ] = useState('i2v')
  const [prompt,       setPrompt         ] = useState(() => initJob?.prompt ?? '')
  const [sourceImage,  setSourceImage    ] = useState(null)
  const [i2vModel,     setI2vModel       ] = useState(VIDEO_I2V_MODELS[0].id)
  const [t2vModel,     setT2vModel       ] = useState(VIDEO_T2V_MODELS[0].id)
  const [activeJobId,  setActiveJobId    ] = useState(() => initJob?.id ?? null)
  const [job,          setJob            ] = useState(() => initJob?.id ? getJobStatus(initJob.id) : null)
  const [startedAt,    setStartedAt      ] = useState(() => {
    const v = getActiveJob('video')
    return v ? v.createdAt : null
  })
  const [elapsed,      setElapsed        ] = useState(0)
  const dropRef = useRef(null)
  const textareaRef = useRef(null)

  const isActive = job?.status === 'queued' || job?.status === 'generating'

  useEffect(() => {
    if (!isActive || !activeJobId) return
    const id = setInterval(() => {
      const updated = getJobStatus(activeJobId)
      if (updated) setJob(updated)
    }, 2000)
    return () => clearInterval(id)
  }, [isActive, activeJobId])

  useEffect(() => {
    if (!isActive) { setElapsed(0); return }
    if (!startedAt) return
    const id = setInterval(() => setElapsed(Math.floor((Date.now() - startedAt) / 1000)), 1000)
    return () => clearInterval(id)
  }, [isActive, startedAt])

  useEffect(() => {
    if (job?.status === 'done' && job.id && job.resultUrl && !job.thumbnailUrl) {
      makeThumbnailFromVideo(job.resultUrl).then(thumb => {
        if (thumb) updateJob(job.id, { thumbnailUrl: thumb })
      })
    }
  }, [job?.status, job?.resultUrl])

  // Auto-grow textarea
  useEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [prompt])

  const historyJobs = useMemo(
    () => loadJobs()
      .filter(j => j.type === 'video' && (j.status === 'done' || j.status === 'error'))
      .reverse()
      .slice(0, 30),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [job?.status]
  )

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
      const newJob = await generateVideo({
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

  return (
    <div className="flex flex-col lg:flex-row gap-6 flex-1 min-h-0">
      {/* LEFT — controls */}
      <div className="flex flex-col gap-4 lg:w-[340px] flex-shrink-0">
        <p className="text-[11px] text-amber-300/50 italic">Short clips · experimental · 2–10 min</p>

        {/* Mode toggle */}
        <div>
          <label className="block text-[11px] text-white/40 uppercase tracking-wide mb-1.5">Mode</label>
          <div className="flex gap-2 p-1 rounded-xl" style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.07)' }}>
            <button
              onClick={() => setVideoMode('i2v')}
              className={`flex-1 py-2 rounded-lg text-[12px] font-medium transition-colors ${
                videoMode === 'i2v'
                  ? 'bg-amber-500/15 border border-amber-500/30 text-amber-300/90'
                  : 'text-white/30 hover:text-white/55'
              }`}
            >
              Image → Video
            </button>
            <button
              onClick={() => setVideoMode('ttv')}
              className={`flex-1 py-2 rounded-lg text-[12px] font-medium transition-colors ${
                videoMode === 'ttv'
                  ? 'bg-red-500/10 border border-red-400/25 text-red-300/80'
                  : 'text-white/30 hover:text-white/55'
              }`}
            >
              Text → Clip
              <span className="ml-1.5 text-[9px] font-bold px-1 py-px rounded bg-red-500/15 text-red-300/70 uppercase">Exp</span>
            </button>
          </div>
        </div>

        {/* Source image drop zone */}
        {videoMode === 'i2v' && (
          <div>
            <label className="block text-[11px] text-white/40 uppercase tracking-wide mb-1.5">Source Image</label>
            <div
              ref={dropRef}
              onDragOver={e => e.preventDefault()}
              onDrop={handleImageDrop}
              onClick={() => dropRef.current?.querySelector('input')?.click()}
              className="rounded-xl border-2 border-dashed border-white/[0.10] hover:border-violet-500/40 transition-colors cursor-pointer flex flex-col items-center justify-center gap-2 py-6"
              style={{ background: 'rgba(255,255,255,0.02)' }}
            >
              <input type="file" accept="image/*" className="hidden" onChange={handleImageDrop} />
              {sourceImage ? (
                <>
                  <img src={sourceImage.dataUrl} alt="" className="w-24 h-24 object-cover rounded-xl" />
                  <p className="text-[11px] text-white/35 max-w-[200px] truncate">{sourceImage.name}</p>
                  <button
                    onClick={e => { e.stopPropagation(); setSourceImage(null) }}
                    className="text-[11px] text-white/25 hover:text-white/55"
                  >
                    Remove
                  </button>
                </>
              ) : (
                <>
                  <Image size={24} className="text-white/15" />
                  <p className="text-[13px] text-white/25">Drop an image or click to choose</p>
                </>
              )}
            </div>
          </div>
        )}

        {/* Prompt */}
        <div>
          <label className="block text-[11px] text-white/40 uppercase tracking-wide mb-1.5">
            {videoMode === 'i2v' ? 'Motion Prompt' : 'Video Prompt'}
          </label>
          <textarea
            ref={textareaRef}
            value={prompt}
            onChange={e => setPrompt(e.target.value)}
            placeholder={videoMode === 'i2v' ? 'Camera slowly zooms in, bokeh background…' : 'Describe the video clip…'}
            rows={3}
            className="w-full resize-none rounded-xl px-4 py-3 text-sm text-white/80 placeholder:text-white/20 outline-none transition-colors overflow-hidden"
            style={{
              background: 'rgba(255,255,255,0.04)',
              border: '1px solid rgba(255,255,255,0.09)',
              minHeight: 80,
            }}
            onFocus={e  => { e.target.style.borderColor = 'rgba(245,158,11,0.45)' }}
            onBlur={e   => { e.target.style.borderColor = 'rgba(255,255,255,0.09)' }}
          />
        </div>

        {/* Model */}
        <div>
          <label className="block text-[11px] text-white/40 uppercase tracking-wide mb-1.5">Model</label>
          <select
            value={videoMode === 'i2v' ? i2vModel : t2vModel}
            onChange={e => videoMode === 'i2v' ? setI2vModel(e.target.value) : setT2vModel(e.target.value)}
            className="w-full rounded-xl px-3 py-2.5 text-[13px] text-white/70 outline-none"
            style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.09)' }}
          >
            {(videoMode === 'i2v' ? VIDEO_I2V_MODELS : VIDEO_T2V_MODELS).map(m => (
              <option key={m.id} value={m.id} style={{ background: '#0a0c18' }}>{m.label}</option>
            ))}
          </select>
        </div>

        {/* Active status bar */}
        {isActive && (
          <div className="rounded-xl px-4 py-3 flex items-center gap-3" style={{ background: 'rgba(245,158,11,0.07)', border: '1px solid rgba(245,158,11,0.18)' }}>
            <div className="w-4 h-4 rounded-full border-2 border-amber-400/40 border-t-amber-400/90 animate-spin flex-shrink-0" />
            <div className="flex-1 min-w-0">
              <p className="text-[12px] text-amber-300/80">Generating video… {fmtElapsed(elapsed)}</p>
              <p className="text-[10px] text-amber-300/40 mt-0.5">Typical wait: 2–10 min</p>
            </div>
            <button
              onClick={() => {
                if (!activeJobId) return
                cancelJob(activeJobId)
                setJob(j => j ? { ...j, status: 'cancelled' } : j)
              }}
              className="text-[11px] text-white/30 hover:text-white/60 flex-shrink-0"
            >
              Cancel
            </button>
          </div>
        )}

        {/* Generate button */}
        {!isActive && (
          <button
            onClick={handleGenerate}
            disabled={videoMode === 'i2v' ? !sourceImage : !prompt.trim()}
            className="w-full py-3 rounded-xl text-[13px] font-semibold transition-all disabled:opacity-40 flex items-center justify-center gap-2"
            style={{
              background: 'linear-gradient(135deg, rgba(245,158,11,0.26), rgba(239,68,68,0.18))',
              border: '1px solid rgba(245,158,11,0.40)',
              color: 'rgba(253,230,138,0.9)',
              boxShadow: '0 0 18px rgba(245,158,11,0.14)',
            }}
          >
            <Video size={15} />
            Generate Clip
          </button>
        )}
      </div>

      {/* RIGHT — result */}
      <div className="flex flex-col flex-1 min-w-0 gap-3">
        <div
          className="flex-1 rounded-2xl flex items-center justify-center overflow-hidden"
          style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.07)', minHeight: 320 }}
        >
          {isActive && <Shimmer className="w-full h-full min-h-[320px]" />}

          {job?.status === 'done' && job.resultUrl && (
            <video
              src={job.resultUrl}
              controls
              loop
              muted
              className="w-full h-full rounded-2xl"
              style={{ objectFit: 'contain' }}
            />
          )}

          {job?.status === 'done' && !job.resultUrl && (
            <div className="flex flex-col items-center gap-3 text-center p-8">
              <p className="text-[13px] text-white/30">Clip expired after reload</p>
              {videoMode === 'i2v' && !sourceImage ? (
                <p className="text-[12px] text-white/20">Re-add a source image to re-run.</p>
              ) : (
                <button onClick={handleGenerate} className="text-[12px] text-amber-300/70 hover:text-amber-300">Re-run</button>
              )}
            </div>
          )}

          {job?.status === 'cancelled' && (
            <p className="text-[13px] text-white/25">Generation cancelled.</p>
          )}

          {job?.status === 'error' && (
            <div className="flex flex-col items-center gap-3 p-8 text-center">
              <AlertCircle size={24} className="text-rose-400/60" />
              <p className="text-[13px] text-rose-300/70 leading-relaxed max-w-sm">{job.error}</p>
            </div>
          )}

          {!job && !isActive && (
            <div className="flex flex-col items-center gap-3 text-center p-8">
              <Video size={36} className="text-white/8" />
              <p className="text-[13px] text-white/20 leading-relaxed max-w-xs">
                Drop a source image, add a motion prompt,<br />and hit Generate Clip.
              </p>
            </div>
          )}
        </div>

        {/* Download below result */}
        {job?.status === 'done' && job.resultUrl && (
          <div className="flex items-center gap-3">
            <button
              onClick={handleDownload}
              className="flex items-center gap-2 px-4 py-2 rounded-xl text-[12px] text-white/60 hover:text-white/90 bg-white/[0.05] hover:bg-white/[0.09] transition-colors border border-white/[0.09]"
            >
              <Download size={13} /> Download
            </button>
            <p className="text-[11px] text-white/25 truncate flex-1">{job.prompt}</p>
          </div>
        )}
      </div>

      {/* History strip */}
      <div className="w-full">
        <HistoryStrip jobs={historyJobs} type="video" activeJobId={activeJobId} onSelect={handleSelectHistory} />
      </div>
    </div>
  )
}

// ── Page root ─────────────────────────────────────────────────────────────────

export default function FlowCreate() {
  const [tab, setTab] = useState('image')
  const [hasToken,  setHasToken ] = useState(() => Boolean(HF_CONFIG.token))
  const [hasFalKey, setHasFalKey] = useState(() => Boolean(FAL_CONFIG.key))

  useEffect(() => {
    const unsubHf  = onHfTokenChange(token => setHasToken(Boolean(token)))
    const unsubFal = onFalKeyChange(key    => setHasFalKey(Boolean(key)))
    return () => { unsubHf(); unsubFal() }
  }, [])

  return (
    <div className="flex flex-col h-full p-6 gap-6" style={{ minHeight: 0 }}>
      {/* Header */}
      <div className="flex items-center gap-3 flex-shrink-0">
        <Wand2 size={20} className="text-violet-400/70" />
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[color:var(--color-text-primary)]">Flow Create</h1>
          <p className="text-[12px] text-[color:var(--color-text-tertiary)] mt-0.5">Generate images and video clips with AI</p>
        </div>
      </div>

      {/* Tab switcher */}
      <div className="flex gap-1 p-1 rounded-xl w-fit flex-shrink-0" style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.07)' }}>
        {[
          { id: 'image', label: 'Image', Icon: Image, beta: false },
          { id: 'video', label: 'Video', Icon: Video, beta: true  },
        ].map(({ id, label, Icon, beta }) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={`flex items-center gap-2 px-5 py-2 rounded-lg text-[13px] font-medium transition-colors ${
              tab === id
                ? 'text-white bg-white/[0.07] border border-white/[0.10]'
                : 'text-white/35 hover:text-white/60'
            }`}
          >
            <Icon size={14} />
            {label}
            {beta && (
              <span className="text-[9px] font-bold px-1.5 py-px rounded bg-amber-500/20 border border-amber-400/30 text-amber-300/80 uppercase tracking-wide">
                Beta
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Content */}
      <div className="flex flex-col flex-1 min-h-0">
        {tab === 'image' ? (
          !hasToken ? <NoTokenPrompt /> : <ImagePanel />
        ) : (
          !hasFalKey ? <NoFalKeyPrompt /> : <VideoPanel />
        )}
      </div>
    </div>
  )
}
