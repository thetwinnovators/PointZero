// src/pointzero/design/components/Logo.jsx — the PointZero mark (".0") and
// the lockup with its wordmark.
//
// The point (a teal square on the baseline) and the zero (a squared counter
// with the PRD's 4 px maximum corner, its lower-left corner cut toward the
// point). The wordmark is artwork drawn from Oxanium 400 (SIL Open Font License
// 1.1) and outlined into paths: the app loads no Oxanium and calls no one.
// Colours come from the tokens. Source artwork: docs/pointzero/brand/.

import { ZERO, WORDMARK, LOCKUP_WIDTH } from './logoPaths.js'

/** `tone="light"` is for the dark navigation bar: a white zero and wordmark, the dot in the brighter teal.
 *  `brightDot` puts that brighter teal dot on the dark tone too (the footer, user 2026-12-02). */
function Mark({ tone = 'dark', brightDot = false }) {
  // `tone="current"`: the whole mark in the text colour, so a button's teal (or its disabled grey) carries it.
  if (tone === 'current') {
    return (
      <>
        <rect x="2" y="42" width="14" height="14" rx="1.5" className="fill-current" />
        <path d={ZERO} fillRule="evenodd" className="fill-current" />
      </>
    )
  }
  return (
    <>
      <rect x="2" y="42" width="14" height="14" rx="1.5" className={tone === 'light' || brightDot ? 'fill-signal' : 'fill-primary'} />
      <path d={ZERO} fillRule="evenodd" className={tone === 'light' ? 'fill-page' : 'fill-heading'} />
    </>
  )
}

/**
 * The .0 as a button icon (user, 2026-12-03): marks a button that has
 * PointZero's AI write something, in the button's own colour. Takes the same
 * props as a lucide icon.
 */
// Magenta, Agent .0's colour (user, 2026-12-04: "make the .0 icons a magenta
// colour"), wherever it sits; white on a filled (primary) button so it stays
// readable there, and grey when its button is disabled. A colour the caller
// passes is dropped so every .0 icon matches; sizes and spacing are kept.
const POINT_ICON_TONE = 'text-copilot [.bg-action:not(:disabled):not([aria-disabled=true])_&]:text-page [:disabled_&]:text-ink-muted [[aria-disabled=true]_&]:text-ink-muted'
const COLOUR_CLASS = /^text-(primary|ink|ink-soft|ink-muted|heading|page|copilot|focus|action)$/

export function PointIcon({ size = 16, className = '' }) {
  const rest = String(className).split(/\s+/).filter((c) => c && !COLOUR_CLASS.test(c)).join(' ')
  return <LogoMark size={size} tone="current" className={`${POINT_ICON_TONE} ${rest}`.trim()} />
}

export function LogoMark({ size = 24, className = '', tone = 'dark' }) {
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden="true" focusable="false" className={className}>
      <Mark tone={tone} />
    </svg>
  )
}

/** The mark and the wordmark. Decorative: give the link or heading around it its name. */
export function LogoLockup({ height = 24, className = '', tone = 'dark', brightDot = false }) {
  return (
    <svg viewBox={`0 0 ${LOCKUP_WIDTH} 64`} height={height} width={Math.round((height * LOCKUP_WIDTH) / 64)} aria-hidden="true" focusable="false" className={className}>
      <Mark tone={tone} brightDot={brightDot} />
      <g className={tone === 'light' ? 'fill-page' : 'fill-heading'}>
        {WORDMARK.map((d) => <path key={d} d={d} />)}
      </g>
    </svg>
  )
}
