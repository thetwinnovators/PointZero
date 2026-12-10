// src/pointzero/core/proposalPptx.js — the approved client proposal as a
// PowerPoint (user, 2026-12-10: the Client proposal card has the same PDF and
// PowerPoint buttons as Export). Made from the same proposal the PDF prints:
// the cover, then one section per slide shown, in the deck's order, with the
// content each slide carries. Like the PDF, only an approved proposal exports.

import { pdfName, visibleSlides, recommendedOption, optionPrice, money, totalWeeks, validUntil, investmentLine, schedule } from './proposal.js'
import { buildDeckPptx } from './exportPptx.js'

const list = (v) => (Array.isArray(v) ? v : [])
const one = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()
const cell = (s) => one(s).replace(/\|/g, '/')
const lower = (s) => (s ? s.charAt(0).toLowerCase() + s.slice(1) : '')
export const fmtDate = (iso) => (iso ? new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : '')
const table = (head, rows) => (rows.length ? [`| ${head.join(' | ')} |`, `| ${head.map(() => '---').join(' | ')} |`, ...rows.map((r) => `| ${r.map(cell).join(' | ')} |`)].join('\n') : '')
const bullets = (xs) => xs.filter(Boolean).map((x) => `- ${one(x)}`).join('\n')
const numbered = (xs) => xs.filter(Boolean).map((x, i) => `${i + 1}. ${one(x)}`).join('\n')

/** What each slide says beyond its title, as markdown. */
const BODY = {
  summary: (p) => [p.slides.summary.body, investmentLine(p)],
  heard: (p) => [list(p.quotes).map((q) => `> "${one(q.text)}" ${one(q.source)}`).join('\n\n'), p.slides.heard.body],
  opportunity: (p) => [p.slides.opportunity.body],
  approach: (p) => [p.slides.approach.body, numbered(list(p.phases).map((ph) => `**${one(ph.name)}**: ${one(ph.purpose)} Outcome: ${one(ph.outcome)} ${ph.weeks} ${Number(ph.weeks) === 1 ? 'week' : 'weeks'}.`))],
  solution: (p) => [p.slides.solution.body, bullets(list(p.slides.solution.points))],
  scope: (p) => [p.slides.scope.body,
    ...list(p.phases).map((ph) => `### ${one(ph.name)}\n${bullets(list(ph.deliverables).map((d) => d.text))}`),
    list(p.outOfScope).length ? `**Not included:** ${list(p.outOfScope).map((o) => one(o.text)).join(' ')}` : ''],
  timeline: (p) => [p.slides.timeline.body,
    table(['Phase', 'From', 'To', 'Weeks'], schedule(p).map((r) => [r.name, fmtDate(r.from), fmtDate(r.to), String(r.weeks ?? '')])),
    list(p.clientTasks).length ? `### What we need from you\n${bullets(list(p.clientTasks).map((c) => c.text))}` : ''],
  measures: (p) => [p.slides.measures.body, table(['Measure', 'Today', 'Target'], list(p.measures).map((m) => [m.metric, m.baseline || 'Set in the first phase', m.target || 'Agreed in the first phase']))],
  team: (p) => [p.slides.team.body, table(['Name', 'Role', 'Relevant experience'], list(p.team).map((m) => [m.name, m.role, m.experience ?? '']))],
  proof: (p) => [p.slides.proof.body, bullets(list(p.proof).map((x) => `**${one(x.project)}**: ${one(x.result)}`))],
  investment: (p) => [
    table(['Option', 'What it includes', 'Days', 'Price'], list(p.options).map((o) => {
      const price = optionPrice(p, o)
      return [`${o.name}${o.recommended ? ' (recommended)' : ''}`, o.includes ?? '', String(o.days ?? ''), price != null ? money(p, price) : 'Price to be set']
    })),
    list(p.payment).length ? `**Payment:** ${list(p.payment).map((x) => `${x.percent}% ${lower(one(x.when))}`).join('; ')}.` : '',
    p.slides.investment.body],
  risks: (p) => [p.slides.risks.body,
    list(p.assumptions).length ? `### We assume\n${bullets(list(p.assumptions).map((a) => a.text))}` : '',
    list(p.risks).length ? `### What could change, and what we do\n${bullets(list(p.risks).map((r) => `**${one(r.risk)}** ${one(r.response)}`))}` : '',
    bullets(list(p.dependencies).map((d) => d.text))],
  next: (p) => [p.slides.next.body, numbered(list(p.steps).map((s) => s.text)),
    `This proposal is valid until ${fmtDate(validUntil(p))}. ${one(p.terms)}`,
    table(['Signs for', 'Name', 'Signature and date'], [[p.client?.name ?? '', p.client?.contact ?? '', ''], [p.company?.name ?? '', p.company?.contact ?? '', '']])],
  appendix: (p) => [p.slides.appendix.body,
    `**Rates:** ${p.dayRate ? `${money(p, p.dayRate)} a day.` : 'Prices as on the Investment slide.'}`,
    `**Detailed scope:** ${list(p.phases).map((ph) => `${one(ph.name)}: ${list(ph.deliverables).map((d) => one(d.text)).join(', ')}`).join('. ')}.`],
}

/** The deck after its cover, as markdown: a "## " section per slide shown. */
export function proposalMarkdown(p) {
  return visibleSlides(p).filter((id) => id !== 'cover').map((id) => {
    const parts = (BODY[id] ?? ((x) => [x.slides[id]?.body]))(p).map((x) => String(x ?? '').trim()).filter(Boolean)
    return `## ${one(p.slides[id].title)}\n\n${parts.join('\n\n')}`
  }).join('\n\n')
}

/** The cover's figures, as the slide shows them. */
export function proposalCover(p) {
  const rec = recommendedOption(p)
  const price = rec ? optionPrice(p, rec) : null
  const weeks = totalWeeks(p)
  return {
    kicker: `Proposal for ${p.client?.name ?? 'the client'}`,
    title: one(p.slides.cover.title),
    lead: one(p.slides.cover.body),
    facts: [
      { label: rec?.name ? `${rec.name} option` : 'Investment', value: price != null ? money(p, price) : weeks ? `${weeks} weeks` : '' },
      { label: 'Prepared by', value: p.company?.name ?? '' },
      { label: 'Date', value: fmtDate(p.date) },
      { label: 'Valid until', value: fmtDate(validUntil(p)) },
    ],
  }
}

/** A dark enough accent for white text, from the company's own colour; teal otherwise. */
export function deckAccent(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex ?? '').trim())
  if (!m) return '#006E74'
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b
  return (1.05 / (lum + 0.05)) >= 4.5 ? `#${m[1].toUpperCase()}` : '#006E74'
}

/** <Client>-Proposal-<ID>-v<n>.pptx, as the PDF is named. */
export const pptxName = (p) => pdfName(p).replace(/\.pdf$/i, '.pptx')

/** The approved proposal as a PowerPoint. Refuses a draft, as the PDF does. `fonts` for tests. */
export async function buildProposalPptx(p, { fonts } = {}) {
  if (p?.status !== 'approved') throw new Error('Approve the proposal before you export it.')
  const title = `Proposal for ${p.client?.name ?? 'the client'}, ${p.id}, version ${p.version}`
  return buildDeckPptx({
    cover: proposalCover(p), markdown: proposalMarkdown(p), accent: deckAccent(p.company?.accent),
    eyebrow: `Proposal for ${p.client?.name ?? 'the client'}`, footL: `Prepared by ${p.company?.name ?? ''}, ${p.id}, version ${p.version}`,
    title, author: p.company?.name || 'PointZero', fonts,
  })
}
