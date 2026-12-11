// src/pointzero/views/components/StickyNote.jsx
import { useState, useEffect } from 'react'
import { DollarSign, Heart, Clock, ShieldAlert, Users, Zap, X, OctagonAlert, TriangleAlert, Info, Pencil } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import RequirementLinks, { RequirementMark } from './RequirementLinks.jsx'
import SourceDocs from '../client/SourceDocs.jsx'
import { filesOf } from '../../core/sourceFiles.js'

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

const NOTE_BG = ['bg-note-teal', 'bg-note-magenta', 'bg-note-aqua', 'bg-note-lilac', 'bg-note-yellow', 'bg-note-sky', 'bg-note-blush', 'bg-note-coral']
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

export default function StickyNote({ painPoint, isHighlighted = false, isDimmed = false, onClick = () => {}, onEdit = null, item = null, reqLinks = null }) {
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

  // The file the pain point was drafted from (user, 2026-12-10). The note is a
  // button, so the link sits over its foot as a sibling, not inside it.
  const files = filesOf(painPoint)
  const fileLink = files.length > 0 && item

  return (
    <>
      {/* ── Compact card ──────────────────────────────────────────────────────── */}
      <div className={`group/lift relative min-w-0 transition-[transform,translate] duration-200 ease-out-soft hover:-translate-y-1 focus-within:-translate-y-1 motion-reduce:transform-none ${isHighlighted ? 'z-10' : ''}`}>
      <button
        type="button"
        data-pz-id="analyse.ideation.note"
        data-pz-entity-id={id}
        data-pain-id={id}
        onClick={handleClick}
        className={[
          // Two states (user, 2026-12-05, mockup): a flat rounded note; on hover
          // or focus its body lifts off the paper as a lighter inner card.
          'group/note relative flex aspect-square w-full min-w-0 flex-col items-stretch gap-0.5 overflow-hidden rounded-xs p-1.5 text-left text-ink shadow-card outline-none transition-[box-shadow,opacity] duration-200 ease-out-soft group-hover/lift:shadow-lift group-focus-within/lift:shadow-lift focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
          noteColor ? '' : bg,
          stateClasses,
        ].join(' ')}
        style={noteStyle}
      >
        {/* Severity + category — top row, on the paper */}
        <span className="flex w-full items-center gap-1.5 px-2.5 pb-0.5 pt-1.5 text-caption font-medium text-ink">
          <SevIcon size={14} strokeWidth={1.5} aria-hidden="true" />
          {sevLabel}
          {Icon && <Icon size={14} strokeWidth={1.5} className="ml-auto" aria-label={category} />}
        </span>

        <span className={`flex min-h-0 flex-1 flex-col gap-1 rounded-xs px-2.5 ${fileLink ? 'pb-7' : 'pb-2.5'} pt-1.5`}>
          {/* The title never shrinks (user, 2026-12-07: "the title is cropped"); the description gives way instead. */}
          {/* No `block` here: it would undo line-clamp's own display and the clamp with it. */}
          <span className="line-clamp-3 shrink-0 text-body font-semibold text-ink">{title}</span>

          {description && (
            <span className="line-clamp-2 min-h-0 text-caption font-normal text-ink/80">{description}</span>
          )}

          {/* The persona and, when it matches, the BRD or PRD (user, 2026-12-09). */}
          {(affectedPersona || reqLinks?.length > 0) && (
            <span className="mt-auto flex shrink-0 flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
              {affectedPersona && <span className="min-w-0 truncate text-caption font-normal text-ink">{affectedPersona}</span>}
              <RequirementMark links={reqLinks} />
            </span>
          )}
        </span>
      </button>
      {fileLink && (
        <span className="absolute bottom-2.5 left-4 right-4 flex">
          <SourceDocs item={item} files={files} pzId="analyse.ideation.note-source" label={null} />
        </span>
      )}
      </div>

      {/* ── Expanded overlay ───────────────────────────────────────────────────── */}
      {expanded && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-ink/60 p-6"
          data-pz-id="analyse.ideation.note-backdrop"
          onClick={(e) => { if (e.target === e.currentTarget) handleClose(e) }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={title}
            className="relative flex max-h-full w-full max-w-lg flex-col overflow-hidden rounded-xs border-t-8 bg-page text-ink shadow-pop"
            // The note's own colour: its token (bg-note-yellow → --color-note-yellow) or the colour picked for it.
            style={{ borderTopColor: noteColor ?? `var(--color-${bg.slice(3)})` }}
          >
            <div className="min-h-0 flex-1 overflow-y-auto p-7">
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
              <div className="mt-1 border-t border-line pt-4 text-caption font-normal text-ink">
                Affected persona: <span className="font-semibold">{affectedPersona}</span>
              </div>
            )}

            {fileLink && <div className="mt-4 border-t border-line pt-3"><SourceDocs item={item} files={files} pzId="analyse.ideation.note-source" /></div>}

            {reqLinks?.length > 0 && <div className="mt-4 border-t border-line pt-3"><RequirementLinks item={item} links={reqLinks} pzId="analyse.requirements.link" entityId={id} /></div>}

            <div className="mt-3 text-caption font-normal text-ink"><span className="pz-code">{id}</span></div>

            <div className="mt-4 text-center text-caption font-normal text-ink">
              Press <kbd className="rounded-xs border border-line bg-page px-1 py-0.5 text-caption">Esc</kbd> or click outside to close
            </div>
            </div>

            {/* Edit what the AI wrote (user, 2026-12-03), in a footer bar as in the shared Dialog (user, 2026-12-10). */}
            {onEdit && (
              <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-line bg-page px-6 py-3">
                <Button pzId="analyse.ideation.note-edit" data-pz-entity-id={id} variant="primary" size="sm" icon={Pencil}
                  onClick={(e) => { handleClose(e); onEdit(painPoint) }}>Edit pain point</Button>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  )
}
