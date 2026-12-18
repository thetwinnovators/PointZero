// src/pointzero/views/components/PainSolutionMap.jsx
import { useState, useRef, useEffect } from 'react'
import { Plus, X, Lightbulb, MapPin, Target, Check, Pencil } from 'lucide-react'
import StickyNote from './StickyNote.jsx'
import Button from '../../design/components/Button.jsx'
import { TextField, TextArea, SelectField } from '../../design/components/Field.jsx'
import TrayPanel from '../../design/components/TrayPanel.jsx'
import { Card, EmptyState } from '../../design/components/Misc.jsx'
import { openAnalysis } from '../sprint/reveal.js'
import { spaceTitle } from '../../core/stages/stage3Solutions.js'
import RequirementLinks from './RequirementLinks.jsx'
import SourceDocs from '../client/SourceDocs.jsx'
import { filesOf } from '../../core/sourceFiles.js'
import { requirementLinks } from '../../core/requirementMatch.js'
import { ADD_TILE } from '../../design/components/AddTile.js'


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

// Note colour choices — the sticky-note pastels (user, 2026-12-03). `value` is
// what gets saved as noteColor (undefined = the colour the note is given).
// A new id for something the user adds; outside the components so render stays pure.
function freshId(prefix) { return `${prefix}${Date.now()}` }

const NOTE_PALETTE = [
  { id: 'auto',    value: undefined,                     label: 'Automatic', cls: 'bg-page' },
  { id: 'yellow',  value: 'var(--color-note-yellow)',    label: 'Yellow',    cls: 'bg-note-yellow' },
  { id: 'teal',    value: 'var(--color-note-teal)',      label: 'Teal',      cls: 'bg-note-teal' },
  { id: 'magenta', value: 'var(--color-note-magenta)',   label: 'Magenta',   cls: 'bg-note-magenta' },
  { id: 'blush',   value: 'var(--color-note-blush)',     label: 'Blush',     cls: 'bg-note-blush' },
]

// Dialog panel; the backdrop (with its own anchor) is written by each caller.
// `footer` is a bar under the scrolling content for the form's buttons, as in
// the shared Dialog (user, 2026-12-10).
function ModalPanel({ children, label, footer = null }) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={label}
      className="relative flex max-h-full w-full max-w-lg flex-col overflow-hidden rounded-md border border-line bg-page shadow-pop"
    >
      <div className="min-h-0 flex-1 overflow-y-auto p-6">{children}</div>
      {footer && <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-line bg-page px-6 py-3">{footer}</div>}
    </div>
  )
}

function backdropClose(onClose) {
  return (e) => { if (e.target === e.currentTarget) onClose() }
}

/**
 * The pain-point form in a dialog: a new one, or (`initial`) one to edit,
 * the AI's included (user, 2026-12-03). `onSave` gets the whole pain point.
 */
function PainDialog({ initial = null, onSave, onClose }) {
  const editing = !!initial
  const [title,       setTitle]       = useState(initial?.title ?? '')
  const [description, setDescription] = useState(initial?.description ?? '')
  const [severity,    setSeverity]    = useState(initial?.severity ?? 'significant')
  const [category,    setCategory]    = useState(initial?.category ?? 'emotional')
  const [persona,     setPersona]     = useState(initial?.affectedPersona ?? '')
  const [noteColor,   setNoteColor]   = useState(initial?.noteColor ?? NOTE_PALETTE[0].value)

  useEffect(() => {
    function onKey(e) { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  function handleSubmit(e) {
    e.preventDefault()
    if (!title.trim()) return
    onSave({
      ...(initial ?? {}),
      id:              initial?.id ?? freshId('pp_u'),
      title:           title.trim(),
      description:     description.trim() || null,
      severity,
      category,
      affectedPersona: persona.trim() || null,
      noteColor:       noteColor !== NOTE_PALETTE[0].value ? noteColor : undefined,
    })
    onClose()
  }

  const heading = editing ? 'Edit pain point' : 'New pain point'
  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-ink/60 p-6"
      data-pz-id="analyse.ideation.pain-backdrop"
      onClick={backdropClose(onClose)}
    >
    <ModalPanel label={heading} footer={<>
      <Button pzId="analyse.ideation.pain-cancel" variant="tertiary" onClick={onClose}>
        Cancel
      </Button>
      <Button pzId="analyse.ideation.pain-submit" variant="primary" type="submit" form="pain-dialog-form" disabled={!title.trim()}>
        {editing ? 'Save changes' : 'Add pain point'}
      </Button>
    </>}>
      <div className="absolute right-3 top-3">
        <Button pzId="analyse.ideation.pain-close" variant="tertiary" size="icon" icon={X} aria-label="Close" onClick={onClose} />
      </div>

      <div className="mb-4 text-h3 text-heading">{heading}</div>

      <form id="pain-dialog-form" onSubmit={handleSubmit} className="flex flex-col gap-3">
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
          rows={3}
        />

        <div className="flex gap-3">
          <div className="flex-1">
            <SelectField
              pzId="analyse.ideation.pain-severity"
              label="Severity"
              value={severity}
              onChange={(e) => setSeverity(e.target.value)}
              options={SEVERITY_OPTIONS.map((o) => ({ value: o, label: o.charAt(0).toUpperCase() + o.slice(1) }))}
            />
          </div>
          <div className="flex-1">
            <SelectField
              pzId="analyse.ideation.pain-category"
              label="Category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              options={CATEGORY_OPTIONS.map((o) => ({ value: o, label: o.charAt(0).toUpperCase() + o.slice(1) }))}
            />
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
          <div className="mb-1.5 text-caption text-ink-soft">Note colour</div>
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
      </form>
    </ModalPanel>
    </div>
  )
}

function AddPainCard({ onAdd }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      {/* Placeholder card — same min-height as a sticky note */}
      <button
        type="button"
        data-pz-id="analyse.ideation.add-pain"
        onClick={() => setOpen(true)}
        className={`flex aspect-square w-full min-w-0 flex-col items-center justify-center gap-2 p-3 ${ADD_TILE}`}
      >
        <Plus size={16} strokeWidth={1.5} aria-hidden="true" />
        <span>Add pain point</span>
      </button>
      {open && <PainDialog onSave={onAdd} onClose={() => setOpen(false)} />}
    </>
  )
}

// ── Solution card ─────────────────────────────────────────────────────────────

function SolutionCard({ solution, onMouseEnter, onMouseLeave, onEdit = null, painById = null, item = null, reqLinks = null }) {
  if (!solution) return null

  const { id, pitch, mechanism, v1Scope, successSignal, addressesPainIds = [] } = solution
  // Saved before titles were spaced: shown spaced, left as stored.
  const title = spaceTitle(solution.title)

  return (
    <Card
      radius="xs"
      data-pz-id="analyse.ideation.solution"
      data-pz-entity-id={id}
      data-solution-id={id}
      // Hover state (user, 2026-12-03): a teal edge and a lift.
      className="group/sol relative h-full cursor-default border border-line p-5 transition-[border-color,box-shadow] duration-200 ease-out-soft hover:border-primary-soft hover:shadow-raised"
      onMouseEnter={() => onMouseEnter && onMouseEnter(id)}
      onMouseLeave={() => onMouseLeave && onMouseLeave()}
    >
      {onEdit && (
        <div className="absolute right-2 top-2">
          <Button pzId="analyse.ideation.solution-edit" data-pz-entity-id={id} variant="tertiary" size="icon" icon={Pencil}
            aria-label={`Edit ${title}`} title="Edit this solution" onClick={() => onEdit(solution)} />
        </div>
      )}
      <div className={`mb-1 text-lead text-title ${onEdit ? 'pr-10' : ''}`}>{title}</div>
      {pitch && (
        <div className="mb-2 text-body font-normal text-ink">{pitch}</div>
      )}
      {mechanism && (
        <div className="mb-2 text-caption font-normal text-ink-soft/80">{mechanism}</div>
      )}
      {v1Scope && (
        <div className="flex items-start gap-1.5 text-caption font-medium text-ink">
          <Check size={14} strokeWidth={1.5} className="mt-px flex-shrink-0 text-build" aria-hidden="true" />
          <span>v1 scope: {Array.isArray(v1Scope) ? v1Scope.join(', ') : v1Scope}</span>
        </div>
      )}
      {successSignal && (
        <div className="mt-1.5 flex items-start gap-1.5 text-caption font-normal text-ink-soft">
          <Target size={14} strokeWidth={1.5} className="mt-px flex-shrink-0" aria-hidden="true" />
          <span>
            <span className="font-medium">Success signal:</span> {successSignal}
          </span>
        </div>
      )}
      {/* Pain points by name, never by id; a link to one that no longer exists is
          counted, not shown (UX review F3, 2026-12-07). */}
      {(() => {
        const known = painById ? addressesPainIds.filter((pid) => painById.has(pid)) : addressesPainIds
        const gone = addressesPainIds.length - known.length
        if (!known.length && !gone) return null
        return (
          <div className="mt-2 flex flex-col gap-1">
            {known.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {known.map((pid) => (
                  <span key={pid} className="rounded-xs border border-primary-soft bg-primary-tint px-1.5 py-0.5 text-caption font-normal text-ink-soft">
                    {painById?.get(pid) ?? pid}
                  </span>
                ))}
              </div>
            )}
            {gone > 0 && (
              <span data-pz-id="analyse.ideation.solution-gone" className="text-caption font-normal text-ink-soft">
                {gone === 1 ? '1 link pointed to a pain point that no longer exists.' : `${gone} links pointed to pain points that no longer exist.`}
              </span>
            )}
          </div>
        )
      })()}
      {/* The file it was drafted from, as recorded (user, 2026-12-10). */}
      {/* Where it shows up in the BRD and PRD, by word match (user, 2026-12-09),
          in the same row as its files (user, 2026-12-10: "duplicates"). */}
      {item && filesOf(solution).length > 0 ? (
        <div className="mt-3">
          <SourceDocs item={item} files={filesOf(solution)} pzId="analyse.ideation.solution-source">
            {reqLinks?.length > 0 && <RequirementLinks inline item={item} links={reqLinks} pzId="analyse.requirements.link" entityId={id} />}
          </SourceDocs>
        </div>
      ) : reqLinks?.length > 0 && <div className="mt-3"><RequirementLinks item={item} links={reqLinks} pzId="analyse.requirements.link" entityId={id} /></div>}
    </Card>
  )
}

// ── Solution dialog: add or edit ──────────────────────────────────────────────

const scopeText = (v) => (Array.isArray(v) ? v.join(', ') : v ?? '')

function SolutionDialog({ initial = null, onSave, onClose, existingPainIds = [] }) {
  const editing = !!initial
  const [title,         setTitle]         = useState(initial?.title ?? '')
  const [pitch,         setPitch]         = useState(initial?.pitch ?? '')
  const [mechanism,     setMechanism]     = useState(initial?.mechanism ?? '')
  const [v1Scope,       setV1Scope]       = useState(scopeText(initial?.v1Scope))
  const [successSignal, setSuccessSignal] = useState(initial?.successSignal ?? '')
  const [painRefs,      setPainRefs]      = useState((initial?.addressesPainIds ?? []).join(', '))

  useEffect(() => {
    function onKey(e) { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  const selectedRefs = painRefs.split(/[\s,]+/).map((x) => x.trim()).filter(Boolean)

  function handleSubmit(e) {
    e.preventDefault()
    if (!title.trim()) return
    // A list stays a list: the scope was a list when the AI wrote it.
    const scope = Array.isArray(initial?.v1Scope)
      ? v1Scope.split(',').map((x) => x.trim()).filter(Boolean)
      : v1Scope.trim() || null
    onSave({
      ...(initial ?? {}),
      id:               initial?.id ?? freshId('sc_u'),
      title:            title.trim(),
      pitch:            pitch.trim() || null,
      mechanism:        mechanism.trim() || null,
      v1Scope:          scope,
      successSignal:    successSignal.trim() || null,
      addressesPainIds: selectedRefs,
    })
    onClose()
  }

  const heading = editing ? 'Edit solution' : 'New solution concept'
  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-ink/60 p-6"
      data-pz-id="analyse.ideation.solution-backdrop"
      onClick={backdropClose(onClose)}
    >
    <ModalPanel label={heading} footer={<>
      <Button pzId="analyse.ideation.solution-cancel" variant="tertiary" onClick={onClose}>
        Cancel
      </Button>
      <Button pzId="analyse.ideation.solution-submit" variant="primary" type="submit" form="solution-dialog-form" disabled={!title.trim()}>
        {editing ? 'Save changes' : 'Add solution'}
      </Button>
    </>}>
      <div className="absolute right-3 top-3">
        <Button pzId="analyse.ideation.solution-close" variant="tertiary" size="icon" icon={X} aria-label="Close" onClick={onClose} />
      </div>

      <div className="mb-5 flex items-center gap-2">
        <Lightbulb size={16} strokeWidth={1.5} aria-hidden="true" />
        <div className="text-h3 text-heading">{heading}</div>
      </div>

      <form id="solution-dialog-form" onSubmit={handleSubmit} className="flex flex-col gap-3">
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
          rows={3}
        />

        <TextField
          pzId="analyse.ideation.solution-scope"
          label="v1 scope"
          value={v1Scope}
          onChange={(e) => setV1Scope(e.target.value)}
          placeholder="e.g. Expense tracking and goal-setting"
        />

        <TextField
          pzId="analyse.ideation.solution-signal"
          label="Success signal"
          value={successSignal}
          onChange={(e) => setSuccessSignal(e.target.value)}
          placeholder="e.g. 20% fewer members lost in the first 90 days"
        />

        {existingPainIds.length > 0 && (
          <div>
            <div className="mb-1.5 text-caption text-ink-soft">Pain points it addresses</div>
            <div className="flex flex-wrap gap-1">
              {existingPainIds.map((pid) => {
                const selected = selectedRefs.includes(pid)
                return (
                  <button
                    key={pid}
                    type="button"
                    data-pz-id="analyse.ideation.solution-pain-toggle"
                    data-pz-entity-id={pid}
                    aria-pressed={selected}
                    onClick={() => setPainRefs((selected ? selectedRefs.filter((x) => x !== pid) : [...selectedRefs, pid]).join(', '))}
                    className={`inline-flex h-8 items-center gap-1 rounded-xs border px-2 text-caption font-normal text-ink-soft ${selected ? 'border-primary bg-primary-tint' : 'border-ink-muted bg-page'}`}
                  >
                    {selected && <Check size={14} strokeWidth={1.5} aria-hidden="true" />}
                    {pid}
                  </button>
                )
              })}
            </div>
          </div>
        )}
      </form>
    </ModalPanel>
    </div>
  )
}

function AddSolutionCard({ onAdd, existingPainIds = [] }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        data-pz-id="analyse.ideation.add-solution"
        onClick={() => setOpen(true)}
        className={`flex w-full items-center gap-3 p-4 text-left ${ADD_TILE}`}
      >
        <Plus size={16} strokeWidth={1.5} className="flex-shrink-0" aria-hidden="true" />
        <span>
          <span className="block">Add a solution</span>
          <span className="block text-caption font-normal">Describe a concept that addresses one or more pain points</span>
        </span>
      </button>
      {open && <SolutionDialog onSave={onAdd} onClose={() => setOpen(false)} existingPainIds={existingPainIds} />}
    </>
  )
}

// ── Main component ────────────────────────────────────────────────────────────

// `show`: 'both' (the map with its arrows), or 'pains' or 'solutions' alone, full width: the pain points are
// read in Problem definition and the concepts in Ideate (user, 2026-12-08). A concept still names the pains it answers.
export default function PainSolutionMap({ stage2, stage3, onPainClick, onAddPain, onAddSolution, onEditPain, onEditSolution, badge = null, show = 'both', item = null, reqDocs = null }) {
  // Each card's matches in the BRD and PRD (user, 2026-12-09), by its words.
  const reqFor = (card) => (reqDocs?.length ? requirementLinks(card, reqDocs) : null)
  // Editing in a dialog (user, 2026-12-03): the AI's pain points and solutions can be changed.
  const [editPain, setEditPain]         = useState(null)
  const [editSolution, setEditSolution] = useState(null)
  // Only real pain points: an entry with no title and no description (a failed
  // or mis-shaped run) is never drawn as an empty note (UX review F1, 2026-12-07).
  const pains = (Array.isArray(stage2) ? stage2 : []).filter((p) => p && p.id && (String(p.title ?? '').trim() || String(p.description ?? '').trim()))
  const painIds = pains.map((p) => p.id)
  const painById = new Map(pains.map((p) => [p.id, String(p.title ?? '').trim() || String(p.description).trim().slice(0, 60)]))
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
    // Some environments (tests, old browsers) have no ResizeObserver: the arrows are drawn once.
    if (typeof ResizeObserver === 'undefined') return undefined
    const ro = new ResizeObserver(computeArrows)
    if (containerRef.current) ro.observe(containerRef.current)
    return () => ro.disconnect()
  }, [stage2, stage3])

  // ── Empty states ────────────────────────────────────────────────────────────

  const hasPains     = pains.length > 0
  const hasSolutions = stage3 && stage3.length > 0
  const showPainCol  = show !== 'solutions' && (hasPains || !!onAddPain)
  const showSolCol   = show !== 'pains'
  const one          = show !== 'both'

  if (!showPainCol && !(showSolCol && (hasSolutions || onAddSolution))) {
    return (
      <EmptyState icon={MapPin} title="No pain points or solutions yet"
        action={<Button pzId="analyse.map.empty.open" variant="secondary" size="sm" onClick={openAnalysis}>Open Analysis</Button>}>
        The analysis finds the pain points in stage 2 and the solutions for them in stage 3.
      </EmptyState>
    )
  }

  // ── Render ──────────────────────────────────────────────────────────────────

  return (
    <div>
      {/* Two-column map */}
      <div
        ref={containerRef}
        className="relative flex flex-col gap-5 pg-md:flex-row pg-md:items-start"
      >
        {/* Arrow overlay — absolutely positioned over the container */}
        <ArrowOverlay paths={arrowPaths} />

        {/* Left column: pain notes grid (40%). Notes keep a sticky-note size, 12 to 14rem, instead of stretching across wide screens (user, 2026-12-09: "reduce the size"). */}
        {showPainCol && (
          <TrayPanel as="h4" icon={MapPin} title="Pain points" count={pains.length} actions={badge} className={one ? 'w-full' : 'w-full pg-md:w-[40%]'}
            trayClassName="grid grid-cols-[repeat(auto-fill,minmax(12rem,14rem))] gap-3">
            <>
              {onAddPain && <AddPainCard onAdd={onAddPain} />}
              {pains.map((painPoint) => (
                <StickyNote
                  data-pz-id="analyse.ideation.note"
                  key={painPoint.id}
                  painPoint={painPoint}
                  isHighlighted={highlightedPainIds.has(painPoint.id)}
                  isDimmed={hoveredSolutionId !== null && !highlightedPainIds.has(painPoint.id)}
                  onClick={onPainClick || (() => {})}
                  onEdit={onEditPain ? (p) => setEditPain(p) : null}
                  item={item}
                  reqLinks={reqFor(painPoint)}
                />
              ))}
            </>
          </TrayPanel>
        )}

        {/* Right column: solution cards (60%) */}
        {showSolCol && (
        <TrayPanel as="h4" icon={Lightbulb} title={one ? 'Solution concepts' : 'Solutions'} count={hasSolutions ? stage3.length : 0} actions={badge} className={one ? 'w-full' : 'w-full pg-md:w-[60%]'}
          trayClassName={one ? 'grid grid-cols-1 gap-3 pg-lg:grid-cols-2 pg-2xl:grid-cols-3' : 'grid grid-cols-1 gap-3 pg-xl:grid-cols-2'}>
          {/* Add a solution as its own row across the top, then the cards in even rows (user, 2026-12-09: "fix the layout"). */}
          {onAddSolution && (
            <div className="col-span-full">
              <AddSolutionCard onAdd={onAddSolution} existingPainIds={painIds} />
            </div>
          )}
          {hasSolutions ? (
            stage3.map((solution) => (
              <SolutionCard
                key={solution.id}
                solution={solution}
                onMouseEnter={(sid) => setHoveredSolutionId(sid)}
                onMouseLeave={() => setHoveredSolutionId(null)}
                onEdit={onEditSolution ? (x) => setEditSolution(x) : null}
                painById={painById}
                item={item}
                reqLinks={reqFor(solution)}
              />
            ))
          ) : (
            !onAddSolution && (
              <div className="col-span-full">
                <EmptyState icon={Lightbulb} title="No solutions defined yet"
                  action={<Button pzId="analyse.map.solutions.open" variant="secondary" size="sm" onClick={openAnalysis}>Open Analysis</Button>}>
                  Stage 3 of the analysis writes a solution for each pain point.
                </EmptyState>
              </div>
            )
          )}
        </TrayPanel>
        )}
      </div>
      {editPain && <PainDialog initial={editPain} onSave={onEditPain} onClose={() => setEditPain(null)} />}
      {editSolution && <SolutionDialog initial={editSolution} onSave={onEditSolution} onClose={() => setEditSolution(null)} existingPainIds={painIds} />}

      {/* Buildable Concept summary — shown only when solutions exist */}
      {showSolCol && hasSolutions && (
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
