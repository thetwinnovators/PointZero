// src/pointzero/views/components/PainSolutionMap.jsx
import { useState, useRef, useEffect } from 'react'
import { Plus, X, Lightbulb, MapPin, Target } from 'lucide-react'
import StickyNote from './StickyNote.jsx'

// ── Column section header (Pain Points / Solutions) ─────────────────────────────
function SectionHeader({ icon: Icon, label, count, color }) {
  return (
    <div className="flex items-center gap-2 mb-3">
      <Icon size={12} className={color} aria-hidden="true" />
      <span className="text-[10px] font-semibold uppercase tracking-wider text-white/35">{label}</span>
      {count > 0 && <span className="text-[10px] text-white/20">{count}</span>}
    </div>
  )
}

// ── Arrow SVG overlay ─────────────────────────────────────────────────────────

function ArrowOverlay({ paths }) {
  if (!paths || paths.length === 0) return null

  return (
    <svg
      style={{
        position: 'absolute',
        inset: 0,
        pointerEvents: 'none',
        overflow: 'visible',
        width: '100%',
        height: '100%',
      }}
    >
      <defs>
        <marker
          id="arrowhead"
          markerWidth="6"
          markerHeight="6"
          refX="3"
          refY="3"
          orient="auto"
          markerUnits="strokeWidth"
        >
          <polygon
            points="0 0, 6 3, 0 6"
            fill="rgba(99,102,241,0.55)"
          />
        </marker>
      </defs>

      {paths.map(({ id, x1, y1, x2, y2 }) => {
        // Cubic bezier — control points pull horizontally for a smooth S-curve
        const midX  = (x1 + x2) / 2
        const cpX1  = x1 - Math.abs(midX - x1) * 0.5
        const cpX2  = x2 + Math.abs(midX - x2) * 0.5
        const d     = `M ${x1} ${y1} C ${cpX1} ${y1}, ${cpX2} ${y2}, ${x2} ${y2}`

        return (
          <path
            key={id}
            d={d}
            fill="none"
            stroke="rgba(99,102,241,0.5)"
            strokeWidth="1.5"
            strokeDasharray="4 3"
            markerEnd="url(#arrowhead)"
          />
        )
      })}
    </svg>
  )
}

// ── Add pain card (inline form in a sticky-note modal) ───────────────────────

const SEVERITY_OPTIONS = ['critical', 'significant', 'minor']
const CATEGORY_OPTIONS = ['emotional', 'financial', 'time', 'risk', 'social', 'productivity']

// Pastel sticky-note colour palette
const NOTE_PALETTE = [
  { id: 'yellow', bg: '#fde68a', label: 'Yellow'  },
  { id: 'rose',   bg: '#fecdd3', label: 'Rose'    },
  { id: 'green',  bg: '#a7f3d0', label: 'Green'   },
  { id: 'blue',   bg: '#bfdbfe', label: 'Blue'    },
  { id: 'purple', bg: '#e9d5ff', label: 'Lavender'},
  { id: 'pink',   bg: '#fbcfe8', label: 'Pink'    },
  { id: 'sky',    bg: '#bae6fd', label: 'Sky'     },
  { id: 'lime',   bg: '#d9f99d', label: 'Lime'    },
]

function AddPainCard({ onAdd }) {
  const [open,        setOpen]        = useState(false)
  const [title,       setTitle]       = useState('')
  const [description, setDescription] = useState('')
  const [severity,    setSeverity]    = useState('significant')
  const [category,    setCategory]    = useState('emotional')
  const [persona,     setPersona]     = useState('')
  const [noteColor,   setNoteColor]   = useState(NOTE_PALETTE[0].bg)  // default yellow

  function reset() {
    setTitle(''); setDescription(''); setSeverity('significant')
    setCategory('emotional'); setPersona(''); setNoteColor(NOTE_PALETTE[0].bg)
  }
  function handleClose() { setOpen(false); reset() }

  useEffect(() => {
    if (!open) return
    function onKey(e) { if (e.key === 'Escape') handleClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  function handleSubmit(e) {
    e.preventDefault()
    if (!title.trim()) return
    onAdd({
      id:              `pp_u${Date.now()}`,
      title:           title.trim(),
      description:     description.trim() || null,
      severity,
      category,
      affectedPersona: persona.trim() || null,
      noteColor:       noteColor !== NOTE_PALETTE[0].bg ? noteColor : undefined,
    })
    handleClose()
  }

  return (
    <>
      {/* Placeholder card — same min-height as a sticky note */}
      <div
        onClick={() => setOpen(true)}
        className="relative p-3 min-h-[100px] rounded-sm cursor-pointer transition-all duration-200 flex flex-col items-center justify-center gap-2"
        style={{ border: '2px dashed rgba(156,163,175,0.35)', background: 'rgba(255,255,255,0.04)' }}
        onMouseEnter={(e) => { e.currentTarget.style.borderColor = 'rgba(156,163,175,0.6)' }}
        onMouseLeave={(e) => { e.currentTarget.style.borderColor = 'rgba(156,163,175,0.35)' }}
      >
        <Plus size={18} className="text-white/25" />
        <span className="text-[11px] text-white/25 select-none">Add pain point</span>
      </div>

      {/* Modal form */}
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-6"
          style={{ background: 'rgba(0,0,0,0.72)', backdropFilter: 'blur(6px)' }}
          onClick={handleClose}
        >
          <div
            className="relative w-full max-w-md rounded-md shadow-2xl p-6"
            style={{ background: noteColor, transform: 'rotate(-0.5deg)', border: '1px solid rgba(0,0,0,0.18)', transition: 'background 0.2s' }}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              onClick={handleClose}
              className="absolute top-3 right-3 text-gray-500 hover:text-gray-800 transition-colors"
              aria-label="Close"
            >
              <X size={18} strokeWidth={2} />
            </button>

            <div className="text-[14px] font-bold text-gray-700 mb-4">New Pain Point</div>

            <form onSubmit={handleSubmit} className="flex flex-col gap-3">
              {/* Title */}
              <div>
                <label className="text-[11px] font-semibold text-gray-600 block mb-1">
                  Title <span className="text-rose-500">*</span>
                </label>
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Too much manual work"
                  className="w-full px-3 py-2 rounded-md text-[13px] text-gray-800 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-gray-400/50"
                  style={{ background: 'rgba(255,255,255,0.65)', border: '1px solid rgba(0,0,0,0.15)' }}
                  autoFocus
                  required
                />
              </div>

              {/* Description */}
              <div>
                <label className="text-[11px] font-semibold text-gray-600 block mb-1">Description</label>
                <textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Optional detail…"
                  rows={2}
                  className="w-full px-3 py-2 rounded-md text-[13px] text-gray-800 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-gray-400/50 resize-none"
                  style={{ background: 'rgba(255,255,255,0.65)', border: '1px solid rgba(0,0,0,0.15)' }}
                />
              </div>

              {/* Severity + Category */}
              <div className="flex gap-3">
                <div className="flex-1">
                  <label className="text-[11px] font-semibold text-gray-600 block mb-1">Severity</label>
                  <select
                    value={severity}
                    onChange={(e) => setSeverity(e.target.value)}
                    className="w-full px-3 py-2 rounded-md text-[12px] text-gray-800 focus:outline-none capitalize"
                    style={{ background: 'rgba(255,255,255,0.65)', border: '1px solid rgba(0,0,0,0.15)' }}
                  >
                    {SEVERITY_OPTIONS.map((o) => (
                      <option key={o} value={o} className="capitalize">{o.charAt(0).toUpperCase() + o.slice(1)}</option>
                    ))}
                  </select>
                </div>
                <div className="flex-1">
                  <label className="text-[11px] font-semibold text-gray-600 block mb-1">Category</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full px-3 py-2 rounded-md text-[12px] text-gray-800 focus:outline-none capitalize"
                    style={{ background: 'rgba(255,255,255,0.65)', border: '1px solid rgba(0,0,0,0.15)' }}
                  >
                    {CATEGORY_OPTIONS.map((o) => (
                      <option key={o} value={o} className="capitalize">{o.charAt(0).toUpperCase() + o.slice(1)}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Persona */}
              <div>
                <label className="text-[11px] font-semibold text-gray-600 block mb-1">Affected Persona</label>
                <input
                  value={persona}
                  onChange={(e) => setPersona(e.target.value)}
                  placeholder="e.g. Freelance designer"
                  className="w-full px-3 py-2 rounded-md text-[13px] text-gray-800 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-gray-400/50"
                  style={{ background: 'rgba(255,255,255,0.65)', border: '1px solid rgba(0,0,0,0.15)' }}
                />
              </div>

              {/* Colour picker */}
              <div>
                <label className="text-[11px] font-semibold text-gray-600 block mb-1.5">Note Colour</label>
                <div className="flex gap-2 flex-wrap">
                  {NOTE_PALETTE.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      title={c.label}
                      onClick={() => setNoteColor(c.bg)}
                      className="w-6 h-6 rounded-full transition-transform hover:scale-110 focus:outline-none"
                      style={{
                        background:  c.bg,
                        border:      noteColor === c.bg ? '2.5px solid rgba(0,0,0,0.5)' : '1.5px solid rgba(0,0,0,0.18)',
                        boxShadow:   noteColor === c.bg ? '0 0 0 2px rgba(0,0,0,0.2)' : 'none',
                        transform:   noteColor === c.bg ? 'scale(1.18)' : 'scale(1)',
                      }}
                      aria-pressed={noteColor === c.bg}
                    />
                  ))}
                </div>
              </div>

              {/* Actions */}
              <div className="flex gap-2 mt-1">
                <button
                  type="submit"
                  disabled={!title.trim()}
                  className="flex-1 py-2 rounded-lg text-[13px] font-semibold transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                  style={{ background: 'rgba(31,41,55,0.85)', color: '#fff' }}
                >
                  Add Pain Point
                </button>
                <button
                  type="button"
                  onClick={handleClose}
                  className="px-4 py-2 rounded-lg text-[13px] font-medium text-gray-600 hover:bg-gray-200/50 transition-colors"
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  )
}

// ── Solution card ─────────────────────────────────────────────────────────────

function SolutionCard({ solution, onMouseEnter, onMouseLeave }) {
  if (!solution) return null

  const { id, title, pitch, mechanism, v1Scope, successSignal, addressesPainIds = [] } = solution

  return (
    <div
      data-solution-id={id}
      className="glass-panel p-4 mb-3 rounded-xl cursor-default"
      style={{ boxShadow: 'inset 0 1px 0 var(--color-bg-glass-strong)' }}
      onMouseEnter={() => onMouseEnter && onMouseEnter(id)}
      onMouseLeave={() => onMouseLeave && onMouseLeave()}
    >
      <div className="text-[13px] font-semibold text-white/90 mb-1">{title}</div>
      {pitch && (
        <div className="text-[12px] text-indigo-300/80 mb-2 italic">{pitch}</div>
      )}
      {mechanism && (
        <div className="text-[12px] text-white/55 mb-2">{mechanism}</div>
      )}
      {v1Scope && (
        <div className="text-[11px] font-medium text-teal-400/80">
          ✓ {v1Scope}
        </div>
      )}
      {successSignal && (
        <div className="flex items-start gap-1.5 mt-1.5 text-[11px] text-amber-300/75">
          <Target size={10} className="mt-0.5 flex-shrink-0" aria-hidden="true" />
          <span>
            <span className="font-medium text-amber-300/85">Success signal:</span> {successSignal}
          </span>
        </div>
      )}
      {addressesPainIds.length > 0 && (
        <div className="flex flex-wrap gap-1 mt-2">
          {addressesPainIds.map((pid) => (
            <span
              key={pid}
              className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-300/80 border border-indigo-500/20"
            >
              {pid}
            </span>
          ))}
        </div>
      )}
    </div>
  )
}

// ── Add solution card ─────────────────────────────────────────────────────────

function AddSolutionCard({ onAdd, existingPainIds = [] }) {
  const [open,        setOpen]        = useState(false)
  const [title,       setTitle]       = useState('')
  const [pitch,       setPitch]       = useState('')
  const [mechanism,   setMechanism]   = useState('')
  const [v1Scope,     setV1Scope]     = useState('')
  const [painRefs,    setPainRefs]    = useState('')

  function reset() {
    setTitle(''); setPitch(''); setMechanism(''); setV1Scope(''); setPainRefs('')
  }
  function handleClose() { setOpen(false); reset() }

  useEffect(() => {
    if (!open) return
    function onKey(e) { if (e.key === 'Escape') handleClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  function handleSubmit(e) {
    e.preventDefault()
    if (!title.trim()) return
    // Parse pain ID references (comma or space separated)
    const addressesPainIds = painRefs
      .split(/[\s,]+/)
      .map((s) => s.trim())
      .filter(Boolean)
    onAdd({
      id:    `sc_u${Date.now()}`,
      title: title.trim(),
      pitch: pitch.trim() || null,
      mechanism:         mechanism.trim() || null,
      v1Scope:           v1Scope.trim() || null,
      addressesPainIds,
    })
    handleClose()
  }

  return (
    <>
      {/* "Add solution" button below the solution list */}
      <div
        onClick={() => setOpen(true)}
        className="glass-panel p-4 rounded-xl cursor-pointer transition-all duration-200 flex items-center gap-3 group"
        style={{ border: '1px dashed rgba(99,102,241,0.25)', background: 'rgba(99,102,241,0.04)' }}
        onMouseEnter={(e) => { e.currentTarget.style.borderColor = 'rgba(99,102,241,0.45)' }}
        onMouseLeave={(e) => { e.currentTarget.style.borderColor = 'rgba(99,102,241,0.25)' }}
      >
        <div
          className="w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0"
          style={{ background: 'rgba(99,102,241,0.12)', border: '1px solid rgba(99,102,241,0.25)' }}
        >
          <Plus size={13} className="text-indigo-400" />
        </div>
        <div>
          <div className="text-[12px] font-semibold text-white/55 group-hover:text-white/75 transition-colors">Add a solution</div>
          <div className="text-[10px] text-white/25">Describe a concept that addresses one or more pain points</div>
        </div>
      </div>

      {/* Modal form */}
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-6"
          style={{ background: 'rgba(0,0,0,0.75)', backdropFilter: 'blur(6px)' }}
          onClick={handleClose}
        >
          <div
            className="relative w-full max-w-lg rounded-2xl shadow-2xl p-6"
            style={{ background: 'rgba(12,12,22,0.97)', border: '1px solid rgba(99,102,241,0.25)', boxShadow: '0 24px 80px rgba(0,0,0,0.6), 0 0 0 1px rgba(99,102,241,0.15)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              onClick={handleClose}
              className="absolute top-4 right-4 text-white/25 hover:text-white/60 transition-colors"
              aria-label="Close"
            >
              <X size={17} strokeWidth={2} />
            </button>

            {/* Header */}
            <div className="flex items-center gap-2.5 mb-5">
              <div className="w-8 h-8 rounded-xl flex items-center justify-center" style={{ background: 'rgba(99,102,241,0.15)', border: '1px solid rgba(99,102,241,0.3)' }}>
                <Lightbulb size={14} className="text-indigo-400" />
              </div>
              <div className="text-[15px] font-bold text-white/85">New Solution Concept</div>
            </div>

            <form onSubmit={handleSubmit} className="flex flex-col gap-3.5">
              {/* Title */}
              <div>
                <label className="text-[11px] font-semibold text-white/45 block mb-1.5">
                  Name <span className="text-rose-400">*</span>
                </label>
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. SmartBudget AI"
                  className="w-full px-3 py-2.5 rounded-lg text-[13px] text-white/85 placeholder-white/20 focus:outline-none focus:ring-1 focus:ring-indigo-500/50"
                  style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.1)' }}
                  autoFocus
                  required
                />
              </div>

              {/* Pitch */}
              <div>
                <label className="text-[11px] font-semibold text-white/45 block mb-1.5">One-line pitch</label>
                <input
                  value={pitch}
                  onChange={(e) => setPitch(e.target.value)}
                  placeholder="e.g. Personalised debt payoff plan in 60 seconds"
                  className="w-full px-3 py-2.5 rounded-lg text-[13px] text-white/85 placeholder-white/20 focus:outline-none focus:ring-1 focus:ring-indigo-500/50"
                  style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.1)' }}
                />
              </div>

              {/* Mechanism */}
              <div>
                <label className="text-[11px] font-semibold text-white/45 block mb-1.5">How it works</label>
                <textarea
                  value={mechanism}
                  onChange={(e) => setMechanism(e.target.value)}
                  placeholder="Brief description of the core mechanism…"
                  rows={2}
                  className="w-full px-3 py-2.5 rounded-lg text-[13px] text-white/85 placeholder-white/20 focus:outline-none focus:ring-1 focus:ring-indigo-500/50 resize-none"
                  style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.1)' }}
                />
              </div>

              {/* V1 scope */}
              <div>
                <label className="text-[11px] font-semibold text-white/45 block mb-1.5">v1 scope</label>
                <input
                  value={v1Scope}
                  onChange={(e) => setV1Scope(e.target.value)}
                  placeholder="e.g. Expense tracking and goal-setting"
                  className="w-full px-3 py-2.5 rounded-lg text-[13px] text-white/85 placeholder-white/20 focus:outline-none focus:ring-1 focus:ring-indigo-500/50"
                  style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.1)' }}
                />
              </div>

              {/* Pain IDs */}
              {existingPainIds.length > 0 && (
                <div>
                  <label className="text-[11px] font-semibold text-white/45 block mb-1.5">Addresses pain IDs</label>
                  <input
                    value={painRefs}
                    onChange={(e) => setPainRefs(e.target.value)}
                    placeholder={existingPainIds.slice(0, 4).join(', ') + '…'}
                    className="w-full px-3 py-2.5 rounded-lg text-[13px] text-white/85 placeholder-white/20 focus:outline-none focus:ring-1 focus:ring-indigo-500/50 font-mono"
                    style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.1)' }}
                  />
                  <div className="flex flex-wrap gap-1 mt-2">
                    {existingPainIds.map((pid) => (
                      <button
                        key={pid}
                        type="button"
                        onClick={() => {
                          const current = painRefs.split(/[\s,]+/).map(s => s.trim()).filter(Boolean)
                          if (current.includes(pid)) {
                            setPainRefs(current.filter(p => p !== pid).join(', '))
                          } else {
                            setPainRefs([...current, pid].join(', '))
                          }
                        }}
                        className="text-[10px] px-1.5 py-0.5 rounded transition-colors"
                        style={{
                          background: painRefs.includes(pid) ? 'rgba(99,102,241,0.25)' : 'rgba(99,102,241,0.1)',
                          border: `1px solid ${painRefs.includes(pid) ? 'rgba(99,102,241,0.5)' : 'rgba(99,102,241,0.2)'}`,
                          color: painRefs.includes(pid) ? 'rgba(165,180,252,0.9)' : 'rgba(165,180,252,0.5)',
                        }}
                      >
                        {pid}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Actions */}
              <div className="flex gap-2 mt-1">
                <button
                  type="submit"
                  disabled={!title.trim()}
                  className="flex-1 py-2.5 rounded-xl text-[13px] font-semibold transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                  style={{ background: 'linear-gradient(135deg, rgba(99,102,241,0.8) 0%, rgba(139,92,246,0.8) 100%)', color: 'rgba(255,255,255,0.92)', border: '1px solid rgba(99,102,241,0.4)' }}
                >
                  Add Solution
                </button>
                <button
                  type="button"
                  onClick={handleClose}
                  className="px-5 py-2.5 rounded-xl text-[13px] font-medium text-white/35 hover:text-white/60 transition-colors"
                  style={{ border: '1px solid rgba(255,255,255,0.08)' }}
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  )
}

// ── Main component ────────────────────────────────────────────────────────────

export default function PainSolutionMap({ stage2, stage3, onPainClick, onAddPain, onAddSolution }) {
  const containerRef      = useRef(null)
  const [arrowPaths, setArrowPaths]           = useState([])
  const [hoveredSolutionId, setHoveredSolutionId] = useState(null)

  // Derive which pain IDs are highlighted from the currently hovered solution
  const highlightedPainIds = (() => {
    if (!hoveredSolutionId || !stage3) return new Set()
    const solution = stage3.find((s) => s.id === hoveredSolutionId)
    return solution ? new Set(solution.addressesPainIds || []) : new Set()
  })()

  // Compute arrow paths whenever data or layout changes
  useEffect(() => {
    function computeArrows() {
      if (!containerRef.current) return
      const container     = containerRef.current
      const containerRect = container.getBoundingClientRect()
      const paths         = []

      for (const solution of (stage3 || [])) {
        const solutionEl = container.querySelector(`[data-solution-id="${solution.id}"]`)
        if (!solutionEl) continue
        const sRect = solutionEl.getBoundingClientRect()

        for (const painId of (solution.addressesPainIds || [])) {
          const painEl = container.querySelector(`[data-pain-id="${painId}"]`)
          if (!painEl) continue
          const pRect = painEl.getBoundingClientRect()

          // Arrow from left edge of solution card to right edge of pain note
          const x1 = sRect.left - containerRect.left
          const y1 = sRect.top  - containerRect.top  + sRect.height / 2
          const x2 = pRect.right - containerRect.left
          const y2 = pRect.top   - containerRect.top  + pRect.height / 2

          paths.push({ id: `${solution.id}-${painId}`, x1, y1, x2, y2 })
        }
      }
      setArrowPaths(paths)
    }

    computeArrows()
    const ro = new ResizeObserver(computeArrows)
    if (containerRef.current) ro.observe(containerRef.current)
    return () => ro.disconnect()
  }, [stage2, stage3])

  // ── Empty states ────────────────────────────────────────────────────────────

  const hasPains     = Array.isArray(stage2) && stage2.length > 0
  const hasSolutions = stage3 && stage3.length > 0
  const showPainCol  = hasPains || !!onAddPain

  if (!showPainCol && !hasSolutions) {
    return (
      <div className="text-[13px] text-white/40 text-center py-10">
        No pain points or solutions yet.
      </div>
    )
  }

  // ── Render ──────────────────────────────────────────────────────────────────

  return (
    <div>
      {/* Two-column map */}
      <div
        ref={containerRef}
        className="relative flex flex-col md:flex-row gap-14"
      >
        {/* Arrow overlay — absolutely positioned over the container */}
        <ArrowOverlay paths={arrowPaths} />

        {/* Left column: pain notes grid (40%) */}
        {showPainCol && (
          <div className="md:w-[40%] w-full">
            <SectionHeader icon={MapPin} label="Pain Points" count={Array.isArray(stage2) ? stage2.length : 0} color="text-rose-400/70" />
            <div className="grid grid-cols-2 gap-3">
              {(Array.isArray(stage2) ? stage2 : []).map((painPoint) => (
                <StickyNote
                  key={painPoint.id}
                  painPoint={painPoint}
                  isHighlighted={highlightedPainIds.has(painPoint.id)}
                  isDimmed={hoveredSolutionId !== null && !highlightedPainIds.has(painPoint.id)}
                  onClick={onPainClick || (() => {})}
                />
              ))}
              {onAddPain && <AddPainCard onAdd={onAddPain} />}
            </div>
          </div>
        )}

        {/* Right column: solution cards (60%) */}
        <div className="md:w-[60%] w-full">
          <SectionHeader icon={Lightbulb} label="Solutions" count={hasSolutions ? stage3.length : 0} color="text-indigo-400/70" />
          {hasSolutions ? (
            stage3.map((solution) => (
              <SolutionCard
                key={solution.id}
                solution={solution}
                onMouseEnter={(sid) => setHoveredSolutionId(sid)}
                onMouseLeave={() => setHoveredSolutionId(null)}
              />
            ))
          ) : (
            !onAddSolution && (
              <div className="text-[13px] text-white/40 text-center py-8">
                No solutions defined yet.
              </div>
            )
          )}
          {onAddSolution && (
            <AddSolutionCard
              onAdd={onAddSolution}
              existingPainIds={(Array.isArray(stage2) ? stage2 : []).map((p) => p.id)}
            />
          )}
        </div>
      </div>

      {/* Buildable Concept summary — shown only when solutions exist */}
      {hasSolutions && (
        <div
          className="glass-panel p-5 mt-6 rounded-xl"
          style={{ borderColor: 'rgba(99,102,241,0.2)' }}
        >
          <div className="text-[11px] uppercase tracking-wider text-indigo-400/60 mb-2">
            Buildable Concept — v1
          </div>
          <div className="text-[13px] text-white/70">
            {stage3.map((s) => s.title).join(' · ')}
          </div>
        </div>
      )}
    </div>
  )
}
