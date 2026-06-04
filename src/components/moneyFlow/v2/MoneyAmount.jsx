// src/components/moneyFlow/v2/MoneyAmount.jsx
//
// Space Grotesk money renderer (Redesign Spec §10.3 / §10.5). Wraps the shared
// formatters and applies the `.money` class (tabular-nums). Tones: default,
// positive (teal), negative (rose), muted. `signed` auto-derives the tone from
// the value's sign; an optional `suffix` (e.g. "/mo") renders small + muted.

import { fmtDollar, fmtDollarFull, fmtSignedDollar } from '../../../lib/money/format.js'

const SIZE_CLASS = {
  xs: 'text-sm',
  sm: 'text-base',
  base: 'text-2xl',
  lg: 'text-4xl',
  xl: 'text-5xl',
}

const TONE_CLASS = {
  default: 'text-white',
  positive: 'text-[#2dd4bf]',
  negative: 'text-[#c14a5c]',
  magenta: 'text-[#d946ef]',
  muted: 'text-[rgba(255,255,255,0.40)]',
}

export default function MoneyAmount({
  value,
  full = false, // "$1,234" instead of compact "$1.2k"
  signed = false, // "+$2,140" / "-$340"
  tone = 'default',
  suffix, // e.g. "/mo"
  size = 'base',
  weight = 'font-medium',
  className = '',
}) {
  const text = signed ? fmtSignedDollar(value) : full ? fmtDollarFull(value) : fmtDollar(value)

  let tint = TONE_CLASS[tone] ?? TONE_CLASS.default
  if (signed && tone === 'default') {
    const n = Number(value) || 0
    tint = n > 0 ? TONE_CLASS.positive : n < 0 ? TONE_CLASS.negative : TONE_CLASS.muted
  }

  return (
    <span className={`money ${weight} ${SIZE_CLASS[size] ?? SIZE_CLASS.base} ${tint} ${className}`}>
      {text}
      {suffix ? <span className="ml-0.5 text-[0.5em] font-medium text-[rgba(255,255,255,0.45)]">{suffix}</span> : null}
    </span>
  )
}
