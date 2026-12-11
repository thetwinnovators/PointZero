// src/pointzero/core/artifactExport.js — one output of a project as its own
// file: Markdown, HTML, or the HTML printed as a PDF (user, 2026-12-04:
// "allow users to download any artifacts as a file: pdf, html, markdown").
// Pure; no React. Made in the browser, so Markdown and HTML work when the
// server is down; the PDF is the same HTML printed by the server.
//
// Each output is cut from the project report's Markdown by its headings, so
// a file says exactly what the report says. The journey map is the exception:
// it is written as a table, stage by stage, as on screen. A client project is
// masked when Anonymize is on, like the report.

import { CATALOG } from './outputs.js'
import { reportMarkdown } from './reportOutline.js'
import { isClientProject, maskItem, maskClient } from './clientDiscovery.js'
import { entries, entryTitle, labelOf } from './discovery.js'
import { journeyFor } from './journeys.js'
import { STATUS, isPending } from './hypotheses.js'
import { projectName } from './projectName.js'
import { icon } from './exportIcons.js'
import { intentsOf, intentsLabel } from './intents.js'
import { ZERO, WORDMARK, LOCKUP_WIDTH } from '../design/components/logoPaths.js'

/** The report headings each output is cut from. Idea and client reports use different ones. */
const HEADINGS = {
  // Understand a client
  tracker: ['Client brief and known facts'], businessModel: ['Business canvas'], operations: ['Operations'], stakeholders: ['Stakeholders'],
  intents: ['Intents'], valueProp: ['Value proposition'], personas: ['Personas'], empathyMap: ['Personas'],
  usability: ['Heuristic review'], researchPlan: ['Research plan'], register: ['Hypothesis register'],
  // Idea projects
  framing: ['Problem', 'Target User', 'Root Cause', 'Evidence'], painMap: ['Pain Points'], concepts: ['Solution Concepts'],
  feasibility: ['Feasibility'], scorecard: ['Scorecard Pillars'], evidence: ['Evidence'], competitive: ['Competitive Research'],
  summary: ['Summary', 'Recommended Next 30 Days', 'Assumptions'], prd: ['Product Requirements Document', 'Technical Specification'],
}

const outputOf = (key) => CATALOG.find((o) => o.key === key) ?? null
/** A heading matches a name exactly, or with an origin mark after it: "Pain Points (AI)". */
const matches = (heading, name) => heading === name || heading.startsWith(`${name} (`)

/** The `## ` sections of a Markdown document whose headings match `names`, in document order. */
export function sectionsNamed(markdown, names) {
  const out = []
  let keep = false
  for (const line of String(markdown ?? '').split('\n')) {
    const h = line.match(/^## (.+)$/)
    if (h) keep = names.some((n) => matches(h[1].trim(), n))
    else if (/^# /.test(line)) keep = false
    if (keep) out.push(line)
  }
  return out.join('\n').trim()
}

const cell = (s) => String(s ?? '').replace(/\|/g, '/').replace(/\s*\n\s*/g, ' ').trim()

/** The journey maps as Markdown tables: one per persona, lanes down, stages across. */
export function journeyMarkdown(raw) {
  const item = maskItem(raw)
  const personas = entries(item, 'personas').filter((p) => !isPending(p))
  const parts = []
  for (const p of personas) {
    const j = journeyFor(item, p.id, { all: false })
    if (!j.stages.length) continue
    parts.push(`## ${entryTitle(item, p)}`, '')
    parts.push(`| Lane | ${j.stages.map((s) => cell(s.text)).join(' | ')} |`, `|---|${j.stages.map(() => '---').join('|')}|`)
    for (const row of j.grid) {
      const cells = row.cells.map((list) => list.map((c) => `${cell(c.text)} [${STATUS[labelOf(item, c).status]?.label ?? 'Hypothesis'}]`).join('<br>') || '—')
      parts.push(`| **${row.lane.label}** | ${cells.join(' | ')} |`)
    }
    parts.push('')
  }
  return parts.join('\n').trim()
}

/** The body of one output, without its title block; '' when the project has nothing for it yet. */
function bodyOf(item, key) {
  // Client and idea projects alike: an idea project maps its personas' journeys too.
  if (key === 'journey') return journeyMarkdown(item)
  const names = HEADINGS[key]
  if (!names) return ''
  // The report's own heading for an output can be the same as the output's
  // name; demote nothing, the file's title is a level above (#).
  const md = sectionsNamed(reportMarkdown(item), names)
  // The report prints every section, empty ones as "_No Canvas cards yet._": those have nothing to download.
  const said = md.split('\n').filter((l) => l.trim() && !/^#{2,4} /.test(l) && !/^_No .* yet\._$/.test(l.trim()))
  return said.length ? md : ''
}

/** Whether there is anything to download for this output yet. */
export const canExport = (item, key) => !!bodyOf(item, key)

/** The outputs that can be downloaded now, in catalog order. */
export const exportableOutputs = (item) => CATALOG.filter((o) => canExport(item, o.key)).map((o) => o.key)

const title = (item, key) => {
  const name = outputOf(key)?.name ?? key
  const project = isClientProject(item) ? maskItem(item).title || 'Client project' : projectName(item)
  return { name, project, full: `${name}: ${project}` }
}

// Every file opens with what it is and why it exists (user, 2026-12-06: "include
// a cover or title and context for the downloads"): the problem the project is
// about, what this output is and is good for, a few counts, and how to read it.
const clip = (s, n = 600) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t }
function contextOf(raw, key) {
  const item = maskItem(raw)
  const o = outputOf(key) ?? {}
  const client = isClientProject(item)
  const problem = clip(item.problemStatement || item.clientProfile?.problemYours || '')
  const focus = intentsLabel(intentsOf(item))
  const facts = [client && item.clientProfile?.clientName && ['Client', item.clientProfile.clientName], focus && ['Focus', focus]].filter(Boolean)
  let counts = []
  if (key === 'journey') {
    const personas = entries(item, 'personas').filter((x) => !isPending(x))
    const maps = personas.map((x) => journeyFor(item, x.id, { all: false })).filter((j) => j.stages.length)
    const notes = maps.flatMap((j) => j.cells)
    const done = notes.filter((c) => labelOf(item, c).status === 'validated').length
    counts = [[maps.length, maps.length === 1 ? 'persona' : 'personas'], [maps.reduce((n, j) => n + j.stages.length, 0), 'stages'], [notes.length, 'notes'], [done, 'validated']]
  }
  return { problem, what: o.description ?? '', goodFor: o.goodFor ?? '', facts, counts, client }
}

/** One output as a Markdown document. */
export function artifactMarkdown(item, key, { at = new Date().toISOString() } = {}) {
  const body = bodyOf(item, key)
  if (!body) return ''
  const t = title(item, key)
  const labels = outputOf(key)?.labels ?? []
  const notes = [
    `${t.project}, ${String(at).slice(0, 10)}. From PointZero.`,
    labels.includes('hypothesis') && 'It holds hypotheses to check: none is a finding until the client or real users confirm it.',
    labels.includes('ai') && 'Parts were written by the AI; check them before you rely on them.',
  ].filter(Boolean)
  const c = contextOf(item, key)
  const about = [
    c.problem && `**The problem:** ${c.problem}`,
    c.what && `**What this is:** ${c.what}${c.goodFor ? ` Good for: ${c.goodFor.charAt(0).toLowerCase()}${c.goodFor.slice(1)}` : ''}`,
    ...c.facts.map(([k, v]) => `**${k}:** ${v}`),
    c.counts.length && `**At a glance:** ${c.counts.map(([n, l]) => `${n} ${l}`).join(', ')}.`,
  ].filter(Boolean)
  return [`# ${t.name}`, '', `_${notes.join(' ')}_`, '', ...about.flatMap((l) => [l, '']), '---', '', body, ''].join('\n')
}

// ── HTML ──────────────────────────────────────────────────────────────────────

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

function inline(s) {
  return esc(s)
    .replace(/&lt;br&gt;/g, '<br>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, text, url) => `<a href="${url}">${text}</a>`)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[\s(])_(\S[^_]*?)_(?=[\s).,;:]|$)/g, '$1<em>$2</em>')
    .replace(/(^|[\s(])\*(\S[^*]*?)\*(?=[\s).,;:]|$)/g, '$1<em>$2</em>')
    .replace(/`(.+?)`/g, '<code>$1</code>')
}

const row = (line) => line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim())

/** The Markdown these exports write, as HTML: headings, paragraphs, lists, quotes, tables, links. */
export function markdownToHtml(markdown) {
  const lines = String(markdown ?? '').split(/\r?\n/)
  let out = ''
  let list = null
  const close = () => { if (list) { out += `</${list}>`; list = null } }
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i].trim()
    if (!l) { close(); continue }
    const h = l.match(/^(#{1,4})\s+(.*)$/)
    if (h) { close(); out += `<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`; continue }
    if (/^\|/.test(l) && /^\|?\s*:?-{3,}/.test(lines[i + 1]?.trim() ?? '')) {
      close()
      const head = row(l)
      i += 1
      const body = []
      while (i + 1 < lines.length && /^\|/.test(lines[i + 1].trim())) body.push(row(lines[++i]))
      out += `<table><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${body.map((r) => `<tr>${r.map((c, k) => (k === 0 ? `<th scope="row">${inline(c)}</th>` : `<td>${inline(c)}</td>`)).join('')}</tr>`).join('')}</tbody></table>`
      continue
    }
    if (/^>/.test(l)) { close(); out += `<blockquote>${inline(l.replace(/^>\s?/, ''))}</blockquote>`; continue }
    const ol = l.match(/^\d+\.\s+(.*)$/)
    const ul = l.match(/^[-*]\s+(.*)$/)
    if (ol || ul) {
      const kind = ol ? 'ol' : 'ul'
      if (list !== kind) { close(); out += `<${kind}>`; list = kind }
      out += `<li>${inline((ol ?? ul)[1])}</li>`
      continue
    }
    close()
    out += `<p>${inline(l)}</p>`
  }
  close()
  return out
}

// The look of a downloaded file (user, 2026-12-06: "use the PointZero branding
// and improve the design and layout", with open-source icons): a dark brand
// bar with the logo, a title block with what the file is and its labels, the
// content, and a footer. Everything is inline, so the file opens and prints
// with no internet connection. A4 landscape for the PDF.
const STYLE = `
@page { size: A4 landscape; margin: 14mm 12mm; }
* { box-sizing: border-box; }
:root { --bar: #171D2E; --teal: #006E74; --title: #0193A9; --focus: #0097AC; --ink: #333E48; --heading: #231F20; --soft: #5C6670;
  --tray: #F4F7F8; --line: #E3E7EA; --magenta: #881E87; --magenta-tint: #F4EBF4; --ok: #1E7A4C; --ok-tint: #E6F4EC; --bad: #B3261E; --bad-tint: #FCECEA; --warn-tint: #FFF6E0; }
body { margin: 0; font-family: 'Public Sans', 'Hanken Grotesk', 'Segoe UI', Arial, sans-serif; font-size: 14px; line-height: 1.55; color: var(--ink); background: #fff; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.ic { display: inline-block; vertical-align: -3px; flex-shrink: 0; }
.bar { display: flex; align-items: center; justify-content: space-between; gap: 16px; background: var(--bar); color: #fff; padding: 14px 32px; }
.bar .meta { font-size: 12px; color: #C9D1D9; display: flex; gap: 16px; align-items: center; }
.bar .meta span { display: inline-flex; gap: 6px; align-items: center; }
.cover { padding: 40px 32px 32px; border-bottom: 1px solid var(--line); background: linear-gradient(180deg, #F4F7F8 0%, #FFFFFF 100%); }
.cover .lede { display: grid; grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr); gap: 32px; margin-top: 24px; max-width: 1200px; }
.cover h3 { display: flex; align-items: center; gap: 6px; font-size: 13px; font-weight: 600; color: var(--title); margin: 0 0 6px; }
.cover .problem { font-size: 17px; line-height: 1.55; color: var(--heading); margin: 0 0 18px; max-width: 70ch; }
.cover .what { font-size: 15px; margin: 0 0 6px; max-width: 70ch; }
.cover .good { font-size: 14px; color: var(--soft); margin: 0 0 18px; max-width: 70ch; }
.cover dl { display: grid; grid-template-columns: auto 1fr; gap: 6px 14px; margin: 0 0 18px; font-size: 14px; }
.cover dt { color: var(--soft); } .cover dd { margin: 0; color: var(--heading); font-weight: 600; }
.stats { display: flex; flex-wrap: wrap; gap: 10px; margin: 0 0 18px; }
.stat { background: #fff; border: 1px solid var(--line); border-radius: 6px; padding: 10px 14px; min-width: 96px; }
.stat b { display: block; font-family: 'Hanken Grotesk', 'Public Sans', Arial, sans-serif; font-size: 26px; line-height: 1.1; color: var(--heading); }
.stat span { font-size: 12px; color: var(--soft); }
.key { display: flex; flex-wrap: wrap; gap: 6px 8px; margin: 0 0 14px; }
.swatch { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; padding: 3px 10px 3px 4px; border-radius: 3px; background: #fff; border: 1px solid var(--line); }
.swatch i { display: inline-block; width: 14px; height: 14px; border-radius: 2px; box-shadow: 0 1px 1px rgba(35,31,32,.15); }
.eyebrow { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 600; letter-spacing: .02em; color: var(--title); margin: 0 0 6px; }
.cover h1 { font-family: 'Hanken Grotesk', 'Public Sans', Arial, sans-serif; font-size: 30px; line-height: 1.2; font-weight: 700; color: var(--heading); margin: 0 0 4px; }
.cover .project { font-size: 16px; color: var(--soft); margin: 0 0 14px; }
.chips { display: flex; flex-wrap: wrap; gap: 8px; }
.chip { display: inline-flex; align-items: center; gap: 6px; border-radius: 999px; padding: 4px 12px; font-size: 12px; font-weight: 600; }
.chip.ai { background: var(--magenta-tint); color: var(--magenta); }
.chip.hyp { background: var(--warn-tint); color: #7A5A00; }
.chip.plain { background: var(--tray); color: var(--ink); }
main { padding: 24px 32px 8px; max-width: 1400px; }
h1, h2, h3, h4 { font-family: 'Hanken Grotesk', 'Public Sans', Arial, sans-serif; color: var(--heading); font-weight: 600; line-height: 1.25; }
main h2 { display: flex; align-items: center; gap: 8px; font-size: 20px; color: var(--title); margin: 28px 0 10px; padding-bottom: 6px; border-bottom: 2px solid var(--line); break-after: avoid; }
main h2:first-child { margin-top: 0; }
main h3 { font-size: 16px; margin: 18px 0 6px; break-after: avoid; }
main h4 { font-size: 14px; margin: 14px 0 4px; }
p, ul, ol, blockquote, table { margin: 0 0 12px; }
li { margin: 3px 0; }
ul li::marker { color: var(--focus); }
a { color: var(--teal); font-weight: 600; }
blockquote { border-left: 4px solid var(--focus); padding: 8px 14px; background: var(--tray); border-radius: 0 6px 6px 0; }
code { font-family: inherit; font-size: 13px; background: var(--tray); padding: 0 4px; border-radius: 3px; }
table { border-collapse: separate; border-spacing: 0; width: 100%; font-size: 13px; border: 1px solid var(--line); border-radius: 8px; overflow: hidden; }
th, td { border-bottom: 1px solid var(--line); border-left: 1px solid var(--line); padding: 9px 11px; text-align: left; vertical-align: top; }
th:first-child, td:first-child { border-left: 0; }
tr:last-child th, tr:last-child td { border-bottom: 0; }
thead th { background: var(--tray); color: var(--heading); font-weight: 600; }
tbody th { font-weight: 600; color: var(--heading); width: 170px; background: #FBFCFC; }
tr { break-inside: avoid; }
.persona { break-inside: avoid-page; margin-bottom: 26px; }
.stage-n { display: block; font-size: 11px; font-weight: 600; color: var(--title); letter-spacing: .02em; }
.lane { display: flex; gap: 8px; align-items: flex-start; }
.lane .ic { color: var(--title); margin-top: 2px; }
.lane small { display: block; font-weight: 400; color: var(--soft); font-size: 11.5px; line-height: 1.4; }
.cell { display: flex; flex-direction: column; justify-content: space-between; gap: 8px; width: 100%; max-width: 168px; aspect-ratio: 1 / 1;
  background: #F6F0FF; border-radius: 3px; border: 1px solid rgba(35,31,32,.08); padding: 12px; margin-bottom: 8px; box-shadow: 0 1px 2px rgba(35,31,32,.14), 0 4px 10px rgba(35,31,32,.06); break-inside: avoid; }
.cell p { font-size: 14px; line-height: 1.4; margin: 0; }
.cell .pill { align-self: flex-start; }
.cell.actions { background: #FFF9EB; } .cell.thoughts { background: #EDF8FF; } .cell.emotions { background: #FFF0F8; }
.cell.touchpoints { background: #EEFEFE; } .cell.pain { background: #FFF0F0; } .cell.opportunities { background: #EEFFF8; }
.cell:last-child { margin-bottom: 0; }
.pill { display: inline-flex; align-items: center; gap: 4px; border-radius: 999px; padding: 1px 8px; font-size: 11px; font-weight: 600; }
.pill.hyp { background: var(--warn-tint); color: #7A5A00; }
.pill.ok { background: var(--ok-tint); color: var(--ok); }
.pill.bad { background: var(--bad-tint); color: var(--bad); }
.empty { color: #A0A8B0; }
footer { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin: 20px 32px 24px; padding-top: 12px; border-top: 1px solid var(--line); font-size: 11.5px; color: var(--soft); }
footer .brand { display: inline-flex; align-items: center; gap: 8px; font-weight: 600; color: var(--heading); }
@media print { .cover { break-after: page; min-height: 150mm; } .bar { padding: 10px 0; background: var(--bar); } main, .cover { padding-left: 0; padding-right: 0; } footer { margin-left: 0; margin-right: 0; } }
`

/** The PointZero lockup as inline SVG, for the brand bar (white) or the footer mark (dark). */
function logo({ height = 26, tone = 'light' } = {}) {
  const ink = tone === 'light' ? '#FFFFFF' : '#231F20'
  return `<svg role="img" aria-label="PointZero" height="${height}" width="${Math.round((height * LOCKUP_WIDTH) / 64)}" viewBox="0 0 ${LOCKUP_WIDTH} 64">`
    + `<rect x="2" y="42" width="14" height="14" rx="1.5" fill="#008AAF"/><path d="${ZERO}" fill-rule="evenodd" fill="${ink}"/>`
    + `<g fill="${ink}">${WORDMARK.map((d) => `<path d="${d}"/>`).join('')}</g></svg>`
}
const mark = (size = 16) => `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 64 64"><rect x="2" y="42" width="14" height="14" rx="1.5" fill="#008AAF"/><path d="${ZERO}" fill-rule="evenodd" fill="#231F20"/></svg>`

const LANE_ICON = { actions: 'footprints', thoughts: 'thoughts', emotions: 'emotions', touchpoints: 'touchpoints', pain: 'pain', opportunities: 'opportunities' }
/** A label as a coloured pill with an icon, never colour alone. */
function statusPill(label) {
  const l = String(label ?? 'Hypothesis')
  const tone = /confirm|valid(?!ate)|support|true/i.test(l) && !/invalid/i.test(l) ? ['ok', 'confirmed'] : /reject|invalid|refut|false/i.test(l) ? ['bad', 'rejected'] : ['hyp', 'hypothesis']
  return `<span class="pill ${tone[0]}">${icon(tone[1], { size: 12 })}${esc(l)}</span>`
}

/** The journey maps as designed tables: stages across, lanes down with their icons, each cell a card with its label. */
function journeyHtml(raw) {
  const item = maskItem(raw)
  const out = []
  for (const p of entries(item, 'personas').filter((x) => !isPending(x))) {
    const j = journeyFor(item, p.id, { all: false })
    if (!j.stages.length) continue
    const head = j.stages.map((s, i) => `<th><span class="stage-n">Stage ${i + 1}</span>${esc(s.text)}</th>`).join('')
    const rows = j.grid.map((r) => {
      const lane = `<th scope="row"><span class="lane">${icon(LANE_ICON[r.lane.key] ?? 'lane')}<span>${esc(r.lane.label)}<small>${esc(r.lane.ask ?? '')}</small></span></span></th>`
      const cells = r.cells.map((list) => `<td>${list.length ? list.map((c) => `<div class="cell ${LANE_ICON[r.lane.key] ? r.lane.key : 'custom'}"><p>${esc(c.text)}</p>${statusPill(STATUS[labelOf(item, c).status]?.label)}</div>`).join('') : '<span class="empty">—</span>'}</td>`).join('')
      return `<tr>${lane}${cells}</tr>`
    }).join('')
    out.push(`<section class="persona"><h2>${icon('persona', { size: 20 })}${esc(entryTitle(item, p))}</h2><table><thead><tr><th>Lane</th>${head}</tr></thead><tbody>${rows}</tbody></table></section>`)
  }
  return out.join('')
}

/** One output as a standalone, branded HTML document; '' when there is nothing yet. */
export function artifactHtml(item, key, { at = new Date().toISOString() } = {}) {
  const body = bodyOf(item, key)
  if (!body) return ''
  const t = title(item, key)
  const labels = outputOf(key)?.labels ?? []
  const date = String(at).slice(0, 10)
  const chips = [
    `<span class="chip plain">${icon(isClientProject(item) ? 'client' : 'layers', { size: 14 })}${isClientProject(item) ? 'Client project' : 'Project'}</span>`,
    labels.includes('hypothesis') && `<span class="chip hyp">${icon('hypothesis', { size: 14 })}Hypotheses to check: none is a finding until the client or real users confirm it</span>`,
    labels.includes('ai') && `<span class="chip ai">${icon('ai', { size: 14 })}Parts written by AI: check them before you rely on them</span>`,
  ].filter(Boolean).join('')
  const c = contextOf(item, key)
  const NOTE = { actions: '#FFF9EB', thoughts: '#EDF8FF', emotions: '#FFF0F8', touchpoints: '#EEFEFE', pain: '#FFF0F0', opportunities: '#EEFFF8' }
  const LANE_NAME = { actions: 'Actions', thoughts: 'Thoughts', emotions: 'Emotions', touchpoints: 'Touchpoints', pain: 'Pain points', opportunities: 'Opportunities' }
  const legend = [
    (labels.includes('hypothesis') || key === 'journey') && `<h3>${icon('hypothesis', { size: 14 })}How to read the labels</h3><div class="key">${['assumed', 'client-reported', 'sourced', 'validated', 'invalidated'].map((k) => statusPill(STATUS[k].label)).join('')}</div>`,
    key === 'journey' && `<h3>${icon('lane', { size: 14 })}Lane colours</h3><div class="key">${Object.keys(NOTE).map((k) => `<span class="swatch"><i style="background:${NOTE[k]}"></i>${LANE_NAME[k]}</span>`).join('')}<span class="swatch"><i style="background:#F6F0FF"></i>Lanes you added</span></div>`,
  ].filter(Boolean).join('')
  const lede = `<div class="lede"><div>`
    + (c.problem ? `<h3>${icon('target', { size: 14 })}The problem</h3><p class="problem">${esc(c.problem)}</p>` : '')
    + (c.what ? `<h3>${icon('doc', { size: 14 })}What this is</h3><p class="what">${esc(c.what)}</p>${c.goodFor ? `<p class="good">Good for: ${esc(c.goodFor)}</p>` : ''}` : '')
    + `</div><div>`
    + (c.facts.length ? `<dl>${c.facts.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}<dt>Date</dt><dd>${esc(date)}</dd></dl>` : `<dl><dt>Date</dt><dd>${esc(date)}</dd></dl>`)
    + (c.counts.length ? `<div class="stats">${c.counts.map(([n, l]) => `<div class="stat"><b>${n}</b><span>${esc(l)}</span></div>`).join('')}</div>` : '')
    + legend + `</div></div>`
  const content = key === 'journey'
    ? journeyHtml(item)
    : markdownToHtml(body).replace(/<h2>/g, `<h2>${icon('section', { size: 18 })}`)
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(t.full)}</title>
<style>${STYLE}</style>
</head>
<body>
<div class="bar">${logo()}<div class="meta"><span>${icon('calendar', { size: 14 })}${esc(date)}</span><span>${icon('doc', { size: 14 })}${esc(t.name)}</span></div></div>
<section class="cover"><p class="eyebrow">${icon(key === 'journey' ? 'journey' : 'doc', { size: 14 })}PointZero output</p><h1>${esc(t.name)}</h1><p class="project">${esc(t.project)}</p><div class="chips">${chips}</div>${lede}</section>
<main>${content}</main>
<footer><span class="brand">${mark()}PointZero · Start from zero. Leave with a plan.</span><span>Made on this computer, ${esc(date)}. Icons: Lucide (ISC licence).</span></footer>
</body>
</html>
`
}

/**
 * The project report as a plain page to print (user, 2026-12-10: "Add a link
 * called printer friendly"): black text on white, no colour bands, no cover,
 * made in the browser from the same Markdown as Download Markdown.
 */
export function printFriendlyHtml(markdown, title) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>
body { margin: 0 auto; max-width: 46rem; padding: 2rem 1.5rem; font: 16px/1.55 'Public Sans', sans-serif; color: #000; background: #fff; }
h1 { font-size: 26px; margin: 0 0 1rem; } h2 { font-size: 20px; margin: 2rem 0 .5rem; break-after: avoid; } h3 { font-size: 17px; margin: 1.5rem 0 .4rem; break-after: avoid; }
p, li { orphans: 3; widows: 3; } table { border-collapse: collapse; width: 100%; margin: 1rem 0; font-size: 14px; } th, td { border: 1px solid #000; padding: 4px 6px; text-align: left; vertical-align: top; }
tr { break-inside: avoid; } blockquote { margin: 1rem 0; padding-left: 1rem; border-left: 1px solid #000; } a { color: #000; } code { font-family: inherit; }
.tools { margin-bottom: 1.5rem; font: 14px/1.4 'Public Sans', sans-serif; } .tools button { font: inherit; padding: 6px 12px; border: 1px solid #000; background: #fff; cursor: pointer; }
@media print { .tools { display: none; } body { padding: 0; max-width: none; } }
</style>
</head>
<body>
<div class="tools"><button type="button" onclick="window.print()">Print</button></div>
${markdownToHtml(markdown)}
</body>
</html>
`
}

/** The file name for an output, without the extension; masked like the report's. */
export function artifactFileName(item, key) {
  const project = maskClient(projectName(item, 'project'), item)
  return `${project}-${outputOf(key)?.name ?? key}`.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'pointzero-output'
}

/** The title an output's PDF carries. */
export const artifactTitle = (item, key) => title(item, key).full
