// daemon/src/integrations/poschi/instrumentation/auditReportHtml.ts
//
// The instrumentation audit as its own document.
//
// ── Why it is separate from the other two ────────────────────────────────────
//
// The weekly intelligence report says what the numbers show. The error digest
// says what is breaking. This says whether anything can be measured at all —
// which is a prior question to both, and addressed to different people. Folding
// it into the weekly report would bury the one finding that decides whether the
// rest of that report means anything, three sections deep, under a heading
// about funnels it has just said cannot be built.
//
// ── The document has one job ─────────────────────────────────────────────────
//
// To be readable by somebody who will act on it, and impossible to misread by
// somebody who will not. Every page carries what reading source can and cannot
// establish, because the single most likely misuse of this document is treating
// "the name appears in the code" as "the event fires" — and a reader who takes
// that away will build a funnel on a stage that records nothing.

import { CSS, esc, dateLabel } from '../reports/reportHtml.js'
import { poschiFontFace, boltSvg } from '../reports/brand.js'
import { icon, type IconName } from '../reports/icons.js'
import type { AuditResult, EventFinding, FunnelFinding } from './audit.js'
import { auditSummary } from './fromRepo.js'

export interface AuditReportHtmlResult {
  html: string
  markAuthentic: boolean
}

export interface AuditReportMeta {
  repo: string
  ref: string
  auditedAt: string
}

/** What each grade means, in the words the document uses. Written once so the
 *  key and the rows cannot describe the same grade differently. */
const EVIDENCE: Record<EventFinding['evidence'], { label: string; meaning: string; cls: string }> = {
  call: {
    label: 'Called',
    meaning: 'the name is the argument of something that looks like an emitter',
    cls: 'ok',
  },
  declared: {
    label: 'Declared',
    meaning: 'the name exists as a constant; nothing in the source shows it being called',
    cls: 'warn',
  },
  mentioned: {
    label: 'Mentioned',
    meaning: 'the name appears in a comment or a string that could not be placed',
    cls: 'warn',
  },
  test_only: {
    label: 'Test only',
    meaning: 'the name appears only in a test or fixture, which is not the product emitting it',
    cls: 'warn',
  },
  absent: {
    label: 'Not found',
    meaning: 'nothing scanned contains the name',
    cls: 'bad',
  },
}

function evidenceCell(e: EventFinding): string {
  if (e.event === null) {
    return `<span class="ev bad">No event asked for</span>`
  }
  const g = EVIDENCE[e.evidence]
  return `<span class="ev ${g.cls}">${esc(g.label)}</span>`
}

function funnelSheet(f: FunnelFinding): string {
  const rows = f.events.map((e) => `<tr>
    <td class="stage">${esc(e.stage)}</td>
    <td class="ev-c">${evidenceCell(e)}</td>
    <td class="evt">${e.event ? `<code>${esc(e.event)}</code>` : '<span class="none">—</span>'}</td>
    <td class="site">${e.sites.length
      ? esc(`${e.sites[0]!.path}:${e.sites[0]!.line}`)
        + (e.sites.length > 1 ? ` <span class="none">+${e.sites.length - 1}</span>` : '')
      : e.blockedBy ? `<span class="none">${esc(e.blockedBy)}</span>` : '<span class="none">—</span>'}</td>
  </tr>`).join('')

  return `<table class="aud">
    <thead><tr><th>Stage</th><th>Evidence</th><th>Event</th><th>Where</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
  <p class="reading">${esc(f.reading)}</p>`
}

/**
 * The document.
 *
 * One funnel per sheet, so the classification footer lands on every page and a
 * page photographed on its own still says what the grades mean.
 */
export function buildAuditReportHtml(
  audit: AuditResult,
  meta: AuditReportMeta,
): AuditReportHtmlResult {
  const face = poschiFontFace()
  const handling = `internal business intelligence · source audit · ${esc(meta.repo)}@${esc(meta.ref)}`
  const runHead = `POSCHI / Instrumentation audit · ${esc(dateLabel(meta.auditedAt))}`

  const stages = audit.funnels.flatMap((f) => f.events)
  const measurable = audit.funnels.reduce((n, f) => n + f.measurable, 0)
  const blocked = audit.funnels.reduce((n, f) => n + f.blockedOnFeature, 0)

  let folio = 1
  const pages: string[] = []
  let section = 0
  const secNo = () => String(++section).padStart(2, '0')
  const toc: Array<{ n: string; name: string; page: number }> = []

  const sheet = (
    o: { n: string; name: string; h2: string; deck?: string; body: string; band?: { k: string; v: string; i?: IconName } },
    page = ++folio,
  ) => {
    if (!toc.some((t) => t.n === o.n)) toc.push({ n: o.n, name: o.name, page })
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
    <div class="kicker">Instrumentation audit</div>
    <h1>What can be measured, and what cannot.</h1>
    <div class="period">${esc(meta.repo)} · ${esc(meta.ref)}</div>
    <p class="standfirst">${esc(auditSummary(audit))}</p>
    <div class="meta">
      <div><div class="k">Stages requested</div><div class="v">${stages.length} across ${audit.funnels.length} funnels</div></div>
      <div><div class="k">With an event in source</div><div class="v">${measurable}${
        blocked ? ` · ${blocked} blocked on a missing feature` : ''}</div></div>
      <div><div class="k">Files read</div><div class="v">${audit.filesScanned}${
        audit.filesTotal !== null ? ` of ${audit.filesTotal}` : ''}${
        audit.complete ? '' : ' · partial'}</div></div>
    </div>
    <div class="byline">
      <span class="who">${boltSvg(11, '#A98BFF')}<span>Prepared by FlowAgent</span></span>
      <span>Prepared ${esc(dateLabel(meta.auditedAt))} · ${handling} · page 1</span>
    </div>
  </section>`)

  const tocIndex = pages.length
  const tocPage = ++folio
  pages.push('')

  // ── What this document can establish ──
  // First, not last. A reader who stops after two pages must already have this.
  pages.push(sheet({
    n: secNo(), name: 'What this can establish',
    h2: 'Read before the tables.',
    deck: 'This audit reads source code. Source code shows what is written, not what runs.',
    body: `<div class="rec-grid">
      <div class="rec-item"><div class="k">${icon('info', 10)} Finding a name is evidence, not proof</div>
        <div class="b"><p>The strongest thing this can say is that an event name appears as the
          argument of something that looks like an emitter. Whether it fires depends on the branch
          being reached, the helper being wired to a backend, and the call not sitting behind a flag
          that is off — none of which can be read from a file. A stage marked
          <strong>Called</strong> is a stage worth trusting more than one marked
          <strong>Not found</strong>, and it is not a guarantee.</p></div></div>
      <div class="rec-item"><div class="k">${icon('scale', 10)} Not found is the weaker claim</div>
        <div class="b"><p>${esc(audit.complete
          ? 'Every source file in the repository was read, so a name that does not appear here does '
            + 'not appear in the product — unless it is built by concatenation, or comes from a '
            + 'package this cannot see.'
          : 'Only part of the repository was read, so every "Not found" below means "not seen". It is '
            + 'a place to look, not a gap to go and fill.')}</p></div></div>
      <div class="rec-item"><div class="k">${icon('users', 10)} A test is not instrumentation</div>
        <div class="b"><p>A name appearing only in a test file is graded <strong>Test only</strong> and
          counts as nothing. A well-tested absence must not read as a presence.</p></div></div>
      <div class="rec-item"><div class="k">${icon('route', 10)} Two stages cannot be fixed with code</div>
        <div class="b"><p>Where a stage describes something the product does not have, no event can
          fire and none was asked for. Those are marked as blocked on a missing feature, because
          "add the event" is advice nobody can follow.</p></div></div>
    </div>`,
    band: { k: 'Evidence grades', i: 'info',
      v: Object.values(EVIDENCE).map((g) => `${g.label}: ${g.meaning}`).join(' · ') },
  }))

  // ── One sheet per funnel ──
  for (const f of audit.funnels) {
    pages.push(sheet({
      n: secNo(), name: f.name,
      h2: f.measurable === 0
        ? `${f.name} cannot be measured.`
        : f.measurable === f.events.length
          ? `${f.name} is fully instrumented.`
          : `${f.name} has ${f.events.length - f.measurable} stage${
            f.events.length - f.measurable === 1 ? '' : 's'} that cannot be seen.`,
      deck: `Reported to the weekly digest as ${f.resource}.`,
      body: funnelSheet(f),
      band: { k: 'What a gap costs', i: 'compass',
        v: 'Drop-off is derived between adjacent instrumented stages only. A stage that emits nothing '
          + 'is not a zero — everyone lost there is counted against the last stage that does emit, '
          + 'which moves the apparent problem to the wrong step.' },
    }))
  }

  // ── The plumbing ──
  pages.push(sheet({
    n: secNo(), name: 'The plumbing',
    h2: 'What the events would travel through.',
    deck: 'An event name is worth nothing without something to send it.',
    body: `<div class="rec-grid">
      <div class="rec-item"><div class="k">${icon('wrench', 10)} Emitter helpers</div>
        <div class="b"><p>${audit.emitters.length
          ? `Found: ${esc(audit.emitters.join(', '))}. A stage graded Called refers to one of these.`
          : 'None found. Nothing in the source looked like an analytics helper, so there is nothing '
            + 'for an event to be sent through — which means every stage below is blocked on the same '
            + 'missing piece rather than on thirteen separate ones.'}</p></div></div>
      <div class="rec-item"><div class="k">${icon('scale', 10)} Third-party analytics</div>
        <div class="b"><p>${audit.vendors.length
          ? `Found: ${esc(audit.vendors.join(', '))}. The instrumentation request asked for events to `
            + 'be written to the existing backend rather than a vendor being added, so this is worth '
            + 'a conversation — and it also means the events may live somewhere this did not look.'
          : 'None found, which matches what was asked for: events written to the existing backend, no '
            + 'new vendor.'}</p></div></div>
      ${audit.entities.map((e) => `<div class="rec-item"><div class="k">${icon('route', 10)} The ${esc(e.name)} entity</div>
        <div class="b"><p>${e.found
          ? `Something matching "${esc(e.name)}" appears in the source, so the stage for ${esc(e.why)} `
            + 'may now be instrumentable. Worth confirming before the request is updated.'
          : `Nothing matching "${esc(e.name)}" was found. The stage for ${esc(e.why)} has nothing to `
            + 'fire on, and asking for the event would be asking for something impossible.'}</p></div></div>`).join('')}
    </div>`,
    band: { k: 'Provenance', i: 'route',
      v: `${meta.repo} at ${meta.ref} · ${audit.filesScanned}${
        audit.filesTotal !== null ? ` of ${audit.filesTotal}` : ''} source files read · audited `
        + `${meta.auditedAt}` },
  }))

  // ── What to do ──
  pages.push(sheet({
    n: secNo(), name: 'What to do next',
    h2: 'In the order that unblocks the most.',
    deck: 'Each of these is a prerequisite for the ones below it.',
    body: `<ol class="steps">
      ${audit.emitters.length === 0 ? `<li><strong>Build the emitter first.</strong> One append-only
        event record and a client helper. Until it exists, every stage in this document is blocked on
        the same thing, and adding event names to components would produce calls to nothing.</li>` : ''}
      <li><strong>Instrument the stages graded Not found</strong>, starting with the funnels that
        currently measure nothing at all. A funnel with one working stage still cannot produce a
        drop-off.</li>
      ${audit.funnels.some((f) => f.events.some((e) => e.evidence === 'declared')) ? `<li><strong>Check
        the stages graded Declared.</strong> The name exists as a constant and nothing here shows it
        being called. That is either a call this could not see or a constant nobody wired up, and the
        two need opposite work.</li>` : ''}
      ${blocked > 0 ? `<li><strong>Decide on the ${blocked} blocked stage${blocked === 1 ? '' : 's'}.</strong>
        These need the feature built before any event can describe them. Until then they should keep
        arriving in the digest as <code>instrumented:false</code>, which is what makes them visible
        rather than absent.</li>` : ''}
      <li><strong>Send <code>traffic</code> and <code>sitemap</code> on the error digest.</strong>
        Separate from the funnels and cheaper: without denominators every failure is reported as a
        bare count and cannot be compared across routes.</li>
    </ol>`,
    band: { k: 'Why this order', i: 'compass',
      v: 'Nothing above the line it sits on can be measured until the line above is done. A funnel '
        + 'instrumented halfway reports a drop-off at the wrong step, which is worse than reporting '
        + 'none.' },
  }))

  pages[tocIndex] = sheet({
    n: '—', name: 'Contents',
    h2: 'What is in this audit.',
    deck: 'One funnel per page, with where each stage was found.',
    body: `<div class="toc">${toc.map((t) => `<div class="toc-r">`
      + `<span class="toc-n">${esc(t.n)}</span>`
      + `<span class="toc-name">${esc(t.name)}</span>`
      + `<span class="toc-dots"></span>`
      + `<span class="toc-p">${t.page}</span></div>`).join('')}</div>`,
    band: { k: 'How to read it', i: 'info',
      v: esc(audit.caveat) },
  }, tocPage)

  return {
    markAuthentic: face.authentic,
    html: `<!doctype html><html><head><meta charset="utf-8">`
      + `<title>POSCHI instrumentation audit ${esc(meta.repo)}</title>`
      + `<style>${CSS(face.css)}${EXTRA_CSS}</style></head><body>${pages.join('')}</body></html>`,
  }
}

/** Only what the shared stylesheet does not already carry. */
const EXTRA_CSS = `
.aud { width: 100%; border-collapse: collapse; margin: 3mm 0 2mm; font-size: 8pt; }
.aud th { text-align: left; font-weight: 600; color: ${'#6b6b6b'}; border-bottom: .4pt solid #d8d8d8;
  padding: 1.4mm 2mm 1.4mm 0; text-transform: uppercase; letter-spacing: .04em; font-size: 6.6pt; }
.aud td { padding: 1.6mm 2mm 1.6mm 0; border-bottom: .3pt solid #ececec; vertical-align: top; }
.aud .stage { font-weight: 600; width: 32%; }
.aud .ev-c { width: 16%; }
.aud .evt code { font-size: 7.4pt; }
.aud .site { font-size: 7.2pt; color: #6b6b6b; }
.aud .none { color: #9a9a9a; }
.ev { display: inline-block; padding: .3mm 1.4mm; border-radius: 1mm; font-size: 6.8pt;
  font-weight: 600; letter-spacing: .02em; border: .4pt solid; }
.ev.ok { color: #2f6b3a; border-color: #9cc4a4; }
.ev.warn { color: #8a6a1f; border-color: #d4bc82; }
.ev.bad { color: #8a3030; border-color: #d0a0a0; }
.reading { font-size: 8.4pt; line-height: 1.5; margin: 2mm 0 0; }
.steps { margin: 2mm 0 0 4mm; padding: 0; font-size: 8.6pt; line-height: 1.55; }
.steps li { margin-bottom: 2.4mm; }
`
