// src/pointzero/views/components/StickyNote.jsx
import { useState, useEffect } from 'react'
import { DollarSign, Heart, Clock, ShieldAlert, Users, Zap, X, OctagonAlert, TriangleAlert, Info, Pencil } from 'lucide-react'
import Button from '../../design/components/Button.jsx'

// ── Category icon map ──────────────────────────────────────────────────────────

const CATEGORY_ICONS = {
  financial:    DollarSign,
  emotional:    Heart,
  time:         Clock,
  risk:         ShieldAlert,
  social:       Users,
  productivity: Zap,
}

// ── Sticky-note look (user, 2026-12-03) ────────────────────────────────────────
// Pastel paper with no outline, in four colours shared out by the note's id so
// a note keeps its colour. Severity is the icon and the word, never the colour.

const NOTE_BG = ['bg-note-yellow', 'bg-note-teal', 'bg-note-magenta', 'bg-note-blush']
function noteBg(id) {
  let h = 0
  for (const ch of String(id ?? '')) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return NOTE_BG[h % NOTE_BG.length]
}

const SEVERITY_ICON = {
  critical:    OctagonAlert,
  significant: TriangleAlert,
  minor:       Info,
}

const SEVERITY_LABEL = {
  critical:    'Critical',
  significant: 'Significant',
  minor:       'Minor',
}

// ── Component ─────────────────────────────────────────────────────────────────

export default function StickyNote({ painPoint, isHighlighted = false, isDimmed = false, onClick = () => {}, onEdit = null }) {
  const [expanded, setExpanded] = useState(false)

  // Close on Escape key — hook must run before any early return (rules-of-hooks)
  useEffect(() => {
    if (!expanded) return
    function onKey(e) { if (e.key === 'Escape') setExpanded(false) }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [expanded])

  if (!painPoint) return null

  const { id, title, description, severity = 'minor', category, affectedPersona, noteColor } = painPoint

  const sev        = SEVERITY_LABEL[severity] ? severity : 'minor'
  const bg         = noteBg(id)
  const SevIcon    = SEVERITY_ICON[sev]
  const sevLabel   = SEVERITY_LABEL[sev]
  const Icon       = CATEGORY_ICONS[category] || null
  const noteStyle  = noteColor ? { backgroundColor: noteColor } : undefined

  const stateClasses = isHighlighted
    ? 'ring-2 ring-primary z-10'
    : isDimmed
      ? 'opacity-60'
      : ''

  function handleClick() {
    onClick(id)
    setExpanded(true)
  }

  function handleClose(e) {
    e.stopPropagation()
    setExpanded(false)
  }

  return (
    <>
      {/* ── Compact card ──────────────────────────────────────────────────────── */}
      <button
        type="button"
        data-pz-id="analyse.ideation.note"
        data-pz-entity-id={id}
        data-pain-id={id}
        onClick={handleClick}
        className={[
          'relative flex min-h-[100px] flex-col items-start gap-1 rounded-[2px] p-3 text-left text-ink shadow-raised transition-[box-shadow,opacity,transform] duration-200 ease-out-soft hover:-translate-y-0.5 hover:shadow-pop',
          noteColor ? '' : bg,
          stateClasses,
        ].join(' ')}
        style={noteStyle}
      >
        {/* Severity + category — top row */}
        <span className="flex w-full items-center gap-1.5 text-caption font-medium text-ink">
          <SevIcon size={14} strokeWidth={1.5} aria-hidden="true" />
          {sevLabel}
          {Icon && <Icon size={14} strokeWidth={1.5} className="ml-auto" aria-label={category} />}
        </span>

        <span className="block text-body font-semibold text-ink">{title}</span>

        {description && (
          <span className="line-clamp-2 block text-caption font-normal text-ink-soft">{description}</span>
        )}

        {affectedPersona && (
          <span className="mt-auto block text-caption font-normal text-ink-soft">{affectedPersona}</span>
        )}
      </button>

      {/* ── Expanded overlay ───────────────────────────────────────────────────── */}
      {expanded && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/30 p-6"
          data-pz-id="analyse.ideation.note-backdrop"
          onClick={(e) => { if (e.target === e.currentTarget) handleClose(e) }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={title}
            className={['relative w-full max-w-lg rounded-[2px] p-7 text-ink shadow-pop', noteColor ? '' : bg].join(' ')}
            style={noteStyle}
          >
            <div className="absolute right-3 top-3">
              <Button pzId="analyse.ideation.note-close" variant="tertiary" size="icon" icon={X} aria-label="Close" onClick={handleClose} data-pz-entity-id={id} />
            </div>

            {/* Category + severity row */}
            <div className="mb-4 flex items-center gap-2 text-caption font-medium text-ink">
              <SevIcon size={16} strokeWidth={1.5} aria-hidden="true" />
              <span>{sevLabel}{category ? ` · ${category}` : ''}</span>
              {Icon && <Icon size={16} strokeWidth={1.5} aria-hidden="true" />}
            </div>

            <div className="mb-4 pr-8 text-h2 text-heading">{title}</div>

            {description ? (
              <div className="mb-5 text-body text-ink">{description}</div>
            ) : (
              <div className="mb-5 text-body text-ink">No description provided.</div>
            )}

            {affectedPersona && (
              <div className="mt-1 border-t border-line pt-4 text-caption font-normal text-ink-soft">
                Affected persona: <span className="font-semibold">{affectedPersona}</span>
              </div>
            )}

            <div className="mt-3 text-caption font-normal text-ink-soft"><span className="pz-code">{id}</span></div>

            {/* Edit what the AI wrote (user, 2026-12-03). */}
            {onEdit && (
              <div className="mt-5">
                <Button pzId="analyse.ideation.note-edit" data-pz-entity-id={id} variant="secondary" size="sm" icon={Pencil}
                  onClick={(e) => { handleClose(e); onEdit(painPoint) }}>Edit pain point</Button>
              </div>
            )}

            <div className="mt-4 text-center text-caption font-normal text-ink-soft">
              Press <kbd className="rounded-xs border border-line bg-page px-1 py-0.5 text-caption">Esc</kbd> or click outside to close
            </div>
          </div>
        </div>
      )}
    </>
  )
}
