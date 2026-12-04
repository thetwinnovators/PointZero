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

/** The report headings each output is cut from. Idea and client reports use different ones. */
const HEADINGS = {
  // Understand a client
  tracker: ['Client brief and known facts'], businessModel: ['Business model'], operations: ['Operations'], stakeholders: ['Stakeholders'],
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
  if (key === 'journey') return isClientProject(item) ? journeyMarkdown(item) : ''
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
  return [`# ${t.name}`, '', `_${notes.join(' ')}_`, '', body, ''].join('\n')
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

const STYLE = `
@page { size: A4 landscape; }
* { box-sizing: border-box; }
body { margin: 0; padding: 32px 40px; font-family: 'Public Sans', 'Hanken Grotesk', Arial, sans-serif; font-size: 15px; line-height: 1.55; color: #333E48; background: #fff; }
main { max-width: 1400px; margin: 0 auto; }
h1, h2, h3, h4 { font-family: 'Hanken Grotesk', 'Public Sans', Arial, sans-serif; color: #231F20; font-weight: 600; line-height: 1.25; margin: 1.6em 0 0.5em; }
h1 { font-size: 28px; margin-top: 0; } h2 { font-size: 21px; } h3 { font-size: 18px; } h4 { font-size: 16px; }
p, ul, ol, blockquote, table { margin: 0 0 1em; }
p:first-of-type em { color: #5C6670; }
li { margin: 0.25em 0; }
a { color: #006E74; font-weight: 600; }
blockquote { border-left: 3px solid #0097AC; padding: 4px 12px; background: #F4F7F8; }
code { font-family: inherit; font-size: 14px; background: #F4F7F8; padding: 0 3px; }
table { border-collapse: collapse; width: 100%; font-size: 14px; }
th, td { border: 1px solid #EBEBEB; padding: 8px 10px; text-align: left; vertical-align: top; }
thead th { background: #F4F7F8; color: #231F20; font-weight: 600; }
tbody th { font-weight: 600; color: #231F20; width: 140px; }
tr { break-inside: avoid; }
@media print { body { padding: 0; } a { color: #006E74; } }
`

/** One output as a standalone HTML document; '' when there is nothing yet. */
export function artifactHtml(item, key, opts = {}) {
  const md = artifactMarkdown(item, key, opts)
  if (!md) return ''
  const t = title(item, key)
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(t.full)}</title>
<style>${STYLE}</style>
</head>
<body><main>${markdownToHtml(md)}</main></body>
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
