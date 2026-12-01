// src/pointzero/views/components/StickyNote.jsx
import { useState, useEffect } from 'react'
import { DollarSign, Heart, Clock, ShieldAlert, Users, Zap, X } from 'lucide-react'

// ── Category icon map ──────────────────────────────────────────────────────────

const CATEGORY_ICONS = {
  financial:    DollarSign,
  emotional:    Heart,
  time:         Clock,
  risk:         ShieldAlert,
  social:       Users,
  productivity: Zap,
}

// ── Severity → background color ────────────────────────────────────────────────

const SEVERITY_BG = {
  critical:    'bg-rose-200/90',
  significant: 'bg-amber-200/90',
  minor:       'bg-emerald-200/90',
}

// ── Severity → icon color ──────────────────────────────────────────────────────

const SEVERITY_ICON_COLOR = {
  critical:    'text-rose-600',
  significant: 'text-amber-600',
  minor:       'text-emerald-600',
}

// ── Severity → border color (for expanded modal) ───────────────────────────────

const SEVERITY_BORDER = {
  critical:    'border-rose-400/40',
  significant: 'border-amber-400/40',
  minor:       'border-emerald-400/40',
}

// ── Component ─────────────────────────────────────────────────────────────────

export default function StickyNote({ painPoint, isHighlighted = false, isDimmed = false, onClick = () => {} }) {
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

  // Alternate rotation based on id suffix digit or fallback to index trick via id string
  const lastChar = id ? id.slice(-1) : '0'
  const isOdd    = parseInt(lastChar, 10) % 2 !== 0
  const rotation = isOdd ? 'rotate-[-1deg]' : 'rotate-[1deg]'

  const bg         = SEVERITY_BG[severity]        || SEVERITY_BG.minor
  const iconColor  = SEVERITY_ICON_COLOR[severity] || SEVERITY_ICON_COLOR.minor
  const borderClr  = SEVERITY_BORDER[severity]     || SEVERITY_BORDER.minor
  const Icon       = CATEGORY_ICONS[category]      || null

  const highlightClasses = isHighlighted
    ? 'ring-2 ring-indigo-400 ring-offset-1 scale-[1.03] z-10'
    : ''

  const dimClasses = isDimmed ? 'opacity-50' : 'opacity-100'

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
      <div
        data-pain-id={id}
        onClick={handleClick}
        className={[
          'relative p-3 min-h-[100px] rounded-sm shadow-md cursor-pointer select-none transition-all duration-200',
          rotation,
          noteColor ? '' : bg,
          highlightClasses,
          dimClasses,
        ].join(' ')}
        style={noteColor ? { backgroundColor: noteColor } : undefined}
      >
        {/* Category icon — top-right */}
        {Icon && (
          <div className={`absolute top-2 right-2 ${iconColor}`}>
            <Icon size={14} strokeWidth={2} />
          </div>
        )}

        {/* Title */}
        <div className="text-[13px] font-semibold text-gray-800 leading-tight mb-1 pr-5">
          {title}
        </div>

        {/* Description — truncated at 2 lines */}
        {description && (
          <div className="text-[11px] text-gray-600 leading-relaxed line-clamp-2">
            {description}
          </div>
        )}

        {/* Persona footer */}
        {affectedPersona && (
          <div className="text-[10px] text-gray-500 mt-2 italic">
            {affectedPersona}
          </div>
        )}
      </div>

      {/* ── Expanded overlay ───────────────────────────────────────────────────── */}
      {expanded && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-6"
          style={{ background: 'rgba(0,0,0,0.72)', backdropFilter: 'blur(6px)' }}
          onClick={handleClose}
        >
          <div
            className={[
              'relative w-full max-w-lg rounded-md shadow-2xl p-7',
              'border',
              noteColor ? '' : bg,
              borderClr,
            ].join(' ')}
            style={{ transform: 'rotate(-0.5deg)', ...(noteColor ? { backgroundColor: noteColor } : {}) }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Close button */}
            <button
              onClick={handleClose}
              className="absolute top-3 right-3 text-gray-500 hover:text-gray-800 transition-colors"
              aria-label="Close"
            >
              <X size={18} strokeWidth={2} />
            </button>

            {/* Category + severity row */}
            <div className="flex items-center gap-2 mb-4">
              {Icon && (
                <div className={`${iconColor}`}>
                  <Icon size={18} strokeWidth={2} />
                </div>
              )}
              <span className={`text-[11px] font-bold uppercase tracking-widest ${iconColor}`}>
                {severity}{category ? ` · ${category}` : ''}
              </span>
            </div>

            {/* Title */}
            <div className="text-[22px] font-bold text-gray-800 leading-snug mb-4 pr-6">
              {title}
            </div>

            {/* Description */}
            {description ? (
              <div className="text-[14px] text-gray-700 leading-relaxed mb-5">
                {description}
              </div>
            ) : (
              <div className="text-[13px] text-gray-400 italic mb-5">No description provided.</div>
            )}

            {/* Persona */}
            {affectedPersona && (
              <div
                className="text-[12px] text-gray-600 italic pt-4 mt-1"
                style={{ borderTop: '1px solid rgba(0,0,0,0.12)' }}
              >
                Affected persona: <span className="font-semibold not-italic text-gray-700">{affectedPersona}</span>
              </div>
            )}

            {/* Pain ID */}
            <div className="text-[10px] text-gray-400 mt-3 font-mono tracking-wide">
              {id}
            </div>

            {/* Hint */}
            <div className="text-[10px] text-gray-400 mt-4 text-center">
              Press <kbd className="px-1 py-0.5 rounded text-[10px] bg-gray-200 text-gray-600">Esc</kbd> or click outside to close
            </div>
          </div>
        </div>
      )}
    </>
  )
}
