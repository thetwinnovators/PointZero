// src/pointzero/design/components/Origin.jsx — what the AI wrote, and what
// you wrote (core/provenance.js).
//
// AI content carries a chip ("AI", or "AI, edited by you") with a sparkle
// icon and words, never colour alone, and a slight highlight: a Copilot
// purple rule on the left and a faint tint. Your own writing is left
// unmarked, so the marks stay meaningful. The chip's title says which model
// wrote it and how.

import { Sparkles, HelpCircle } from 'lucide-react'
import { originText, isAI } from '../../core/provenance.js'

const CHIP = 'inline-flex h-6 w-fit items-center gap-1 whitespace-nowrap rounded-sm border px-1.5 text-caption text-ink'

/** The chip, or nothing for your own writing and for empty fields. */
export function OriginChip({ origin, prefix = '' }) {
  const t = originText(origin)
  if (!t || origin.by === 'you') return null
  const Icon = isAI(origin) ? Sparkles : HelpCircle
  return (
    <span className={`${CHIP} ${isAI(origin) ? 'border-copilot bg-copilot-tint' : 'border-line bg-subtle'}`} title={t.detail} data-origin={origin.by}>
      <Icon size={12} strokeWidth={1.5} className={isAI(origin) ? 'text-copilot' : undefined} aria-hidden="true" />
      <span>{prefix}{t.label}</span>
      <span className="sr-only">. {t.detail}</span>
    </span>
  )
}

/** A slight highlight around AI content (a tinted box; dashed when you edited it); plain for yours. Never a coloured left border. */
export function AIContent({ origin, children, className = '' }) {
  const ai = isAI(origin)
  const edited = origin?.by === 'ai-edited'
  return (
    <div className={`${ai ? `rounded-md border px-3 py-2 ${edited ? 'border-dashed border-copilot' : 'border-copilot-tint bg-copilot-tint/40'}` : ''} ${className}`} data-origin={origin?.by ?? undefined}>
      {children}
    </div>
  )
}
