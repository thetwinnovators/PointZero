// src/pointzero/design/components/Button.jsx — the one button (PRD §7.6).
//
// Variants: primary (the bright teal action fill with white text, one per screen), secondary (outline),
// tertiary (text), destructive (outline in the error colour). States:
// hover, pressed, focus ring, disabled, loading. Minimum height 32 px
// (PRD §7.7). `to` renders a router link styled as a button. `pzId` is the
// Copilot anchor (required by lint at every call site).

import { Link } from 'react-router-dom'
import { Loader2 } from 'lucide-react'

// Motion: colour, shadow and a 1 px press, 150 ms on the soft ease-out curve.
// Button text is semibold (user, 2026-12-03).
const BASE = 'inline-flex items-center justify-center gap-2 rounded-md font-semibold whitespace-nowrap select-none transition-[background-color,border-color,color,box-shadow,transform] duration-150 ease-out-soft active:translate-y-px disabled:cursor-not-allowed disabled:shadow-none disabled:active:translate-y-0 aria-disabled:cursor-not-allowed'

const VARIANTS = {
  // Not ready yet: an outline, no grey fill (user, 2026-12-02).
  // The action fill (tokens.css) with white text (user, 2026-12-04).
  primary: 'border border-action bg-action text-page shadow-button hover:bg-action-hover hover:shadow-raised active:bg-action-pressed active:shadow-button disabled:border-ink-muted disabled:bg-transparent disabled:text-ink-muted aria-disabled:border-ink-muted aria-disabled:bg-transparent aria-disabled:text-ink-muted',
  secondary: 'border border-primary text-primary bg-page shadow-card hover:bg-primary-tint hover:shadow-raised active:bg-primary-soft active:shadow-card disabled:border-line disabled:text-ink-muted disabled:bg-page',
  tertiary: 'text-primary hover:bg-primary-tint active:bg-primary-soft disabled:text-ink-muted disabled:bg-transparent',
  destructive: 'border border-drop-accent text-ink bg-page shadow-card hover:bg-drop-tint disabled:border-line disabled:text-ink-muted',
}

const SIZES = {
  // Every call to action in a content area is 48 px tall (user, 2026-12-04; was 56);
  // sm and icon stay compact for inline controls, Agent .0 and the top bar.
  lg: 'h-12 px-6 text-body',
  md: 'h-12 px-6 text-body',
  sm: 'h-8 px-3 text-caption',
  icon: 'h-8 w-8 text-body',
}

function buttonClass({ variant = 'secondary', size = 'md', className = '' } = {}) {
  return `${BASE} ${VARIANTS[variant] ?? VARIANTS.secondary} ${SIZES[size] ?? SIZES.md} ${className}`
}

export default function Button({
  pzId, variant = 'secondary', size = 'md', icon: Icon, iconRight: IconRight, loading = false,
  to, type = 'button', disabled, className = '', children, ...rest
}) {
  const cls = buttonClass({ variant, size, className })
  const content = (
    <>
      {loading
        ? <Loader2 size={16} strokeWidth={1.5} className="animate-spin" aria-hidden="true" />
        : Icon && <Icon size={16} strokeWidth={1.5} aria-hidden="true" />}
      {children}
      {IconRight && !loading && <IconRight size={16} strokeWidth={1.5} aria-hidden="true" />}
    </>
  )
  if (to && !disabled) {
    return <Link to={to} data-pz-id={pzId} className={cls} {...rest}>{content}</Link>
  }
  return (
    <button
      type={type}
      data-pz-id={pzId}
      className={cls}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {content}
    </button>
  )
}
