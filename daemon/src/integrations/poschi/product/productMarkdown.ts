// daemon/src/integrations/poschi/product/productMarkdown.ts
//
// The product report, as text.
//
// ── An opportunity is not a finding, and is not printed as one ───────────────
//
// Every other report here grades a finding by severity and confidence — how bad
// it would be, and how sure we are. An opportunity carries neither. It carries
// an evidence grade, which answers a different question: not "how sure are we
// this is true" but "how much of this did the code actually tell us". So it
// keeps its own block, with the grade and the reason for the grade, and it is
// never shown beside a severity it does not have.
//
// ── What the diagrams become ─────────────────────────────────────────────────
//
// The sitemap and the journey charts are the two places this report says
// something a table can also say: which screens exist and who reaches them, and
// which journey stages emit an event. Both become tables. The concept
// wireframes do not — a wireframe IS the proposal, and a list of its box labels
// would be a worse proposal rather than the same one in text — so those
// sections say they are in the PDF instead of pretending to carry them.

import { createHash } from 'node:crypto'
import {
  docHeader, bandLines, markdownGate, cell,
  type DocMarkdownResult,
} from '../reports/findingsMarkdown.js'
import { productCover } from './productReportHtml.js'
import { productStrings } from './productPdf.js'
import { phaseLabel, phaseRationale, type Roadmap, type Phase } from './roadmap.js'
import type { Opportunity } from './opportunities.js'
import type { LocalAnalysis } from './fromLocal.js'

const GRADE: Record<Opportunity['status'], string> = {
  verified: 'Verified',
  indicated: 'Indicated',
  hypothesis: 'Hypothesis',
}

/** One opportunity. The grade leads, because it decides how much of the rest a
 *  reader should act on. */
function opportunityLines(o: Opportunity, n: number): string[] {
  const out = [
    `### ${n}. ${o.title}`,
    '',
    `**Evidence: ${GRADE[o.status]}** · Area: ${o.area}`,
    '',
    `**The need.** ${o.need}`,
    '',
    `**Evidence.** ${o.evidence}`,
    '',
    o.files.length
      ? `**Where.** ${o.files.map((f) => `\`${f}\``).join(', ')}`
      : '**Where.** _No file — this rests on something not being in the checkout._',
    '',
    `**Why ${GRADE[o.status].toLowerCase()}.** ${o.statusBecause}`,
    '',
    `**How to validate.** ${o.validation}`,
    '',
    `**What to measure.** ${o.measure}`,
  ]
  if (o.dependencies.length > 0) {
    out.push('', `**Depends on.** ${o.dependencies.join(' · ')}`)
  }
  if (o.prompt) {
    out.push('', '**Claude Code prompt**', '', '```text', o.prompt, '```')
  }
  return out
}

/** The sitemap as a table: the route, what it is called, and who can reach it.
 *  Grouped by role rather than by path, because that is the question the
 *  drawing answers too. */
function sitemapMarkdown(analysis: LocalAnalysis): string[] {
  if (analysis.map.sitemap.length === 0) {
    return ['_No router file was found, so there is no map. That is a statement about what could be '
      + 'read, not about a product with no screens._']
  }

  const rows = [...analysis.map.sitemap]
    .map((s) => ({ ...s, derived: analysis.map.roles[s.route] }))
    .sort((a, b) => (a.derived?.role ?? 'unknown').localeCompare(b.derived?.role ?? 'unknown')
      || a.route.localeCompare(b.route))

  return [
    '| Reachable by | Route | Screen | Why that audience |',
    '| --- | --- | --- | --- |',
    ...rows.map((s) => `| ${cell(s.derived?.role ?? 'unknown')} | \`${cell(s.route)}\` | `
      + `${cell(s.name)} | ${cell(s.derived?.because ?? 'nothing in the router said')} |`),
    '',
    analysis.map.guardsFound
      ? 'This router guards some routes, so a screen outside a guard is genuinely public.'
      : '**This router applies no route-level guards.** So "unknown" above means the audience could '
        + 'not be established — not that the screen is public. An app that checks permissions inside '
        + 'its components looks exactly like this one from the router.',
    analysis.map.unresolved > 0
      ? `${analysis.map.unresolved} of ${analysis.map.sitemap.length} routes could not be resolved to `
        + 'an audience.'
      : 'Every route resolved to an audience.',
  ]
}

/** Each journey, stage by stage, with what emits and what does not. */
function journeyMarkdown(analysis: LocalAnalysis): string[] {
  if (analysis.audit.funnels.length === 0) {
    return ['_No journey was defined to audit against._']
  }

  const out: string[] = []
  for (const f of analysis.audit.funnels) {
    out.push(
      `**${f.name}** — ${f.measurable === 0
        ? 'cannot be measured at any step'
        : `${f.measurable} of ${f.events.length} steps emit`}.`,
      '',
      '| Stage | Event | Evidence | Seen in |',
      '| --- | --- | --- | --- |',
      ...f.events.map((e) => `| ${cell(e.stage)} | ${e.event ? `\`${cell(e.event)}\`` : '_unnamed_'} `
        + `| ${cell(e.evidence)}${e.blockedBy ? ` (blocked by ${cell(e.blockedBy)})` : ''} `
        + `| ${e.sites.length ? e.sites.map((s) => `\`${cell(s.path)}:${s.line}\``).join(', ') : '—'} |`),
      '',
      f.reading,
      '',
    )
  }
  out.push(
    '> **Why a half-instrumented journey is worse than none.** Drop-off is derived between adjacent '
    + 'measurable steps only. Everyone lost at a step that emits nothing is counted against the last '
    + 'step that does, which moves the apparent problem onto a screen that may be working perfectly.',
  )
  return out
}

export function buildProductMarkdown(
  analysis: LocalAnalysis,
  opportunities: Opportunity[],
  roadmap: Roadmap,
  opts: { concepts?: Array<{ title: string; caption: string; boxes: string[]; after: string }> } = {},
): string {
  const cover = productCover(analysis, opportunities)
  const phases = (['now', 'next', 'later'] as Phase[])
    .map((p) => ({ phase: p, items: roadmap.items.filter((r) => r.phase === p) }))
    .filter((p) => p.items.length > 0)

  const out = [
    ...docHeader({ ...cover, at: analysis.analysedAt }),
    '',
    '## Contents',
    '',
    'The product as it is, what cannot be measured about it, and what to do in what order.',
    '',
    '- What this was read from',
    '- The product today',
    '- Journeys',
    '- Opportunities',
    ...(opts.concepts?.length ? ['- Concepts'] : []),
    ...phases.map((p) => `- Roadmap — ${phaseLabel(p.phase)}`),
    '',

    // ── Provenance, first ──
    '## What this was read from',
    '',
    '**Before any of it is treated as evidence.**',
    '',
    'A report about the wrong codebase reads exactly like a report about the right one.',
    '',
    `- **The checkout.** \`${analysis.root}\` — ${analysis.filesScanned} of ${analysis.filesTotal} `
      + `source files were read${analysis.newest
        ? `, the newest dated ${analysis.newest.slice(0, 10)}` : ''}.`,
    '- **No commit, and that matters.** This is a folder, not a clone. It has no commit and no '
      + 'branch, so nothing here can say whether it matches what is deployed. Every finding is true '
      + 'of the files that were read; whether those are current is a question this cannot answer.',
    `- **Where the routes came from.** ${analysis.routerSources.length
      ? analysis.routerSources.map((r) => `\`${r.path}\` — ${r.routes} routes, declared as `
        + `${r.dialect === 'config' ? 'a configuration array' : 'JSX'}`).join('; ')
      : 'No router file was found, so there is no map below.'}`,
    '- **What is inference.** Screens and paths are read directly. Who each screen is FOR is '
      + 'inferred: this router applies no guards, so audience comes from the path prefix where there '
      + 'is one and is left unestablished where there is not. Every brief says which it relied on.',
    ...bandLines({
      k: 'Standing constraint',
      v: 'Read only. Nothing in this analysis writes to the POSCHI codebase, and no recommendation '
        + 'here has been applied to it.',
    }),
    '',

    // ── The map ──
    '## The product today',
    '',
    `**${analysis.map.sitemap.length} screens, and ${analysis.map.guardsFound
      ? 'the guards the router applies' : 'no route-level access control'}.**`,
    '',
    'Grouped by who can reach each screen rather than by path, because that is the question.',
    '',
    ...sitemapMarkdown(analysis),
    '',

    // ── Journeys ──
    '## Journeys',
    '',
    '**What this product can and cannot measure about itself.**',
    '',
    'Steps come from the measurement contract; whether each emits comes from the source.',
    '',
    ...journeyMarkdown(analysis),
    '',

    // ── Opportunities ──
    '## Opportunities',
    '',
  ]

  if (opportunities.length === 0) {
    out.push('_No opportunity was derived. That is a statement about what these files showed, not a '
      + 'finding that there is nothing to build._')
  } else {
    out.push(
      `**${opportunities.length} opportunit${opportunities.length === 1 ? 'y' : 'ies'}.** `
        + 'Each one names what was found, where, and how strongly it is supported.',
      ...bandLines({
        k: 'What the grades mean',
        v: 'Verified — the code says so. Indicated — the code supports it and something outside the '
          + 'code would settle it. Hypothesis — the code is consistent with it and so are other '
          + 'explanations.',
      }),
      '',
    )
    opportunities.forEach((o, i) => out.push(...opportunityLines(o, i + 1), ''))
  }

  // ── Concepts ──
  if (opts.concepts?.length) {
    out.push('', '## Concepts', '')
    for (const c of opts.concepts) {
      out.push(
        `**${c.title}**`,
        '',
        '_The wireframe itself is in the PDF. A list of its box labels would be a different, worse '
          + 'proposal rather than the same one in text._',
        '',
        c.caption,
        '',
        c.after,
        '',
      )
    }
    out.push(
      '> **Read this as a question, not a plan.** These sketches exist so the decision they depend '
      + 'on can be discussed concretely. They are not a recommendation to build, and the briefs they '
      + 'belong to are graded Hypothesis.',
    )
  }

  // ── Roadmap ──
  for (const { phase, items } of phases) {
    out.push(
      '',
      `## Roadmap — ${phaseLabel(phase)}`,
      '',
      `**${phaseLabel(phase)}: ${items.length} item${items.length === 1 ? '' : 's'}.**`,
      '',
      phaseRationale(phase, items),
      '',
    )
    items.forEach((r, i) => out.push(
      `${i + 1}. **${r.opportunity.title}** — ${GRADE[r.opportunity.status]}`,
      `   - ${r.placement}`,
      `   - _Validate:_ ${r.opportunity.validation}`,
      `   - _Measure:_ ${r.opportunity.measure}`,
    ))
    out.push(...bandLines({ k: 'The ordering rule', v: roadmap.rule }))
  }

  return `${out.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd()}\n`
}

export function renderProductReportMarkdown(
  analysis: LocalAnalysis,
  opportunities: Opportunity[],
  roadmap: Roadmap,
  opts: Parameters<typeof buildProductMarkdown>[3] = {},
): DocMarkdownResult {
  // The same string list the PDF is screened against — the two documents print
  // the same material, so a second list would be a second chance to miss a
  // field.
  const rejections = markdownGate(
    productStrings(analysis, opportunities),
    'product report',
  )
  if (rejections.length > 0) return { ok: false, rejections }

  const markdown = buildProductMarkdown(analysis, opportunities, roadmap, opts)
  return {
    ok: true,
    markdown,
    sha256: createHash('sha256').update(markdown, 'utf8').digest('hex'),
    findings: opportunities.length,
  }
}
