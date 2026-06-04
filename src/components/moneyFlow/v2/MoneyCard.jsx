// src/components/moneyFlow/v2/MoneyCard.jsx
//
// Glassmorphic container for every Money Flow v2 card (Redesign Spec §10.5).
// Uses the app's canonical `.glass-panel` treatment so it matches Flow Agent's
// design language exactly. `relative overflow-hidden` lets a corner FlowRing be
// clipped by the card edge. Optional `tone` paints a thin left accent bar
// (positive teal / negative rose / muted) per the reference gallery.

const TONE_ACCENT = {
  positive: '#2dd4bf',
  negative: '#9e2a3b', // maroon
  magenta: '#d946ef', // Flow AI highlight
  muted: 'rgba(255,255,255,0.30)',
}

// Very slight 45-degree top-down sheen layered over the glass fill.
const SURFACE_SHEEN = 'linear-gradient(135deg, rgba(255,255,255,0.05), rgba(255,255,255,0) 62%)'

// Very faint top-left corner wash in the accent color (toned cards only),
// echoing the color bar. Fades to the same hue at 0 alpha to avoid a grey edge.
const TONE_WASH = {
  positive: 'radial-gradient(90% 72% at 0% 0%, rgba(45,212,191,0.12), rgba(45,212,191,0) 55%)',
  negative: 'radial-gradient(90% 72% at 0% 0%, rgba(158,42,59,0.16), rgba(158,42,59,0) 55%)',
  magenta: 'radial-gradient(90% 72% at 0% 0%, rgba(217,70,239,0.14), rgba(217,70,239,0) 55%)',
  muted: 'radial-gradient(90% 72% at 0% 0%, rgba(255,255,255,0.06), rgba(255,255,255,0) 55%)',
}

export default function MoneyCard({
  children,
  interactive = false,
  onClick,
  tone = 'default',
  className = '',
  padding = 'p-6',
  style,
  ...rest
}) {
  const isButton = interactive || typeof onClick === 'function'
  const accent = TONE_ACCENT[tone]
  const bgImage = TONE_WASH[tone] ? `${TONE_WASH[tone]}, ${SURFACE_SHEEN}` : SURFACE_SHEEN
  return (
    <div
      onClick={onClick}
      role={isButton ? 'button' : undefined}
      tabIndex={isButton ? 0 : undefined}
      onKeyDown={
        isButton
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                onClick?.(e)
              }
            }
          : undefined
      }
      className={[
        'glass-panel relative overflow-hidden',
        padding,
        isButton
          ? 'cursor-pointer transition-[border-color] duration-200 hover:border-[rgba(255,255,255,0.16)] focus:outline-none focus-visible:ring-1 focus-visible:ring-[rgba(217,70,239,0.5)]'
          : '',
        className,
      ].join(' ')}
      style={{ backgroundImage: bgImage, ...style }}
      {...rest}
    >
      {accent ? (
        <div className="flex gap-3">
          {/* 2px accent bar — sits inside the padding, matches content height */}
          <span aria-hidden="true" className="w-0.5 shrink-0 self-stretch rounded-full" style={{ background: accent }} />
          <div className="min-w-0 flex-1">{children}</div>
        </div>
      ) : (
        children
      )}
    </div>
  )
}
