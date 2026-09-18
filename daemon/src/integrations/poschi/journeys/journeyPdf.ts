// daemon/src/integrations/poschi/journeys/journeyPdf.ts
//
// Each role's journey as a document.
//
// ── Drawn per role, because a gap is not shared ──────────────────────────────
//
// Three roles with the same gap look like one problem in a list and three
// problems in a diagram — and the diagram is right. A client who cannot get
// help and a stylist who cannot get help are two different conversations with
// two different people, even when one screen would serve both.
//
// So every role gets its own chain, drawn left to right, with the stages that
// have nothing behind them drawn as holes rather than omitted. A stage left out
// of a diagram reads as a stage that does not apply.

import { esc } from '../reports/reportHtml.js'
import { icon } from '../reports/icons.js'
import { renderFindingsPdf, type FindingsPdfResult } from '../reports/findingsPdf.js'
import {
  renderDocMarkdown, cell, type DocMarkdownResult,
} from '../reports/findingsMarkdown.js'
import type { DocSpec } from '../reports/findingsDoc.js'
import { STAGES, type JourneyReport, type RoleJourney } from './analyse.js'

export interface JourneyPdfMeta {
  root: string
  analysedAt: string
}

/** One role's chain. Holes are drawn, never dropped. */
function chainSvg(j: RoleJourney, width = 690): string {
  const PAD = 10
  const gap = 8
  const boxW = Math.floor((width - PAD * 2 - gap * (STAGES.length - 1)) / STAGES.length)
  const boxH = 40
  const top = 26
  const H = top + boxH + 30

  const parts = j.steps.map((s, i) => {
    const x = PAD + i * (boxW + gap)
    const fill = s.missing ? '#FFFFFF' : '#E8F0E4'
    const stroke = s.missing ? '#C88A8A' : '#7CAF6C'
    const link = i > 0
      ? `<line x1="${x - gap}" y1="${top + boxH / 2}" x2="${x}" y2="${top + boxH / 2}" `
        + `stroke="${s.missing || j.steps[i - 1]!.missing ? '#C4C4C4' : '#7CAF6C'}" stroke-width="1"`
        + `${s.missing || j.steps[i - 1]!.missing ? ' stroke-dasharray="2 2"' : ''} />`
      : ''
    return link
      + `<rect x="${x}" y="${top}" width="${boxW}" height="${boxH}" rx="3" fill="${fill}" `
      + `stroke="${stroke}" stroke-width="0.9"${s.missing ? ' stroke-dasharray="3 2"' : ''} />`
      + `<text x="${x + boxW / 2}" y="${top + 15}" font-size="7.6" font-weight="600" fill="#2a2a2a" `
      + `text-anchor="middle">${esc(s.name)}</text>`
      + `<text x="${x + boxW / 2}" y="${top + 27}" font-size="6.6" fill="#7a7a7a" `
      + `text-anchor="middle">${esc(stageWord(s))}</text>`
  }).join('')

  return `<svg viewBox="0 0 ${width} ${H}" xmlns="http://www.w3.org/2000/svg" role="img">
    <text x="${PAD}" y="14" font-size="9.4" font-weight="600" fill="#2a2a2a">${esc(j.role)}</text>
    <text x="${PAD + 60}" y="14" font-size="7.6" fill="#9a9a9a">${
      j.gaps.length === 0
        ? 'every stage has a surface'
        : `${j.steps.length - j.gaps.length} of ${j.steps.length} stages have a surface`}</text>
    ${parts}
  </svg>`
}

/** What one stage has behind it. Shared with the diagram so a cell and a box
 *  cannot describe the same stage differently. */
function stageWord(s: RoleJourney['steps'][number]): string {
  if (s.missing) return 'nothing'
  if (s.routes.length > 0) return `${s.routes.length} route${s.routes.length === 1 ? '' : 's'}`
  return 'endpoint'
}

/**
 * Every role against every stage.
 *
 * A matrix rather than a list per role, for the same reason the PDF draws the
 * chains one under another: a column with "nothing" in every row is the thing
 * worth seeing, and it is invisible when each role is written out separately.
 * Stages with nothing behind them are cells reading "nothing" — never blanks,
 * which read as a question nobody asked.
 */
function journeyMatrix(report: JourneyReport): string[] {
  if (report.journeys.length === 0) {
    return ['_No role was derived from the router, so no journey could be walked. That is a gap in '
      + 'what could be read, not a product without roles._']
  }

  return [
    `| Role | ${STAGES.map((s) => cell(s.name)).join(' | ')} | Stages served |`,
    `| --- | ${STAGES.map(() => '---').join(' | ')} | --- |`,
    ...report.journeys.map((j) => `| ${cell(j.role)} | `
      + `${j.steps.map((s) => stageWord(s)).join(' | ')} | `
      + `${j.steps.length - j.gaps.length} of ${j.steps.length} |`),
  ]
}

export function journeyDocSpec(report: JourneyReport, meta: JourneyPdfMeta): DocSpec {
  const roles = report.journeys.map((j) => j.role)
  const shared = STAGES.filter((s) => report.journeys.every((j) => j.gaps.includes(s.id)))

  return {
    kicker: 'Role journeys',
    h1: shared.length > 0
      ? `Every role is missing ${shared.map((s) => s.name.toLowerCase()).join(', ')}.`
      : 'Every role has a surface for every stage.',
    period: meta.root,
    standfirst: `${roles.length} role${roles.length === 1 ? '' : 's'} — `
      + `${roles.join(', ')} — walked from arriving to leaving. `
      + 'This asks whether a journey can be WALKED, where the instrumentation audit asks whether it '
      + 'can be MEASURED. They fail differently and they are fixed by different people.',
    meta: [
      { k: 'Roles', v: String(roles.length) },
      { k: 'Stages', v: String(STAGES.length) },
      { k: 'Missing for everyone', v: shared.length ? shared.map((s) => s.name).join(', ') : 'none' },
    ],
    runHead: 'POSCHI / Role journeys',
    handling: 'internal business intelligence · read-only · derived from source',
    at: meta.analysedAt,
    title: 'POSCHI role journeys',
    tocDeck: 'One chain per role, and the stages nothing serves.',
    tocBand: {
      k: 'Where the stages come from', i: 'info',
      v: 'Not from the code. They are the stages any account-based product has, and the analysis is '
        + 'which of them this product has a surface for — deriving them from the routes would '
        + 'let the product define its own completeness, and a journey with a missing middle would '
        + 'score full marks.',
    },
    before: [
      {
        name: 'The journeys',
        h2: roles.length === 1 ? 'One role, end to end.' : `${roles.length} roles, end to end.`,
        deck: 'A stage with nothing behind it is drawn as a hole rather than left out.',
        body: report.journeys.map((j) => chainSvg(j)).join(''),
        md: journeyMatrix(report),
        band: {
          k: 'Why a shared gap is still several problems', i: 'compass',
          v: 'Three roles missing the same stage looks like one item in a list. It is three '
            + 'conversations with three different people, even where one screen would serve them '
            + 'all.',
        },
      },
      {
        name: 'What each stage means',
        h2: 'The question the person is asking.',
        body: `<div class="rec-grid">${STAGES.map((s) => `<div class="rec-item">`
          + `<div class="k">${icon('route', 10)} ${esc(s.name)}</div>`
          + `<div class="b"><p>${esc(s.intent)}</p></div></div>`).join('')}</div>`,
        md: STAGES.map((s) => `- **${s.name}.** ${s.intent}`),
        band: {
          k: 'A gap is a place to look', i: 'info',
          v: 'A screen can serve a stage this analysis does not associate with it, so every gap '
            + 'below is somewhere to check rather than a proven hole. Most take a minute in the app '
            + 'to settle.',
        },
      },
    ],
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
      tag: f.role,
    })),
    tagLabel: 'Role',
    findingsDeck: 'Each finding names the role or roles it affects.',
    after: [{
      name: 'What a repository cannot answer',
      h2: 'Whether any of it works.',
      body: `<div class="rec-grid">
        <div class="rec-item"><div class="k">${icon('chartColumn', 10)} Where people actually stop</div>
          <div class="b"><p>A stage having a screen says nothing about whether people get through
            it. That is the instrumentation audit’s question, and this product emits no events
            to answer it with.</p></div></div>
        <div class="rec-item"><div class="k">${icon('users', 10)} Whether a gap is felt</div>
          <div class="b"><p>No help surface matters if people need help. How often they do is a
            support inbox and a set of conversations, neither of which is in the code.</p></div></div>
        <div class="rec-item"><div class="k">${icon('clock', 10)} What leaving costs today</div>
          <div class="b"><p>If closing an account is done by hand, the cost is a workload and a
            response time. Both are operational facts, and knowing which is the first thing to
            establish.</p></div></div>
      </div>`,
      md: [
        '- **Where people actually stop.** A stage having a screen says nothing about whether people',
        '  get through it. That is the instrumentation audit’s question, and this product emits no',
        '  events to answer it with.',
        '- **Whether a gap is felt.** No help surface matters if people need help. How often they do',
        '  is a support inbox and a set of conversations, neither of which is in the code.',
        '- **What leaving costs today.** If closing an account is done by hand, the cost is a workload',
        '  and a response time. Both are operational facts, and knowing which is the first thing to',
        '  establish.',
      ],
      band: {
        k: 'The cheapest way to check all of this', i: 'compass',
        v: 'Walk each journey as each role, once. Half an hour settles every gap in this report, '
          + 'and it is the only method available until events exist.',
      },
    }],
  }
}

export async function renderJourneyReportPdf(
  report: JourneyReport,
  meta: JourneyPdfMeta,
): Promise<FindingsPdfResult> {
  return renderFindingsPdf(journeyDocSpec(report, meta), {
    at: meta.analysedAt,
    title: 'POSCHI role journeys',
    subject: `Role journeys derived from ${meta.root}`,
    what: 'journey report',
  })
}

export function renderJourneyReportMarkdown(
  report: JourneyReport,
  meta: JourneyPdfMeta,
): DocMarkdownResult {
  return renderDocMarkdown(journeyDocSpec(report, meta), { what: 'journey report' })
}
