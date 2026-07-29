// src/venture-flow/buildKit.js
// Build Kit — turns a BUILD/VALIDATE verdict into a concrete launch kit:
//   1. Landing page   (LLM against a strict skeleton, post-processed here)
//   2. Launch checklist → FlowTask tasks   (deterministic, no LLM)
//   3. Experiment plan (LLM from assumptions + scoreAudit.mostUncertain)
//   4. One-pager      (deterministic markdown assembly)
//
// Persistence notes:
// - Generated documents go through addDocumentDirect (same path as
//   workflowArtifacts.js) → flowagent.v1 localStorage + synthetic storage
//   event; useStore's external-write differ pushes them to the daemon
//   knowledge store when it's online. We never import useStore here.
// - Kit state lives in localStorage (fm_vf_build_kits keyed by item id), NOT
//   on the venture item: the daemon PUT route only persists KNOWN_FIELDS
//   (daemon/src/venture-flow/routes.ts) and `buildKit` isn't allowlisted —
//   a round-trip through the daemon would silently drop it. Follow-up: add
//   'buildKit' to the daemon allowlist + a column, then migrate this state.

import * as flowtaskApi from '../flowtask/flowtaskApi.js'
import { addDocumentDirect } from '../store/directDocumentStorage.js'
import { computeVerdict, wedgeLabel } from './ventureFlowShared.js'

// ── Small helpers ─────────────────────────────────────────────────────────────

export function ideaName(item) {
  return (item?.conceptTitle || item?.title || 'Untitled idea').trim() || 'Untitled idea'
}

function truncate(s, n) {
  const str = String(s ?? '').trim()
  if (str.length <= n) return str
  return `${str.slice(0, Math.max(0, n - 1)).trimEnd()}…`
}

export function slugify(s) {
  return String(s ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'idea'
}

function conceptPitch(item) {
  return (
    item?.shortSummary
    || item?.stage6?.shortSummary
    || (Array.isArray(item?.stage3) && item.stage3[0]?.pitch)
    || truncate(item?.problemStatement ?? '', 200)
    || ''
  )
}

function resolveVerdict(item, verdictInfo) {
  if (verdictInfo?.verdict) return verdictInfo
  if (item?.verdict) return { verdict: item.verdict, rationale: item.verdictRationale ?? '' }
  return computeVerdict(item)
}

// ── Unlock rule ───────────────────────────────────────────────────────────────

/** The kit unlocks only on a BUILD or VALIDATE verdict. */
export function isBuildKitUnlocked(verdict) {
  return verdict === 'BUILD' || verdict === 'VALIDATE'
}

// ── Kit state persistence (localStorage fallback — see header note) ──────────

export const KIT_STORAGE_KEY = 'fm_vf_build_kits'

function readAllKits(storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem(KIT_STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

/** Kit state for one venture item, or null when none exists yet. */
export function loadKitState(itemId, storage = globalThis.localStorage) {
  if (!itemId) return null
  const kit = readAllKits(storage)[itemId]
  return kit && typeof kit === 'object' ? kit : null
}

/**
 * Merge `patch` into the stored kit for `itemId` and stamp generatedAt.
 * Shape: { generatedAt, documents: [docIds], tasksCreated: n, artifacts: {…} }.
 * `artifacts` entries merge per-key; `documents` is replaced when provided
 * (callers pass the already-deduped list).
 */
export function saveKitState(itemId, patch, storage = globalThis.localStorage) {
  if (!itemId) return null
  const all = readAllKits(storage)
  const prev = all[itemId] && typeof all[itemId] === 'object'
    ? all[itemId]
    : { documents: [], tasksCreated: 0, artifacts: {} }
  const next = {
    ...prev,
    ...patch,
    generatedAt: new Date().toISOString(),
    documents: Array.isArray(patch?.documents) ? patch.documents : (prev.documents ?? []),
    tasksCreated: typeof patch?.tasksCreated === 'number' ? patch.tasksCreated : (prev.tasksCreated ?? 0),
    artifacts: { ...(prev.artifacts ?? {}), ...(patch?.artifacts ?? {}) },
  }
  all[itemId] = next
  try { storage?.setItem(KIT_STORAGE_KEY, JSON.stringify(all)) } catch { /* quota — kit state is best-effort */ }
  return next
}

// ── Knowledge-store document save (mirrors workflowArtifacts pattern) ─────────

const KIT_FOLDER_ID = 'folder_build_kit'
const KIT_FOLDER_NAME = 'Build Kit'
const FLOWAGENT_KEY = 'flowagent.v1'

/**
 * Ensure the "Build Kit" folder exists in the flowagent.v1 store (same
 * mechanics as generatedDocsFolder.js: stable id + synthetic storage event so
 * useStore picks it up in-tab and dual-writes it to the daemon).
 */
export function ensureBuildKitFolder() {
  let state = {}
  try { state = JSON.parse(localStorage.getItem(FLOWAGENT_KEY) ?? '{}') } catch { /* corrupt blob — recreate below */ }
  const folders = state.folders ?? {}
  if (!folders[KIT_FOLDER_ID]) {
    const next = {
      ...state,
      folders: {
        ...folders,
        [KIT_FOLDER_ID]: { id: KIT_FOLDER_ID, name: KIT_FOLDER_NAME, createdAt: new Date().toISOString() },
      },
    }
    try {
      localStorage.setItem(FLOWAGENT_KEY, JSON.stringify(next))
      window.dispatchEvent(new StorageEvent('storage', {
        key: FLOWAGENT_KEY,
        newValue: JSON.stringify(next),
        storageArea: localStorage,
      }))
    } catch { /* quota / synthetic dispatch unsupported — folder appears on next poll */ }
  }
  return KIT_FOLDER_ID
}

/** Save one kit artifact as a knowledge document tagged 'build-kit'. Returns doc meta. */
export function saveKitDocument({ title, content, tags = [], fileName = null }) {
  const folderId = ensureBuildKitFolder()
  return addDocumentDirect({
    title,
    plainText: content,
    normalizedMarkdown: content,
    sourceType: 'workflow',
    tags: ['build-kit', ...tags],
    folderId,
    fileName,
  })
}

// ── 2. Launch checklist (deterministic) ───────────────────────────────────────

/**
 * Derive 8–12 launch steps from the sprint's next30Days plus standard launch
 * steps. Pure — no LLM, no I/O. Each entry: { title, description }.
 */
export function deriveLaunchChecklist(item) {
  const idea = ideaName(item)
  const who = item?.stage1?.who?.primary
  const steps = []

  steps.push({
    title: 'Publish the landing page',
    description: `Download the generated "${idea}" landing page from the Build Kit tab and deploy it to a static host (GitHub Pages, Netlify, or Vercel). Until then the waitlist form only stores signups in the visitor's own browser.`,
  })
  steps.push({
    title: 'Wire the waitlist to a real backend',
    description: 'Replace the localStorage/mailto waitlist capture in the landing page with a real endpoint (Formspree, Buttondown, or your own API) so signups are actually collected.',
  })

  const n30 = Array.isArray(item?.stage6?.next30Days)
    ? item.stage6.next30Days.filter((s) => typeof s === 'string' && s.trim())
    : []
  for (const step of n30.slice(0, 6)) {
    steps.push({
      title: truncate(step, 90),
      description: `${step.trim()} (from the sprint's recommended next 30 days)`,
    })
  }

  steps.push({
    title: 'Run the 3 validation experiments',
    description: 'Execute the Build Kit experiment plan (saved in Knowledge → Build Kit). Record the actual numbers against each success metric — they become scorecard evidence.',
  })
  steps.push({
    title: 'Interview 5 target users',
    description: who
      ? `Target: ${truncate(who, 160)}. Five 20-minute conversations about the problem — not the solution. Log verbatim quotes as evidence.`
      : 'Five 20-minute conversations with people who live this problem — about the problem, not the solution. Log verbatim quotes as evidence.',
  })
  steps.push({
    title: 'Share the pitch in 2 communities',
    description: 'Post the one-pager pitch where target users already gather (forum, Slack/Discord, subreddit). Log reactions and objections as evidence.',
  })
  steps.push({
    title: 'Re-run the scorecard with real evidence',
    description: 'Attach interview/experiment evidence to the sprint and re-run it. A BUILD verdict requires at least 60% of pillars backed by non-LLM evidence.',
  })

  if (steps.length < 8) {
    steps.push({
      title: 'Define the week-1 success metric',
      description: 'Pick one number (signups, replies, completed tests) and a threshold that would justify continuing.',
    })
    steps.push({
      title: 'Set a go/no-go decision date',
      description: 'Put a hard date in the calendar to decide BUILD vs PARK based on the evidence gathered.',
    })
  }

  return steps.slice(0, 12)
}

/**
 * FlowTask payloads for the checklist. Every payload carries
 * scheduleType: 'manual' — the daemon's POST /flowtask/tasks rejects the
 * request with a 400 without it (title + scheduleType are required).
 */
export function checklistTaskPayloads(item, checklist = deriveLaunchChecklist(item)) {
  const prefix = `[${truncate(ideaName(item), 48)}]`
  return checklist.map((s) => ({
    title: truncate(`${prefix} ${s.title}`, 200),
    description: s.description,
    scheduleType: 'manual',
  }))
}

/**
 * Create the checklist tasks in FlowTask sequentially. Stops at the first
 * failure (an unreachable daemon fails every call — no point hammering it).
 * Returns { created, taskIds, total, error } — error is null on full success.
 */
export async function createChecklistTasks(item, api = flowtaskApi) {
  const payloads = checklistTaskPayloads(item)
  const taskIds = []
  for (const payload of payloads) {
    try {
      const task = await api.createTask(payload)
      if (task?.id) taskIds.push(task.id)
    } catch (err) {
      return {
        created: taskIds.length,
        taskIds,
        total: payloads.length,
        error: String(err?.message ?? err ?? 'FlowTask unreachable'),
      }
    }
  }
  return { created: taskIds.length, taskIds, total: payloads.length, error: null }
}

/** Plain-text render of the checklist for the copy-button fallback. */
export function checklistToText(item, checklist = deriveLaunchChecklist(item)) {
  const lines = [`${ideaName(item)} — Launch checklist`, '']
  checklist.forEach((s, i) => {
    lines.push(`${i + 1}. ${s.title}`)
    lines.push(`   ${s.description}`)
  })
  return lines.join('\n')
}

// ── 4. One-pager (deterministic markdown assembly) ────────────────────────────

export function buildOnePagerMarkdown(item, verdictInfo) {
  const idea = ideaName(item)
  const v = resolveVerdict(item, verdictInfo)
  const lines = [`# ${idea} — One-Pager`, '']

  if (v?.verdict) lines.push(`**Verdict:** ${v.verdict}${v.rationale ? ` — ${v.rationale}` : ''}`)
  if (item?.compositeScore != null) lines.push(`**Composite score:** ${item.compositeScore} / 100`)
  if (item?.wedge) lines.push(`**Wedge:** ${wedgeLabel(item.wedge)}`)

  const pitch = conceptPitch(item)
  if (pitch) lines.push('', '## Pitch', pitch)

  if (item?.problemStatement) lines.push('', '## Problem', item.problemStatement)

  const solutions = Array.isArray(item?.stage3) ? item.stage3.filter((s) => s?.title) : []
  if (solutions.length) {
    lines.push('', '## Solution')
    for (const s of solutions.slice(0, 3)) {
      lines.push(`- **${s.title}**${s.pitch ? ` — ${s.pitch}` : ''}`)
    }
    const v1 = solutions[0]?.v1Scope
    if (v1) lines.push('', `**v1 scope:** ${v1}`)
  }

  const evidence = Array.isArray(item?.stage1?.evidence) ? item.stage1.evidence.filter(Boolean) : []
  if (evidence.length) {
    lines.push('', '## Evidence')
    for (const e of evidence) {
      const claim = typeof e === 'string' ? e : (e.claim ?? '')
      const source = typeof e === 'object' && e?.source ? ` _(source: ${e.source})_` : ''
      if (claim) lines.push(`- ${claim}${source}`)
    }
  }

  const assumptions = Array.isArray(item?.stage6?.assumptions) && item.stage6.assumptions.length
    ? item.stage6.assumptions
    : (Array.isArray(item?.assumptions) ? item.assumptions : [])
  if (assumptions.length) {
    lines.push('', '## Riskiest assumptions')
    for (const a of assumptions) lines.push(`- ${a}`)
  }

  const n30 = Array.isArray(item?.stage6?.next30Days) ? item.stage6.next30Days : []
  if (n30.length) {
    lines.push('', '## Next 30 days')
    n30.forEach((step, i) => lines.push(`${i + 1}. ${step}`))
  }

  lines.push('', '---', `_Generated by FlowMap Venture Flow · ${new Date().toISOString().slice(0, 10)}_`)
  return lines.join('\n')
}

// ── 1. Landing page — LLM payload + deterministic post-processing ─────────────

const GENERIC_PAINS = [
  'The manual workaround eats hours every week',
  'Existing tools were not built for this exact job',
  'Mistakes slip through and cost real money',
]

/** Up to 3 pain→solution pairs from stage2/stage3, padded with generic angles. */
export function painSolutionPairs(item) {
  const pains = Array.isArray(item?.stage2) ? item.stage2.filter((p) => p?.title) : []
  const sols = Array.isArray(item?.stage3) ? item.stage3.filter((s) => s?.title) : []
  const pitch = conceptPitch(item)
  const pairs = []
  for (let i = 0; i < 3; i++) {
    const p = pains[i]
    const s = sols[i] ?? sols[0]
    pairs.push({
      pain: p ? `${p.title}${p.description ? ` — ${truncate(p.description, 160)}` : ''}` : GENERIC_PAINS[i],
      solution: s
        ? `${s.title}${s.pitch ? ` — ${truncate(s.pitch, 160)}` : ''}`
        : (pitch || 'A focused tool that removes the manual work'),
    })
  }
  return pairs
}

export function buildLandingPagePayload(item) {
  const idea = ideaName(item)
  const pitch = conceptPitch(item)
  const pairs = painSolutionPairs(item)
  const who = item?.stage1?.who?.primary

  const message = [
    `Build a launch landing page for "${idea}".`,
    '',
    'REAL CONTENT (tighten it into marketing copy — do not invent features):',
    `- Concept pitch: ${pitch || item?.problemStatement || idea}`,
    who ? `- Target user: ${who}` : '',
    ...pairs.map((p, i) => `- Pain ${i + 1}: ${p.pain}\n  Solution ${i + 1}: ${p.solution}`),
    '',
    'PAGE STRUCTURE — exactly these sections, in order:',
    '1. HERO — headline distilled from the concept pitch (max 9 words), a 1-sentence subheadline, and one call-to-action button that links to "#waitlist" with the text "Join the waitlist".',
    '2. PAIN → SOLUTION — exactly three blocks. Each block shows the pain as a short heading and the solution as 1–2 sentences underneath.',
    '3. WAITLIST — a <section id="waitlist"> containing EXACTLY this markup (copy every attribute verbatim; style via CSS selectors only):',
    '   <form id="fm-waitlist-form"><input id="fm-waitlist-email" type="email" placeholder="you@work-email.com" required><button type="submit">Join the waitlist</button></form>',
    '   <p id="fm-waitlist-msg"></p>',
    '   <a id="fm-waitlist-mailto" href="#">or join by email instead</a>',
    `4. FOOTER — "${idea} · ${new Date().getFullYear()} · Prototype".`,
    '',
    'HARD RULES:',
    '- Output ONLY the HTML document. The first characters MUST be "<!DOCTYPE html>". No markdown, no code fences, no commentary before or after.',
    '- One file: all CSS inline in a single <style> block inside <head>.',
    '- Do NOT write any <script> tag or any JavaScript — the build system appends the form handler afterwards.',
    '- NO external assets of any kind: no external fonts, images, CDNs, stylesheets, or links. The only <a href> values allowed are "#waitlist" and the "#" on fm-waitlist-mailto.',
    '- Dark modern aesthetic: near-black background (#0b0e14 range), one accent colour, generous whitespace, large hero type, subtle 1px borders (rgba(255,255,255,0.08)), system font stack, rounded cards, responsive via a max-width container that stacks on small screens.',
  ].filter(Boolean).join('\n')

  const systemOverride = [
    'You are a conversion-focused product designer who writes clean, self-contained HTML and CSS.',
    'You follow output-format rules exactly: when told to output only an HTML document, you emit nothing else — no explanations, no markdown fences.',
  ].join(' ')

  return { message, systemOverride }
}

function waitlistSnippet(item) {
  const idea = ideaName(item)
  const key = `fm_waitlist_${slugify(idea)}`
  // JSON.stringify makes the strings safe to embed in the inline script.
  const ideaJs = JSON.stringify(idea)
  const keyJs = JSON.stringify(key)
  return `
<!--
  WAITLIST CAPTURE - an honest note from the generator:
  This page is a static prototype. The form stores signups in THE VISITOR'S OWN
  browser localStorage (key: ${key}) so the flow can be demoed by opening this
  file locally. Nobody else ever sees those signups. For a real launch you must
  (1) host this page (GitHub Pages / Netlify / Vercel), (2) point the form at a
  real backend (Formspree, Buttondown, or your own endpoint), and (3) replace
  founder@example.com below with your real address for the email fallback.
-->
<script>
(function () {
  var MAILTO = 'mailto:founder@example.com?subject=' + encodeURIComponent('Waitlist: ' + ${ideaJs})
  var link = document.getElementById('fm-waitlist-mailto')
  if (link) link.setAttribute('href', MAILTO)
  var form = document.getElementById('fm-waitlist-form')
  if (!form) return
  form.addEventListener('submit', function (e) {
    e.preventDefault()
    var input = document.getElementById('fm-waitlist-email')
    var msg = document.getElementById('fm-waitlist-msg')
    var value = input && input.value ? input.value.trim() : ''
    if (!value || value.indexOf('@') < 1) { if (msg) msg.textContent = 'Please enter a valid email.'; return }
    try {
      var list = JSON.parse(localStorage.getItem(${keyJs}) || '[]')
      list.push({ email: value, at: new Date().toISOString() })
      localStorage.setItem(${keyJs}, JSON.stringify(list))
      if (msg) msg.textContent = 'You are on the list! (Stored locally in this browser - see the page source.)'
      form.reset()
    } catch (err) {
      window.location.href = MAILTO + '&body=' + encodeURIComponent('Please add me to the waitlist: ' + value)
    }
  })
})()
</script>`
}

const FALLBACK_WAITLIST_SECTION = `
<section id="waitlist" style="max-width:640px;margin:48px auto;padding:32px;border:1px solid rgba(255,255,255,0.1);border-radius:16px;text-align:center;font-family:system-ui,sans-serif;">
  <h2 style="margin:0 0 12px;">Join the waitlist</h2>
  <form id="fm-waitlist-form" style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;">
    <input id="fm-waitlist-email" type="email" required placeholder="you@work-email.com" style="padding:10px 14px;border-radius:8px;border:1px solid rgba(255,255,255,0.2);background:rgba(255,255,255,0.06);color:inherit;min-width:220px;">
    <button type="submit" style="padding:10px 18px;border-radius:8px;border:0;background:#6366f1;color:#fff;font-weight:600;cursor:pointer;">Join the waitlist</button>
  </form>
  <p id="fm-waitlist-msg" style="min-height:1.2em;margin:10px 0 4px;font-size:14px;opacity:0.8;"></p>
  <a id="fm-waitlist-mailto" href="#" style="font-size:13px;opacity:0.7;color:inherit;">or join by email instead</a>
</section>`

/**
 * Post-process raw LLM output into the final landing page HTML:
 * - cut chatter/fences before <!DOCTYPE (or <html) and after </html>
 * - strip any model-authored <script> (the deterministic handler is the only JS)
 * - inject a fallback waitlist section if the model dropped the required form
 * - append the waitlist handler script + honest hosting note before </body>
 * Returns null when the output is not a usable HTML document.
 */
export function finalizeLandingHtml(raw, item) {
  if (!raw || typeof raw !== 'string') return null
  let html = raw
  const lower = () => html.toLowerCase()

  let start = lower().indexOf('<!doctype')
  if (start === -1) start = lower().indexOf('<html')
  if (start === -1) return null
  html = html.slice(start)

  const end = lower().lastIndexOf('</html>')
  if (end !== -1) html = html.slice(0, end + '</html>'.length)

  html = html.replace(/<script[\s\S]*?<\/script>/gi, '')

  if (!/<body[\s>]/i.test(html)) return null

  const inject = (snippet) => {
    const idx = html.toLowerCase().lastIndexOf('</body>')
    if (idx !== -1) {
      html = `${html.slice(0, idx)}${snippet}\n${html.slice(idx)}`
    } else {
      // No closing body tag — append and close the document ourselves.
      html = `${html.replace(/<\/html>\s*$/i, '')}${snippet}\n</body></html>`
    }
  }

  if (!html.includes('fm-waitlist-form')) inject(FALLBACK_WAITLIST_SECTION)
  inject(waitlistSnippet(item))
  return html
}

// ── 2b. Product prototype — LLM payload ──────────────────────────────────────
// The design SOLUTION, not marketing: a self-contained, clickable prototype of
// the product itself — one working screen per mapped pain, mock data, real
// interactions. This is what makes the Build Kit produce a product and not
// just a mailing list.

export function buildPrototypePayload(item) {
  const idea  = ideaName(item)
  const pitch = conceptPitch(item)
  const pairs = painSolutionPairs(item)
  const who   = item?.stage1?.who?.primary
  const storageKey = `fm_proto_${slugify(idea)}`

  const message = [
    `Build a working, clickable PRODUCT PROTOTYPE for "${idea}" — the product itself, not a landing page and not marketing.`,
    '',
    'REAL CONTEXT (design the product around this — do not invent a different product):',
    `- Concept pitch: ${pitch || item?.problemStatement || idea}`,
    who ? `- Primary user: ${who}` : '',
    ...pairs.map((p, i) => `- Pain ${i + 1}: ${p.pain}\n  The product must solve it with: ${p.solution}`),
    '',
    'WHAT TO BUILD — a single-file interactive app prototype:',
    `1. APP SHELL — product name "${idea}" in a slim header, plus a left sidebar or top tab bar with one navigation item per screen. Clicking navigation MUST switch screens (show/hide sections via JavaScript).`,
    `2. SCREENS — one screen per pain above (${Math.max(1, pairs.length)} total${pairs.length > 1 ? ', plus an overview/dashboard screen that summarizes the others with counts and recent items' : ''}). Each screen is the WORKING TOOL that delivers that pain's solution — tables/lists/cards of domain data with the actions a real user would take.`,
    '3. MOCK DATA — 8–15 realistic, domain-appropriate records seeded in a JavaScript array (names, dates, statuses, amounts that make sense for this domain). No lorem ipsum.',
    '4. REAL INTERACTIONS — all working with plain inline JavaScript:',
    '   - At least one CREATE flow: a form that validates and appends a new record to a list when submitted.',
    '   - At least one STATE CHANGE: e.g. advance a record\'s status, toggle a flag, or mark complete — the UI updates immediately.',
    '   - At least one FILTER or SEARCH input that narrows a list as you type.',
    `   - Persist user changes to localStorage under the key "${storageKey}" and re-load them on open, so the demo survives a refresh.`,
    '   - Sensible empty states when a list has no items.',
    '',
    'HARD RULES:',
    '- Output ONLY the HTML document. The first characters MUST be "<!DOCTYPE html>". No markdown, no code fences, no commentary.',
    '- One file: all CSS in one <style> block in <head>, all JavaScript in one <script> block at the end of <body>. Plain vanilla JS — no frameworks, no imports.',
    '- NO external assets whatsoever: no CDNs, fonts, images, or links out. Icons are unicode/emoji or inline SVG only.',
    '- Dark modern product aesthetic: near-black background (#0b0e14 range), one accent colour, 1px rgba(255,255,255,0.08) borders, rounded cards, system font stack, responsive (sidebar collapses to top tabs under 720px).',
    '- Every button visible in the UI must DO something — no dead controls.',
  ].filter(Boolean).join('\n')

  const systemOverride = [
    'You are a senior product designer-engineer who builds high-fidelity FUNCTIONAL prototypes in a single self-contained HTML file.',
    'Your prototypes are the product in miniature: real screens, real interactions, believable domain data — never a brochure.',
    'You follow output-format rules exactly: when told to output only an HTML document, you emit nothing else — no explanations, no markdown fences.',
  ].join(' ')

  return { message, systemOverride }
}

/** Extract and lightly harden the prototype document. Unlike the landing page
 *  pipeline, SCRIPTS ARE THE POINT here — they stay. External references are
 *  stripped so the file stays truly self-contained. Returns null when the
 *  output is not a usable interactive document. */
export function finalizePrototypeHtml(raw, item) {
  if (!raw || typeof raw !== 'string') return null
  let html = raw
  const lower = () => html.toLowerCase()

  let start = lower().indexOf('<!doctype')
  if (start === -1) start = lower().indexOf('<html')
  if (start === -1) return null
  html = html.slice(start)

  const end = lower().lastIndexOf('</html>')
  if (end !== -1) html = html.slice(0, end + '</html>'.length)

  if (!/<body[\s>]/i.test(html)) return null
  // An "interactive prototype" without a script is a brochure — reject so the
  // UI can say "rerun" instead of silently saving a static page.
  if (!/<script[\s>]/i.test(html)) return null

  // Self-containment guards: drop external stylesheets/scripts and neutralise
  // external media sources; keep everything inline.
  html = html
    .replace(/<link\b[^>]*href\s*=\s*["']https?:[^>]*>/gi, '')
    .replace(/<script\b[^>]*src\s*=\s*["']https?:[^>]*>\s*<\/script>/gi, '')
    .replace(/(<(?:img|source|iframe)\b[^>]*)\bsrc\s*=\s*["']https?:[^"']*["']/gi, '$1')

  const idea = ideaName(item)
  const note = [
    '<!--',
    `  PRODUCT PROTOTYPE — ${idea}`,
    '  A self-contained interactive prototype: every screen, record, and action',
    '  runs on mock data in this one file (changes persist to YOUR browser\'s',
    '  localStorage only). It is a design solution to validate with users —',
    '  not production software. Open it locally or host the single file.',
    '-->',
  ].join('\n')
  return `${note}\n${html}`
}

// ── 3. Experiment plan — LLM payload ─────────────────────────────────────────

export function buildExperimentPlanPayload(item) {
  const idea = ideaName(item)
  const v = resolveVerdict(item)
  const assumptions = Array.isArray(item?.stage6?.assumptions) && item.stage6.assumptions.length
    ? item.stage6.assumptions
    : (Array.isArray(item?.assumptions) ? item.assumptions : [])
  const mu = item?.stage5?.scoreAudit?.mostUncertain

  const message = [
    `Design the 3 cheapest validation experiments for "${idea}".`,
    '',
    `**Problem:** ${item?.problemStatement ?? ''}`,
    v?.verdict ? `**Current verdict:** ${v.verdict}${v.rationale ? ` — ${v.rationale}` : ''}` : '',
    mu?.name ? `**Most uncertain score area:** ${mu.name}${mu.whatWouldResolveIt ? ` — what would resolve it: ${mu.whatWouldResolveIt}` : ''}` : '',
    '',
    assumptions.length ? '**Assumptions to test (riskiest first):**' : '**No recorded assumptions — infer the 3 riskiest from the problem.**',
    ...assumptions.slice(0, 8).map((a, i) => `${i + 1}. ${a}`),
    '',
    'For EACH of the 3 experiments output:',
    '- **Name** — short and specific',
    '- **Assumption tested** — which assumption above (or inferred)',
    '- **Hypothesis** — falsifiable, with a number in it',
    '- **Method** — concrete steps, runnable in under 1 week for under £50',
    '- **Success metric** — the number and the threshold that counts as a pass',
    '- **Kill criterion** — the result that means stop and rethink',
    '',
    'Prioritise the most uncertain score area above. End with a short "## Decision rule" section: what combination of results means BUILD, keep validating, or PARK.',
    'Output markdown only, one "## Experiment N — <name>" heading per experiment. No preamble.',
  ].filter(Boolean).join('\n')

  const systemOverride = [
    'You are a lean-startup validation coach. You design the cheapest experiment that could kill an idea, not the most impressive one.',
    'Be concrete: name real channels, real numbers, real time-boxes. Never suggest "build an MVP" as an experiment.',
  ].join(' ')

  return { message, systemOverride }
}
