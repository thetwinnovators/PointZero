// daemon/src/integrations/poschi/product/journeySvg.ts
//
// A journey, drawn with its blind spots.
//
// ── What this can honestly draw ──────────────────────────────────────────────
//
// Not a funnel. A funnel has numbers on it — how many reached each step and how
// many were lost between — and this product emits nothing, so any bar chart
// drawn here would be a shape with no data behind it. The most common failure
// of a report like this is a beautiful funnel whose proportions came from
// nowhere.
//
// What CAN be drawn is the journey itself and whether each step is visible: the
// steps come from the contract, and whether each emits comes from the source.
// A step nobody can see is the finding, and a diagram is the right way to show
// that the gap is in the middle rather than at the end — because everyone lost
// at an invisible step is counted against the last visible one, which moves the
// apparent problem to a screen that may be working fine.

import type { FunnelFinding } from '../instrumentation/audit.js'

const esc = (s: string) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** How a step is drawn. Shape and label carry the meaning; colour repeats it. */
const STEP = {
  visible: { fill: '#E8F0E4', stroke: '#7CAF6C', label: 'emits' },
  blind: { fill: '#FFFFFF', stroke: '#C88A8A', label: 'no event' },
  blocked: { fill: '#F4F4F4', stroke: '#B0B0B0', label: 'no feature' },
}

type StepKind = keyof typeof STEP

function kindOf(e: FunnelFinding['events'][number]): StepKind {
  if (e.evidence === 'call' || e.evidence === 'declared') return 'visible'
  if (e.blockedBy) return 'blocked'
  return 'blind'
}

export interface JourneySvgOptions {
  width?: number
}

/**
 * One journey.
 *
 * Steps left to right with the gaps between them drawn as gaps: a hatched
 * connector where nothing can be measured, a solid one where it can. The
 * connector is the point — a drop-off is a property of the space between two
 * steps, and that is exactly what cannot be computed across a blind one.
 */
export function journeySvg(f: FunnelFinding, opts: JourneySvgOptions = {}): string {
  const W = opts.width ?? 690
  const PAD = 10
  const H = 116
  const steps = f.events
  if (steps.length === 0) return ''

  const gap = 12
  const boxW = Math.max(74, Math.floor((W - PAD * 2 - gap * (steps.length - 1)) / steps.length))
  const boxH = 38
  const top = 34

  const parts: string[] = [
    `<text x="${PAD}" y="14" font-size="10" font-weight="600" fill="#2a2a2a">${esc(f.name)}</text>`,
    `<text x="${PAD}" y="25" font-size="7.6" fill="#9a9a9a">reported as ${esc(f.resource)}</text>`,
  ]

  steps.forEach((e, i) => {
    const kind = kindOf(e)
    const st = STEP[kind]
    const x = PAD + i * (boxW + gap)

    // The connector into this step, drawn before the box so the box sits over it.
    if (i > 0) {
      const prev = kindOf(steps[i - 1]!)
      const measurable = prev === 'visible' && kind === 'visible'
      const cx = x - gap
      parts.push(measurable
        ? `<line x1="${cx}" y1="${top + boxH / 2}" x2="${x}" y2="${top + boxH / 2}" `
          + `stroke="#7CAF6C" stroke-width="1.2" />`
        : `<line x1="${cx}" y1="${top + boxH / 2}" x2="${x}" y2="${top + boxH / 2}" `
          + `stroke="#C4C4C4" stroke-width="1.2" stroke-dasharray="2 2" />`)
    }

    parts.push(
      `<rect x="${x}" y="${top}" width="${boxW}" height="${boxH}" rx="3" fill="${st.fill}" `
      + `stroke="${st.stroke}" stroke-width="0.9"${kind === 'blind' ? ' stroke-dasharray="3 2"' : ''} />`
      + `<text x="${x + boxW / 2}" y="${top + 15}" font-size="8" font-weight="600" fill="#2a2a2a" `
      + `text-anchor="middle">${esc(e.stage.length > 18 ? `${e.stage.slice(0, 17)}…` : e.stage)}</text>`
      + `<text x="${x + boxW / 2}" y="${top + 27}" font-size="7" fill="#7a7a7a" text-anchor="middle">`
      + `${esc(st.label)}</text>`,
    )
  })

  // ── The reading, in the same words the audit uses elsewhere ───────────────
  const measurableLinks = steps.reduce((n, e, i) => (
    i > 0 && kindOf(e) === 'visible' && kindOf(steps[i - 1]!) === 'visible' ? n + 1 : n
  ), 0)

  parts.push(
    `<text x="${PAD}" y="${top + boxH + 20}" font-size="8.2" fill="#3a3a3a">`
    + `${measurableLinks} of ${steps.length - 1} step-to-step transitions can be measured.`
    + `</text>`,
    `<text x="${PAD}" y="${top + boxH + 33}" font-size="7.6" fill="#7a7a7a">`
    + `${esc(measurableLinks === 0
      ? 'No drop-off in this journey can be calculated from the product as it stands.'
      : 'Drop-off is only ever derived across a solid connector — never across a dashed one.')}`
    + `</text>`,
  )

  return `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" role="img">`
    + parts.join('') + '</svg>'
}
