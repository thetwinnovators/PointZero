// daemon/src/pointzero/report/charts.ts
//
// The client report's visuals (report redesign, user 2026-12-07). Each one is
// drawn from the project's records only, as flat inline SVG: no script, no
// external file, the same bytes every time. Each figure carries a takeaway
// sentence, a caption that says where the numbers came from, and the data as
// a table, so a reader who cannot see the chart loses nothing. With fewer
// than three points a chart says less than a sentence would, so it becomes one.
//
// Colour is never the only signal: every mark also has a label, a shape or a
// position that says the same thing.

import { esc } from './sprintPdf.js'
import { BRAND, INK, BORDER_LIGHT, WASH } from './brand.js'
import {
  briefFacts, briefLabel, confidence, confidenceN, RISK_N, headline, planRows, type Finding, type FactState,
} from './clientStory.js'

type Rec = Record<string, any>
const rec = (v: unknown): Rec => (v && typeof v === 'object' && !Array.isArray(v) ? v as Rec : {})
const arr = (v: unknown): Rec[] => (Array.isArray(v) ? v.map(rec) : [])
const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '')
const isPending = (e: Rec): boolean => e['review'] === 'pending'

const MUTED = '#5C6670'   // secondary ink on white, 6.0:1
const PALE = '#B9DCDE'    // a light teal for "likely"
const FONT = `font-family="Hanken Grotesk, sans-serif"`

export type Figure = {
  id: string
  title: string
  takeaway: string
  caption: string
  svg: string
  table: { head: string[]; rows: string[][] }
  points: number
}

const clip = (s: string, n: number): string => (s.length <= n ? s : `${s.slice(0, n - 1).trimEnd()}…`)
const t = (x: number, y: number, s: string, o: { size?: number; anchor?: string; fill?: string; weight?: number } = {}): string =>
  `<text x="${x}" y="${y}" ${FONT} font-size="${o.size ?? 11}" fill="${o.fill ?? INK}"${o.anchor ? ` text-anchor="${o.anchor}"` : ''}${o.weight ? ` font-weight="${o.weight}"` : ''}>${esc(s)}</text>`
const svg = (w: number, h: number, body: string, label: string): string =>
  `<svg viewBox="0 0 ${w} ${h}" width="100%" role="img" aria-label="${esc(label)}" xmlns="http://www.w3.org/2000/svg">${body}</svg>`

// ── 1. Where the brief's facts came from (icon array) ───────────────────────

const FACT: Record<FactState, { label: string; fill: string; stroke: string }> = {
  'known-client': { label: 'From the client', fill: BRAND, stroke: BRAND },
  'known-public': { label: 'From a public source', fill: PALE, stroke: BRAND },
  assumed: { label: 'Assumed', fill: '#fff', stroke: MUTED },
  unknown: { label: 'Not known', fill: '#fff', stroke: BORDER_LIGHT },
  unavailable: { label: "Can't find out", fill: BORDER_LIGHT, stroke: MUTED },
}

export function briefChart(item: Rec): Figure {
  const facts = briefFacts(item)
  // Can't find out gets a row only when a fact is marked so (user, 2026-12-08).
  const order: FactState[] = ['known-client', 'known-public', 'assumed', 'unknown', ...(facts.some((f) => f.state === 'unavailable') ? ['unavailable' as const] : [])]
  const rows = order.map((s) => ({ s, list: facts.filter((f) => f.state === s) }))
  const W = 640, rowH = 30
  const body = rows.map((r, i) => {
    const y = 10 + i * rowH
    const boxes = r.list.map((_, k) => `<rect x="${190 + k * 22}" y="${y}" width="16" height="16" fill="${FACT[r.s].fill}" stroke="${FACT[r.s].stroke}" stroke-width="1.5"/>`).join('')
    const dash = r.s === 'unknown' ? r.list.map((_, k) => `<line x1="${190 + k * 22}" y1="${y + 16}" x2="${206 + k * 22}" y2="${y}" stroke="${MUTED}" stroke-width="1"/>`).join('') : ''
    return t(0, y + 13, FACT[r.s].label) + boxes + dash + t(190 + Math.max(r.list.length, 0) * 22 + 6, y + 13, String(r.list.length), { weight: 600 })
  }).join('')
  const client = rows[0]!.list.length + rows[1]!.list.length
  return {
    id: 'brief', title: 'Where the brief comes from', points: facts.length,
    takeaway: `${client} of ${facts.length} brief facts come from the client or a public source; ${rows[2]!.list.length} ${rows[2]!.list.length === 1 ? 'is' : 'are'} assumed and ${rows[3]!.list.length} not known${rows[4] ? `; nobody can find out ${rows[4].list.length}` : ''}.`,
    caption: 'One square per fact in the client brief, by the basis you gave it in Frame.',
    svg: svg(W, rows.length * rowH + 8, body, 'Brief facts by where they came from'),
    table: { head: ['Fact', 'Basis'], rows: facts.map((f) => [briefLabel(f.key), FACT[f.state].label]) },
  }
}

// ── 2. Hypotheses by type and status (matrix) ───────────────────────────────

const TYPES: Array<[string, string]> = [['business', 'Business'], ['operations', 'Operations'], ['stakeholder', 'Stakeholder'], ['user', 'User'], ['ux', 'UI/UX'], ['market', 'Market']]
const STATUSES: Array<[string, string]> = [['assumed', 'Hypothesis'], ['client-reported', 'Client-reported'], ['sourced', 'Sourced'], ['validated', 'Validated'], ['invalidated', 'Invalidated']]

export function matrixChart(item: Rec): Figure {
  const hyps = arr(item['hypotheses']).filter((h) => !isPending(h))
  const typeOf = (h: Rec): string => (TYPES.some(([k]) => k === h['type']) ? str(h['type']) : 'business')
  const statusOf = (h: Rec): string => (STATUSES.some(([k]) => k === h['status']) ? str(h['status']) : 'assumed')
  const n = (ty: string, st: string): number => hyps.filter((h) => typeOf(h) === ty && statusOf(h) === st).length
  const max = Math.max(1, ...TYPES.flatMap(([ty]) => STATUSES.map(([st]) => n(ty, st))))
  const X0 = 120, CW = 100, RH = 30, Y0 = 26
  let body = STATUSES.map(([, l], j) => t(X0 + j * CW + CW / 2, 14, l, { anchor: 'middle', size: 10, fill: MUTED })).join('')
  body += TYPES.map(([ty, l], i) => {
    const y = Y0 + i * RH
    return `<line x1="0" y1="${y + RH}" x2="${X0 + STATUSES.length * CW}" y2="${y + RH}" stroke="${BORDER_LIGHT}"/>` + t(0, y + 19, l)
      + STATUSES.map(([st], j) => {
        const v = n(ty, st)
        if (!v) return t(X0 + j * CW + CW / 2, y + 19, '–', { anchor: 'middle', fill: BORDER_LIGHT })
        const s = 8 + 14 * (v / max)
        const cx = X0 + j * CW + CW / 2 - 12
        return `<rect x="${cx - s / 2}" y="${y + 15 - s / 2}" width="${s}" height="${s}" fill="${st === 'validated' ? BRAND : st === 'invalidated' ? INK : PALE}"/>` + t(cx + 16, y + 19, String(v), { weight: 600 })
      }).join('')
  }).join('')
  const cells = TYPES.flatMap(([ty, tl]) => STATUSES.map(([st, sl]) => ({ tl, sl, v: n(ty, st) }))).filter((c) => c.v).sort((a, b) => b.v - a.v)
  const top = cells[0]
  const empty = TYPES.filter(([ty]) => !hyps.some((h) => typeOf(h) === ty)).map(([, l]) => l)
  return {
    id: 'matrix', title: 'What the hypotheses cover', points: hyps.length,
    takeaway: top ? `The largest group is ${top.tl} hypotheses that are ${top.sl === 'Hypothesis' ? 'still assumptions' : top.sl.toLowerCase()} (${top.v} of ${hyps.length}).${empty.length ? ` Nothing yet on ${empty.join(', ')}.` : ''}` : 'No accepted hypotheses yet.',
    caption: 'Accepted hypotheses counted by type and status. Drafts waiting in Review are left out.',
    svg: svg(X0 + STATUSES.length * CW, Y0 + TYPES.length * RH + 4, body, 'Hypotheses by type and status'),
    table: { head: ['Type', ...STATUSES.map(([, l]) => l)], rows: TYPES.map(([ty, l]) => [l, ...STATUSES.map(([st]) => String(n(ty, st)))]) },
  }
}

// ── 3. Risk × confidence (what to check first) ──────────────────────────────

export function riskChart(item: Rec, fs: Finding[]): Figure {
  const hyps = arr(item['hypotheses']).filter((h) => !isPending(h) && str(h['statement']))
  const num = new Map(fs.map((f) => [f.id, f.n]))
  const W = 560, H = 300, L = 110, T = 16, PW = 420, PH = 216
  const ROWS: Array<[string, string]> = [['high', 'High risk'], ['medium', 'Medium risk'], ['low', 'Low risk'], ['', 'Risk not set']]
  const COLS = ['Unverified', 'Likely', 'Verified']
  const cellW = PW / 3, cellH = PH / 4
  let body = `<rect x="${L}" y="${T}" width="${cellW}" height="${cellH}" fill="${WASH}"/>` + t(L + 6, T + 14, 'Check first', { size: 10, fill: BRAND, weight: 600 })
  body += ROWS.map(([, l], i) => t(L - 8, T + i * cellH + cellH / 2 + 4, l, { anchor: 'end', size: 10, fill: MUTED })
    + `<line x1="${L}" y1="${T + (i + 1) * cellH}" x2="${L + PW}" y2="${T + (i + 1) * cellH}" stroke="${BORDER_LIGHT}"/>`).join('')
  body += COLS.map((c, j) => t(L + j * cellW + cellW / 2, T + PH + 16, c, { anchor: 'middle', size: 10, fill: MUTED })
    + `<line x1="${L + j * cellW}" y1="${T}" x2="${L + j * cellW}" y2="${T + PH}" stroke="${BORDER_LIGHT}"/>`).join('')
  body += t(L + PW / 2, H - 6, 'How sure we are →', { anchor: 'middle', size: 10, fill: MUTED })
  const slots = new Map<string, number>()
  const plotted = hyps.filter((h) => confidence(h) !== 'Ruled out')
  body += plotted.map((h) => {
    const row = Math.max(0, ROWS.findIndex(([k]) => k === (RISK_N[str(h['risk'])] ? str(h['risk']) : '')))
    const col = confidenceN(h) - 1
    const k = `${row}:${col}`
    const s = slots.get(k) ?? 0
    slots.set(k, s + 1)
    const cx = L + col * cellW + 16 + (s % 6) * 22, cy = T + row * cellH + 18 + Math.floor(s / 6) * 22
    const n = num.get(str(h['id']))
    return n
      ? `<circle cx="${cx}" cy="${cy}" r="9" fill="${INK}"/>` + t(cx, cy + 4, String(n), { size: 10, anchor: 'middle', fill: '#fff', weight: 600 })
      : `<circle cx="${cx}" cy="${cy}" r="5" fill="#fff" stroke="${MUTED}" stroke-width="1.5"/>`
  }).join('')
  const first = plotted.filter((h) => str(h['risk']) === 'high' && confidence(h) === 'Unverified')
  const unset = plotted.filter((h) => !RISK_N[str(h['risk'])]).length
  return {
    id: 'risk', title: 'What to check first', points: plotted.length,
    takeaway: `${first.length ? `${first.length} high-risk ${first.length === 1 ? 'hypothesis is' : 'hypotheses are'} still unverified: check ${first.length === 1 ? 'it' : 'them'} first.` : 'No high-risk hypothesis is left unverified.'}${unset ? ` ${unset} ${unset === 1 ? 'has' : 'have'} no risk set yet.` : ''}`,
    caption: 'Each dot is an accepted hypothesis; numbered dots are the findings in this report. Ruled-out hypotheses are left off.',
    svg: svg(W, H, body, 'Hypotheses by risk and confidence'),
    table: {
      head: ['Hypothesis', 'Risk', 'Confidence'],
      rows: plotted.map((h) => [`${num.has(str(h['id'])) ? `${num.get(str(h['id']))}. ` : ''}${clip(headline(str(h['statement'])), 90)}`, str(h['risk']) || 'Not set', confidence(h)]),
    },
  }
}

// ── 4. How each journey feels (friction curves) ─────────────────────────────

export function journeyCharts(item: Rec): Figure[] {
  const all = arr(item['journeys'])
  const personas = arr(item['personas'])
  const out: Figure[] = []
  for (const p of personas) {
    const stages = all.filter((e) => e['kind'] === 'stage' && e['personaId'] === p['id'])
    const pts = stages.map((s) => {
      const c = all.find((e) => e['kind'] !== 'stage' && e['stageId'] === s['id'] && e['lane'] === 'emotions' && /^[1-5]$/.test(str(e['emotion'])))
      return c ? { stage: str(s['text']), v: Number(c['emotion']), note: str(c['text']) } : null
    }).filter(Boolean) as Array<{ stage: string; v: number; note: string }>
    if (!stages.length) continue
    const W = 600, H = 190, L = 34, T = 14, PW = 540, PH = 120
    const step = pts.length > 1 ? PW / (pts.length - 1) : 0
    const y = (v: number): number => T + PH - ((v - 1) / 4) * PH
    let body = [1, 3, 5].map((v) => `<line x1="${L}" y1="${y(v)}" x2="${L + PW}" y2="${y(v)}" stroke="${BORDER_LIGHT}"/>` + t(L - 6, y(v) + 4, String(v), { anchor: 'end', size: 10, fill: MUTED })).join('')
    body += `<polyline points="${pts.map((q, i) => `${L + i * step},${y(q.v)}`).join(' ')}" fill="none" stroke="${BRAND}" stroke-width="2"/>`
    const low = Math.min(...pts.map((q) => q.v))
    body += pts.map((q, i) => `<circle cx="${L + i * step}" cy="${y(q.v)}" r="${q.v === low ? 5 : 3.5}" fill="${q.v === low ? INK : BRAND}"/>`
      + t(L + i * step, T + PH + 18 + (i % 2) * 13, clip(q.stage, 18), { anchor: i === 0 ? 'start' : i === pts.length - 1 ? 'end' : 'middle', size: 9.5, fill: MUTED })).join('')
    const lows = pts.filter((q) => q.v === low).map((q) => q.stage)
    const name = str(p['text']).split(/[:(]/)[0]!.trim()
    out.push({
      id: `journey-${str(p['id'])}`, title: `How the journey feels: ${name}`, points: pts.length,
      takeaway: pts.length ? `The low point for ${name} is ${lows.join(' and ')} (${low} of 5).` : `No emotion scores are recorded for ${name}'s journey yet.`,
      caption: 'Emotion per stage on a 1 (very negative) to 5 (very positive) scale, from the journey map. These are drafted hypotheses, not measurements.',
      svg: pts.length >= 3 ? svg(W, H, body, `Emotion across ${name}'s journey`) : '',
      table: { head: ['Stage', 'Emotion (1–5)', 'Note'], rows: pts.map((q) => [q.stage, String(q.v), q.note]) },
    })
  }
  return out
}

// ── 5. Stakeholders: influence × heard from ─────────────────────────────────

export function stakeholderChart(item: Rec): Figure {
  const people = arr(item['stakeholders']).filter((e) => !isPending(e) && str(e['text']))
  const INF: Array<[string, string]> = [['high', 'High influence'], ['medium', 'Medium influence'], ['low', 'Low influence']]
  const HEARD: Array<[string, string]> = [['no', 'Not heard from yet'], ['yes', 'Heard from']]
  // One name per line, so names are never cut; a row grows with its fullest cell (up to 6, then "and N more").
  const W = 600, L = 130, CW = 235, T = 20
  const cellOf = (k: string, h: string): Rec[] => people.filter((p) => (str(p['influence']) || 'medium') === k && (str(p['heard']) === 'yes' ? 'yes' : 'no') === h)
  const RH = 28 + 16 * Math.min(6, Math.max(1, ...INF.flatMap(([k]) => HEARD.map(([h]) => cellOf(k, h).length))))
  let body = HEARD.map(([, l], j) => t(L + j * CW + 8, 12, l, { size: 10, fill: MUTED, weight: 600 })).join('')
  body += INF.map(([k, l], i) => {
    const y = T + i * RH
    const cell = (h: string): Rec[] => people.filter((p) => (str(p['influence']) || 'medium') === k && (str(p['heard']) === 'yes' ? 'yes' : 'no') === h)
    return `<line x1="0" y1="${y + RH}" x2="${L + 2 * CW}" y2="${y + RH}" stroke="${BORDER_LIGHT}"/>` + t(0, y + 20, l, { size: 10.5 })
      + (k === 'high' ? `<rect x="${L}" y="${y + 2}" width="${CW - 6}" height="${RH - 6}" fill="${WASH}"/>` : '')
      + HEARD.map(([h], j) => cell(h).slice(0, 6).map((p, n) => t(L + j * CW + 8, y + 20 + n * 16, clip(str(p['text']).split(/[:(]/)[0]!.trim(), 38), { size: 10 })).join('')
        + (cell(h).length > 6 ? t(L + j * CW + 8, y + RH - 6, `and ${cell(h).length - 6} more`, { size: 9.5, fill: MUTED }) : '')).join('')
  }).join('')
  const gap = people.filter((p) => str(p['influence']) === 'high' && str(p['heard']) !== 'yes')
  return {
    id: 'stakeholders', title: 'Who has a say, and who we have heard from', points: people.length,
    takeaway: gap.length ? `${gap.length} high-influence ${gap.length === 1 ? 'stakeholder has' : 'stakeholders have'} not been heard from yet: ${gap.slice(0, 4).map((p) => str(p['text'])).join(', ')}.` : 'Every high-influence stakeholder has been heard from.',
    caption: 'Accepted stakeholders by the influence and "heard from" you recorded. The shaded cell is where to start.',
    svg: svg(W, T + INF.length * RH + 4, body, 'Stakeholders by influence and whether heard from'),
    table: { head: ['Stakeholder', 'Influence', 'Heard from'], rows: people.map((p) => [str(p['text']), str(p['influence']) || 'medium', str(p['heard']) === 'yes' ? 'Yes' : 'Not yet']) },
  }
}

// ── 6. The research plan over time ──────────────────────────────────────────

export function planChart(item: Rec): Figure {
  const rows = planRows(item)
  const weeks = rows.length ? Math.max(...rows.map((r) => r.endWeek)) : 0
  const W = 640, L = 220, PW = 400, RH = 28, T = 20
  const wk = weeks ? PW / weeks : 0
  let body = Array.from({ length: weeks }, (_, i) => t(L + i * wk + wk / 2, 12, `W${i + 1}`, { anchor: 'middle', size: 9.5, fill: MUTED })
    + `<line x1="${L + i * wk}" y1="${T - 2}" x2="${L + i * wk}" y2="${T + rows.length * RH}" stroke="${BORDER_LIGHT}"/>`).join('')
  body += rows.map((r, i) => {
    const y = T + i * RH
    return t(0, y + 17, clip(r.label, 34), { size: 10.5 })
      + `<rect x="${L + (r.startWeek - 1) * wk + 1}" y="${y + 6}" width="${r.weeks * wk - 2}" height="14" fill="${BRAND}"/>`
      + t(L + (r.startWeek - 1) * wk + 6, y + 17, `${r.questions.length} q · ${r.effortDays} d`, { size: 9, fill: '#fff' })
  }).join('')
  const effort = rows.reduce((n, r) => n + r.effortDays, 0)
  return {
    id: 'plan', title: 'The research plan', points: rows.length,
    takeaway: rows.length ? `${rows.length} ${rows.length === 1 ? 'method runs' : 'methods run'} over about ${weeks} weeks and ${effort} days of effort, starting with ${rows[0]!.label.toLowerCase()}.` : 'No research questions are accepted yet.',
    caption: 'Methods in the order research runs, each starting when the one before is half done. Weeks and days are guidance, not measurements.',
    svg: svg(W, T + rows.length * RH + 4, body, 'Research plan timeline'),
    table: { head: ['Method', 'Weeks', 'Questions', 'Effort (days)'], rows: rows.map((r) => [r.label, `${r.startWeek}–${r.endWeek}`, String(r.questions.length), String(r.effortDays)]) },
  }
}

// ── 7. Intents that pull against each other ─────────────────────────────────

export function conflictChart(item: Rec): Figure {
  const all = arr(item['intents'])
  const byId = new Map(all.map((e) => [str(e['id']), e]))
  const cs = all.filter((e) => e['kind'] === 'conflict' && !isPending(e) && byId.has(str(e['a'])) && byId.has(str(e['b'])))
  const W = 640, RH = 46
  const body = cs.map((c, i) => {
    const y = 8 + i * RH
    const a = str(byId.get(str(c['a']))?.['text']), b = str(byId.get(str(c['b']))?.['text'])
    return `<rect x="0" y="${y}" width="270" height="34" fill="#fff" stroke="${BRAND}"/>` + t(8, y + 21, clip(a, 44), { size: 10 })
      + `<line x1="270" y1="${y + 17}" x2="370" y2="${y + 17}" stroke="${INK}" stroke-dasharray="4 3"/>` + t(320, y + 12, 'pulls against', { anchor: 'middle', size: 9, fill: MUTED })
      + `<rect x="370" y="${y}" width="270" height="34" fill="#fff" stroke="${BRAND}"/>` + t(378, y + 21, clip(b, 44), { size: 10 })
  }).join('')
  return {
    id: 'conflicts', title: 'Where intents pull against each other', points: cs.length,
    takeaway: cs.length ? `${cs.length} ${cs.length === 1 ? 'conflict' : 'conflicts'} between intents to settle with the client.` : 'No conflicts between intents are recorded.',
    caption: 'Conflicts you recorded between business, user and UI intents.',
    svg: svg(W, 8 + cs.length * RH, body, 'Conflicting intents'),
    table: { head: ['Intent', 'Pulls against', 'Note'], rows: cs.map((c) => [str(byId.get(str(c['a']))?.['text']), str(byId.get(str(c['b']))?.['text']), str(c['note'])]) },
  }
}

// ── Rendering ───────────────────────────────────────────────────────────────

/** A figure with its takeaway, chart, caption and data table; under three points, the takeaway and the data as text. */
export function renderFigure(f: Figure): string {
  const table = f.table.rows.length
    ? `<table class="grid compact data"><thead><tr>${f.table.head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${f.table.rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`
    : ''
  if (f.points < 3 || !f.svg) {
    return `<div class="fig fig-text" id="fig-${esc(f.id)}"><h3>${esc(f.title)}</h3><p class="takeaway">${esc(f.takeaway)}</p>${table}</div>`
  }
  return `<figure class="fig" id="fig-${esc(f.id)}"><h3>${esc(f.title)}</h3><p class="takeaway">${esc(f.takeaway)}</p>
    <div class="fig-svg">${f.svg}</div><figcaption>${esc(f.caption)}</figcaption>
    <div class="fig-data"><div class="fig-k">The data</div>${table}</div></figure>`
}
