// src/pointzero/core/intentDiscoveryExport.js
//
// Standalone HTML export of the Intent-Driven Discovery tab.
//
// It reuses the SAME parsers the on-screen cards use, so the exported document
// cannot drift from what the page shows: same sections, same card geometry,
// same two-column pairings, same branch trees. Only the palette changes —
// PointZero brand: white page, #231F20 text, teal accents.

import {
  discoveryPreamble, discoverySections,
  parseLadder, parseAntiGoalExercise, parseAntiGoalCards,
  parseFuturesExercise, parseVerdict,
  ladderIssues, descentIssues, breachedAntiGoals,
} from './intentDiscovery.js'

// ── Light palette, mirroring the dark card system one-for-one ───────────────
const C = {
  ladder:    '#006E74',
  antigoals: '#F92C1F',
  futures:   '#005974',
  verdict:   '#01B27C',
}
const TINT = {
  ladder:    '#E8F6F7',
  antigoals: '#FFF2F0',
  futures:   '#E8F6F7',
  verdict:   '#E8F8F3',
}

const esc = (s) => String(s ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')

/** Strip emphasis for fields rendered into styled elements. */
const plain = (s) => String(s ?? '')
  .replace(/\*\*(.+?)\*\*/g, '$1')
  .replace(/(^|\s)\*(\S[^*]*?)\*(?=\s|$)/g, '$1$2')
  .replace(/`(.+?)`/g, '$1')
  .trim()

/** Minimal markdown → HTML for prose blocks: paragraphs, bullets, numbered
 *  lists, blockquotes, bold/italic/code. Enough for what the model emits. */
function md(src) {
  const lines = String(src ?? '').split(/\r?\n/)
  const inline = (s) => esc(s)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[\s(])\*(\S[^*]*?)\*(?=[\s).,;:]|$)/g, '$1<em>$2</em>')
    .replace(/`(.+?)`/g, '<code>$1</code>')

  let out = '', list = null, quote = []
  const closeList = () => { if (list) { out += `</${list}>`; list = null } }
  const closeQuote = () => {
    if (quote.length) { out += `<blockquote>${quote.map(inline).join(' ')}</blockquote>`; quote = [] }
  }

  for (const raw of lines) {
    const l = raw.trim()
    if (/^>/.test(l)) { closeList(); quote.push(l.replace(/^>\s?/, '')); continue }
    closeQuote()
    if (!l) { closeList(); continue }
    const ol = l.match(/^\d+\.\s+(.*)$/)
    const ul = l.match(/^[-*]\s+(.*)$/)
    if (ol) { if (list !== 'ol') { closeList(); out += '<ol>'; list = 'ol' } out += `<li>${inline(ol[1])}</li>`; continue }
    if (ul) { if (list !== 'ul') { closeList(); out += '<ul>'; list = 'ul' } out += `<li>${inline(ul[1])}</li>`; continue }
    closeList()
    out += `<p>${inline(l)}</p>`
  }
  closeList(); closeQuote()
  return out
}

const field = (label, body, tone) =>
  `<div class="field"><div class="flabel"${tone ? ` style="color:${tone}"` : ''}>${esc(label)}</div>${body}</div>`

// ── Exercise renderers (mirror IntentDiscoveryView.jsx) ─────────────────────

function rungsHtml(rungs, direction) {
  if (!rungs.length) return ''
  const top = Math.max(...rungs.map((r) => r.level))
  const bottom = Math.min(...rungs.map((r) => r.level))
  const focus = direction === 'up' ? top : bottom
  return `<div class="rungs">${rungs.map((r) => {
    const lead = r.level === focus
    const indent = (direction === 'up' ? top - r.level : r.level - bottom) * 14
    return `<div class="rung${lead ? ' rung-lead' : ''}" style="margin-left:${indent}px">
      <span class="chip chip-ladder">L${r.level}</span>
      <div>${r.tag ? `<div class="rung-tag">${esc(r.tag)}</div>` : ''}<div class="rung-text">${esc(plain(r.text))}</div></div>
    </div>`
  }).join('')}</div>`
}

function ladderHtml(body) {
  const d = parseLadder(body)
  if (!d) return `<div class="prose">${md(body)}</div>`
  const issues = [...ladderIssues(d), ...descentIssues(d)]
  return [
    d.rungs.length ? field('Climbing up — why does the request matter?', rungsHtml(d.rungs, 'up')) : '',
    d.topRung ? field('Choosing the correct top rung', `<div class="prose">${md(d.topRung)}</div>`) : '',
    d.down.length ? field('Climbing down — how would we know it happened?', rungsHtml(d.down, 'down')) : '',
    d.coreIntent ? `<div class="callout callout-ladder">${field('Core intent — solution-neutral',
      `<p class="lead">${esc(plain(d.coreIntent))}</p>${d.intentRationale ? `<div class="prose small divider">${md(d.intentRationale)}</div>` : ''}`)}</div>` : '',
    issues.length ? `<div class="callout callout-warn">${field('Framework check failed',
      issues.map((i) => `<p class="small">${esc(i.text)}</p>`).join(''))}</div>` : '',
    d.measures.length ? field(`Outcome measures — what success actually looks like (${d.measures.length})`,
      d.measures.map((m, i) => `<article class="card">
        <div class="card-head"><span class="num">${String(i + 1).padStart(2, '0')}</span><h5>${esc(plain(m.title))}</h5></div>
        <div class="split">
          <div class="col col-good"><div class="clabel good">Genuine success</div><ul class="tight">${m.genuine.map((b) => `<li>${esc(plain(b))}</li>`).join('')}</ul></div>
          <div class="col col-warn"><div class="clabel warn">Merely shipping</div><ul class="tight">${m.merely.map((b) => `<li>${esc(plain(b))}</li>`).join('')}</ul></div>
        </div></article>`).join('')) : '',
    !d.measures.length && d.outcomeMeasures.length ? field('Outcome measures',
      `<ul>${d.outcomeMeasures.map((m) => `<li>${esc(plain(m))}</li>`).join('')}</ul>`) : '',
    d.fit ? field('Intent fit assessment', `<div class="prose">${md(d.fit)}</div>`) : '',
    d.summary ? `<div class="callout callout-ladder">${field('In one line', `<div class="prose">${md(d.summary)}</div>`)}</div>` : '',
  ].filter(Boolean).join('')
}

function antiGoalsHtml(body) {
  const ex = parseAntiGoalExercise(body)
  if (!ex) {
    const rows = parseAntiGoalCards(body)
    if (!rows) return `<div class="prose">${md(body)}</div>`
    return rows.map((r, i) => `<article class="card">
      <div class="split">
        <div class="col col-anti"><div class="clabel anti">AG-${r.n || i + 1} · must not happen</div><p>${esc(plain(r.antiGoal))}</p></div>
        <div class="col"><div class="clabel good">Guardrail</div><p>${esc(plain(r.guardrail))}</p></div>
      </div>
      ${r.note ? `<div class="card-foot small">${esc(plain(r.note))}</div>` : ''}
    </article>`).join('')
  }
  return [
    ex.context ? `<div class="callout">${field('What these defend', `<div class="prose">${md(ex.context)}</div>`)}</div>` : '',
    ex.cards.map((c) => `<article class="card">
      <div class="split">
        <div class="col col-anti">
          <div class="clabel anti"><span class="chip chip-anti">${esc(c.agId)}</span> must not happen</div>
          ${c.antiTitle ? `<h5>${esc(plain(c.antiTitle))}</h5>` : ''}
          <p>${esc(plain(c.antiGoal))}</p>
        </div>
        <div class="col">
          <div class="clabel good"><span class="chip chip-guard">${esc(c.gId)}</span> guardrail</div>
          ${c.guardTitle ? `<h5 class="good-text">${esc(plain(c.guardTitle))}</h5>` : ''}
          <p>${esc(plain(c.guardrail))}</p>
          ${c.spec ? `<dl class="spec">${[
            ['Mechanism', c.spec.mechanism], ['Trigger', c.spec.trigger], ['Verified by', c.spec.verification],
          ].filter(([, v]) => v).map(([k, v]) => `<dt>${k}</dt><dd>${esc(plain(v))}</dd>`).join('')}</dl>` : ''}
        </div>
      </div>
      ${(c.prevents || c.rationale) ? `<div class="card-foot">
        ${c.prevents ? `<p class="small"><strong class="good-text">${esc(c.gId)} prevents</strong> ${esc(plain(c.prevents))}</p>` : ''}
        ${c.rationale ? `<div class="prose small">${md(c.rationale)}</div>` : ''}
      </div>` : ''}
    </article>`).join(''),
  ].filter(Boolean).join('')
}

function futuresHtml(body) {
  const d = parseFuturesExercise(body)
  if (!d) return `<div class="prose">${md(body)}</div>`
  const branch = (s) => {
    const br = breachedAntiGoals(`${s.second} ${s.thirds.join(' ')}`)
    return `<div class="branch${br.length ? ' branch-breach' : ''}">
      <div class="ord"><span class="chip chip-2nd">2nd</span><p>${esc(plain(s.second))}</p></div>
      ${s.thirds.map((t) => `<div class="ord ord-3"><span class="chip chip-3rd">3rd</span><p>${esc(plain(t))}</p></div>`).join('')}
      ${br.length ? `<div class="breach">⚠ Breaches ${esc(br.join(', '))}</div>` : ''}
    </div>`
  }
  return [
    d.central ? `<div class="callout callout-futures">${field('Central change',
      `<p class="lead">${esc(plain(d.central))}</p>${d.centralNote ? `<p class="small muted">${esc(plain(d.centralNote))}</p>` : ''}`)}</div>` : '',
    d.effects.length ? field(d.legacy ? 'Consequence branches' : `First-order effects (${d.effects.length})`,
      d.effects.map((e, i) => `<article class="card">
        ${e.title ? `<div class="card-head card-head-futures"><span class="num">${String(i + 1).padStart(2, '0')}</span><h5>${esc(plain(e.title))}</h5>${e.intro ? `<p class="small muted">${esc(plain(e.intro))}</p>` : ''}</div>` : ''}
        <div class="card-body">${e.branches.map((b) => `<div class="firstorder">
          <div class="ord"><span class="chip chip-1st">1st</span><p>${esc(plain(b.first))}</p></div>
          ${b.seconds.map(branch).join('')}
        </div>`).join('')}</div>
      </article>`).join('')) : '',
    d.blindSpots.length ? field(`Blind spots surfaced (${d.blindSpots.length})`,
      d.blindSpots.map((b) => {
        const br = breachedAntiGoals(b)
        return `<div class="blind">⚠ <div><p>${esc(plain(b))}</p>${br.length ? `<div class="breach">Connects to ${esc(br.join(', '))}</div>` : ''}</div></div>`
      }).join('')) : '',
    d.summary ? `<div class="callout callout-futures">${field('What the change actually is', `<div class="prose">${md(d.summary)}</div>`)}</div>` : '',
  ].filter(Boolean).join('')
}

function verdictHtml(body) {
  const d = parseVerdict(body)
  if (!d) return `<div class="prose">${md(body)}</div>`
  return [
    d.decisionLine ? `<div class="callout callout-decision">${field('Decision',
      `<p class="decision">${esc(plain(d.decisionLine))}</p>${d.decisionNote ? `<p class="small">${esc(plain(d.decisionNote))}</p>` : ''}`)}</div>` : '',
    d.prose ? `<div class="callout">${field('Position', `<div class="prose">${md(d.prose)}</div>`)}</div>` : '',
    d.reframed ? `<div class="callout callout-verdict">${field('Reframed request — what the project scopes',
      `<p class="lead">${esc(plain(d.reframed))}</p>`)}</div>` : '',
    (d.why || d.conditions.length) ? `<div class="callout">${field('Why this is the correct verdict',
      `${d.why ? `<div class="prose">${md(d.why)}</div>` : ''}
       ${d.conditions.length ? `<div class="conds">${d.conditions.map((c) => {
         const m = plain(c).match(/^([^:]{2,40}):\s*(.+)$/)
         return `<div class="cond">${m ? `<div class="clabel good">${esc(m[1].trim())}</div><p>${esc(m[2].trim())}</p>` : `<p>${esc(plain(c))}</p>`}</div>`
       }).join('')}</div>` : ''}`)}</div>` : '',
  ].filter(Boolean).join('')
}

const RENDER = { ladder: ladderHtml, antigoals: antiGoalsHtml, futures: futuresHtml, verdict: verdictHtml }

const PRE_LABEL = {
  request:     'As stated',
  assumptions: 'Inferred, not verified',
  questions:   'Still unknown',
}

/** Full standalone document. `md` is the discovery markdown. */
export function buildDiscoveryHtml(item, markdown, generatedAt = new Date()) {
  const title    = item?.conceptTitle || item?.title || 'Untitled idea'
  const sections = discoverySections(markdown)
  const preamble = discoveryPreamble(markdown)
  const stamp    = generatedAt.toLocaleString('en-GB', { dateStyle: 'long', timeStyle: 'short' })

  const body = `
<header class="doc-head">
  <div class="eyebrow">Intent-Driven Discovery</div>
  <h1>${esc(title)}</h1>
  <p class="sub">The request pressure-tested before scoping: the intent beneath it, the boundaries that must hold,
     what it sets in motion, and the position that follows. Where this conflicts with the original problem
     statement, this supersedes it.</p>
  <p class="stamp">Generated ${esc(stamp)}</p>
</header>

${preamble.length ? `<div class="framing">${preamble.map((s) => `
  <div class="fcard fcard-${s.id}">
    <div class="fhead"><h4>${esc(s.title)}</h4><span class="ftag">${esc(PRE_LABEL[s.id] ?? '')}</span></div>
    <div class="prose small">${md(s.body)}</div>
  </div>`).join('')}</div>` : ''}

${sections.map((s) => `
<section class="exercise" style="border-left-color:${C[s.id] ?? C.ladder}">
  <div class="ex-head">
    <span class="ex-num" style="background:${TINT[s.id] ?? TINT.ladder};border-color:${C[s.id] ?? C.ladder}">${s.n}</span>
    <h2>${esc(s.title)}</h2>
  </div>
  <p class="ex-caption">${esc(s.caption)}</p>
  <div class="ex-body">${(RENDER[s.id] ?? ((b) => `<div class="prose">${md(b)}</div>`))(s.body)}</div>
</section>`).join('')}

<footer class="doc-foot">
  <span>PointZero · Intent-driven discovery</span>
  <span>${esc(title)}</span>
</footer>`

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Intent-Driven Discovery — ${esc(title)}</title>
<style>
:root{--ink:#231F20;--line:#EBEBEB;--bg:#FFFFFF;--card:#FFFFFF;--panel:#F3F2F4;--brand:#006E74;
      --ladder:${C.ladder};--anti:${C.antigoals};--fut:${C.futures};--verd:${C.verdict}}
*{box-sizing:border-box;margin:0;padding:0}
body{font:15px/1.65 "Hanken Grotesk Variable","Hanken Grotesk",sans-serif;
     color:var(--ink);background:var(--bg);padding:40px 20px}
.doc-head,.framing,.exercise,.doc-foot{max-width:960px;margin:0 auto}
.doc-head{margin-bottom:28px}
.eyebrow{font-size:11px;font-weight:600;letter-spacing:.12em;text-transform:uppercase;color:var(--brand)}
h1,h2,h3,h4,h5{font-family:"Public Sans Variable","Public Sans",sans-serif}
h1{font-size:27px;font-weight:600;color:var(--ink);margin:6px 0 10px;letter-spacing:-.01em}
.sub{font-size:14px;color:var(--ink);max-width:70ch}
.stamp{font-size:12px;color:var(--ink);margin-top:10px}
.framing{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:14px;margin-bottom:22px}
.fcard{background:var(--card);border:1px solid var(--line);border-top:2px solid var(--brand);border-radius:4px;padding:14px}
.fcard-assumptions{border-top-color:#BCAF8C}.fcard-questions{border-top-color:var(--fut)}
.fhead{display:flex;justify-content:space-between;align-items:baseline;gap:8px;margin-bottom:6px}
.fhead h4{font-size:13px;font-weight:600;color:var(--ink)}
.ftag{font-size:10px;text-transform:uppercase;letter-spacing:.08em;color:var(--ink)}
.exercise{background:var(--card);border:1px solid var(--line);border-left:3px solid;border-radius:4px;
          padding:18px 20px 20px;margin-bottom:18px}
.ex-head{display:flex;align-items:baseline;gap:9px}
.ex-num{font:600 12px/1 "Hanken Grotesk Variable","Hanken Grotesk",sans-serif;color:var(--ink);padding:4px 7px;border:1px solid;border-radius:3px}
.ex-head h2{font-size:17px;font-weight:600;color:var(--ink)}
.ex-caption{font-size:12px;font-style:italic;color:var(--ink);margin:4px 0 16px}
.field{margin-bottom:16px}.field:last-child{margin-bottom:0}
.flabel{font-size:10px;font-weight:600;letter-spacing:.09em;text-transform:uppercase;color:var(--ink);margin-bottom:7px}
.callout{background:var(--panel);border:1px solid var(--line);border-radius:4px;padding:13px 15px;margin-bottom:14px}
.callout-ladder{background:#E8F6F7;border-color:#BFDBDC}
.callout-futures{background:#E8F6F7;border-color:#82CCD6}
.callout-verdict{background:#E8F8F3;border-color:#82D9BF}
.callout-decision{background:#E8F8F3;border-color:#01B27C}
.callout-warn{background:#EDE9DF;border-color:#BCAF8C}
.lead{font-size:15px;color:var(--ink);line-height:1.6}
.decision{font-size:17px;font-weight:600;color:var(--ink);line-height:1.45}
.small{font-size:12.5px}.muted{color:var(--ink)}
.divider{border-top:1px solid var(--line);margin-top:8px;padding-top:8px}
.rungs{display:flex;flex-direction:column;gap:6px}
.rung{display:flex;gap:11px;align-items:flex-start;background:var(--panel);border:1px solid var(--line);border-radius:4px;padding:9px 11px}
.rung-lead{background:#E8F6F7;border-color:#BFDBDC}
.rung-tag{font-size:9.5px;text-transform:uppercase;letter-spacing:.07em;color:var(--ink);margin-bottom:2px}
.rung-text{font-size:13.5px;color:var(--ink)}.rung-lead .rung-text{font-weight:500}
.chip{font:600 10px/1 "Hanken Grotesk Variable","Hanken Grotesk",sans-serif;color:var(--ink);padding:4px 6px;border-radius:3px;flex-shrink:0;white-space:nowrap}
.chip-ladder{background:#E8F6F7;border:1px solid #006E74}
.chip-anti{background:#FFF2F0;border:1px solid #F92C1F}
.chip-guard{background:#E8F8F3;border:1px solid #01B27C}
.chip-1st{background:#E8F6F7;border:1px solid #0097AC}
.chip-2nd{background:#F3F2F4;border:1px solid #7A7480}
.chip-3rd{background:#F3F2F4;border:1px solid #BEBBC1}
.card{background:var(--card);border:1px solid var(--line);border-radius:4px;overflow:hidden;margin-bottom:11px}
.card-head{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap;padding:10px 14px;border-bottom:1px solid var(--line);background:var(--panel)}
.card-head-futures{background:#E8F6F7}
.card-head h5{font-size:13.5px;font-weight:600;color:var(--ink)}
.card-head .small{flex-basis:100%}
.num{font:600 11px/1 "Hanken Grotesk Variable","Hanken Grotesk",sans-serif;color:var(--ink)}
.card-body{padding:13px 15px}
.card-foot{padding:11px 15px;border-top:1px solid var(--line);background:var(--panel)}
.split{display:grid;grid-template-columns:1fr 1fr}
@media(max-width:720px){.split{grid-template-columns:1fr}}
.col{padding:13px 15px}
.col+.col{border-left:1px solid var(--line)}
@media(max-width:720px){.col+.col{border-left:0;border-top:1px solid var(--line)}}
.col-anti{background:#FFF2F0}.col-good{background:#E8F8F3}.col-warn{background:#EDE9DF}
.col h5{font-size:13px;font-weight:600;color:var(--ink);margin-bottom:4px}
.good-text{color:#007C3C}
.col p{font-size:12.5px}
.clabel{font-size:10px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:var(--ink);margin-bottom:5px;display:flex;align-items:center;gap:6px}
.clabel.anti{color:var(--ink)}.clabel.good{color:#007C3C}.clabel.warn{color:var(--ink)}
.tight{margin:0;padding-left:16px}.tight li{font-size:12px;margin:2px 0}
.spec{margin-top:9px;padding-top:9px;border-top:1px solid var(--line)}
.spec dt{font-size:9.5px;font-weight:600;text-transform:uppercase;letter-spacing:.07em;color:var(--ink);margin-top:6px}
.spec dd{font-size:12px;color:var(--ink)}
.firstorder+.firstorder{margin-top:12px;padding-top:12px;border-top:1px solid var(--line)}
.ord{display:flex;gap:8px;align-items:flex-start}
.ord p{font-size:12.5px}
.branch{margin-top:8px;padding-left:12px;border-left:2px solid #82CCD6}
.branch-breach{border-left-color:#BCAF8C}
.ord-3{margin-top:6px;margin-left:14px;padding-left:12px;border-left:1px solid var(--line)}
.ord-3 p{font-size:12px;color:var(--ink)}
.breach{font-size:11px;font-weight:600;color:var(--ink);margin-top:5px}
.blind{display:flex;gap:9px;background:#EDE9DF;border:1px solid #BCAF8C;border-radius:4px;padding:10px 12px;margin-bottom:8px}
.blind p{font-size:12.5px}
.conds{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:9px;margin-top:10px}
.cond{background:var(--panel);border:1px solid var(--line);border-radius:4px;padding:9px 11px}
.cond p{font-size:12px}
.prose p{margin:0 0 8px}.prose p:last-child{margin-bottom:0}
.prose ul,.prose ol{margin:0 0 8px 18px}.prose li{margin:3px 0}
.prose blockquote{border-left:3px solid var(--brand);padding-left:12px;color:var(--ink);font-size:14px;margin:0 0 8px}
.prose code{font:12px "Hanken Grotesk Variable","Hanken Grotesk",sans-serif;background:#F3F2F4;padding:1px 5px;border-radius:3px;overflow-wrap:anywhere}
.prose strong{color:var(--ink);font-weight:600}
.doc-foot{display:flex;justify-content:space-between;font-size:11px;color:var(--ink);
          border-top:1px solid var(--line);padding-top:14px;margin-top:26px}
@media print{body{background:#FFFFFF;padding:0}.exercise,.card,.fcard{break-inside:avoid}}
</style></head>
<body>${body}</body></html>`
}

/** Trigger a browser download of the standalone document. */
export function downloadDiscoveryHtml(item, markdown) {
  const html = buildDiscoveryHtml(item, markdown)
  const slug = String(item?.conceptTitle || item?.title || 'discovery')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'discovery'
  const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `intent-driven-discovery-${slug}.html`
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}
