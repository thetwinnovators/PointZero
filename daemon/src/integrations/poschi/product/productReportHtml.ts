// daemon/src/integrations/poschi/product/productReportHtml.ts
//
// The product intelligence report.
//
// ── What this document is for ────────────────────────────────────────────────
//
// To connect what the product has today, where value could be created, and what
// to do next — with every claim traceable to a file somebody can open.
//
// ── The rule that shapes every page ──────────────────────────────────────────
//
// Nothing in here may assert a user behaviour, a conversion rate or a revenue
// effect. A repository cannot see any of those. It can show what exists, what
// does not, and what cannot currently be measured — and the third of those is
// the finding this product most needs, because it is the reason the first two
// cannot yet be argued about with evidence.
//
// So every brief carries a grade and the reason for that grade, the roadmap
// prints the rule that produced its order, and the cover states which checkout
// was read. A reader who distrusts a conclusion can get to the file it came
// from in one step. That is the whole design.

import { CSS, esc, dateLabel } from '../reports/reportHtml.js'
import { poschiFontFace, boltSvg } from '../reports/brand.js'
import { icon, type IconName } from '../reports/icons.js'
import { siteMapPages, cellsFrom, type SiteCell } from './sitemapSvg.js'
import { journeySvg } from './journeySvg.js'
import { phaseLabel, phaseRationale, type Roadmap, type Phase } from './roadmap.js'
import { packFindings } from '../reports/findingsDoc.js'
import type { DocCover } from '../reports/findingsMarkdown.js'
import type { Opportunity } from './opportunities.js'
import type { LocalAnalysis } from './fromLocal.js'

export interface ProductReportHtmlResult {
  html: string
  markAuthentic: boolean
}

const GRADE: Record<Opportunity['status'], { label: string; cls: string }> = {
  verified: { label: 'Verified', cls: 'ok' },
  indicated: { label: 'Indicated', cls: 'warn' },
  hypothesis: { label: 'Hypothesis', cls: 'bad' },
}

function briefBlock(o: Opportunity): string {
  const g = GRADE[o.status]
  return `<div class="brief">
    <div class="brief-h">
      <span class="ev ${g.cls}">${esc(g.label)}</span>
      <span class="brief-area">${esc(o.area)}</span>
    </div>
    <div class="brief-t">${esc(o.title)}</div>
    <dl class="brief-d">
      <dt>The need</dt><dd>${esc(o.need)}</dd>
      <dt>Evidence</dt><dd>${esc(o.evidence)}${o.files.length
        ? ` <span class="src">${o.files.map((f) => `<code>${esc(f)}</code>`).join(' ')}</span>`
        : ''}</dd>
      <dt>Why ${esc(g.label.toLowerCase())}</dt><dd>${esc(o.statusBecause)}</dd>
      <dt>How to validate</dt><dd>${esc(o.validation)}</dd>
      <dt>What to measure</dt><dd>${esc(o.measure)}</dd>
      ${o.dependencies.length
        ? `<dt>Depends on</dt><dd>${o.dependencies.map((d) => esc(d)).join(' · ')}</dd>`
        : ''}
    </dl>
    ${o.prompt ? `<div class="prompt"><div class="prompt-k">${icon('wrench', 9)} Claude Code prompt</div>`
      + `<pre>${esc(o.prompt)}</pre></div>` : ''}
  </div>`
}

/**
 * What this report says about itself, once.
 *
 * Read by the HTML builder below and by the Markdown export. Every number in
 * the standfirst is counted from the analysis rather than restated, so the two
 * formats cannot report different totals for the same read.
 */
export function productCover(
  analysis: LocalAnalysis,
  opportunities: Opportunity[],
): DocCover {
  const screens = analysis.map.sitemap.length
  const measurable = analysis.audit.funnels.reduce((n, f) => n + f.measurable, 0)
  const stages = analysis.audit.funnels.reduce((n, f) => n + f.events.length, 0)
  const areas = new Set(analysis.map.sitemap.map((s) => s.section ?? '')).size

  return {
    kicker: 'Product intelligence',
    title: 'POSCHI product intelligence',
    handling: 'internal business intelligence · derived from source · no commit',
    h1: 'What the product is, and what it cannot yet tell you.',
    period: `${analysis.root} · ${analysis.filesScanned} of ${analysis.filesTotal} source files`
      + `${analysis.newest ? ` · newest file ${analysis.newest.slice(0, 10)}` : ''}`,
    standfirst: `${screens} screens read from the router, across ${areas} areas. Of the ${stages} `
      + `journey stages this product would need to measure itself, ${measurable} emit anything at `
      + 'all. Every finding below names the file it came from.',
    meta: [
      { k: 'Screens', v: `${screens} in the router` },
      { k: 'Measurable stages', v: `${measurable} of ${stages}` },
      { k: 'Opportunities', v: `${opportunities.length}, graded by evidence` },
    ],
  }
}

/** A wireframe is a proposal. It is drawn as one — dashed, watermarked, and
 *  captioned with what would have to be true before anybody built it. */
function conceptSvg(title: string, caption: string, boxes: string[]): string {
  const W = 690
  const H = 132
  const bw = Math.floor((W - 24 - (boxes.length - 1) * 10) / boxes.length)
  const cells = boxes.map((b, i) => {
    const x = 12 + i * (bw + 10)
    return `<rect x="${x}" y="34" width="${bw}" height="58" rx="3" fill="#FFFFFF" stroke="#B0B0B0" `
      + `stroke-width="1" stroke-dasharray="4 3" />`
      + `<text x="${x + bw / 2}" y="${34 + 32}" font-size="8.4" fill="#5a5a5a" text-anchor="middle">`
      + `${esc(b.length > 26 ? `${b.slice(0, 25)}…` : b)}</text>`
  }).join('')
  return `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" role="img">
    <text x="12" y="14" font-size="10" font-weight="600" fill="#2a2a2a">${esc(title)}</text>
    <text x="12" y="26" font-size="7.6" fill="#B03030" font-weight="600">PROPOSED — does not exist in the product</text>
    ${cells}
    <text x="12" y="112" font-size="7.6" fill="#7a7a7a">${esc(caption)}</text>
  </svg>`
}

export function buildProductReportHtml(
  analysis: LocalAnalysis,
  opportunities: Opportunity[],
  roadmap: Roadmap,
  opts: { concepts?: Array<{ title: string; caption: string; boxes: string[]; after: string }> } = {},
): ProductReportHtmlResult {
  const face = poschiFontFace()
  const cover = productCover(analysis, opportunities)
  const source = cover.period
  const handling = cover.handling
  const runHead = `POSCHI / Product intelligence · ${esc(dateLabel(analysis.analysedAt))}`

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

  const screens = analysis.map.sitemap.length

  // ── Cover ──
  pages.push(`<section class="sheet cover">
    <div class="mark">POSCHI</div><div class="mark-rule"></div>
    <div class="kicker">${esc(cover.kicker)}</div>
    <h1>${esc(cover.h1)}</h1>
    <div class="period">${esc(cover.period)}</div>
    <p class="standfirst">${esc(cover.standfirst)}</p>
    <div class="meta">${cover.meta.map((m) => `<div><div class="k">${esc(m.k)}</div>`
      + `<div class="v">${esc(m.v)}</div></div>`).join('')}</div>
    <div class="byline">
      <span class="who">${boltSvg(11, '#A98BFF')}<span>Prepared by FlowAgent</span></span>
      <span>Prepared ${esc(dateLabel(analysis.analysedAt))} · ${handling} · page 1</span>
    </div>
  </section>`)

  const tocIndex = pages.length
  const tocPage = ++folio
  pages.push('')

  // ── Provenance, first ──
  pages.push(sheet({
    n: secNo(), name: 'What this was read from',
    h2: 'Before any of it is treated as evidence.',
    deck: 'A report about the wrong codebase reads exactly like a report about the right one.',
    body: `<div class="rec-grid">
      <div class="rec-item"><div class="k">${icon('route', 10)} The checkout</div>
        <div class="b"><p><code>${esc(analysis.root)}</code> — ${analysis.filesScanned} of
          ${analysis.filesTotal} source files were read${analysis.newest
            ? `, the newest dated ${esc(analysis.newest.slice(0, 10))}` : ''}.</p></div></div>
      <div class="rec-item"><div class="k">${icon('triangleAlert', 10)} No commit, and that matters</div>
        <div class="b"><p>This is a folder, not a clone. It has no commit and no branch, so nothing
          here can say whether it matches what is deployed. Every finding is true of the files that
          were read; whether those are current is a question this cannot answer.</p></div></div>
      <div class="rec-item"><div class="k">${icon('fileText', 10)} Where the routes came from</div>
        <div class="b"><p>${analysis.routerSources.length
          ? analysis.routerSources.map((r) => `<code>${esc(r.path)}</code> — ${r.routes} routes, `
            + `declared as ${r.dialect === 'config' ? 'a configuration array' : 'JSX'}`).join('; ')
          : 'No router file was found, so there is no map below.'}</p></div></div>
      <div class="rec-item"><div class="k">${icon('scale', 10)} What is inference</div>
        <div class="b"><p>Screens and paths are read directly. Who each screen is FOR is inferred:
          this router applies no guards, so audience comes from the path prefix where there is one
          and is left unestablished where there is not. Every brief says which it relied on.</p></div></div>
    </div>`,
    band: { k: 'Standing constraint', i: 'info',
      v: 'Read only. Nothing in this analysis writes to the POSCHI codebase, and no recommendation '
        + 'here has been applied to it.' },
  }))

  // ── The map ──
  const cells: SiteCell[] = cellsFrom(analysis.map.sitemap, analysis.map.roles)
  const byRole = new Map<string, number>()
  for (const c of cells) byRole.set(c.role, (byRole.get(c.role) ?? 0) + 1)

  // One sheet per map page. A product with more audiences than fit above one
  // band gets its lanes split across sheets rather than its labels cut to
  // prefixes — see `siteMapPages`.
  const mapPages = siteMapPages(cells, { source })
  for (const [i, svg] of mapPages.entries()) {
    pages.push(sheet({
      n: secNo(),
      name: i === 0 ? 'The product today' : 'The product today, continued',
      h2: i === 0
        ? `${screens} screens, and no route-level access control.`
        : 'The rest of the map.',
      deck: i === 0
        ? 'Grouped by who can reach each screen rather than by path, because that is the question.'
        : 'Same grouping, continued. The heading on each sheet says which audiences it holds.',
      body: svg,
      // The band reads the whole map, so it belongs on the sheet that opens it.
      band: i === 0
        ? { k: 'What the shape says', i: 'compass',
          v: `${[...byRole.entries()].map(([r, n]) => `${n} ${r}`).join(' · ')}. The router is flat: `
            + 'every screen is a direct child of one provider wrapper, with no guard around the '
            + 'client, stylist or admin areas.' }
        : undefined,
    }))
  }

  // ── Journeys ──
  for (const f of analysis.audit.funnels) {
    pages.push(sheet({
      n: secNo(), name: `Journey — ${f.name}`,
      h2: f.measurable === 0
        ? `${f.name} cannot be measured at any step.`
        : `${f.name}: ${f.measurable} of ${f.events.length} steps emit.`,
      deck: 'Steps come from the measurement contract; whether each emits comes from the source.',
      body: journeySvg(f) + `<p class="reading">${esc(f.reading)}</p>`,
      band: { k: 'Why a half-instrumented journey is worse than none', i: 'triangleAlert',
        v: 'Drop-off is derived between adjacent measurable steps only. Everyone lost at a step that '
          + 'emits nothing is counted against the last step that does, which moves the apparent '
          + 'problem onto a screen that may be working perfectly.' },
    }))
  }

  // ── Opportunities ──
  //
  // Packed against a height budget rather than counted. Two of these carry 835
  // and 626 characters of prompt and shared a sheet, which did not fit.
  let from = 0
  for (const [g, group] of packFindings(opportunities).entries()) {
    const to = from + group.length
    pages.push(sheet({
      n: secNo(),
      name: group.length === 1 ? `Opportunity ${to}` : `Opportunities ${from + 1}–${to}`,
      h2: g === 0 ? 'Where value could be created.' : 'Where value could be created, continued.',
      deck: g === 0
        ? 'Each one names what was found, where, and how strongly it is supported.'
        : undefined,
      body: group.map(briefBlock).join(''),
      band: g === 0
        ? { k: 'What the grades mean', i: 'scale',
          v: 'Verified — the code says so. Indicated — the code supports it and something outside '
            + 'the code would settle it. Hypothesis — the code is consistent with it and so are '
            + 'other explanations.' }
        : undefined,
    }))
    from = to
  }

  // ── Concepts, where there are any ──
  for (const c of opts.concepts ?? []) {
    pages.push(sheet({
      n: secNo(), name: 'Concept',
      h2: c.title,
      deck: 'A proposal, drawn to make the question concrete. Nothing here exists.',
      body: conceptSvg(c.title, c.caption, c.boxes)
        + `<p class="reading">${esc(c.after)}</p>`,
      band: { k: 'Read this as a question, not a plan', i: 'triangleAlert',
        v: 'This sketch exists so the decision it depends on can be discussed concretely. It is not '
          + 'a recommendation to build, and the brief it belongs to is graded Hypothesis.' },
    }))
  }

  // ── Roadmap ──
  for (const phase of ['now', 'next', 'later'] as Phase[]) {
    const items = roadmap.items.filter((r) => r.phase === phase)
    if (items.length === 0) continue
    pages.push(sheet({
      n: secNo(), name: `Roadmap — ${phaseLabel(phase)}`,
      h2: `${phaseLabel(phase)}: ${items.length} item${items.length === 1 ? '' : 's'}.`,
      deck: phaseRationale(phase, items),
      body: `<ol class="steps">${items.map((r) => `<li>
        <strong>${esc(r.opportunity.title)}</strong>
        <span class="ev ${GRADE[r.opportunity.status].cls}">${esc(GRADE[r.opportunity.status].label)}</span>
        <p class="why">${esc(r.placement)}</p>
        <p class="how"><em>Validate:</em> ${esc(r.opportunity.validation)}</p>
        <p class="how"><em>Measure:</em> ${esc(r.opportunity.measure)}</p>
      </li>`).join('')}</ol>`,
      band: { k: 'The ordering rule', i: 'compass', v: roadmap.rule },
    }))
  }

  pages[tocIndex] = sheet({
    n: '—', name: 'Contents',
    h2: 'What is in this report.',
    deck: 'The product as it is, what cannot be measured about it, and what to do in what order.',
    body: `<div class="toc">${toc.map((t) => `<div class="toc-r">`
      + `<span class="toc-n">${esc(t.n)}</span>`
      + `<span class="toc-name">${esc(t.name)}</span>`
      + `<span class="toc-dots"></span>`
      + `<span class="toc-p">${t.page}</span></div>`).join('')}</div>`,
    band: { k: 'How to read it', i: 'info',
      v: 'Nothing here asserts a user behaviour, a conversion rate or a revenue effect — a '
        + 'repository cannot see any of those. Where a business reading would be interesting, it is '
        + 'marked as the hypothesis it is.' },
  }, tocPage)

  return {
    markAuthentic: face.authentic,
    html: `<!doctype html><html><head><meta charset="utf-8">`
      + `<title>POSCHI product intelligence</title>`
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
.brief-t { font-size:10pt; font-weight:600; margin-bottom:1.8mm; }
.brief-d { margin:0; font-size:8pt; line-height:1.45; }
.brief-d dt { float:left; clear:left; width:23mm; color:#8a8a8a; font-size:7pt;
  text-transform:uppercase; letter-spacing:.03em; padding-top:.3mm; }
.brief-d dd { margin:0 0 1.4mm 25mm; }
.src code { font-size:7pt; color:#5A6E4A; }
.prompt { margin-top:2mm; border-top:.4pt dashed #dcdcdc; padding-top:1.8mm; }
.prompt-k { font-size:6.8pt; text-transform:uppercase; letter-spacing:.05em; color:#8a8a8a;
  margin-bottom:1mm; }
.prompt pre { margin:0; font-size:6.8pt; line-height:1.4; white-space:pre-wrap;
  background:#FAFAF8; border:.3pt solid #ececec; border-radius:1mm; padding:2mm; color:#3a3a3a; }
.reading { font-size:8.4pt; line-height:1.5; margin:2mm 0 0; }
.steps { margin:2mm 0 0 4mm; padding:0; font-size:8.8pt; line-height:1.5; }
.steps li { margin-bottom:3mm; }
.steps .why { margin:.8mm 0 0; font-size:8pt; color:#4a4a4a; }
.steps .how { margin:.6mm 0 0; font-size:7.6pt; color:#6b6b6b; }
`
