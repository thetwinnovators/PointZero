// daemon/src/integrations/poschi/monetization/moneyMarkdown.ts
//
// The monetization inventory, as text.
//
// ── The answer still comes before the inventory ──────────────────────────────
//
// A surface is convincing on its own: plans, a pricing page, a transaction
// history, a revenue total on a dashboard. All of it can exist while nothing is
// collected, and a reader who meets the inventory before the answer will read
// the inventory AS the answer. So the order on paper is the order here, and the
// first section is the evidence for the cover sentence rather than a feature
// list.
//
// ── Where this is longer than the PDF, and why ───────────────────────────────
//
// Each finding here carries its Claude Code prompt; the PDF does not print
// them. That is a gap in the PDF rather than an addition here.

import { createHash } from 'node:crypto'
import {
  findingLines, docHeader, bandLines, markdownGate, cell,
  type DocMarkdownResult,
} from '../reports/findingsMarkdown.js'
import { moneyCover, type MoneyReportMeta } from './moneyReportHtml.js'
import type { MonetizationReport, MoneyFinding } from './analyse.js'

/** Everything this document prints that came from the source tree. A charge
 *  site's snippet is a line of somebody's code, quoted verbatim — the single
 *  likeliest place in this report for a key or an address to appear. */
function moneyStrings(report: MonetizationReport, meta: MoneyReportMeta): Array<[string, string]> {
  const s = report.surfaces
  const out: Array<[string, string]> = [
    ['root', meta.root],
    ...s.named.map((n, i) => [`named[${i}]`, n] as [string, string]),
    ...s.processors.map((p, i) => [`processors[${i}]`, p] as [string, string]),
    ...s.webhooks.map((w, i) => [`webhooks[${i}]`, w] as [string, string]),
    ...s.priceSites.map((p, i) => [`priceSites[${i}]`, p] as [string, string]),
    ...s.revenueAggregation.map((p, i) => [`revenueAggregation[${i}]`, p] as [string, string]),
    ...s.chargeSites.flatMap((c, i) => ([
      [`chargeSites[${i}].path`, c.path], [`chargeSites[${i}].snippet`, c.snippet],
    ] as Array<[string, string]>)),
    ...s.placeholders.flatMap((p, i) => ([
      [`placeholders[${i}].path`, p.path], [`placeholders[${i}].snippet`, p.snippet],
    ] as Array<[string, string]>)),
  ]
  for (const f of report.findings) {
    out.push([`${f.id}.title`, f.title], [`${f.id}.detail`, f.detail])
    out.push([`${f.id}.because`, f.because], [`${f.id}.next`, f.next])
    if (f.prompt) out.push([`${f.id}.prompt`, f.prompt])
    f.files.forEach((p, i) => out.push([`${f.id}.files[${i}]`, p]))
  }
  return out
}

const asDoc = (f: MoneyFinding) => ({ ...f, prompt: f.prompt ?? null })

export function buildMoneyMarkdown(report: MonetizationReport, meta: MoneyReportMeta): string {
  const s = report.surfaces
  const cover = moneyCover(report, meta)

  const out = [
    ...docHeader({ ...cover, at: meta.analysedAt }),
    '',
    '## Contents',
    '',
    'Read from source only. Nothing was run, and no financial system was contacted.',
    '',
    '- Does money move',
    '- Findings',
    '- What a repository cannot answer',
    '',
    '> **Scope.** What the product does about money: processors, charge calls, webhooks, prices, and '
      + 'the endpoints that grant a paid thing. Not how much revenue there is, not whether the '
      + 'pricing is right — those need financial data and customers.',
    '',

    // ── The answer, and its evidence ──
    '## Does money move',
    '',
    `**${cover.h1}**`,
    '',
    'The evidence for the sentence above, before any inventory.',
    '',
    '| What would have to exist | Found |',
    '| --- | --- |',
    `| A payment processor in the manifest | ${s.processors.length
      ? cell(s.processors.join(', ')) : '**none**'} |`,
    `| A call that creates a charge or a checkout | ${s.chargeSites.length || '**none**'} |`,
    `| A webhook to hear what happened afterwards | ${s.webhooks.length || '**none**'} |`,
    `| Prices defined in code | ${s.priceSites.length || '**none**'} |`,
    '',
  ]

  if (s.placeholders.length > 0) {
    out.push(
      'Money paths their authors marked unfinished:',
      '',
      '```text',
      ...s.placeholders.slice(0, 5).map((p) => `${p.path}:${p.line}   ${p.snippet}`),
      '```',
      '',
    )
  }

  out.push(...bandLines({
    k: 'What this cannot see',
    v: 'A payment taken outside the product — a link sent by hand, an invoice paid by transfer, a '
      + 'hosted checkout on another domain — leaves no trace in this code. Absence of collection '
      + 'here is not absence of revenue; it is absence of collection BY THE PRODUCT.',
  }))

  // ── Findings ──
  out.push('', '## Findings', '')
  if (report.findings.length === 0) {
    out.push('_Nothing in these files concerns money at all. That is a finding about the checkout, '
      + 'and the section above says what would have had to exist for it to mean more._')
  } else {
    out.push(
      `**${report.findings.length} finding${report.findings.length === 1 ? '' : 's'}.** `
        + 'Severity is how much it would matter. Confidence is how sure we are. They are different.',
    )
    if (meta.stale) {
      out.push(...bandLines({
        k: 'The checkout is behind the deployed product',
        v: 'Findings marked "rests on an absence" rest on something not being in these files, and '
          + 'these files are known to be older than what is deployed. Discount those as a group.',
      }))
    }
    out.push('')
    report.findings.forEach((f, i) => out.push(...findingLines(asDoc(f), i + 1), ''))
  }

  // ── What money data would answer ──
  out.push(
    '',
    '## What a repository cannot answer',
    '',
    '**The questions that need financial data.**',
    '',
    'Listed so nobody mistakes this report for a revenue analysis.',
    '',
    '- **How much revenue there is.** Needs settled payments from a processor or a bank, not rows in '
      + `an application database. ${report.surfaceWithoutCollection
        ? 'Particularly here: the transaction records this product writes were not created by a payment.'
        : 'The transaction records are a starting point and still need reconciling.'}`,
    '- **Whether the pricing is right.** Needs customers who were offered it and either paid or did '
      + 'not. The plan definitions in code say what is asked for, never what anybody was willing to '
      + 'pay.',
    '- **Whether subscriptions last.** Needs a time series of renewals and cancellations. A cancel '
      + 'endpoint shows the action is possible, not how often it is taken.',
    '- **Which plan earns most.** Needs amounts that correspond to money received. Any breakdown '
      + 'built on records nothing settled would rank plans by how often a row was written.',
    ...bandLines({
      k: 'The smallest useful next step',
      v: report.surfaceWithoutCollection
        ? 'Answer one question before adding any data source: how does money reach the business '
          + 'today? Everything above changes depending on the answer, and it is a conversation '
          + 'rather than an integration.'
        : 'Connect the processor’s own reporting. It is the only source that can say what was '
          + 'settled, and it is one integration rather than four.',
    }),
  )

  return `${out.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd()}\n`
}

export function renderMoneyReportMarkdown(
  report: MonetizationReport,
  meta: MoneyReportMeta,
): DocMarkdownResult {
  const rejections = markdownGate(moneyStrings(report, meta), 'monetization inventory')
  if (rejections.length > 0) return { ok: false, rejections }

  const markdown = buildMoneyMarkdown(report, meta)
  return {
    ok: true,
    markdown,
    sha256: createHash('sha256').update(markdown, 'utf8').digest('hex'),
    findings: report.findings.length,
  }
}
