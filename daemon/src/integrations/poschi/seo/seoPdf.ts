// daemon/src/integrations/poschi/seo/seoPdf.ts
//
// The SEO and link-preview audit as a document.
//
// ── The cover states which half matters ──────────────────────────────────────
//
// A reader who meets the findings before the framing will weigh them equally,
// and for this product they are not equal: nothing is indexable, and every
// invitation link arrives as a bare URL. The cover says which of those is worth
// somebody's week.

import { esc } from '../reports/reportHtml.js'
import { icon } from '../reports/icons.js'
import { renderFindingsPdf, type FindingsPdfResult } from '../reports/findingsPdf.js'
import {
  renderDocMarkdown, cell, type DocMarkdownResult,
} from '../reports/findingsMarkdown.js'
import type { DocSpec } from '../reports/findingsDoc.js'
import type { SeoReport } from './analyse.js'

export interface SeoPdfMeta {
  root: string
  analysedAt: string
}

/** What was read, once, for both formats. A second copy of this list is a
 *  second chance for the table and the prose to disagree about what is in the
 *  head — and "none" in one and a value in the other is the exact failure this
 *  report exists to catch in somebody else's code. */
function headRows(r: SeoReport): Array<[string, string | null, boolean]> {
  return [
    ['Title', r.facts.title, !!r.facts.title],
    ['Description', r.facts.description, !!r.facts.description],
    ['Language', r.facts.lang, !!r.facts.lang],
    ['Canonical link', r.facts.canonical ? 'present' : null, r.facts.canonical],
    ['Open Graph tags', r.facts.openGraph.join(', ') || null, r.facts.openGraph.length > 0],
    ['Twitter card tags', r.facts.twitter.join(', ') || null, r.facts.twitter.length > 0],
    ['robots.txt', r.facts.hasRobots ? 'present' : null, r.facts.hasRobots],
    ['sitemap.xml', r.facts.hasSitemapXml ? 'present' : null, r.facts.hasSitemapXml],
    ['Title per route', r.facts.perRouteTitles ? 'yes' : null, r.facts.perRouteTitles],
    ['Rendered on the server', r.facts.serverRendered ? 'yes' : null, r.facts.serverRendered],
  ]
}

/** A row per head element, so a reader can check the findings against what was
 *  actually read rather than taking the prose on trust. */
function headTable(r: SeoReport): string {
  return `<table class="aud">
    <thead><tr><th>Read from the entry HTML and the source</th><th>Found</th></tr></thead>
    <tbody>${headRows(r).map(([k, v, ok]) => `<tr>
      <td class="stage">${esc(k)}</td>
      <td><span class="ev ${ok ? 'ok' : 'bad'}">${esc(v ?? 'none')}</span></td>
    </tr>`).join('')}</tbody></table>`
}

/** The same rows, as text. "none" is written out rather than left blank: an
 *  empty cell reads as a question nobody asked. */
function headMarkdown(r: SeoReport): string[] {
  return [
    '| Read from the entry HTML and the source | Found |',
    '| --- | --- |',
    ...headRows(r).map(([k, v]) => `| ${cell(k)} | ${cell(v ?? 'none')} |`),
  ]
}

export function seoDocSpec(report: SeoReport, meta: SeoPdfMeta): DocSpec {
  const nothingIndexable = report.facts.publicRoutes === 0
  const noPreviews = report.facts.openGraph.length === 0

  return {
    kicker: 'SEO and link previews',
    h1: noPreviews && nothingIndexable
      ? 'Nothing to index, and every shared link arrives bare.'
      : noPreviews
        ? 'Every shared link arrives as a bare URL.'
        : 'What a crawler and a chat app make of this product.',
    period: `${meta.root}`,
    standfirst: nothingIndexable
      ? 'No route serves anonymous visitors, so a search engine reaches the login screen and stops. '
        + 'Link previews are the half that matters here — they are what an invitation looks like '
        + 'when it arrives in somebody’s messages.'
      : 'Two audiences: what a crawler can index, and what a link looks like when somebody pastes '
        + 'it into a message. Each finding below says which it serves.',
    meta: [
      { k: 'Open Graph', v: report.facts.openGraph.length ? `${report.facts.openGraph.length} tags` : 'none' },
      { k: 'Public routes', v: report.facts.publicRoutes === null ? 'not established' : String(report.facts.publicRoutes) },
      { k: 'Images with alt', v: `${report.facts.images.withAlt} of ${report.facts.images.total}` },
    ],
    runHead: 'POSCHI / SEO and link previews',
    handling: 'internal business intelligence · read-only · derived from source',
    at: meta.analysedAt,
    title: 'POSCHI SEO and link previews',
    tocDeck: 'Read from the entry HTML and the source. The deployed site was not fetched.',
    tocBand: {
      k: 'What this cannot see', i: 'info',
      v: 'A tag injected at the edge — by a CDN, or a prerender service in front of the app — '
        + 'does not appear in a repository. Confirm against the deployed page before building '
        + 'anything the findings here imply is missing.',
    },
    before: [{
      name: 'What was read',
      h2: 'The head, and what is in it.',
      deck: 'Every finding below refers to one of these rows.',
      body: headTable(report),
      md: headMarkdown(report),
      band: {
        k: nothingIndexable ? 'Why search ranks low here' : 'Two audiences', i: 'compass',
        v: nothingIndexable
          ? 'Search assumes somebody searches and lands on a page. Every route on this product sits '
            + 'behind a login, so there is one page a crawler can reach. Work on titles for screens '
            + 'nobody can visit cannot pay off.'
          : 'A crawler reads the HTML before any JavaScript runs, and so does a chat app building a '
            + 'preview card. Both see the same thing, and for a client-rendered app that is the '
            + 'entry HTML and nothing else.',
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
      tag: f.audience,
    })),
    tagLabel: 'Audience',
    findingsDeck: 'Severity is how much it would matter. Confidence is how sure we are. The third '
      + 'label says which audience the finding serves.',
    findingsBand: {
      k: 'Where the value is', i: 'scale',
      v: noPreviews
        ? 'One finding here is a growth finding wearing SEO clothes: this product grows by people '
          + 'sending each other links, and without Open Graph tags every one of those arrives as a '
          + 'bare address.'
        : 'Link previews serve the channel this product actually uses. Search serves one it may '
          + 'not have yet.',
    },
    after: [{
      name: 'What a repository cannot answer',
      h2: 'The questions that need the deployed site.',
      body: `<div class="rec-grid">
        <div class="rec-item"><div class="k">${icon('info', 10)} What is actually served</div>
          <div class="b"><p>A CDN, a reverse proxy or a prerender service can add, remove or rewrite
            every tag in this report. The only way to know what a crawler sees is to fetch the
            deployed page.</p></div></div>
        <div class="rec-item"><div class="k">${icon('chartColumn', 10)} Whether anybody searches</div>
          <div class="b"><p>Search volume, impressions and click-through are in a search console,
            never in a repository. Until this product has public pages there is nothing for one to
            report on.</p></div></div>
        <div class="rec-item"><div class="k">${icon('users', 10)} Whether previews change behaviour</div>
          <div class="b"><p>That an invitation with a card is accepted more often than one without is
            plausible and unmeasured. It becomes measurable the week events exist.</p></div></div>
      </div>`,
      md: [
        '- **What is actually served.** A CDN, a reverse proxy or a prerender service can add, remove',
        '  or rewrite every tag in this report. The only way to know what a crawler sees is to fetch',
        '  the deployed page.',
        '- **Whether anybody searches.** Search volume, impressions and click-through are in a search',
        '  console, never in a repository. Until this product has public pages there is nothing for',
        '  one to report on.',
        '- **Whether previews change behaviour.** That an invitation with a card is accepted more',
        '  often than one without is plausible and unmeasured. It becomes measurable the week events',
        '  exist.',
      ],
      band: {
        k: 'The cheapest next step', i: 'compass',
        v: 'Paste one deployed link into a link-preview debugger. It takes a minute and settles '
          + 'whether the first finding in this report is real.',
      },
    }],
  }
}

export async function renderSeoReportPdf(
  report: SeoReport,
  meta: SeoPdfMeta,
): Promise<FindingsPdfResult> {
  return renderFindingsPdf(seoDocSpec(report, meta), {
    at: meta.analysedAt,
    title: 'POSCHI SEO and link previews',
    subject: `SEO and link-preview audit derived from ${meta.root}`,
    what: 'SEO audit',
  })
}

export function renderSeoReportMarkdown(
  report: SeoReport,
  meta: SeoPdfMeta,
): DocMarkdownResult {
  return renderDocMarkdown(seoDocSpec(report, meta), { what: 'SEO audit' })
}
