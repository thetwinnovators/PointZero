// src/pointzero/design/components/Button.jsx — the one button (PRD §7.6).
//
// Variants: primary (the bright teal action fill with white text, one per screen), secondary (outline),
// tertiary (text), destructive (outline in the error colour), quiet (small
// tools), inline (an action that reads as a link), marker (a source marker in
// a sentence). States:
// hover, pressed, focus ring, disabled, loading. Minimum height 32 px
// (PRD §7.7). `to` renders a router link styled as a button. `pzId` is the
// Copilot anchor (required by lint at every call site).

import { useContext, useEffect, useId, useLayoutEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import { Loader2 } from 'lucide-react'
import { ClassicContext, ProjectContext } from './classic.js'
import { PageAgentContext, textOf } from './pageAgent.js'
import { ADD_TILE } from './AddTile.js'

// Motion: colour, shadow and a 1 px press, 150 ms on the soft ease-out curve.
// Button text is semibold (user, 2026-12-03). Square corners (user, 2026-12-05).
const BASE = 'inline-flex items-center justify-center gap-2 rounded-none font-semibold whitespace-nowrap select-none transition-[background-color,border-color,color,box-shadow,transform,translate] duration-150 ease-out-soft active:translate-y-px disabled:cursor-not-allowed disabled:shadow-none disabled:active:translate-y-0 aria-disabled:cursor-not-allowed'

const VARIANTS = {
  // Not ready yet: an outline, no grey fill (user, 2026-12-02).
  // The action fill (tokens.css) with white text (user, 2026-12-04).
  primary: 'border border-action bg-action text-page shadow-button hover:bg-action-hover hover:shadow-raised active:bg-action-pressed active:shadow-button disabled:border-ink-muted disabled:bg-transparent disabled:text-ink-muted aria-disabled:border-ink-muted aria-disabled:bg-transparent aria-disabled:text-ink-muted',
  // Dark fill, white text: the next step is on the page you are on (user,
  // 2026-12-06); teal `primary` takes you to another page.
  dark: 'border border-heading bg-heading text-page shadow-button hover:bg-ink hover:shadow-raised active:bg-ink active:shadow-button disabled:border-ink-muted disabled:bg-transparent disabled:text-ink-muted',
  // White with a defined edge and dark text: clearly live, quieter than the one
  // primary (user, 2026-12-05: the grey fill "look[s] disabled").
  secondary: 'border border-line-field bg-page text-heading shadow-card hover:border-ink-muted hover:bg-tray active:bg-subtle disabled:border-line disabled:bg-page disabled:text-ink-muted',
  // Every Draft button (user, 2026-12-07): teal to magenta at 45 degrees from
  // the top left (base.css), white text and icon.
  agent: 'pz-agent-button border-0 text-page shadow-button hover:shadow-raised [&_svg]:text-page! disabled:border disabled:border-ink-muted disabled:text-ink-muted disabled:[&_svg]:text-ink-muted!',
  tertiary: 'text-primary hover:bg-primary-tint active:bg-primary-soft disabled:text-ink-muted disabled:bg-transparent',
  destructive: 'border border-line-field bg-page text-ink shadow-card hover:border-drop-accent hover:bg-drop-tint disabled:border-line disabled:text-ink-muted',
  // Small tools beside content, such as Copy on a code block or an answer, and
  // a toast's close: quiet until hovered (screen rollout, 2026-12-09).
  quiet: 'text-ink-soft hover:bg-subtle hover:text-heading disabled:bg-transparent disabled:text-ink-muted',
}

// An action that sits in a sentence or under a block, such as "Show all 12" or
// "Open the file": it does something here, so it is a button, but it reads as
// a link (teal, semibold, always underlined, 16 px through base.css). No
// height or padding, and the label may wrap (screen rollout, 2026-12-09).
const INLINE = 'inline-flex items-center gap-1 text-left font-semibold text-primary underline underline-offset-2 select-none transition-colors duration-150 ease-out-soft hover:text-primary-hover disabled:cursor-not-allowed disabled:text-ink-muted disabled:no-underline'
// A source marker inside a sentence, such as [1] in a .0 reply: a
// small outlined box in the line of text that opens the source (rollout,
// 2026-12-09). 20 px tall, 14 px text, the focus ring on the keyboard.
const MARKER = 'mx-0.5 inline-flex h-5 items-center rounded-xs border border-line bg-page px-1.5 align-baseline text-caption font-medium text-primary transition-colors duration-150 ease-out-soft hover:bg-subtle focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus'

// The file an item was drafted from, on the item (user, 2026-12-10: "remove the
// pill outline. just make the font 11px and bold"): 11 px bold teal, one line,
// underlined on hover. The one place the 11 px source-link size is used.
const SOURCE = 'inline-flex min-w-0 max-w-[7.5rem] items-center gap-0.5 text-left text-source-link text-primary select-none underline-offset-2 transition-colors duration-150 ease-out-soft hover:text-primary-hover hover:underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus'

// A comment pin on the corner of something with open comments (comments,
// 2026-12-09): a dark drop with the number of open threads.
const PIN = 'inline-flex h-7 w-7 items-center justify-center rounded-pill rounded-bl-none bg-heading text-caption font-semibold text-page shadow-raised transition-colors duration-150 ease-out-soft hover:bg-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus'

// Home and sign-in keep the outline look (user, 2026-12-05: "do not change the landing/homepage").
const CLASSIC = {
  secondary: 'border border-line text-primary bg-page shadow-card hover:border-primary-soft hover:bg-primary-tint active:bg-primary-soft disabled:border-line disabled:text-ink-muted disabled:bg-page',
  destructive: 'border border-line text-ink bg-page shadow-card hover:border-drop-accent hover:bg-drop-tint disabled:border-line disabled:text-ink-muted',
}

const SIZES = {
  // Page-level calls to action are 48 px tall (user, 2026-12-04, again 2026-12-05).
  // Inside a card or panel (user, 2026-12-05): `inner` is 40 px where there is
  // room, `sm` is 32 px in dense rows, lists, toolbars and popovers.
  // icon stays compact for .0 and the top bar.
  lg: 'h-12 px-6 text-body',
  md: 'h-12 px-6 text-body',
  inner: 'h-10 px-4 text-body',
  sm: 'h-8 px-3 text-caption',
  icon: 'h-8 w-8 text-body',
  // 24 px, for the quiet tools in dense spots (a code block's header, an
  // answer's footer, a toast); still meets the 24 px target size.
  xs: 'h-6 px-1.5 text-caption',
  'icon-xs': 'h-6 w-6 text-caption',
}
// In a project the 48 px and 40 px sizes become 40 px with 14 px text.
const PROJECT = 'h-10 px-4 text-caption'

function buttonClass({ variant = 'secondary', size = 'md', className = '', classic = false, project = false } = {}) {
  if (variant === 'inline') return `${INLINE} ${className}`
  if (variant === 'marker') return `${MARKER} ${className}`
  if (variant === 'source') return `${SOURCE} ${className}`
  if (variant === 'pin') return `${PIN} ${className}`
  // An Add tile in a list of cards, first in its list (user, 2026-12-10). Layout comes from className.
  if (variant === 'add') return `inline-flex items-center justify-center gap-2 select-none ${ADD_TILE} ${className}`
  const look = (classic && CLASSIC[variant]) || VARIANTS[variant] || VARIANTS.secondary
  const sized = project && ['lg', 'md', 'inner'].includes(size ?? 'md') ? PROJECT : SIZES[size] ?? SIZES.md
  return `${BASE} ${look} ${sized} ${className}`
}

export default function Button({
  pzId, variant = 'secondary', size = 'md', icon: Icon, iconRight: IconRight, loading = false,
  to, type = 'button', disabled, className = '', children, agentInline = false, ...rest
}) {
  const classic = useContext(ClassicContext)
  const project = useContext(ProjectContext)
  // On a project page a .0 button hands its action to the page's one
  // .0 button (pageAgent.js) and draws nothing here; `agentInline` keeps it.
  const agents = useContext(PageAgentContext)
  const hoist = variant === 'agent' && !!agents && !agentInline
  const id = useId()
  const latest = useRef(null)
  useLayoutEffect(() => { latest.current = { onClick: rest.onClick, to } })
  const label = textOf(children).trim()
  const entity = rest['data-pz-entity-id']
  useEffect(() => {
    if (!agents) return
    if (!hoist) { agents.remove(id); return }
    agents.set(id, { pzId, entity, label, icon: Icon, title: rest.title ?? null, disabled: !!disabled, loading: !!loading, latest })
  }, [agents, hoist, id, pzId, entity, label, Icon, rest.title, disabled, loading])
  useEffect(() => () => agents?.remove(id), [agents, id])
  if (hoist) return null
  const cls = buttonClass({ variant, size, className, classic, project })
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
