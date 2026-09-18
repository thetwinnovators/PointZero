// daemon/src/integrations/poschi/monetization/moneyReportHtml.ts
//
// The monetization inventory, as a document.
//
// ── One question on the cover ────────────────────────────────────────────────
//
// Does money move. Everything else in this report is the surface built around
// that answer, and a surface is convincing on its own: plans, a pricing page, a
// transaction history, a revenue total on an admin dashboard. All of it can
// exist while nothing is collected, and a reader who meets the inventory before
// the answer will read the inventory as the answer.
//
// So the cover states it in a sentence, and the first sheet is the evidence for
// that sentence rather than a list of features.

import { CSS, esc, dateLabel } from '../reports/reportHtml.js'
import { poschiFontFace, boltSvg } from '../reports/brand.js'
import { icon, type IconName } from '../reports/icons.js'
import { packFindings } from '../reports/findingsDoc.js'
import type { DocCover } from '../reports/findingsMarkdown.js'
import type { MonetizationReport, MoneyFinding, Severity } from './analyse.js'

export interface MoneyReportMeta {
  root: string
  analysedAt: string
  /** True when the checkout is known to be behind the deployed product. */
  stale: boolean
}

const SEV: Record<Severity, { label: string; cls: string }> = {
  high: { label: 'High', cls: 'bad' },
  medium: { label: 'Medium', cls: 'warn' },
  low: { label: 'Low', cls: 'warn' },
  info: { label: 'Context', cls: 'ok' },
}

const CONF: Record<MoneyFinding['confidence'], string> = {
  verified: 'Verified', indicated: 'Indicated', hypothesis: 'Hypothesis',
}

function findingBlock(f: MoneyFinding): string {
  const s = SEV[f.severity]
  return `<div class="brief">
    <div class="brief-h">
      <span class="ev ${s.cls}">${esc(s.label)}</span>
      <span class="ev ${f.confidence === 'verified' ? 'ok' : 'warn'}">${esc(CONF[f.confidence])}</span>
      <span class="brief-area">${esc(f.area)}</span>
      ${f.isAbsence ? '<span class="brief-area abs">absence</span>' : ''}
    </div>
    <div class="brief-t">${esc(f.title)}</div>
    <dl class="brief-d">
      <dt>What was found</dt><dd>${esc(f.detail)}</dd>
      ${f.files.length ? `<dt>Where</dt><dd class="src">${f.files
        .map((x) => `<code>${esc(x)}</code>`).join('<br />')}</dd>` : ''}
      <dt>Why ${esc(CONF[f.confidence].toLowerCase())}</dt><dd>${esc(f.because)}</dd>
      <dt>What to do</dt><dd>${esc(f.next)}</dd>
    </dl>
  </div>`
}

/**
 * What this inventory says about itself, once.
 *
 * Read by the HTML builder below and by the Markdown export. `h1` is the
 * sentence the whole report exists to support, and it appears twice inside the
 * document itself — on the cover and as the heading of the sheet that shows its
 * evidence. Three copies of one sentence is two too many.
 */
export function moneyCover(report: MonetizationReport, meta: MoneyReportMeta): DocCover {
  const s = report.surfaces

  return {
    kicker: 'Monetization inventory',
    title: 'POSCHI monetization inventory',
    handling: 'internal business intelligence · read-only · derived from source',
    h1: report.surfaceWithoutCollection
      ? 'A monetization surface exists. Nothing in these files collects payment.'
      : s.processors.length || s.chargeSites.length
        ? 'Payment is wired, and this is what is built around it.'
        : 'No monetization of any kind appears in these files.',
    period: meta.root,
    standfirst: `${s.named.length} paid endpoint(s) or page(s), `
      + `${s.priceSites.length} file(s) defining a price, ${s.processors.length} payment processor(s) `
      + `in the manifest, ${s.chargeSites.length} call site(s) that would move money`
      + `${s.placeholders.length ? `, and ${s.placeholders.length} money path(s) marked unfinished by `
        + 'their own authors' : ''}. What revenue there is, and whether pricing is right, are not '
      + 'questions a repository can answer.`,
    meta: [
      { k: 'Processors', v: s.processors.length ? s.processors.join(', ') : 'none declared' },
      { k: 'Charge call sites', v: String(s.chargeSites.length) },
      { k: 'Webhooks', v: String(s.webhooks.length || 'none') },
    ],
  }
}

export function buildMoneyReportHtml(
  report: MonetizationReport,
  meta: MoneyReportMeta,
): { html: string; markAuthentic: boolean } {
  const face = poschiFontFace()
  const cover = moneyCover(report, meta)
  const handling = cover.handling
  const runHead = `POSCHI / Monetization inventory · ${esc(dateLabel(meta.analysedAt))}`
  const s = report.surfaces

  let folio = 1
  const pages: string[] = []
  let section = 0
  const secNo = () => String(++section).padStart(2, '0')
  const toc: Array<{ n: string; name: string; page: number }> = []

  const sheet = (
    o: { n: string; name: string; h2: string; deck?: string; body: string; band?: { k: string; v: string; i?: IconName } },
    page = ++folio,
  ) => {
    if (!toc.some((t) => t.n === o.n && t.name === o.name)) toc.push({ n: o.n, name: o.name, page })
    return `<section class="sheet">
      <div class="head"><span>${runHead}</span><span>${handling}</span></div>
      <div class="head-rule"></div>
      <div class="sec"><span class="n">${esc(o.n)}</span>/ ${esc(o.name)}</div>
      <h2>${esc(o.h2)}</h2>
      ${o.deck ? `<p class="deck">${esc(o.deck)}</p>` : ''}
      ${o.body}
      ${o.band ? `<div class="band"><span class="k">${icon(o.band.i ?? 'compass', 10)} ${esc(o.band.k)}</span>`
        + `<span class="v">${esc(o.band.v)}</span></div>` : ''}
      <div class="foot">
        <span class="who">${boltSvg(9)}<span>Prepared by FlowAgent</span></span>
        <span>${handling} · page ${page}</span>
      </div>
    </section>`
  }

  const answer = cover.h1

  // ── Cover ──
  pages.push(`<section class="sheet cover">
    <div class="mark">POSCHI</div><div class="mark-rule"></div>
    <div class="kicker">${esc(cover.kicker)}</div>
    <h1>${esc(cover.h1)}</h1>
    <div class="period">${esc(cover.period)}</div>
    <p class="standfirst">${esc(cover.standfirst)}</p>
    <div class="meta">${cover.meta.map((mm) => `<div><div class="k">${esc(mm.k)}</div>`
      + `<div class="v">${esc(mm.v)}</div></div>`).join('')}</div>
    <div class="byline">
      <span class="who">${boltSvg(11, '#A98BFF')}<span>Prepared by FlowAgent</span></span>
      <span>Prepared ${esc(dateLabel(meta.analysedAt))} · ${handling} · page 1</span>
    </div>
  </section>`)

  const tocIndex = pages.length
  const tocPage = ++folio
  pages.push('')

  // ── Does money move ──
  pages.push(sheet({
    n: secNo(), name: 'Does money move',
    h2: esc(answer),
    deck: 'The evidence for the sentence on the cover, before any inventory.',
    body: `<table class="aud">
      <thead><tr><th>What would have to exist</th><th>Found</th></tr></thead>
      <tbody>
        <tr><td class="stage">A payment processor in the manifest</td>
          <td class="ev-c"><span class="ev ${s.processors.length ? 'ok' : 'bad'}">${
            s.processors.length ? esc(s.processors.join(', ')) : 'none'}</span></td></tr>
        <tr><td class="stage">A call that creates a charge or a checkout</td>
          <td class="ev-c"><span class="ev ${s.chargeSites.length ? 'ok' : 'bad'}">${
            s.chargeSites.length || 'none'}</span></td></tr>
        <tr><td class="stage">A webhook to hear what happened afterwards</td>
          <td class="ev-c"><span class="ev ${s.webhooks.length ? 'ok' : 'bad'}">${
            s.webhooks.length || 'none'}</span></td></tr>
        <tr><td class="stage">Prices defined in code</td>
          <td class="ev-c"><span class="ev ${s.priceSites.length ? 'ok' : 'warn'}">${
            s.priceSites.length || 'none'}</span></td></tr>
      </tbody></table>
      ${s.placeholders.length ? `<p class="reading">Money paths their authors marked unfinished:</p>
        <pre class="quote">${s.placeholders.slice(0, 5)
          .map((p) => esc(`${p.path}:${p.line}   ${p.snippet}`)).join('\n')}</pre>` : ''}`,
    band: { k: 'What this cannot see', i: 'info',
      v: 'A payment taken outside the product — a link sent by hand, an invoice paid by transfer, a '
        + 'hosted checkout on another domain — leaves no trace in this code. Absence of collection '
        + 'here is not absence of revenue; it is absence of collection BY THE PRODUCT.' },
  }))

  // ── Findings ──
  //
  // Packed against a height budget rather than counted. This document does not
  // print its prompts yet, so nothing here is near the budget — it uses the
  // same rule so that the day it does, the pages do not quietly double up.
  let from = 0
  for (const [g, group] of packFindings(report.findings).entries()) {
    const to = from + group.length
    pages.push(sheet({
      n: secNo(), name: group.length === 1 ? `Finding ${to}` : `Findings ${from + 1}–${to}`,
      h2: g === 0 ? 'What is built, and what it implies.' : 'Findings, continued.',
      deck: g === 0
        ? 'Severity is how much it would matter. Confidence is how sure we are. They are different.'
        : undefined,
      body: group.map(findingBlock).join(''),
      band: g === 0 && meta.stale
        ? { k: 'The checkout is behind the deployed product', i: 'triangleAlert',
          v: 'Findings marked "absence" rest on something not being in these files, and these files '
            + 'are known to be older than what is deployed. Discount those as a group.' }
        : undefined,
    }))
    from = to
  }

  // ── What money data would answer ──
  pages.push(sheet({
    n: secNo(), name: 'What a repository cannot answer',
    h2: 'The questions that need financial data.',
    deck: 'Listed so nobody mistakes this report for a revenue analysis.',
    body: `<div class="rec-grid">
      <div class="rec-item"><div class="k">${icon('chartColumn', 10)} How much revenue there is</div>
        <div class="b"><p>Needs settled payments from a processor or a bank, not rows in an
          application database. ${report.surfaceWithoutCollection
            ? 'Particularly here: the transaction records this product writes were not created by a payment.'
            : 'The transaction records are a starting point and still need reconciling.'}</p></div></div>
      <div class="rec-item"><div class="k">${icon('users', 10)} Whether the pricing is right</div>
        <div class="b"><p>Needs customers who were offered it and either paid or did not. The plan
          definitions in code say what is asked for, never what anybody was willing to pay.</p></div></div>
      <div class="rec-item"><div class="k">${icon('clock', 10)} Whether subscriptions last</div>
        <div class="b"><p>Needs a time series of renewals and cancellations. A cancel endpoint shows
          the action is possible, not how often it is taken.</p></div></div>
      <div class="rec-item"><div class="k">${icon('scale', 10)} Which plan earns most</div>
        <div class="b"><p>Needs amounts that correspond to money received. Any breakdown built on
          records nothing settled would rank plans by how often a row was written.</p></div></div>
    </div>`,
    band: { k: 'The smallest useful next step', i: 'compass',
      v: report.surfaceWithoutCollection
        ? 'Answer one question before adding any data source: how does money reach the business '
          + 'today? Everything above changes depending on the answer, and it is a conversation '
          + 'rather than an integration.'
        : 'Connect the processor’s own reporting. It is the only source that can say what was '
          + 'settled, and it is one integration rather than four.' },
  }))

  pages[tocIndex] = sheet({
    n: '—', name: 'Contents',
    h2: 'What is in this inventory.',
    deck: 'Read from source only. Nothing was run, and no financial system was contacted.',
    body: `<div class="toc">${toc.map((t) => `<div class="toc-r">`
      + `<span class="toc-n">${esc(t.n)}</span>`
      + `<span class="toc-name">${esc(t.name)}</span>`
      + `<span class="toc-dots"></span>`
      + `<span class="toc-p">${t.page}</span></div>`).join('')}</div>`,
    band: { k: 'Scope', i: 'info',
      v: 'What the product does about money: processors, charge calls, webhooks, prices, and the '
        + 'endpoints that grant a paid thing. Not how much revenue there is, not whether the pricing '
        + 'is right — those need financial data and customers.' },
  }, tocPage)

  return {
    markAuthentic: face.authentic,
    html: `<!doctype html><html><head><meta charset="utf-8">`
      + `<title>POSCHI monetization inventory</title>`
      + `<style>${CSS(face.css)}${EXTRA_CSS}</style></head><body>${pages.join('')}</body></html>`,
  }
}

const EXTRA_CSS = `
.ev { display:inline-block; padding:.3mm 1.4mm; border-radius:1mm; font-size:6.6pt;
  font-weight:600; letter-spacing:.02em; border:.4pt solid; }
.ev.ok { color:#2f6b3a; border-color:#9cc4a4; }
.ev.warn { color:#8a6a1f; border-color:#d4bc82; }
.ev.bad { color:#8a3030; border-color:#d0a0a0; }
.brief { border:.4pt solid #e2e2e2; border-radius:1.4mm; padding:3mm 3.4mm; margin-bottom:3mm; }
.brief-h { display:flex; align-items:center; gap:2mm; margin-bottom:1.2mm; }
.brief-area { font-size:6.8pt; text-transform:uppercase; letter-spacing:.05em; color:#8a8a8a; }
.brief-area.abs { color:#a07a3a; }
.brief-t { font-size:10pt; font-weight:600; margin-bottom:1.8mm; }
.brief-d { margin:0; font-size:8pt; line-height:1.45; }
.brief-d dt { float:left; clear:left; width:24mm; color:#8a8a8a; font-size:7pt;
  text-transform:uppercase; letter-spacing:.03em; padding-top:.3mm; }
.brief-d dd { margin:0 0 1.4mm 26mm; }
.brief-d dd.src code { font-size:7pt; color:#5A6E4A; }
.aud { width:100%; border-collapse:collapse; margin:2mm 0 3mm; font-size:8.4pt; }
.aud th { text-align:left; font-weight:600; color:#6b6b6b; border-bottom:.4pt solid #d8d8d8;
  padding:1.4mm 2mm 1.4mm 0; text-transform:uppercase; letter-spacing:.04em; font-size:6.6pt; }
.aud td { padding:1.8mm 2mm 1.8mm 0; border-bottom:.3pt solid #ececec; vertical-align:top; }
.aud .stage { font-weight:600; width:62%; }
.reading { font-size:8.2pt; line-height:1.5; margin:2mm 0 1mm; }
.quote { margin:0; font-size:7pt; line-height:1.45; white-space:pre-wrap; background:#FAFAF8;
  border:.3pt solid #ececec; border-radius:1mm; padding:2mm; color:#3a3a3a; }
`
