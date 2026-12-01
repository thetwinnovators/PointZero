// src/pointzero/views/components/PainSolutionMap.jsx
import { useState, useRef, useEffect } from 'react'
import { Plus, X, Lightbulb, MapPin, Target, Check } from 'lucide-react'
import StickyNote from './StickyNote.jsx'
import Button from '../../design/components/Button.jsx'
import { TextField, TextArea } from '../../design/components/Field.jsx'

const SELECT_CLASS = 'h-9 w-full rounded-md border border-ink-muted bg-page px-3 text-body text-ink focus-visible:outline-2 focus-visible:outline-focus'

// ── Column section header (Pain Points / Solutions) ─────────────────────────────
function SectionHeader({ icon: Icon, label, count }) {
  return (
    <div className="mb-3 flex items-center gap-2">
      <Icon size={14} strokeWidth={1.5} className="text-ink" aria-hidden="true" />
      <span className="text-caption font-semibold text-ink">{label}</span>
      {count > 0 && <span className="text-caption font-normal text-ink">{count}</span>}
    </div>
  )
}

// ── Arrow SVG overlay ─────────────────────────────────────────────────────────

function ArrowOverlay({ paths }) {
  if (!paths || paths.length === 0) return null

  return (
    <svg
      aria-hidden="true"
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
          <polygon points="0 0, 6 3, 0 6" className="fill-primary" />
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
            className="stroke-primary"
            strokeWidth="1.5"
            strokeDasharray="4 3"
            markerEnd="url(#arrowhead)"
          />
        )
      })}
    </svg>
  )
}

// ── Add pain card (inline form in a modal) ───────────────────────────────────

const SEVERITY_OPTIONS = ['critical', 'significant', 'minor']
const CATEGORY_OPTIONS = ['emotional', 'financial', 'time', 'risk', 'social', 'productivity']

// Note colour choices — design tokens only. `value` is what gets saved as
// noteColor (undefined = tinted by severity, as before).
const NOTE_PALETTE = [
  { id: 'auto',    value: undefined,                   label: 'By severity', cls: 'bg-page' },
  { id: 'subtle',  value: 'var(--color-subtle)',       label: 'Grey',        cls: 'bg-subtle' },
  { id: 'primary', value: 'var(--color-primary-tint)', label: 'Teal',        cls: 'bg-primary-tint' },
  { id: 'copilot', value: 'var(--color-copilot-tint)', label: 'Purple',      cls: 'bg-copilot-tint' },
  { id: 'build',   value: 'var(--color-build-tint)',   label: 'Green',       cls: 'bg-build-tint' },
  { id: 'park',    value: 'var(--color-park-tint)',    label: 'Sand',        cls: 'bg-park-tint' },
  { id: 'drop',    value: 'var(--color-drop-tint)',    label: 'Rose',        cls: 'bg-drop-tint' },
]

// Dialog panel; the backdrop (with its own anchor) is written by each caller.
function ModalPanel({ children, label }) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={label}
      className="relative max-h-full w-full max-w-lg overflow-y-auto rounded-md border border-line bg-page p-6 shadow-pop"
    >
      {children}
    </div>
  )
}

function backdropClose(onClose) {
  return (e) => { if (e.target === e.currentTarget) onClose() }
}

function AddPainCard({ onAdd }) {
  const [open,        setOpen]        = useState(false)
  const [title,       setTitle]       = useState('')
  const [description, setDescription] = useState('')
  const [severity,    setSeverity]    = useState('significant')
  const [category,    setCategory]    = useState('emotional')
  const [persona,     setPersona]     = useState('')
  const [noteColor,   setNoteColor]   = useState(NOTE_PALETTE[0].value)  // default: by severity

  function reset() {
    setTitle(''); setDescription(''); setSeverity('significant')
    setCategory('emotional'); setPersona(''); setNoteColor(NOTE_PALETTE[0].value)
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
      noteColor:       noteColor !== NOTE_PALETTE[0].value ? noteColor : undefined,
    })
    handleClose()
  }

  return (
    <>
      {/* Placeholder card — same min-height as a sticky note */}
      <button
        type="button"
        data-pz-id="analyse.ideation.add-pain"
        onClick={() => setOpen(true)}
        className="flex min-h-[100px] flex-col items-center justify-center gap-2 rounded-sm border border-dashed border-ink-muted bg-page p-3 text-ink transition-colors hover:bg-primary-tint"
      >
        <Plus size={16} strokeWidth={1.5} aria-hidden="true" />
        <span className="text-caption font-medium">Add pain point</span>
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-subtle p-6"
          data-pz-id="analyse.ideation.pain-backdrop"
          onClick={backdropClose(handleClose)}
        >
        <ModalPanel label="New pain point">
          <div className="absolute right-3 top-3">
            <Button pzId="analyse.ideation.pain-close" variant="tertiary" size="icon" icon={X} aria-label="Close" onClick={handleClose} />
          </div>

          <div className="mb-4 text-h3 text-ink">New pain point</div>

          <form onSubmit={handleSubmit} className="flex flex-col gap-3">
            <TextField
              pzId="analyse.ideation.pain-title"
              label="Title"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Too much manual work"
              autoFocus
            />

            <TextArea
              pzId="analyse.ideation.pain-description"
              label="Description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional detail…"
              rows={2}
            />

            <div className="flex gap-3">
              <div className="flex flex-1 flex-col gap-1.5">
                <label htmlFor="pz-pain-severity" className="text-caption text-ink">Severity</label>
                <select
                  id="pz-pain-severity"
                  data-pz-id="analyse.ideation.pain-severity"
                  value={severity}
                  onChange={(e) => setSeverity(e.target.value)}
                  className={SELECT_CLASS}
                >
                  {SEVERITY_OPTIONS.map((o) => (
                    <option key={o} value={o}>{o.charAt(0).toUpperCase() + o.slice(1)}</option>
                  ))}
                </select>
              </div>
              <div className="flex flex-1 flex-col gap-1.5">
                <label htmlFor="pz-pain-category" className="text-caption text-ink">Category</label>
                <select
                  id="pz-pain-category"
                  data-pz-id="analyse.ideation.pain-category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className={SELECT_CLASS}
                >
                  {CATEGORY_OPTIONS.map((o) => (
                    <option key={o} value={o}>{o.charAt(0).toUpperCase() + o.slice(1)}</option>
                  ))}
                </select>
              </div>
            </div>

            <TextField
              pzId="analyse.ideation.pain-persona"
              label="Affected persona"
              value={persona}
              onChange={(e) => setPersona(e.target.value)}
              placeholder="e.g. Freelance designer"
            />

            {/* Colour picker */}
            <div>
              <div className="mb-1.5 text-caption text-ink">Note colour</div>
              <div className="flex flex-wrap gap-2">
                {NOTE_PALETTE.map((c) => {
                  const selected = noteColor === c.value
                  return (
                    <button
                      key={c.id}
                      type="button"
                      data-pz-id="analyse.ideation.pain-color"
                      data-pz-entity-id={c.id}
                      title={c.label}
                      aria-label={c.label}
                      aria-pressed={selected}
                      onClick={() => setNoteColor(c.value)}
                      className={`flex h-8 w-8 items-center justify-center rounded-sm border text-ink ${c.cls} ${selected ? 'border-2 border-primary' : 'border-ink-muted'}`}
                    >
                      {selected && <Check size={14} strokeWidth={1.5} aria-hidden="true" />}
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="mt-1 flex gap-2">
              <Button pzId="analyse.ideation.pain-submit" variant="primary" type="submit" disabled={!title.trim()} className="flex-1">
                Add pain point
              </Button>
              <Button pzId="analyse.ideation.pain-cancel" variant="secondary" onClick={handleClose}>
                Cancel
              </Button>
            </div>
          </form>
        </ModalPanel>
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
      className="mb-3 cursor-default rounded-md border border-line bg-page p-4"
      onMouseEnter={() => onMouseEnter && onMouseEnter(id)}
      onMouseLeave={() => onMouseLeave && onMouseLeave()}
    >
      <div className="mb-1 text-body font-semibold text-ink">{title}</div>
      {pitch && (
        <div className="mb-2 text-body font-normal text-ink">{pitch}</div>
      )}
      {mechanism && (
        <div className="mb-2 text-caption font-normal text-ink">{mechanism}</div>
      )}
      {v1Scope && (
        <div className="flex items-start gap-1.5 text-caption font-medium text-ink">
          <Check size={14} strokeWidth={1.5} className="mt-px flex-shrink-0 text-build" aria-hidden="true" />
          <span>v1 scope: {v1Scope}</span>
        </div>
      )}
      {successSignal && (
        <div className="mt-1.5 flex items-start gap-1.5 text-caption font-normal text-ink">
          <Target size={14} strokeWidth={1.5} className="mt-px flex-shrink-0" aria-hidden="true" />
          <span>
            <span className="font-medium">Success signal:</span> {successSignal}
          </span>
        </div>
      )}
      {addressesPainIds.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">
          {addressesPainIds.map((pid) => (
            <span
              key={pid}
              className="rounded-xs border border-primary-soft bg-primary-tint px-1.5 py-0.5 text-caption font-normal text-ink"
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

  const selectedRefs = painRefs.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean)

  return (
    <>
      <button
        type="button"
        data-pz-id="analyse.ideation.add-solution"
        onClick={() => setOpen(true)}
        className="flex w-full items-center gap-3 rounded-md border border-dashed border-ink-muted bg-page p-4 text-left text-ink transition-colors hover:bg-primary-tint"
      >
        <Plus size={16} strokeWidth={1.5} className="flex-shrink-0" aria-hidden="true" />
        <span>
          <span className="block text-body font-medium">Add a solution</span>
          <span className="block text-caption font-normal">Describe a concept that addresses one or more pain points</span>
        </span>
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-subtle p-6"
          data-pz-id="analyse.ideation.solution-backdrop"
          onClick={backdropClose(handleClose)}
        >
        <ModalPanel label="New solution concept">
          <div className="absolute right-3 top-3">
            <Button pzId="analyse.ideation.solution-close" variant="tertiary" size="icon" icon={X} aria-label="Close" onClick={handleClose} />
          </div>

          <div className="mb-5 flex items-center gap-2">
            <Lightbulb size={16} strokeWidth={1.5} aria-hidden="true" />
            <div className="text-h3 text-ink">New solution concept</div>
          </div>

          <form onSubmit={handleSubmit} className="flex flex-col gap-3">
            <TextField
              pzId="analyse.ideation.solution-title"
              label="Name"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. SmartBudget AI"
              autoFocus
            />

            <TextField
              pzId="analyse.ideation.solution-pitch"
              label="One-line pitch"
              value={pitch}
              onChange={(e) => setPitch(e.target.value)}
              placeholder="e.g. Personalised debt payoff plan in 60 seconds"
            />

            <TextArea
              pzId="analyse.ideation.solution-mechanism"
              label="How it works"
              value={mechanism}
              onChange={(e) => setMechanism(e.target.value)}
              placeholder="Brief description of the core mechanism…"
              rows={2}
            />

            <TextField
              pzId="analyse.ideation.solution-scope"
              label="v1 scope"
              value={v1Scope}
              onChange={(e) => setV1Scope(e.target.value)}
              placeholder="e.g. Expense tracking and goal-setting"
            />

            {existingPainIds.length > 0 && (
              <div>
                <TextField
                  pzId="analyse.ideation.solution-pain-refs"
                  label="Addresses pain IDs"
                  value={painRefs}
                  onChange={(e) => setPainRefs(e.target.value)}
                  placeholder={existingPainIds.slice(0, 4).join(', ') + '…'}
                  className="font-mono"
                />
                <div className="mt-2 flex flex-wrap gap-1">
                  {existingPainIds.map((pid) => {
                    const selected = painRefs.includes(pid)
                    return (
                      <button
                        key={pid}
                        type="button"
                        data-pz-id="analyse.ideation.solution-pain-toggle"
                        data-pz-entity-id={pid}
                        aria-pressed={selected}
                        onClick={() => {
                          if (selectedRefs.includes(pid)) {
                            setPainRefs(selectedRefs.filter((p) => p !== pid).join(', '))
                          } else {
                            setPainRefs([...selectedRefs, pid].join(', '))
                          }
                        }}
                        className={`inline-flex h-8 items-center gap-1 rounded-xs border px-2 text-caption font-normal text-ink ${selected ? 'border-primary bg-primary-tint' : 'border-ink-muted bg-page'}`}
                      >
                        {selected && <Check size={14} strokeWidth={1.5} aria-hidden="true" />}
                        {pid}
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

            <div className="mt-1 flex gap-2">
              <Button pzId="analyse.ideation.solution-submit" variant="primary" type="submit" disabled={!title.trim()} className="flex-1">
                Add solution
              </Button>
              <Button pzId="analyse.ideation.solution-cancel" variant="secondary" onClick={handleClose}>
                Cancel
              </Button>
            </div>
          </form>
        </ModalPanel>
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
      <div className="py-10 text-center text-body text-ink">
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
        className="relative flex flex-col gap-14 md:flex-row"
      >
        {/* Arrow overlay — absolutely positioned over the container */}
        <ArrowOverlay paths={arrowPaths} />

        {/* Left column: pain notes grid (40%) */}
        {showPainCol && (
          <div className="w-full md:w-[40%]">
            <SectionHeader icon={MapPin} label="Pain points" count={Array.isArray(stage2) ? stage2.length : 0} />
            <div className="grid grid-cols-2 gap-3">
              {(Array.isArray(stage2) ? stage2 : []).map((painPoint) => (
                <StickyNote
                  data-pz-id="analyse.ideation.note"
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
        <div className="w-full md:w-[60%]">
          <SectionHeader icon={Lightbulb} label="Solutions" count={hasSolutions ? stage3.length : 0} />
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
              <div className="py-8 text-center text-body text-ink">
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
        <div className="mt-6 rounded-md border border-primary-soft bg-primary-tint p-5">
          <div className="mb-2 text-caption font-semibold text-ink">
            Buildable concept, v1
          </div>
          <div className="text-body text-ink">
            {stage3.map((s) => s.title).join(' · ')}
          </div>
        </div>
      )}
    </div>
  )
}
