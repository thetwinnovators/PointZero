// src/pointzero/core/copilot/guide.js — Show me and Explain this, the pure part
// (Copilot update §3, §5.3). Everything here reads the manifest and the
// sprint; nothing touches the page, so it can be tested and reused by the
// panel, the right-click menu, the shortcuts and the Help center.

import { explainVerdict, explainStage, SOURCES } from './engine.js'
import { nextBestAction } from '../sprintFlow.js'
import { coverageSummary } from '../coverage.js'
import { pillarRows } from '../decision.js'
import { STAGE_KEYS } from '../stageMeta.js'

/** Where each page is: a route, or a phase of the open sprint. */
export const PAGE_TARGETS = {
  'page.home': { route: '/' },
  'page.ideas': { route: '/ideas' },
  'page.settings': { route: '/settings' },
  'page.help': { route: '/help' },
  'page.review': { route: '/review' },
  'page.sprint.review': null,
  'page.not-found': null,
  'page.sprint.frame': { phase: 'frame' },
  'page.sprint.define': { phase: 'define' },
  'page.sprint.research': { phase: 'research' },
  'page.sprint.ideate': { phase: 'ideate' },
  'page.sprint.decide': { phase: 'decide' },
  'page.sprint.build': { phase: 'build' },
}

/**
 * Pages inside a project, and the practice project that shows each one
 * (user, 2026-12-03): Show me opens it there when the control is not on
 * the screen you are on.
 */
export const DEMO_PAGES = {
  'page.sprint.frame': { kind: 'idea', phase: 'frame' },
  'page.sprint.define': { kind: 'idea', phase: 'define' },
  'page.sprint.research': { kind: 'idea', phase: 'research' },
  'page.sprint.ideate': { kind: 'idea', phase: 'ideate' },
  'page.sprint.decide': { kind: 'idea', phase: 'decide' },
  'page.sprint.build': { kind: 'idea', phase: 'build' },
  'page.client.frame': { kind: 'client', phase: 'frame' },
  'page.client.business': { kind: 'client', phase: 'business' },
  'page.client.research': { kind: 'client', phase: 'research' },
  'page.client.validate': { kind: 'client', phase: 'validate' },
}

/**
 * Where the practice project shows a control: { page, kind, phase }. Null
 * for a control that also lives outside projects (the header, Help, the
 * start page): those are shown where they are.
 */
export function demoFor(manifest, anchorId) {
  const c = manifest.components.find((x) => x.id === anchorId || (x.aliases ?? []).includes(anchorId))
  const pages = (c?.appearsOn ?? []).filter((p) => p !== 'page.sprint.review')
  if (!pages.length || !pages.every((p) => DEMO_PAGES[p])) return null
  return { page: pages[0], ...DEMO_PAGES[pages[0]] }
}

/** The page a location is on, from the path and the sprint phase. */
export function currentPage({ pathname = '/', phase = null } = {}) {
  if (/^\/sprints\/[^/]+\/?$/.test(pathname)) return phase ? `page.sprint.${phase}` : null
  return Object.entries(PAGE_TARGETS).find(([, t]) => t?.route === pathname)?.[0] ?? null
}

/**
 * Where a control lives and how to get there (SM-4). `target` is null when it
 * is on the current page; `needsSprint` when it is inside a sprint and none
 * is open.
 */
export function whereIs(manifest, anchorId, ctx = {}) {
  const component = manifest.components.find((c) => c.id === anchorId || (c.aliases ?? []).includes(anchorId)) ?? null
  if (!component) return { component: null, pages: [], target: null, onThisPage: false, needsSprint: false }
  const here = currentPage(ctx)
  const pages = component.appearsOn ?? []
  if (pages.includes(here)) return { component, pages, target: null, onThisPage: true, needsSprint: false }
  const inSprint = /^\/sprints\//.test(ctx.pathname ?? '')
  const reachable = pages.map((p) => ({ page: p, to: PAGE_TARGETS[p] })).filter((x) => x.to && (x.to.route || inSprint))
  const first = reachable[0] ?? null
  return { component, pages, target: first, onThisPage: false, needsSprint: !first && pages.some((p) => PAGE_TARGETS[p]?.phase) }
}

/**
 * Why a control cannot be shown now, in words, with the fix (SM-7) — or null
 * when nothing known stops it. Checked before and after looking for it.
 */
export function unavailableReason(anchorId, ctx = {}) {
  const { item = null, running = false } = ctx
  const id = String(anchorId)
  if (/^(define|research|ideate|analyse|decide|build|sprint)\./.test(id) && !item && id !== 'sprint.missing.ideas') return 'It is inside a project, and no project is open. Open one from Projects first.'
  if (id.startsWith('decide.research.') && id !== 'decide.research.enable' && !item?.researchSettings?.enabled) return 'Web research is off for this project, so its controls are hidden. Turn it on in Decide, under Web research.'
  if ((id.startsWith('decide.') || id === 'decide.pillar.toggle') && id !== 'decide.research.enable' && !item?.stage5?.pillars) return 'The Decision view needs the scorecard, and this project has none yet. Run the analysis (stage 5 builds it).'
  if (id === 'analyse.run.cancel' && !running) return 'Cancel appears only while the analysis is running.'
  if (id === 'analyse.run.start' && running) return 'The analysis is already running; Cancel is shown instead.'
  if (id === 'ideas.card.retry') return 'Retry appears only on a project whose run failed.'
  if (id.startsWith('copilot.draft.')) return 'Draft buttons appear on an Agent .0 draft in the Agent .0 panel; ask Agent .0 for one first.'
  if (id.startsWith('shell.health.')) return 'This banner appears only when the model is not ready.'
  return null
}

/**
 * The control that resolves an unavailableReason, so a "cannot be shown" note
 * is never a dead end: { label, route } to open a page, { label, showMe } to
 * show the control that fixes it, { label, ask } to ask Agent .0, or null when
 * the reason passes on its own (a run that is starting or ending).
 */
export function unavailableFix(anchorId, ctx = {}) {
  const { item = null } = ctx
  const id = String(anchorId)
  if (/^(define|research|ideate|analyse|decide|build|sprint)\./.test(id) && !item && id !== 'sprint.missing.ideas') return { label: 'Open Projects', route: '/ideas' }
  if (id.startsWith('decide.research.') && id !== 'decide.research.enable' && !item?.researchSettings?.enabled) return { label: 'Show me where to turn it on', showMe: 'decide.research.enable' }
  if ((id.startsWith('decide.') || id === 'decide.pillar.toggle') && id !== 'decide.research.enable' && !item?.stage5?.pillars) return { label: 'Show me where to run it', showMe: 'analyse.run.start' }
  if (id === 'ideas.card.retry') return { label: 'Open Projects', route: '/ideas' }
  if (id.startsWith('copilot.draft.')) return { label: 'Ask Agent .0', ask: 'What can you draft for me here?' }
  if (id.startsWith('shell.health.')) return { label: 'Show me the model settings', showMe: 'settings.model.test' }
  return null
}

const firstSentence = (s) => String(s ?? '').split(/(?<=\.)\s/)[0]
const clip = (s, n = 400) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t }

/**
 * The lines about the one you pointed at (user, 2026-12-07: "explain what this
 * is and the context of the content"): what it says, and where it sits.
 */
function aboutThisOne(label, content, where) {
  const said = clip(content)
  return [
    said && said.toLowerCase() !== String(label ?? '').toLowerCase() ? `This one: ${said}` : null,
    where ? `Where it sits: ${clip(where, 160)}.` : null,
  ].filter(Boolean)
}

/**
 * Explain a control (EX-1, EX-3): a one-sentence answer, the detail, where it
 * comes from, and what to do next. For the score, the verdict, a pillar, a
 * stage, a scoring term and the next action, the explanation is computed
 * from the sprint by code, never re-worded by a model (EX-2). An element the
 * guide does not describe is reported as a gap (EX-6).
 * @returns {{ text, source, refs, gap: boolean, model: null }}
 */
export function explainElement(manifest, anchorId, { entityId = null, item = null, depth = 'brief', lookup = null, content = '', where = '' } = {}) {
  const c = manifest.components.find((x) => x.id === anchorId || (x.aliases ?? []).includes(anchorId))
  const now = new Date()

  // Computed answers.
  if (['decide.verdict', 'decide.score', 'decide.coverage'].includes(anchorId) && item) return { ...explainVerdict(item, now), gap: false, model: null }
  if ((anchorId === 'analyse.run.retry-stage' || anchorId === 'analyse.run.raw') && item && entityId) {
    const n = STAGE_KEYS.indexOf(entityId) + 1
    if (n > 0) return { ...explainStage(item, n), gap: false, model: null }
  }
  if (anchorId === 'decide.pillar.toggle' && item && entityId) {
    const row = pillarRows(item, now).find((r) => r.key === entityId || r.name === entityId)
    if (row) {
      const cov = coverageSummary(item, { now })
      const text = row.mapped
        ? [`${row.name} scores ${row.score ?? '—'}/10 and weighs ${row.weight} in the score.`,
          row.qualifying ? 'It is backed by evidence that is not the model\'s own.' : 'It is not backed yet: no evidence that is not the model\'s own.',
          `Evidence: ${row.counts.discovery} of yours, ${row.counts.web} confirmed web, ${row.counts.drafts} to review.`,
          cov ? `Across the project, ${cov.evidence.backed} of ${cov.evidence.total} pillars are backed; Build needs at least ${Math.ceil(0.6 * cov.evidence.total)}.` : null].filter(Boolean).join('\n')
        : `“${row.name}” is not one of the five pillars, so it is left out of the score and evidence on it does not count.`
      return { text, source: 'code', refs: ['concept.pillar', 'concept.evidence-coverage'], gap: false, model: null }
    }
  }
  if (anchorId === 'help.term' && entityId && lookup) {
    const concept = lookup(entityId)
    if (concept) return { text: `${concept.term}: ${concept.definition}`, source: 'manifest', refs: [concept.id], gap: false, model: null }
  }
  if (anchorId === 'sprint.next-best-action' && item) {
    const a = nextBestAction(item)
    return { text: `${a.label}: ${a.reason}\n${c?.explain ?? ''}`.trim(), source: 'code', refs: [anchorId], gap: false, model: null }
  }

  if (!c) {
    const about = aboutThisOne('', content, where)
    return { text: [`This is an element the app guide does not describe${anchorId ? ` (${anchorId})` : ''}. That is a gap in the guide; it has been noted.`, ...about].join('\n'), source: 'none', refs: [], gap: true, model: null }
  }
  const lines = [...aboutThisOne(c.label, content, where), c.does, c.explain]
  if (depth === 'detailed') {
    lines.push(c.help)
    if (c.affects) lines.push(`What it affects: ${c.affects}`)
    const related = (c.terms ?? []).map((t) => manifest.concepts.find((k) => k.term.toLowerCase() === String(t).toLowerCase())).filter(Boolean)
    for (const k of related) lines.push(`${k.term}: ${k.definition}`)
  }
  return { text: `${c.label}: ${firstSentence(c.description)}\n${lines.filter(Boolean).join('\n')}`, source: 'manifest', refs: [c.id], gap: false, model: null }
}

export { SOURCES }

// ── The right-click menu (Copilot update §5.1) ──────────────────────────────

/** Quick actions a control may declare in its manifest entry (`menu`). */
export const QUICK_ACTIONS = {
  'retry-stage': { label: 'Retry this stage', needs: (c) => (c.entityId ? null : 'No stage here.') },
  // `fix`: the control that lifts the reason, offered beside it (never a dead end).
  'draft-evidence': { label: 'Draft evidence ideas', needs: (c) => (c.item?.stage5 ? null : 'There is no scorecard yet.'), fix: { label: 'Show me where to run the analysis', showMe: 'analyse.run.start' } },
  'research-pillar': { label: 'Search the web for this pillar', needs: (c) => (c.item?.researchSettings?.enabled ? null : 'Web research is off for this project.'), fix: { label: 'Show me where to turn on web research', showMe: 'decide.research.enable' } },
  'copy-text': { label: 'Copy as Markdown', needs: () => null },
}

const GO = [
  ['go-define', 'Go to Problem definition', 'G D'], ['go-ideate', 'Go to Ideate', 'G E'], ['go-decide', 'Go to Decide', 'G C'],
  ['go-build', 'Go to Build', 'G B'], ['go-ideas', 'Go to Projects', 'G I'], ['go-settings', 'Go to Settings', 'G S'],
]

/**
 * The menu for a right-click on a control and/or selected text. Groups:
 * Copilot, Quick actions (from the control's manifest `menu`), Selected
 * text, Go to. Items that do not apply are left out; items that apply but
 * cannot run now carry `disabledReason` (shown on hover).
 */
export function menuGroups({ manifest, anchorId = null, entityId = null, selection = '', item = null, inSprint = false, toursFor = [], flagTarget = null, copy = null }) {
  const c = anchorId ? manifest.components.find((x) => x.id === anchorId || (x.aliases ?? []).includes(anchorId)) : null
  const groups = []
  // Quick copy (user, 2026-12-04: "right click on any content to do a quick
  // copy"): the text under the pointer, and the card or section around it.
  // `copy` is { text, card } with whichever the click landed in.
  // A selection is copied from its own group below.
  const copyItems = [
    !selection.trim() && copy?.text && { id: 'copy-block', label: 'Copy this text' },
    copy?.card && { id: 'copy-card', label: 'Copy this whole card' },
  ].filter(Boolean)
  if (copyItems.length) groups.push({ group: 'Copy', items: copyItems })
  if (anchorId) {
    groups.push({ group: 'Agent .0', items: [
      { id: 'explain', label: c ? `Explain this: ${c.label}` : 'Explain this', shortcut: 'Mod+Shift+E' },
      { id: 'show-how', label: toursFor.length ? `Show me how this works (${toursFor[0].title})` : 'Show me where this is', shortcut: 'Mod+Shift+S' },
      { id: 'ask', label: 'Ask Agent .0 about this' },
    ] })
    const quick = (c?.menu ?? []).filter((k) => QUICK_ACTIONS[k]).map((k) => {
      const disabledReason = QUICK_ACTIONS[k].needs({ entityId, item })
      return { id: k, label: QUICK_ACTIONS[k].label, disabledReason, fix: disabledReason ? QUICK_ACTIONS[k].fix ?? null : null }
    })
    if (quick.length) groups.push({ group: 'Quick actions', items: quick })
  }
  // Comments (user, 2026-12-09): on anything with an id, inside a project.
  if (anchorId && inSprint) groups.push({ group: 'Comment', items: [{ id: 'add-comment', label: c ? `Comment on ${c.label}` : 'Add a comment', shortcut: 'C' }] })
  if (selection.trim()) {
    groups.push({ group: 'Selected text', items: [
      { id: 'copy-plain', label: 'Copy' },
      { id: 'explain-selection', label: 'Explain this passage' },
      { id: 'copy-selection', label: 'Copy with source' },
      // RV-4: only inside generated content the review queue knows about.
      ...(flagTarget ? [{ id: 'flag-selection', label: 'Mark as incorrect' }] : []),
    ] })
  }
  groups.push({ group: 'Go to', items: [
    ...GO.map(([id, label, keys]) => ({ id, label, shortcut: keys, disabledReason: id.startsWith('go-') && ['go-define', 'go-ideate', 'go-decide', 'go-build'].includes(id) && !inSprint ? 'Open a project first: choose Go to Projects.' : null })),
    { id: 'open-help', label: c ? `Open Help for ${c.label}` : 'Open Help' },
  ] })
  return groups
}
