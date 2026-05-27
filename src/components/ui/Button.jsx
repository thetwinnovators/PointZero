// src/components/ui/Button.jsx
// Canonical button primitive — §8.3 of the FlowMap design language spec.
//
// <Button variant="primary|secondary|ghost|danger" size="sm|md" icon={Icon} loading>
//   Label
// </Button>

import { Loader2 } from 'lucide-react'

// ---------------------------------------------------------------------------
// Size config
// ---------------------------------------------------------------------------
const SIZE = {
  sm: {
    height:   'h-7',          // 28px
    padding:  'px-3',
    text:     'text-xs',
    iconSize: 14,
  },
  md: {
    height:   'h-9',          // 36px
    padding:  'px-4',
    text:     'text-sm',
    iconSize: 16,
  },
}

// ---------------------------------------------------------------------------
// Variant config — inline styles carry the design-token colours; Tailwind
// classes handle structural / interactive concerns.
// ---------------------------------------------------------------------------
function variantStyles(variant) {
  switch (variant) {
    case 'primary':
      return {
        base: 'text-[color:var(--color-text-primary)] font-medium shadow-sm',
        style: {
          background: 'var(--color-accent-primary)',
          border: 'none',
        },
        hover: 'hover:brightness-110 hover:scale-[1.02] active:scale-[0.98]',
      }
    case 'secondary':
      return {
        base: 'text-[color:var(--color-text-primary)] border font-medium',
        style: {
          background: 'var(--color-surface-section)',
          borderColor: 'var(--color-border-default)',
        },
        hover:
          'hover:bg-[color:var(--color-surface-hover)] active:bg-[color:var(--color-surface-active)]',
      }
    case 'ghost':
      return {
        base: 'text-[color:var(--color-text-secondary)] font-medium border-none',
        style: {
          background: 'transparent',
          border: 'none',
        },
        hover:
          'hover:bg-[color:var(--color-surface-hover)] hover:text-[color:var(--color-text-primary)] active:bg-[color:var(--color-surface-active)]',
      }
    case 'danger':
      return {
        base: 'text-[color:var(--color-danger)] font-medium border',
        style: {
          background: 'var(--color-danger-bg)',
          borderColor: 'var(--color-danger-border)',
        },
        hover:
          'hover:bg-[rgba(248,113,113,0.20)] active:bg-[rgba(248,113,113,0.28)]',
      }
    default:
      return variantStyles('secondary')
  }
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------
export function Button({
  variant = 'secondary',
  size = 'md',
  icon: Icon,
  loading = false,
  disabled = false,
  children,
  className = '',
  style: styleProp,
  ...rest
}) {
  const sizeConfig  = SIZE[size] ?? SIZE.md
  const vStyles     = variantStyles(variant)
  const isDisabled  = disabled || loading
  const iconOnly    = !children && (Icon || loading)

  // loading=true always replaces the icon with a spinner, even when an icon prop is provided
  const LeadIcon = loading ? Loader2 : Icon

  return (
    <button
      type={rest.type ?? 'button'}
      disabled={isDisabled}
      style={{ ...vStyles.style, ...styleProp }}
      className={[
        // Structure
        'inline-flex items-center justify-center gap-1.5 select-none',
        'rounded-[var(--radius-control)]',
        sizeConfig.height,
        // Icon-only: use equal h/w padding instead of horizontal text padding
        iconOnly ? 'aspect-square' : sizeConfig.padding,
        sizeConfig.text,
        // Variant colours + borders
        vStyles.base,
        // Transition for all interactive states
        'transition-all',
        'duration-[var(--transition-duration-quick)]',
        'ease-[var(--transition-timing-function-out)]',
        // Keyboard focus ring — uses accent token, invisible on mouse click
        'focus-visible:ring-2 focus-visible:ring-[color:var(--color-accent-primary)] focus-visible:ring-offset-1 focus-visible:outline-none',
        // Hover / active states — only apply when not disabled
        !isDisabled && vStyles.hover,
        // Disabled styling
        isDisabled && 'opacity-50 cursor-not-allowed',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      {...rest}
    >
      {LeadIcon && (
        <LeadIcon
          size={sizeConfig.iconSize}
          className={loading ? 'animate-spin' : ''}
          aria-hidden="true"
        />
      )}
      {children}
    </button>
  )
}

export default Button
