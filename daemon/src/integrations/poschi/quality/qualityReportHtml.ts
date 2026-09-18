// daemon/src/integrations/poschi/quality/qualityReportHtml.ts
//
// The engineering and product quality review, as a document.
//
// ── The page order is an argument ────────────────────────────────────────────
//
// Staleness comes first, before a single finding. Most of what this report says
// is an absence — no tests, no error boundary, no CI — and an absence read from
// a checkout that is behind the deployed product is a statement about history
// rather than about the product. A reader who sees the findings before they see
// that caveat has already formed the wrong view, and no footnote recovers it.
//
// ── Severity is not urgency ──────────────────────────────────────────────────
//
// A high-severity absence in a stale checkout may be nothing at all. So each
// finding carries both how bad it would be and how sure we are, and the two are
// printed side by side rather than collapsed into a single colour.

import { CSS, esc, dateLabel } from '../reports/reportHtml.js'
import { poschiFontFace, boltSvg } from '../reports/brand.js'
import { packFindings } from '../reports/findingsDoc.js'
import { icon, type IconName } from '../reports/icons.js'
import type { DocCover } from '../reports/findingsMarkdown.js'
import type { QualityReport, QualityFinding, Severity } from './analyse.js'

export interface QualityReportMeta {
  root: string
  analysedAt: string
  newest: string | null
}

const SEV: Record<Severity, { label: string; cls: string }> = {
  high: { label: 'High', cls: 'bad' },
  medium: { label: 'Medium', cls: 'warn' },
  low: { label: 'Low', cls: 'warn' },
  info: { label: 'Context', cls: 'ok' },
}

const CONF: Record<QualityFinding['confidence'], string> = {
  verified: 'Verified',
  indicated: 'Indicated',
  hypothesis: 'Hypothesis',
}

function findingBlock(f: QualityFinding): string {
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
      <dt>What was found</dt><dd>${esc(f.detail)}${f.files.length
        ? ` <span class="src">${f.files.map((x) => `<code>${esc(x)}</code>`).join(' ')}</span>`
        : ''}</dd>
      <dt>Why ${esc(CONF[f.confidence].toLowerCase())}</dt><dd>${esc(f.because)}</dd>
      <dt>What to do</dt><dd>${esc(f.next)}</dd>
    </dl>
    ${f.prompt ? `<div class="prompt"><div class="prompt-k">${icon('wrench', 9)} Claude Code prompt</div>`
      + `<pre>${esc(f.prompt)}</pre></div>` : ''}
  </div>`
}

/**
 * What this review says about itself, once.
 *
 * Read by the HTML builder below and by the Markdown export. The cover sentence
 * counts findings and qualifies them with the staleness — arithmetic and a
 * caveat, which are exactly the two things that drift when they are written
 * twice, and this is the sentence a reader quotes.
 */
export function qualityCover(report: QualityReport, meta: QualityReportMeta): DocCover {
  const high = report.findings.filter((f) => f.severity === 'high')
  const absences = report.findings.filter((f) => f.isAbsence)

  return {
    kicker: 'Engineering quality',
    title: 'POSCHI engineering quality',
    handling: 'internal engineering review · read-only · derived from source',
    h1: report.stale
      ? 'What these files show — and why some of it may already be out of date.'
      : 'What the code shows about changing it safely.',
    period: `${meta.root}${meta.newest ? ` · newest file ${meta.newest.slice(0, 10)}` : ''}`,
    standfirst: `${report.metrics.sourceFiles} source files, `
      + `${report.metrics.sourceLines.toLocaleString('en-US')} lines. `
      + `${high.length} finding${high.length === 1 ? '' : 's'} rated high`
      + `${absences.length ? `, of which ${absences.filter((f) => f.severity === 'high').length} rest on `
        + 'something being absent' : ''}.`
      + (report.stale
        ? ' This checkout is provably behind the deployed product, so every absence below is a '
          + 'question rather than a conclusion.'
        : ''),
    meta: [
      { k: 'Tests', v: report.metrics.testFiles === 0 ? 'none found' : `${report.metrics.testFiles} files` },
      { k: 'High severity', v: String(high.length) },
      { k: 'Checkout', v: report.stale ? 'behind deployed' : 'no commit recorded' },
    ],
  }
}

/** The counted facts, as a strip a reader takes in before any prose. */
function metricStrip(r: QualityReport): string {
  const m = r.metrics
  const cells: Array<[string, string, boolean]> = [
    ['Source files', String(m.sourceFiles), false],
    ['Lines of source', m.sourceLines.toLocaleString('en-US'), false],
    ['Test files', String(m.testFiles), m.testFiles === 0],
    ['Test runner', m.hasTestRunner ? 'configured' : 'none', !m.hasTestRunner],
    ['CI', m.hasCi ? 'configured' : 'none', !m.hasCi],
    ['Dependencies', `${m.dependencies} + ${m.devDependencies} dev`, false],
  ]
  return `<div class="strip">${cells.map(([k, v, warn]) => `<div class="strip-c">`
    + `<div class="strip-k">${esc(k)}</div>`
    + `<div class="strip-v${warn ? ' warn' : ''}">${esc(v)}</div></div>`).join('')}</div>`
}

export function buildQualityReportHtml(
  report: QualityReport,
  meta: QualityReportMeta,
): { html: string; markAuthentic: boolean } {
  const face = poschiFontFace()
  const cover = qualityCover(report, meta)
  const handling = cover.handling
  const runHead = `POSCHI / Engineering quality · ${esc(dateLabel(meta.analysedAt))}`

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
      <span>Prepared ${esc(dateLabel(meta.analysedAt))} · ${handling} · page 1</span>
    </div>
  </section>`)

  const tocIndex = pages.length
  const tocPage = ++folio
  pages.push('')

  // ── Staleness, before anything else ──
  pages.push(sheet({
    n: secNo(), name: 'What this was read from',
    h2: report.stale
      ? 'This checkout is behind the deployed product.'
      : 'What was read, and what it cannot prove.',
    deck: 'Most findings in this report are absences. An absence read from old files is a statement '
      + 'about history.',
    body: `${report.staleness.length ? `<table class="aud">
      <thead><tr><th>The live product has</th><th>Known from</th><th>In this checkout</th></tr></thead>
      <tbody>${report.staleness.map((s) => `<tr>
        <td class="stage">${esc(s.expected)}</td>
        <td class="site">${esc(s.knownFrom)}</td>
        <td class="ev-c"><span class="ev ${s.missing ? 'bad' : 'ok'}">${s.missing ? 'absent' : 'present'}</span></td>
      </tr>`).join('')}</tbody></table>` : ''}
      <div class="rec-grid">
        <div class="rec-item"><div class="k">${icon('route', 10)} The checkout</div>
          <div class="b"><p><code>${esc(meta.root)}</code> — a folder, not a clone. It has no commit
            and no branch, so nothing here can say which version of the product it describes.</p></div></div>
        <div class="rec-item"><div class="k">${icon('triangleAlert', 10)} What that changes</div>
          <div class="b"><p>${esc(report.stale
            ? 'At least one capability the deployed product demonstrably has is missing from these '
              + 'files. So "no error boundary" and "no tests" mean "not in this copy" — and the first '
              + 'action on any of them is to read the current code rather than to start building.'
            : 'Nothing proves this copy is behind, and nothing proves it is current. Absences are '
              + 'reported as what these files contain, not as facts about what is deployed.')}</p></div></div>
      </div>`,
    band: { k: 'The fix for this is not in the code', i: 'info',
      v: 'Point the analysis at a clone rather than a folder. A commit turns every finding here from '
        + '"as of some files" into "as of a revision", which is the difference between a review and '
        + 'an impression.' },
  }))

  // ── The numbers ──
  pages.push(sheet({
    n: secNo(), name: 'The shape of the codebase',
    h2: 'Counted, before anything is argued.',
    deck: 'Every number here is exact. What they mean is the rest of the report.',
    body: metricStrip(report)
      + (report.metrics.outliers.length
        ? `<p class="reading">The largest files: ${report.metrics.outliers.slice(0, 5)
          .map((o) => `<code>${esc(o.path)}</code> (${o.lines.toLocaleString('en-US')})`).join(', ')}`
          + `. Together the ${report.metrics.outliers.length} files over 800 lines hold `
          + `${Math.round(report.metrics.outlierShare * 100)}% of all source.</p>`
        : ''),
    band: { k: 'What a line count is not', i: 'scale',
      v: 'Length is a signal about how much one person has to hold at once. It is not a defect, and '
        + 'a long file nobody changes costs nothing — the question is whether the longest file is '
        + 'one somebody edits often.' },
  }))

  // ── Findings ──
  //
  // Packed against a height budget rather than counted, now that each one
  // carries a prompt: the two longest here are 1,178 and 950 characters, and
  // together they do not fit on a sheet at any size the fitter will scale to.
  let from = 0
  for (const [g, group] of packFindings(report.findings).entries()) {
    const to = from + group.length
    pages.push(sheet({
      n: secNo(), name: group.length === 1 ? `Finding ${to}` : `Findings ${from + 1}–${to}`,
      h2: g === 0 ? 'What would make this product hard to change safely.' : 'Findings, continued.',
      deck: g === 0
        ? 'Severity is how bad it would be. Confidence is how sure we are. They are different.'
        : undefined,
      body: group.map(findingBlock).join(''),
      band: g === 0
        ? { k: 'Reading the two labels together', i: 'scale',
          v: 'A high-severity absence on a stale checkout may be nothing at all. Marked "absence" '
            + 'means the finding rests on something NOT being in these files — discount those as a '
            + 'group if the checkout turns out to be old.' }
        : undefined,
    }))
    from = to
  }

  // ── What to do ──
  pages.push(sheet({
    n: secNo(), name: 'What to do next',
    h2: 'In the order that removes the most doubt.',
    deck: 'The first two cost an afternoon between them and change what every later finding means.',
    body: `<ol class="steps">
      <li><strong>Point this at a clone, not a folder.</strong>
        <p class="why">${esc(report.stale
          ? 'Proven necessary: something the deployed product has is missing here. Until that is '
            + 'fixed, every absence in this report is unfalsifiable — nobody can tell a real gap '
            + 'from an old copy.'
          : 'A folder has no commit, so no finding here can be tied to a revision. With a clone, '
            + 'every one of them becomes checkable by somebody else.')}</p></li>
      ${report.metrics.testFiles === 0 ? `<li><strong>Two tests, on the two flows that would hurt most.</strong>
        <p class="why">Not coverage. The goal is being able to change the booking flow without
          opening the app to find out what broke — and the first two tests deliver most of that.</p></li>` : ''}
      ${report.findings.some((f) => f.id === 'possible-secrets') ? `<li><strong>Check the credential-shaped strings.</strong>
        <p class="why">If any is real, rotate it before anything else here: a key in source is a key
          in every clone and every backup of that repository.</p></li>` : ''}
      ${report.findings.some((f) => f.id === 'no-error-capture') ? `<li><strong>Confirm the error boundary in the deployed code.</strong>
        <p class="why">The admin panel describes errors captured by a global boundary, and this
          checkout has none. One of those two is out of date, and knowing which takes minutes.</p></li>` : ''}
      <li><strong>Run the package manager audit.</strong>
        <p class="why">Whether a dependency is outdated or vulnerable cannot be read from a manifest.
          It needs the registry, and it answers in seconds what reading never will.</p></li>
    </ol>`,
    band: { k: 'Why this order', i: 'compass',
      v: 'The first item is not engineering work, and it decides whether the rest of this report is '
        + 'describing your product or its history. Everything else is cheaper to do once.' },
  }))

  pages[tocIndex] = sheet({
    n: '—', name: 'Contents',
    h2: 'What is in this review.',
    deck: 'Read from source only. Nothing was run, deployed, or changed.',
    body: `<div class="toc">${toc.map((t) => `<div class="toc-r">`
      + `<span class="toc-n">${esc(t.n)}</span>`
      + `<span class="toc-name">${esc(t.name)}</span>`
      + `<span class="toc-dots"></span>`
      + `<span class="toc-p">${t.page}</span></div>`).join('')}</div>`,
    band: { k: 'Scope', i: 'info',
      v: 'Architecture, tests, error handling, security-sensitive shapes and dependencies, as they '
        + 'appear in source. Nothing here judges style, and nothing was executed — a review that '
        + 'spent its pages on naming conventions would bury the findings that decide whether this '
        + 'product can be changed safely.' },
  }, tocPage)

  return {
    markAuthentic: face.authentic,
    html: `<!doctype html><html><head><meta charset="utf-8">`
      + `<title>POSCHI engineering quality</title>`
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
.src code { font-size:7pt; color:#5A6E4A; }
.prompt { margin-top:2mm; border-top:.4pt dashed #dcdcdc; padding-top:1.8mm; }
.prompt-k { font-size:6.8pt; text-transform:uppercase; letter-spacing:.05em; color:#8a8a8a;
  margin-bottom:1mm; }
.prompt pre { margin:0; font-size:6.6pt; line-height:1.38; white-space:pre-wrap;
  background:#FAFAF8; border:.3pt solid #ececec; border-radius:1mm; padding:2mm; color:#3a3a3a; }
.strip { display:flex; gap:2mm; margin:3mm 0 2mm; }
.strip-c { flex:1; border:.4pt solid #e2e2e2; border-radius:1.2mm; padding:2.2mm 2mm; }
.strip-k { font-size:6.6pt; text-transform:uppercase; letter-spacing:.04em; color:#8a8a8a; }
.strip-v { font-size:11pt; font-weight:600; margin-top:.8mm; }
.strip-v.warn { color:#8a3030; }
.aud { width:100%; border-collapse:collapse; margin:2mm 0 3mm; font-size:8pt; }
.aud th { text-align:left; font-weight:600; color:#6b6b6b; border-bottom:.4pt solid #d8d8d8;
  padding:1.4mm 2mm 1.4mm 0; text-transform:uppercase; letter-spacing:.04em; font-size:6.6pt; }
.aud td { padding:1.6mm 2mm 1.6mm 0; border-bottom:.3pt solid #ececec; vertical-align:top; }
.aud .stage { font-weight:600; width:38%; }
.aud .site { font-size:7.4pt; color:#6b6b6b; }
.reading { font-size:8.2pt; line-height:1.5; margin:2mm 0 0; }
.steps { margin:2mm 0 0 4mm; padding:0; font-size:8.8pt; line-height:1.5; }
.steps li { margin-bottom:2.8mm; }
.steps .why { margin:.8mm 0 0; font-size:8pt; color:#4a4a4a; }
`
