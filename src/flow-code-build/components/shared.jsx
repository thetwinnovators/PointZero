/**
 * The pieces every Build panel needs, and the states §9 requires it to have.
 *
 * `Panel` takes `loading`, `error` and `empty` rather than leaving each caller
 * to remember them. Spec §9 says every panel has designed empty, loading and
 * error states, and the reliable way to get that is to make the default path
 * produce them — a rule that depends on each author remembering is a rule that
 * is kept about half the time.
 *
 * Everything here is bound to FlowAgent's own tokens. Build enforces that on
 * what it generates, so its own interface holds to it: no hex, no arbitrary
 * utility values, no inline style that is not a custom property.
 */

import { AlertTriangle, Loader2 } from 'lucide-react'
import '../tokens.extensions.css'

export function SectionLabel({ children }) {
  return (
    <div className="text-xs font-semibold text-[var(--color-text-tertiary)] mb-2">
      {children}
    </div>
  )
}

export function Panel({ title, action, loading, error, empty, children, className = '' }) {
  return (
    <section className={`glass-panel rounded-xl overflow-hidden ${className}`}>
      {(title || action) && (
        <header className="flex items-center gap-3 px-4 py-3 border-b border-[var(--color-border-subtle)]">
          <h2 className="text-sm font-semibold text-[var(--color-text-primary)] flex-1 min-w-0 truncate">{title}</h2>
          {action}
        </header>
      )}
      <div className="p-4">
        {loading
          ? <Busy label={typeof loading === 'string' ? loading : 'Loading…'} />
          : error
            ? <Problem error={error} />
            : empty
              ? <Empty>{empty}</Empty>
              : children}
      </div>
    </section>
  )
}

/**
 * A row of tabs.
 *
 * Three panels wanted the same one, and three hand-written `role="tablist"`
 * blocks are three chances for one of them to drop `aria-selected` and become a
 * row of buttons that look selected to the eye and say nothing to a screen
 * reader. One implementation, one place to get it right.
 *
 * A tab may carry a `badge`. `{ count, attention: true }` is the case worth
 * naming: it means something behind that tab is *waiting on the user*, not that
 * there are things to look at. It gets the warning colour, a filled pill, and a
 * label that says so out loud — "Approvals (1)" in the dimmest grey in the
 * palette was the least urgent thing on a screen where nothing could continue
 * until it was answered.
 */
export function Tabs({ label, value, onChange, tabs, className = '' }) {
  return (
    <div role="tablist" aria-label={label} className={`flex shrink-0 gap-1 ${className}`}>
      {tabs.map(({ id, label: text, icon: Icon, badge }) => {
        const waiting = Boolean(badge?.attention && badge.count > 0)
        return (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={value === id}
            data-attention={waiting ? 'true' : undefined}
            onClick={() => onChange(id)}
            className="fcb-tab flex items-center gap-1.5 rounded px-2 py-1 text-xs font-semibold"
          >
            {Icon && <Icon size={11} aria-hidden="true" />} {text}
            {badge?.count > 0 && (
              <span className="fcb-tab-badge" aria-label={waiting ? `${badge.count} waiting for you` : undefined}>
                {badge.count}
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}

/** Announced, because a status nobody is told about is a spinner. */
export function Busy({ label }) {
  return (
    <div className="flex items-center gap-2 py-6 text-sm text-[var(--color-text-tertiary)]" role="status">
      <Loader2 size={14} className="animate-spin" aria-hidden="true" />
      <span>{label}</span>
    </div>
  )
}

/**
 * Says what failed and what to do. No apology: sympathy is not a recovery path,
 * which is the same rule Build's own linter applies to what it generates.
 */
export function Problem({ error, onRetry }) {
  const message = error instanceof Error ? error.message : String(error)
  return (
    <div
      className="rounded-xl border border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] px-4 py-3"
      role="alert"
    >
      <div className="flex items-start gap-2.5">
        <AlertTriangle size={14} className="text-[var(--color-danger)] shrink-0 mt-0.5" aria-hidden="true" />
        <div className="min-w-0">
          <p className="text-sm text-[var(--color-text-primary)]">{message}</p>
          {onRetry && (
            <button
              onClick={onRetry}
              className="mt-2 text-xs font-semibold text-[var(--color-accent-soft)] hover:underline"
            >
              Try again
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

export function Empty({ children }) {
  return <p className="py-6 text-sm text-[var(--color-text-tertiary)]">{children}</p>
}

const STATUS_STYLE = {
  pending: 'text-[var(--color-text-quaternary)] border-[var(--color-border-subtle)]',
  running: 'text-[var(--color-accent-text)] border-[var(--color-accent-border)] bg-[var(--color-accent-bg)]',
  awaiting_user: 'text-[var(--color-info)] border-[var(--color-info-border)] bg-[var(--color-info-bg)]',
  blocked: 'text-[var(--color-danger)] border-[var(--color-danger-border)] bg-[var(--color-danger-bg)]',
  done: 'text-[var(--color-success)] border-[var(--color-success-border)] bg-[var(--color-success-bg)]',
  invalidated: 'text-[var(--color-text-quaternary)] border-[var(--color-border-subtle)]',
  cancelled: 'text-[var(--color-text-quaternary)] border-[var(--color-border-subtle)]',
}

/** The words a person would use, not the enum. */
const STATUS_LABEL = {
  pending: 'Not started',
  running: 'Running',
  awaiting_user: 'Waiting for you',
  blocked: 'Blocked',
  done: 'Done',
  invalidated: 'Needs re-running',
  cancelled: 'Cancelled',
}

export function StatusChip({ status }) {
  return (
    <span className={`rounded px-1.5 py-0.5 text-xs font-semibold border ${STATUS_STYLE[status] ?? STATUS_STYLE.pending}`}>
      {STATUS_LABEL[status] ?? status}
    </span>
  )
}

/**
 * FlowAgent's accent family is teal — `--color-accent-soft`, `-bg`, `-border`
 * and `-text` are all teal, and `--color-accent` (#d946ef) is the brand
 * magenta, used for glow and emphasis rather than for chrome. Pairing the teal
 * background with the magenta foreground, which an earlier version of this did,
 * produces a control that belongs to neither.
 */
/**
 * FlowAgent's buttons are a tinted background with matching text and border —
 * `bg-teal-500/20 text-teal-400 border-teal-500/40` on the Signals page, and
 * the same shape everywhere else. Not solid fills, which an earlier version of
 * this used and which read as belonging to a different product.
 *
 * The tints come from tokens rather than the Tailwind palette: `--color-accent-bg`
 * is that same teal at 15%, `--color-accent-border` at 30%, `--color-accent-text`
 * the pale teal that sits on them.
 */
export function Button({ children, onClick, variant = 'secondary', size = 'md', disabled, type = 'button', ariaLabel }) {
  const styles = {
    // `.btn-magenta` is defined in src/index.css and is what every other page
    // uses for its primary action — "New report" on Flow Reports is this exact
    // class. Reusing it rather than inventing a fill is the whole point.
    primary: 'btn-magenta',
    secondary: 'border border-[var(--color-border-default)] text-[var(--color-text-secondary)] '
      + 'hover:text-[var(--color-text-primary)] hover:border-[var(--color-border-strong)]',
    accent: 'bg-[var(--color-accent-bg)] text-[var(--color-accent-text)] border border-[var(--color-accent-border)] '
      + 'hover:border-[var(--color-accent-soft)]',
    ghost: 'text-[var(--color-text-tertiary)] hover:text-[var(--color-text-primary)]',
    danger: 'bg-[var(--color-danger-bg)] text-[var(--color-danger)] border border-[var(--color-danger-border)] '
      + 'hover:border-[var(--color-danger)]',
  }
  // The app's own size, and a compact one for toolbars — a control the same
  // height as the bar it sits in makes the bar read as a button.
  const sizes = {
    // One step up, for the single action a panel is actually there for.
    lg: 'text-sm px-4 py-2',
    md: 'text-xs px-3 py-2',
    sm: 'text-xs px-2 py-1',
  }
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      aria-label={ariaLabel}
      className={`inline-flex items-center gap-1.5 rounded-lg font-medium transition-colors
        disabled:opacity-50 disabled:cursor-not-allowed ${sizes[size]} ${styles[variant]}`}
    >
      {children}
    </button>
  )
}

/** Human time, because "2026-09-30T04:15:48.021Z" is not a last-activity column. */
export function when(iso) {
  if (!iso) return '—'
  const then = new Date(iso).getTime()
  if (Number.isNaN(then)) return '—'
  const secs = Math.round((Date.now() - then) / 1000)
  if (secs < 60) return 'just now'
  if (secs < 3600) return `${Math.round(secs / 60)}m ago`
  if (secs < 86_400) return `${Math.round(secs / 3600)}h ago`
  return `${Math.round(secs / 86_400)}d ago`
}
