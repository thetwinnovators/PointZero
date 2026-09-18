// daemon/src/integrations/poschi/reports/findingsDoc.ts
//
// The shape every findings report here shares.
//
// ── Why this is one builder and not three ────────────────────────────────────
//
// The SEO, marketplace and journey reports are the same document with different
// contents: a cover that states the answer, a contents page, sheets of findings
// each carrying a severity and a confidence, and a closing page about what the
// analysis cannot say. Written three times they would drift — one would start
// printing severity without confidence, another would lose the absence marker —
// and a reader comparing two of them would be comparing two conventions.
//
// So the conventions live here once. A report supplies its cover copy, any
// diagram it needs, and its findings.
//
// ── The conventions, stated ──────────────────────────────────────────────────
//
// Severity and confidence are printed as two labels, never collapsed into one
// colour: a high-severity absence on a stale checkout may be nothing at all.
// A finding resting on something NOT being in the files is marked, so a reader
// can discount those as a group. And every prompt is printed in full rather
// than summarised — a prompt somebody has to reconstruct is one they will write
// themselves, differently.

import { CSS, esc, dateLabel } from './reportHtml.js'
import { poschiFontFace, boltSvg } from './brand.js'
import { icon, type IconName } from './icons.js'

export type Severity = 'high' | 'medium' | 'low' | 'info'

export interface DocFinding {
  id: string
  title: string
  area: string
  severity: Severity
  confidence: string
  detail: string
  files: string[]
  because: string
  next: string
  isAbsence?: boolean
  prompt?: string | null
  /** An extra label this report wants on the row — the audience for an SEO
   *  finding, the side of the loop for a marketplace one. */
  tag?: string
}

export interface DocSheet {
  name: string
  h2: string
  deck?: string
  body: string
  /**
   * The same sheet as text, for the Markdown export.
   *
   * Supplied rather than derived because most of these bodies are diagrams, and
   * an SVG stripped of its tags is not a description of itself — it is a pile of
   * loose words. A sheet that omits this is not silently dropped from the
   * Markdown: the renderer says the section has no text form, so a reader
   * comparing the two artefacts can tell a report that HAS no diagram from one
   * whose diagram was lost on the way out.
   */
  md?: string[]
  band?: { k: string; v: string; i?: IconName }
}

export interface DocSpec {
  /** Printed above the title on the cover. */
  kicker: string
  h1: string
  standfirst: string
  /** The provenance line under the title. */
  period: string
  /** Three boxes on the cover. */
  meta: Array<{ k: string; v: string }>
  /** The running head and the handling line, on every sheet. */
  runHead: string
  handling: string
  /** Stamped on the document and used for the date. */
  at: string
  title: string
  tocDeck: string
  tocBand: { k: string; v: string; i?: IconName }
  before?: DocSheet[]
  findings: DocFinding[]
  after?: DocSheet[]
  /** Printed above the first sheet of findings. */
  findingsDeck?: string
  findingsBand?: { k: string; v: string; i?: IconName }
  /** What this report's third label IS — "Audience", "Side of the loop",
   *  "Role". The PDF prints the value alone beside the area, where the deck
   *  above it says what it means; text has no such adjacency, so the key is
   *  carried here rather than left for a reader to infer from three examples. */
  tagLabel?: string
}

const SEV: Record<Severity, { label: string; cls: string }> = {
  high: { label: 'High', cls: 'bad' },
  medium: { label: 'Medium', cls: 'warn' },
  low: { label: 'Low', cls: 'warn' },
  info: { label: 'Context', cls: 'ok' },
}

// Exported because the Markdown export prints the same two labels. Read from
// one table in both formats, so a finding cannot be "Context" on paper and
// "Info" in text — which is the kind of difference nobody notices and everybody
// argues about later.
export function severityLabel(s: Severity): string {
  return (SEV[s] ?? SEV.info).label
}

export function confidenceLabel(c: string): string {
  return c.charAt(0).toUpperCase() + c.slice(1)
}

function findingBlock(f: DocFinding): string {
  const s = SEV[f.severity] ?? SEV.info
  const conf = confidenceLabel(f.confidence)
  return `<div class="brief">
    <div class="brief-h">
      <span class="ev ${s.cls}">${esc(s.label)}</span>
      <span class="ev ${f.confidence === 'verified' ? 'ok' : 'warn'}">${esc(conf)}</span>
      <span class="brief-area">${esc(f.area)}</span>
      ${f.tag ? `<span class="brief-area">${esc(f.tag)}</span>` : ''}
      ${f.isAbsence ? '<span class="brief-area abs">absence</span>' : ''}
    </div>
    <div class="brief-t">${esc(f.title)}</div>
    <dl class="brief-d">
      <dt>What was found</dt><dd>${esc(f.detail)}</dd>
      ${f.files.length ? `<dt>Where</dt><dd class="src">${f.files
        .map((x) => `<code>${esc(x)}</code>`).join('<br />')}</dd>` : ''}
      <dt>Why ${esc(conf.toLowerCase())}</dt><dd>${esc(f.because)}</dd>
      <dt>What to do</dt><dd>${esc(f.next)}</dd>
    </dl>
    ${f.prompt ? `<div class="prompt"><div class="prompt-k">${icon('wrench', 9)} Claude Code prompt</div>`
      + `<pre>${esc(f.prompt)}</pre></div>` : ''}
  </div>`
}

export function buildFindingsDoc(spec: DocSpec): { html: string; markAuthentic: boolean } {
  const face = poschiFontFace()
  const handling = esc(spec.handling)
  const runHead = esc(spec.runHead)

  let folio = 1
  const pages: string[] = []
  let section = 0
  const secNo = () => String(++section).padStart(2, '0')
  const toc: Array<{ n: string; name: string; page: number }> = []

  const sheet = (o: DocSheet & { n: string }, page = ++folio) => {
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

  pages.push(`<section class="sheet cover">
    <div class="mark">POSCHI</div><div class="mark-rule"></div>
    <div class="kicker">${esc(spec.kicker)}</div>
    <h1>${esc(spec.h1)}</h1>
    <div class="period">${esc(spec.period)}</div>
    <p class="standfirst">${esc(spec.standfirst)}</p>
    <div class="meta">${spec.meta.map((m) => `<div><div class="k">${esc(m.k)}</div>`
      + `<div class="v">${esc(m.v)}</div></div>`).join('')}</div>
    <div class="byline">
      <span class="who">${boltSvg(11, '#A98BFF')}<span>Prepared by FlowAgent</span></span>
      <span>Prepared ${esc(dateLabel(spec.at))} · ${handling} · page 1</span>
    </div>
  </section>`)

  const tocIndex = pages.length
  const tocPage = ++folio
  pages.push('')

  for (const s of spec.before ?? []) pages.push(sheet({ ...s, n: secNo() }))

  // Two per sheet. One sheet per finding wastes paper on short ones; three
  // pushes the long ones — the ones carrying a prompt — onto a second page,
  // where the classification footer does not follow them.
  const per = 2
  for (let i = 0; i < spec.findings.length; i += per) {
    const group = spec.findings.slice(i, i + per)
    pages.push(sheet({
      n: secNo(),
      name: `Findings ${i + 1}–${Math.min(i + per, spec.findings.length)}`,
      h2: i === 0 ? 'What was found.' : 'Findings, continued.',
      deck: i === 0 ? spec.findingsDeck : undefined,
      body: group.map(findingBlock).join(''),
      band: i === 0 ? spec.findingsBand : undefined,
    }))
  }

  for (const s of spec.after ?? []) pages.push(sheet({ ...s, n: secNo() }))

  pages[tocIndex] = sheet({
    n: '—', name: 'Contents',
    h2: 'What is in this report.',
    deck: spec.tocDeck,
    body: `<div class="toc">${toc.map((t) => `<div class="toc-r">`
      + `<span class="toc-n">${esc(t.n)}</span>`
      + `<span class="toc-name">${esc(t.name)}</span>`
      + `<span class="toc-dots"></span>`
      + `<span class="toc-p">${t.page}</span></div>`).join('')}</div>`,
    band: spec.tocBand,
  }, tocPage)

  return {
    markAuthentic: face.authentic,
    html: `<!doctype html><html><head><meta charset="utf-8">`
      + `<title>${esc(spec.title)}</title>`
      + `<style>${CSS(face.css)}${FINDINGS_CSS}</style></head><body>${pages.join('')}</body></html>`,
  }
}

export const FINDINGS_CSS = `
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
.prompt { margin-top:2mm; border-top:.4pt dashed #dcdcdc; padding-top:1.8mm; }
.prompt-k { font-size:6.8pt; text-transform:uppercase; letter-spacing:.05em; color:#8a8a8a;
  margin-bottom:1mm; }
.prompt pre { margin:0; font-size:6.6pt; line-height:1.38; white-space:pre-wrap;
  background:#FAFAF8; border:.3pt solid #ececec; border-radius:1mm; padding:2mm; color:#3a3a3a; }
.reading { font-size:8.2pt; line-height:1.5; margin:2mm 0 0; }
.aud { width:100%; border-collapse:collapse; margin:2mm 0 3mm; font-size:8.4pt; }
.aud th { text-align:left; font-weight:600; color:#6b6b6b; border-bottom:.4pt solid #d8d8d8;
  padding:1.4mm 2mm 1.4mm 0; text-transform:uppercase; letter-spacing:.04em; font-size:6.6pt; }
.aud td { padding:1.8mm 2mm 1.8mm 0; border-bottom:.3pt solid #ececec; vertical-align:top; }
.aud .stage { font-weight:600; width:58%; }
`
