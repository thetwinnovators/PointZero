// src/views/components/StickyNote.jsx
import { DollarSign, Heart, Clock, ShieldAlert, Users, Zap } from 'lucide-react'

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

// ── Component ─────────────────────────────────────────────────────────────────

export default function StickyNote({ painPoint, isHighlighted = false, onClick = () => {} }) {
  if (!painPoint) return null

  const { id, title, description, severity = 'minor', category, affectedPersona } = painPoint

  // Alternate rotation based on id suffix digit or fallback to index trick via id string
  const lastChar = id ? id.slice(-1) : '0'
  const isOdd    = parseInt(lastChar, 10) % 2 !== 0
  const rotation = isOdd ? 'rotate-[-1deg]' : 'rotate-[1deg]'

  const bg        = SEVERITY_BG[severity]        || SEVERITY_BG.minor
  const iconColor = SEVERITY_ICON_COLOR[severity] || SEVERITY_ICON_COLOR.minor
  const Icon      = CATEGORY_ICONS[category]      || null

  const highlightClasses = isHighlighted
    ? 'ring-2 ring-indigo-400 ring-offset-1 scale-[1.03] z-10'
    : ''

  function handleClick() {
    onClick(id)
  }

  return (
    <div
      data-pain-id={id}
      onClick={handleClick}
      className={[
        'relative p-3 min-h-[100px] rounded-sm shadow-md cursor-pointer select-none transition-transform duration-150',
        rotation,
        bg,
        highlightClasses,
      ].join(' ')}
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

      {/* Description */}
      {description && (
        <div className="text-[11px] text-gray-600 leading-relaxed">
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
  )
}
