// daemon/src/integrations/poschi/errors/errorReportHtml.ts
//
// The error digest as a document. Its own document, not a section.
//
// ── Why it is separate ───────────────────────────────────────────────────────
//
// The weekly intelligence report is about what the business did. This is about
// what the product broke. They have different readers, different urgency and
// different half-lives: a weekly metric is read once and filed, an error
// digest is worked through and closed. Folding these pages into the back of the
// weekly one would bury them behind twenty sheets of funnels, and the thing
// somebody needs at 9am on Monday would arrive attached to something they read
// on Friday.
//
// It shares the stylesheet, so it looks like the same product, and none of the
// honesty rules change:
//
//   A count with no denominator is printed as a count and never as a rate.
//   A group whose stack is minified says it cannot be acted on, in the place a
//   reader would otherwise look for the fix.
//   An empty section states its absence rather than disappearing.

import { CSS, esc, dateLabel } from '../reports/reportHtml.js'
import { poschiFontFace, boltSvg, MUTED, POSCHI_GREEN } from '../reports/brand.js'
import { icon, type IconName } from '../reports/icons.js'
import type { PoschiErrorReportInput } from '../ingest/errorSchema.js'
import type { ErrorGroup, ErrorClass, ErrorRank } from './triage.js'
import { triage } from './triage.js'
import { buildErrorPrompts, ERROR_PROMPT_LABEL, type ErrorPrompt } from './errorPrompts.js'
import { siteCells, siteMapSvg } from './siteMapSvg.js'

const RANK_ICON: Record<ErrorRank, IconName> = {
  P0: 'triangleAlert', P1: 'circleAlert', P2: 'info',
}

const CLASS_LABEL: Record<ErrorClass, string> = {
  schema_drift: 'Code and database disagree',
  client_exception: 'Something broke in the browser',
  scheduled_job_failure: 'A scheduled job is failing',
  upstream_rejected: 'A service refused the request',
  unclassified: 'Not classified',
}

const n0 = (v: number) => v.toLocaleString('en-US')
const pct = (v: number) => `${(v * 100).toFixed(v < 0.01 ? 3 : 2)}%`

/** Occurrences, or the fact that nobody counted them. Never a zero. */
function countText(g: ErrorGroup): string {
  if (g.failureRate !== null) {
    return `${n0(g.count!)} of ${n0(g.requests!)} requests — ${pct(g.failureRate)}`
  }
  if (g.count !== null) return `${n0(g.count)} times`
  return 'not counted'
}

function sessionsText(g: ErrorGroup): string {
  return g.affectedSessions === null
    ? 'sessions not counted'
    : `${n0(g.affectedSessions)} session${g.affectedSessions === 1 ? '' : 's'}`
}

/** Split a prompt on line boundaries. A prompt is meant to be copied, and a
 *  line broken across a page break comes back broken. */
function chunkLines(text: string, perPage: number): string[] {
  const lines = String(text ?? '').split('\n')
  if (lines.length <= perPage) return [text]
  const out: string[] = []
  for (let i = 0; i < lines.length; i += perPage) out.push(lines.slice(i, i + perPage).join('\n'))
  return out
}

const PROMPT_LINES_PER_PAGE = 30

export interface ErrorReportHtmlResult {
  html: string
  markAuthentic: boolean
  groups: ErrorGroup[]
  prompts: ErrorPrompt[]
}

export function buildErrorReportHtml(report: PoschiErrorReportInput): ErrorReportHtmlResult {
  const face = poschiFontFace()
  const groups = triage(report)
  const prompts = buildErrorPrompts(groups)

  const period = `${dateLabel(report.period.from)} – ${dateLabel(report.period.to)}`
  const handling = `internal business intelligence · aggregate only · ${esc(report.reportId)}`
  const runHead = `POSCHI / Error digest · ${esc(period)}`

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

  const blind = groups.filter((g) => !g.actionable)
  const p0 = groups.filter((g) => g.rank === 'P0')

  // ── Cover ──
  pages.push(`<section class="sheet cover">
    <div class="mark">POSCHI</div><div class="mark-rule"></div>
    <div class="kicker">Error digest</div>
    <h1>What the product is breaking on</h1>
    <div class="period">${esc(period)}</div>
    <p class="standfirst">${esc(groups.length === 0
      ? 'No errors were reported for this period. That is a statement about what was sent, not a '
        + 'guarantee that nothing failed.'
      : `${groups.length} distinct failure${groups.length === 1 ? '' : 's'}, ordered by who can reach `
        + `them rather than by how often they fire.${blind.length
          ? ` ${blind.length} of them cannot be acted on yet: their stack traces name no file.`
          : ''}`)}</p>
    <div class="meta">
      <div><div class="k">Reporting window</div><div class="v">${esc(period)}</div></div>
      <div><div class="k">Groups</div><div class="v">${groups.length}${
        p0.length ? ` · ${p0.length} at P0` : ''}</div></div>
      <div><div class="k">Data status</div><div class="v">aggregate only · groups, never sessions</div></div>
    </div>
    <div class="byline">
      <span class="who">${boltSvg(11, '#A98BFF')}<span>Prepared by FlowAgent</span></span>
      <span>Prepared ${esc(dateLabel(report.generatedAt))} · ${handling} · page 1</span>
    </div>
  </section>`)

  const tocIndex = pages.length
  const tocPage = ++folio
  pages.push('')

  // ── 01 What is failing ──
  pages.push(sheet({
    n: secNo(), name: 'What is failing',
    h2: groups.length
      ? `${groups.length} failure${groups.length === 1 ? '' : 's'}, worst reach first.`
      : 'Nothing was reported this period.',
    deck: 'Ordered by who can hit it, then by how much of that traffic it broke.',
    body: groups.length
      ? `<div class="two">
          <div>
            <div class="blk"><div class="k">${icon('listChecks', 10)} How these are ordered</div>
              <ul>
                <li><b>P0</b> — a scheduled job, or anything an anonymous visitor can reach. A job that
                  fails produces silence rather than a support ticket, and an anonymous route is the
                  widest audience the product has.</li>
                <li><b>P1</b> — reaches signed-in users.</li>
                <li><b>P2</b> — reaches only internal or admin roles: the smallest audience, and the one
                  most able to report the problem directly.</li>
                <li>Count is deliberately not the first sort. An admin-only error can fire a thousand
                  times and reach four people who all work here.</li>
                ${report.roleBasis === 'inferred_from_route'
                  ? '<li class="more">This source carried no role, so reach was inferred from the route '
                    + '— <code>/admin/…</code> as internal and <code>cron:</code> as scheduled, and '
                    + 'everything else left unknown and ranked in the middle. The ordering is weaker '
                    + 'for it: an anonymous failure on an unrecognised route will not rise as it '
                    + 'should.</li>'
                  : ''}
              </ul>
            </div>
          </div>
          <div>
            <div class="blk ${blind.length ? 'warn' : ''}"><div class="k">${
              blind.length ? `${icon('eyeOff', 10)} What cannot be acted on` : `${icon('shieldCheck', 10)} Coverage`}</div>${
              blind.length
                ? `<ul><li>${blind.length} of the ${groups.length} groups have minified stack traces. A
                    frame like <code>index-&lt;hash&gt;.js:29:40578</code> names nothing anybody can open,
                    so those groups can be counted and cannot be fixed.</li>
                    <li>Uploading sourcemaps, or symbolicating before the digest is written, makes every
                    one of them actionable at once. It is the highest-value change in this report.</li></ul>`
                : '<p class="none">Every group here carries a stack that names a file, so all of them can '
                  + 'be worked on.</p>'
            }</div>
            ${report.traffic.length === 0
              ? `<div class="blk warn" style="margin-top:5mm"><div class="k">${
                  icon('circleAlert', 10)} No denominators</div><p class="none">This digest carried no
                  request counts, so a failure count cannot become a rate. Ten failures out of forty
                  requests and ten out of four million look identical here. Sending request counts per
                  route would fix it.</p></div>`
              : ''}
          </div>
        </div>`
      : `<p class="none" style="font-size:10pt;color:${MUTED};font-style:italic">No errors were reported `
        + 'for this window. That says what was sent, not that nothing failed — an error that never '
        + 'reaches the reporter never reaches this page either.</p>',
    band: p0.length
      ? { k: 'Start here', i: 'triangleAlert',
          v: `${p0.length} group${p0.length === 1 ? '' : 's'} at P0: reachable by anyone, or failing where `
            + 'nobody is watching.' }
      : undefined,
  }))

  // ── Where in the product ──
  //
  // A list of failures says what broke; it cannot say whether that is three
  // screens out of five or three out of forty. Against the product's own map
  // the same failures become a shape — clustered in one area, or spread across
  // all of it — and that is a different decision.
  {
    const cells = siteCells(groups, report.sitemap)
    const hit = cells.filter((c) => c.rank)
    const areas = new Map<string, number>()
    for (const c of hit) areas.set(c.section, (areas.get(c.section) ?? 0) + 1)
    const worstArea = [...areas.entries()].sort((a, b) => b[1] - a[1])[0]

    pages.push(sheet({
      n: secNo(), name: 'Where in the product',
      h2: hit.length === 0
        ? 'Nothing was reported against any screen.'
        : worstArea && worstArea[1] > 1
          ? `Most of it is in ${worstArea[0]}.`
          : `${hit.length} screen${hit.length === 1 ? '' : 's'} reported an error.`,
      deck: report.sitemap.length
        ? 'Every screen the product has, with what was reported against each.'
        : 'Only the screens that failed — no sitemap was supplied with this digest.',
      body: `<div class="two">
        ${siteMapSvg(cells, report.sitemap.length > 0, { width: 470 })}
        <div>
          <div class="blk"><div class="k">${icon('circleSlash', 10)} What an empty box does not mean</div>
            <p class="none">It does not mean the screen works. A screen nobody visited reports nothing;
              so does one whose errors never reach the reporter, and so does one that fails before the
              reporter loads. This map shows where failures were <b>seen</b> — it cannot show where
              there are none.</p>
          </div>
          ${report.sitemap.length === 0
            ? `<div class="blk warn" style="margin-top:5mm"><div class="k">${
                icon('eyeOff', 10)} No sitemap supplied</div><p class="none">Without the product's own
                list of screens, this map can only draw the ones that broke — so it shows the failures
                and not the proportion. Sending the route list alongside the digest would turn this into
                a picture of the whole product.</p></div>`
            : `<div class="blk" style="margin-top:5mm"><div class="k">${
                icon('users', 10)} Coverage</div><p class="none">${
                esc(`${hit.length} of ${cells.length} screens reported at least one error this period.`)}${
                cells.some((c) => c.unlisted)
                  ? ' Screens marked * failed on a route the sitemap does not list — they are drawn '
                    + 'anyway, because dropping a failure for being unrecognised would hide the one '
                    + 'nobody remembered was there.'
                  : ''}</p></div>`}
        </div>
      </div>`,
      band: worstArea && worstArea[1] > 1
        ? { k: 'Read this way', i: 'compass',
            v: `${worstArea[1]} of the ${hit.length} failing screens are in "${worstArea[0]}". A cluster `
              + 'in one area usually points at one cause; failures spread evenly usually do not.' }
        : undefined,
    }))
  }

  // ── One sheet per group ──
  for (const g of groups) {
    pages.push(sheet({
      n: secNo(), name: `${g.rank} · ${g.name}`.slice(0, 44),
      h2: g.message.length > 110 ? `${g.message.slice(0, 110)}…` : g.message,
      deck: `${CLASS_LABEL[g.kind]} · ${g.route} · reaches ${g.role}`,
      body: `<div class="two">
        <div>
          <div class="blk"><div class="k">${icon('chartColumn', 10)} What was measured</div>
            <table class="measures">
              <tbody>
                <tr><td>Occurrences<span class="basis">${
                  g.failureRate === null
                    ? 'No request count was supplied for this route, so this is a count and not a share.'
                    : 'Against the requests this route served in the window.'}</span></td>
                  <td class="nowrap tgt">${esc(countText(g))}</td></tr>
                <tr><td>Sessions</td><td class="nowrap">${esc(sessionsText(g))}</td></tr>
                <tr><td>Where</td><td class="nowrap">${esc(g.route)}</td></tr>
                <tr><td>Who reaches it</td><td class="nowrap">${esc(g.role)}</td></tr>
                ${g.firstSeen ? `<tr><td>First seen</td><td class="nowrap">${esc(g.firstSeen.slice(0, 10))}</td></tr>` : ''}
                ${g.lastSeen ? `<tr><td>Last seen</td><td class="nowrap">${esc(g.lastSeen.slice(0, 10))}</td></tr>` : ''}
              </tbody>
            </table>
          </div>
          <div class="blk" style="margin-top:5mm"><div class="k">${
            icon(RANK_ICON[g.rank], 10)} Why ${g.rank}</div>
            <p class="none">${esc(g.because)}</p>
          </div>
        </div>
        <div>
          <div class="blk"><div class="k">${icon('search', 10)} What this evidence supports</div>
            <p class="none">${esc(g.reading)}</p>
          </div>
          <div class="blk ${g.actionable ? '' : 'warn'}" style="margin-top:5mm"><div class="k">${
            g.actionable ? `${icon('fileText', 10)} Stack` : `${icon('eyeOff', 10)} Cannot be acted on`}</div>${
            g.actionable && g.frames.length
              ? `<pre class="prompt">${g.frames.map((f) =>
                  esc(`${f.symbol ? `${f.symbol} — ` : ''}${f.file}${f.line ? `:${f.line}` : ''}`)).join('\n')}</pre>`
              : `<p class="none">${esc(g.blockedBy
                  ?? 'No frames were supplied for this group.')}</p>`
          }</div>
        </div>
      </div>`,
      band: g.fingerprintDerived
        ? { k: 'Grouping', i: 'info',
            v: `Grouped by FlowAgent from the error name, the route and the shape of the message — the `
              + `sender supplied no fingerprint. ${g.events} event${g.events === 1 ? '' : 's'} folded in.` }
        : { k: 'Grouping', i: 'info',
            v: `Grouped by the sender's own fingerprint. ${g.events} event${g.events === 1 ? '' : 's'} `
              + 'folded in.' },
    }))
  }

  // ── The prompts ──
  {
    const n = secNo()
    if (prompts.length === 0) {
      pages.push(sheet({
        n, name: 'Claude Code prompts',
        h2: 'Nothing to hand over.',
        deck: 'One prompt per group, with the reason it is or is not ready.',
        body: '<p class="none">No groups were reported, so there is nothing to write a prompt for.</p>',
      }))
    }
    prompts.forEach((p, pi) => {
      const chunks = chunkLines(p.prompt, PROMPT_LINES_PER_PAGE)
      chunks.forEach((chunk, ci) => {
        pages.push(sheet({
          n,
          name: pi === 0 && ci === 0 ? 'Claude Code prompts' : 'Prompts (continued)',
          h2: ci === 0 ? p.title : `${p.title} (continued)`,
          deck: ci === 0 ? `${ERROR_PROMPT_LABEL[p.kind]} — ${p.readiness}` : undefined,
          body: `<div class="blk"><div class="k">${icon('fileText', 10)} Prompt${
              chunks.length > 1 ? ` — part ${ci + 1} of ${chunks.length}` : ''}</div>`
            + `<pre class="prompt">${esc(chunk)}</pre></div>`,
        }))
      })
    })
  }

  // ── Method notes ──
  pages.push(sheet({
    n: secNo(), name: 'Method notes',
    h2: 'What this digest can and cannot say.',
    deck: 'How the groups were formed, and what was missing from the data behind them.',
    body: `<div class="record">
      <div class="rec-item"><div class="k">${icon('listChecks', 10)} How groups were formed</div>
        <div class="b"><p>Events are grouped by the sender's fingerprint where one was supplied, and
          otherwise by the error name, the route, and the message with its variable parts removed.
          Grouping on the raw message would file every occurrence as its own defect and produce a list of
          events wearing the word "groups".</p></div></div>
      <div class="rec-item"><div class="k">${icon('circleSlash', 10)} What is not here</div>
        <div class="b"><p>Only what the reporter captured. An error that crashes before the reporter
          loads, or one in a scheduled job with no browser attached, does not reach this page — and its
          absence looks exactly like it not happening.</p>
        <p>${report.traffic.length === 0
          ? 'No request counts were supplied, so no failure rate could be computed for any route.'
          : `Request counts were supplied for ${report.traffic.length} route${
              report.traffic.length === 1 ? '' : 's'}; groups on any other route show a count only.`}</p></div></div>
      <div class="rec-item"><div class="k">${icon('users', 10)} Aggregate only</div>
        <div class="b"><p>Every route here is a pattern. A concrete identifier in one is refused at the
          door, because a list of "/admin/users/&lt;id&gt;" is a record list wearing a column heading.
          There is no user-agent field at all: a user agent and a viewport together identify a handset,
          and across a week of digests they identify the person holding it.</p></div></div>
      <div class="rec-item"><div class="k">${icon('scale', 10)} What the classification means</div>
        <div class="b"><p>A group is classified only where the message states the defect outright. A
          database naming a missing column is a fact; "cannot read properties of undefined" has many
          causes and this data distinguishes none of them, so it is left unclassified rather than fitted
          to whichever category is closest.</p></div></div>
    </div>`,
    band: { k: 'Provenance', i: 'route',
      v: `${report.reportId} · generated ${report.generatedAt} by ${report.sourceSystem} · `
        + `${report.events.length} event${report.events.length === 1 ? '' : 's'} in, ${groups.length} `
        + `group${groups.length === 1 ? '' : 's'} out.` },
  }))

  pages[tocIndex] = sheet({
    n: '—', name: 'Contents',
    h2: 'What is in this digest.',
    deck: 'Every group, and the prompt that goes with it.',
    body: `<div class="toc">${toc.map((t) => `<div class="toc-r">`
      + `<span class="toc-n">${esc(t.n)}</span>`
      + `<span class="toc-name">${esc(t.name)}</span>`
      + `<span class="toc-dots"></span>`
      + `<span class="toc-p">${t.page}</span></div>`).join('')}</div>`,
    band: { k: 'How to read it', i: 'info',
      v: 'A group that cannot be acted on says so where you would look for the fix. Nothing here is '
        + 'omitted for being inconvenient to print.' },
  }, tocPage)

  return {
    markAuthentic: face.authentic,
    groups,
    prompts,
    html: `<!doctype html><html><head><meta charset="utf-8">`
      + `<title>POSCHI error digest ${esc(report.reportId)}</title>`
      + `<style>${CSS(face.css)}</style></head><body>${pages.join('')}</body></html>`,
  }
}
