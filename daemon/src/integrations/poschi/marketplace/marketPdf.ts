// daemon/src/integrations/poschi/marketplace/marketPdf.ts
//
// The marketplace inventory as a document.
//
// ── The loop is drawn, because the gap is positional ─────────────────────────
//
// Which primitive is missing matters more than how many are. A hole on the
// supply side caps everything downstream of it, and a list sorted by severity
// hides that — the reader sees three findings and not that two of them are on
// the same side of the loop. So the loop is drawn first, in order, with each
// primitive coloured by whether it exists and whether anything reaches it.

import { esc } from '../reports/reportHtml.js'
import { icon } from '../reports/icons.js'
import { renderFindingsPdf, type FindingsPdfResult } from '../reports/findingsPdf.js'
import {
  renderDocMarkdown, cell, type DocMarkdownResult,
} from '../reports/findingsMarkdown.js'
import type { DocSpec } from '../reports/findingsDoc.js'
import type { MarketplaceReport, Side } from './analyse.js'

export interface MarketPdfMeta {
  root: string
  analysedAt: string
}

const SIDES: Array<[Side, string]> = [
  ['supply', 'Supply'],
  ['demand', 'Demand'],
  ['matching', 'Matching'],
  ['transaction', 'Transaction'],
  ['repeat', 'Repeat'],
]

type State = 'built' | 'unreached' | 'absent'

/** One place decides the state, so the diagram and the table cannot disagree
 *  about whether a primitive exists. */
function stateOf(p: { inApi: boolean; hasRoute?: boolean | null }): State {
  return !p.inApi ? 'absent' : p.hasRoute === false ? 'unreached' : 'built'
}

const STATE_WORDS: Record<State, string> = {
  built: 'built, and something reaches it',
  unreached: 'built, but no screen reaches it',
  absent: 'not in the code',
}

/** Built, reachable; built, unreachable; absent. Three states, three fills, and
 *  the legend names all three so a printed grey copy still reads. */
function loopSvg(report: MarketplaceReport): string {
  const W = 690
  const colW = Math.floor((W - 20 - 4 * 8) / 5)
  const rowH = 26
  const gap = 5
  const top = 30

  const groups = SIDES.map(([side, label]) => ({
    label,
    items: report.primitives.filter((p) => p.side === side),
  }))
  const tallest = Math.max(...groups.map((g) => g.items.length))
  const H = top + tallest * (rowH + gap) + 34

  const cells = groups.map((g, i) => {
    const x = 10 + i * (colW + 8)
    const head = `<text x="${x}" y="${top - 10}" font-size="8" font-weight="600" fill="#3a3a3a">`
      + `${esc(g.label)}</text>`
    const boxes = g.items.map((p, j) => {
      const y = top + j * (rowH + gap)
      const state = stateOf(p)
      const fill = state === 'built' ? '#E8F0E4' : state === 'unreached' ? '#FBF3E2' : '#FFFFFF'
      const stroke = state === 'built' ? '#8A9E7A' : state === 'unreached' ? '#C8A85A' : '#C88A8A'
      const words = p.name.length > 40 ? `${p.name.slice(0, 39)}…` : p.name
      return `<rect x="${x}" y="${y}" width="${colW}" height="${rowH}" rx="3" fill="${fill}" `
        + `stroke="${stroke}" stroke-width="0.9"${state === 'absent' ? ' stroke-dasharray="3 2"' : ''} />`
        + `<text x="${x + 4}" y="${y + 11}" font-size="6.6" fill="#2a2a2a">`
        + `${esc(words.slice(0, 34))}</text>`
        + `<text x="${x + 4}" y="${y + 20}" font-size="6.2" fill="#7a7a7a">`
        + `${esc(words.length > 34 ? words.slice(34) : state === 'built' ? 'built' : state === 'unreached' ? 'no screen reaches it' : 'not in the code')}</text>`
    }).join('')
    // The arrow into the next side, because the order is the argument.
    const arrow = i < groups.length - 1
      ? `<path d="M ${x + colW + 1} ${top + 12} l 5 0 m -2 -2 l 2 2 l -2 2" stroke="#c4c4c4" `
        + `stroke-width="0.8" fill="none" />`
      : ''
    return head + boxes + arrow
  }).join('')

  return `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" role="img">
    <text x="10" y="14" font-size="10" font-weight="600" fill="#2a2a2a">The marketplace loop</text>
    ${cells}
    <line x1="10" y1="${H - 26}" x2="${W - 10}" y2="${H - 26}" stroke="#e0e0e0" stroke-width="0.5" />
    <text x="10" y="${H - 14}" font-size="7.4" fill="#6b6b6b">Solid green: built and something
      reaches it. Amber: built, no screen reaches it. Dashed: not in the code. None of it says how
      much any of it is used.</text>
  </svg>`
}

/**
 * The loop as a table, in the order the loop runs.
 *
 * Sorted by side rather than by state, because the position is the argument: a
 * table sorted by "missing first" would read as a list of defects and lose the
 * thing the diagram says, which is WHERE in the loop the holes are.
 */
function loopMarkdown(report: MarketplaceReport): string[] {
  const rows = SIDES.flatMap(([side, label]) => report.primitives
    .filter((p) => p.side === side)
    .map((p) => `| ${cell(label)} | ${cell(p.name)} | ${STATE_WORDS[stateOf(p)]} |`))

  return [
    '| Side of the loop | Primitive | State |',
    '| --- | --- | --- |',
    ...(rows.length > 0
      ? rows
      : ['| — | _No primitive was looked for._ | — |']),
    '',
    'The order of the rows is the order of the loop: supply, demand, matching, transaction, repeat.',
    'None of it says how much any of it is used.',
  ]
}

export function marketDocSpec(report: MarketplaceReport, meta: MarketPdfMeta): DocSpec {
  const absent = report.primitives.filter((p) => !p.inApi).length
  const unreached = report.primitives.filter((p) => p.inApi && p.hasRoute === false).length

  return {
    kicker: 'Marketplace health',
    h1: unreached > 0
      ? 'A capability exists that nothing reaches.'
      : absent > 0
        ? 'The loop has a hole in it.'
        : 'Every primitive the loop needs exists.',
    period: meta.root,
    standfirst: `${report.primitives.length - absent} of ${report.primitives.length} primitives the `
      + `loop needs are built${unreached ? `, and ${unreached} of those has no screen reaching it` : ''}`
      + `${absent ? `. ${absent} ${absent === 1 ? 'is' : 'are'} not in the code at all` : ''}. `
      + 'What the code shows is a ceiling on liquidity, never a level — how much of this is used '
      + 'is behaviour, and behaviour is not in a repository.',
    meta: [
      { k: 'Built', v: `${report.primitives.length - absent} of ${report.primitives.length}` },
      { k: 'Built but unreachable', v: String(unreached) },
      { k: 'Status vocabularies', v: String(
        (report.statusVocabularies.upper.length > 0 ? 1 : 0)
        + (report.statusVocabularies.lower.length > 0 ? 1 : 0),
      ) },
    ],
    runHead: 'POSCHI / Marketplace health',
    handling: 'internal business intelligence · read-only · derived from source',
    at: meta.analysedAt,
    title: 'POSCHI marketplace health',
    tocDeck: 'Which primitives exist, in the order a marketplace has to work in.',
    tocBand: {
      k: 'What this is not', i: 'info',
      v: 'Not a liquidity report. Liquidity is a ratio of demand met to demand expressed and both '
        + 'sides of it are behaviour. This says what is possible, which is the ceiling on it.',
    },
    before: [{
      name: 'The loop',
      h2: 'Supply, demand, matching, transaction, repeat.',
      deck: 'In that order, because demand that cannot find supply is not a conversion problem.',
      body: loopSvg(report),
      md: loopMarkdown(report),
      band: {
        k: 'Why the position matters more than the count', i: 'compass',
        v: 'A hole on the supply side caps everything downstream of it. Two findings on the same '
          + 'side of the loop are one problem; two on opposite sides are two.',
      },
    }],
    findings: report.findings.map((f) => ({
      id: f.id,
      title: f.title,
      area: f.area,
      severity: f.severity,
      confidence: f.confidence,
      detail: f.detail,
      files: f.files,
      because: f.because,
      next: f.next,
      isAbsence: f.isAbsence,
      prompt: f.prompt ?? null,
      tag: f.side,
    })),
    tagLabel: 'Side of the loop',
    findingsDeck: 'Each finding names which side of the loop it sits on.',
    after: [{
      name: 'What a repository cannot answer',
      h2: 'Everything about how much.',
      body: `<div class="rec-grid">
        <div class="rec-item"><div class="k">${icon('chartColumn', 10)} Whether demand finds supply</div>
          <div class="b"><p>How many looked, how many found somebody, how many booked. The code
            shows which of those are possible and never which happen.</p></div></div>
        <div class="rec-item"><div class="k">${icon('clock', 10)} Whether bookings complete</div>
          <div class="b"><p>The outcomes are recorded, so this becomes answerable the moment the
            status vocabulary is normalised — and not before, because any count today is
            counting one vocabulary and skipping the other.</p></div></div>
        <div class="rec-item"><div class="k">${icon('users', 10)} Whether supply is enough</div>
          <div class="b"><p>A ratio of providers to requests, per area and per period. Nothing in a
            repository is a denominator.</p></div></div>
      </div>`,
      md: [
        '- **Whether demand finds supply.** How many looked, how many found somebody, how many',
        '  booked. The code shows which of those are possible and never which happen.',
        '- **Whether bookings complete.** The outcomes are recorded, so this becomes answerable the',
        '  moment the status vocabulary is normalised — and not before, because any count today is',
        '  counting one vocabulary and skipping the other.',
        '- **Whether supply is enough.** A ratio of providers to requests, per area and per period.',
        '  Nothing in a repository is a denominator.',
      ],
      band: {
        k: 'The order to do this in', i: 'compass',
        v: 'Normalise the statuses first. Every marketplace number worth having is derived from '
          + 'them, and one built on two vocabularies is wrong in a way nobody can see.',
      },
    }],
  }
}

export async function renderMarketReportPdf(
  report: MarketplaceReport,
  meta: MarketPdfMeta,
): Promise<FindingsPdfResult> {
  return renderFindingsPdf(marketDocSpec(report, meta), {
    at: meta.analysedAt,
    title: 'POSCHI marketplace health',
    subject: `Marketplace primitives derived from ${meta.root}`,
    what: 'marketplace inventory',
  })
}

export function renderMarketReportMarkdown(
  report: MarketplaceReport,
  meta: MarketPdfMeta,
): DocMarkdownResult {
  return renderDocMarkdown(marketDocSpec(report, meta), { what: 'marketplace inventory' })
}
