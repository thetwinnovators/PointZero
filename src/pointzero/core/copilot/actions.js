// src/pointzero/core/copilot/actions.js — what Copilot may do (PRD §9.7, CP-8).
//
// Every Copilot action is one of these, checked here before anything runs:
// a named action, validated arguments, a risk level, the approval points it
// needs, a preview of what changes, and how to undo it. An action name that
// is not here is refused, whoever asks: the model, a slash command, or text
// inside a document. The guardrails (PRD §9.6, Copilot update §4.4) are
// enforced by what is absent and by the checks below:
//   - no action writes compositeScore, verdict or verdictRationale, or
//     anything in stage5 (scores are the scorecard's, the verdict is code's);
//   - evidence Copilot drafts is source 'llm' with no link and no
//     confirmedAt; nothing here confirms or promotes evidence;
//   - no action sets a disposition, deletes anything, changes the model or
//     connectors, or turns web research on: those are the person's.
//
// Pure: `planAction` validates and previews; `applyAction` runs a plan
// through the functions the workspace already uses (save path, runner,
// research API), so Copilot writes exactly as the person's own clicks do.

import { PILLAR_NAMES } from '../pillars.js'
import { STAGE_KEYS, STAGE_LABELS, pathStagesOf } from '../stageMeta.js'
import { PHASES, discoveryDone } from '../sprintFlow.js'
import { validateNewSprint } from '../newSprint.js'
import { IMAGE_TOOL, checkImageArgs, normalizeImageArgs } from './imageTool.js'

/** Tool names the model may use for a registered action. */
const ALIASES = { [IMAGE_TOOL]: 'generateImage' }

/** Fields Copilot may draft into (the person applies; every apply can be undone). */
export const COPILOT_FIELDS = {
  title: 'Title',
  problemStatement: 'Problem statement',
  followUpQuestions: 'Follow-up questions',
  problemDiscovery: 'Simulated answers',
  intentDiscovery: 'Intent-driven discovery',
  competitiveResearch: 'Competitive research',
  aiConcept: 'Concept critique',
  userTestingNotes: 'Virtual user testing',
  prdNotes: 'Product requirements document',
  techSpecNotes: 'Technical specification',
}

/** Things Copilot is never allowed to do, with the reason it gives. */
export const NEVER = {
  compositeScore: 'The score is computed by PointZero from the pillar scores. .0 cannot set it.',
  verdict: 'The verdict is computed by PointZero from the score and the evidence. .0 cannot set it.',
  verdictRationale: 'The verdict\'s reason is written by PointZero\'s code with the verdict. .0 cannot change it.',
  stage5: 'Pillar scores come from the scorecard stage. .0 cannot edit them; retry stage 5 to rescore.',
  confirmEvidence: 'Only you can confirm a source. Open the pillar in Decide and select Confirm source.',
  disposition: 'Your decision (validated, parked, dropped) is yours to record in Decide.',
  enableResearch: 'Turning on web research sends queries off this computer, so only you can turn it on (Decide, Web research).',
  delete: '.0 does not delete anything.',
  pathPlan: 'Your path changes only when you approve it: Outputs, Edit path, Save the path. .0 can suggest outputs there, never save them.',
  desiredOutputs: 'Your outputs change only when you approve the path (Outputs, Edit path). .0 cannot change them.',
  outputStatus: 'Whether an output is up to date is worked out by PointZero. .0 cannot change it.',
  clientResearch: 'Researching the client sends their name off this computer, so only you can start it (Define, Research the client).',
  projectType: 'The project type is yours to choose. .0 cannot change it.',
}

const str = (v) => (typeof v === 'string' ? v : '')
const MAX_TEXT = 20_000

/**
 * The registry. Each entry: label, risk ('low'|'medium'|'high'), gates (the
 * approval points; 'apply' is the Apply click every action needs), whether
 * it can be undone, `check(args, item)` → error string or null, and
 * `preview(args, item)` → what will change.
 */
export const ACTIONS = {
  updateField: {
    label: 'Draft into a field',
    risk: 'low',
    gates: ['apply'],
    reversible: true,
    check: ({ field, value }, item) => {
      if (NEVER[field]) return NEVER[field]
      if (!COPILOT_FIELDS[field]) return `.0 can draft into ${Object.values(COPILOT_FIELDS).join(', ')}; not “${field}”.`
      if (!str(value).trim()) return 'The draft is empty.'
      if (str(value).length > MAX_TEXT) return 'The draft is too long to apply in one go.'
      if (field === 'title' && str(value).trim().length > 160) return 'A title has to be 160 characters or fewer.'
      if (!item && field !== 'title' && field !== 'problemStatement') return 'Open a project first.'
      return null
    },
    preview: ({ field, value }, item) => ({
      kind: 'text', field, label: COPILOT_FIELDS[field], before: str(item?.[field]), after: str(value),
      overwrites: str(item?.[field]).trim().length > 0,
    }),
  },
  runAnalysis: {
    label: 'Run the analysis',
    risk: 'medium',
    gates: ['apply', 'start-run'],
    reversible: false,
    check: (_a, item, env) => {
      if (!item) return 'Open a project first.'
      if (env?.running) return 'The analysis is already running.'
      if (!discoveryDone(item) && !STAGE_KEYS.some((k) => item[k] != null)) return 'Answer the discovery questions first; the analysis reads them.'
      return null
    },
    preview: (_a, item) => {
      const n = pathStagesOf(item).length
      const which = n === STAGE_KEYS.length ? 'all six stages' : `the ${n} ${n === 1 ? 'stage' : 'stages'} your path needs`
      return { kind: 'run', text: STAGE_KEYS.some((k) => item?.[k] != null) ? `Runs ${which} again. Each stage's output is replaced as it finishes; your evidence stays.` : `Runs ${which === 'all six stages' ? 'the six stages' : which}. Takes a few minutes with a local model.` }
    },
  },
  retryStage: {
    label: 'Retry a stage',
    risk: 'medium',
    gates: ['apply', 'start-run'],
    reversible: false,
    check: ({ stage }, item, env) => {
      if (!item) return 'Open a project first.'
      if (!STAGE_KEYS.includes(stage)) return `Name a stage: ${STAGE_KEYS.map((k, i) => `${i + 1} (${STAGE_LABELS[k]})`).join(', ')}.`
      if (env?.running) return 'The analysis is already running.'
      return null
    },
    preview: ({ stage }) => ({ kind: 'run', text: `Runs stage ${STAGE_KEYS.indexOf(stage) + 1} (${STAGE_LABELS[stage]}) again; the other stages are kept.` }),
  },
  cancelRun: {
    label: 'Cancel the analysis',
    risk: 'low',
    gates: ['apply'],
    reversible: false,
    check: (_a, item, env) => (!item ? 'Open a project first.' : !env?.running ? 'Nothing is running.' : null),
    preview: () => ({ kind: 'run', text: 'Stops the run. Stages already finished are kept.' }),
  },
  addEvidenceDraft: {
    label: 'Draft an evidence item',
    risk: 'low',
    gates: ['apply'],
    reversible: true,
    check: ({ pillar, claim }, item) => {
      if (!item?.stage5?.pillars) return 'There is no scorecard yet, so there is no pillar to attach evidence to.'
      if (!PILLAR_NAMES.includes(pillar)) return `Name one of the five pillars: ${PILLAR_NAMES.join(', ')}.`
      if (!str(claim).trim()) return 'The draft has no claim.'
      if (str(claim).length > 600) return 'Keep a claim under 600 characters.'
      return null
    },
    preview: ({ pillar, claim, howToCheck }) => ({
      kind: 'evidence', pillar, claim: str(claim).trim(), howToCheck: str(howToCheck).trim(),
      text: 'Added as a draft (model). It does not count toward the verdict until you replace it with what you actually found or confirm a real source.',
    }),
  },
  startResearch: {
    label: 'Search the web',
    risk: 'high',
    gates: ['apply', 'send-queries-off-machine'],
    reversible: false,
    check: ({ pillars }, item) => {
      if (!item) return 'Open a project first.'
      if (!item.researchSettings?.enabled) return NEVER.enableResearch
      const list = Array.isArray(pillars) ? pillars : []
      if (!list.length || list.some((p) => !PILLAR_NAMES.includes(p))) return `Name pillars to research: ${PILLAR_NAMES.join(', ')}.`
      return null
    },
    preview: ({ pillars, queries }) => ({
      kind: 'research', pillars,
      text: `Sends search queries for ${pillars.join(', ')} to your search service. Results arrive as drafts; none count until you confirm them.${queries ? '' : ' The queries are proposed by the model; review them in Decide → Web research to edit them first.'}`,
    }),
  },
  navigate: {
    label: 'Go to',
    risk: 'low',
    gates: [],
    reversible: true,
    // A client project's own tabs too (Business context, Intent discovery).
    check: ({ to }) => (typeof to === 'string' && (PHASES.includes(to) || ['business', 'users', 'analyse', 'ideas', 'home', 'settings', 'help', 'review'].includes(to)) ? null : '.0 can go to any tab of the project, Projects, Home, Settings, Help or Review.'),
    preview: ({ to, part }) => ({ kind: 'navigate', text: `Opens ${to.charAt(0).toUpperCase() + to.slice(1)}${part ? `, ${part}` : ''}.` }),
  },
  // Do it for me (Copilot update §4). Each runs through the page's own
  // functions: the composer's create, Problem definition's Generate.
  createSprint: {
    label: 'Create a project',
    risk: 'low',
    gates: ['apply'],
    reversible: false,
    check: ({ title, problemStatement }, item) => {
      if (item) return 'A project is open. .0 creates new projects from the composer on the home page.'
      const v = validateNewSprint({ title: str(title), statement: str(problemStatement) })
      return v.ok ? null : v.reason
    },
    preview: ({ title }) => ({ kind: 'create', text: `Creates the project “${str(title).trim()}”. You can delete it from Projects.` }),
  },
  writeQuestions: {
    label: 'Write the discovery questions',
    risk: 'low',
    gates: ['apply'],
    reversible: true,
    check: (_a, item, env) => {
      if (!item) return 'Open a project first.'
      if (!str(item.problemStatement).trim()) return 'The project needs a problem statement first.'
      if (env?.generating) return 'Something is already being written. Wait for it, or stop it.'
      return null
    },
    preview: (_a, item) => ({ kind: 'text', field: 'followUpQuestions', label: COPILOT_FIELDS.followUpQuestions, before: str(item?.followUpQuestions), after: '', overwrites: str(item?.followUpQuestions).trim().length > 0, text: 'Generates the follow-up questions in Problem definition.' }),
  },
  draftDiscovery: {
    label: 'Draft the discovery answers',
    risk: 'low',
    gates: ['apply'],
    reversible: true,
    check: (_a, item, env) => {
      if (!item) return 'Open a project first.'
      if (!str(item.followUpQuestions).trim()) return 'Write the discovery questions first.'
      if (env?.generating) return 'Something is already being written. Wait for it, or stop it.'
      return null
    },
    preview: (_a, item) => ({ kind: 'text', field: 'problemDiscovery', label: COPILOT_FIELDS.problemDiscovery, before: str(item?.problemDiscovery), after: '', overwrites: str(item?.problemDiscovery).trim().length > 0, text: 'Answers the questions in the target user’s voice. The answers are assumptions until you review them.' }),
  },
  runIntentDiscovery: {
    label: 'Run Intent-driven discovery',
    risk: 'low',
    gates: ['apply'],
    reversible: true,
    check: (_a, item, env) => {
      if (!item) return 'Open a project first.'
      if (!str(item.problemStatement).trim()) return 'The project needs a problem statement first.'
      if (env?.generating) return 'Something is already being written. Wait for it, or stop it.'
      return null
    },
    preview: (_a, item) => ({ kind: 'text', field: 'intentDiscovery', label: COPILOT_FIELDS.intentDiscovery, before: str(item?.intentDiscovery), after: '', overwrites: str(item?.intentDiscovery).trim().length > 0, text: 'Runs the discovery exercises in Problem definition: the intent beneath the idea, the boundaries that must hold, and what it sets in motion. The analysis reads its reframed request and guardrails.' }),
  },
  // Personas (each with its empathy map) and a journey map per persona, when
  // the path has them (user, 2026-12-21). Drafts only: each is Pending review.
  draftPeople: {
    label: 'Draft personas and journey maps',
    risk: 'low',
    gates: ['apply'],
    reversible: true,
    check: (_a, item, env) => {
      if (!item) return 'Open a project first.'
      if (!str(item.problemStatement).trim()) return 'The project needs a problem statement first.'
      if (env?.generating) return 'Something is already being written. Wait for it, or stop it.'
      return null
    },
    preview: (a) => ({ kind: 'text', field: null, label: 'Personas', before: '', after: '', overwrites: false, text: a?.journeys ? 'Drafts hypothesis personas, each with an empathy map, then a journey map for each. Each draft waits for you in Review.' : 'Drafts hypothesis personas, each with an empathy map. Each draft waits for you in Review.' }),
  },
  // Copilot's generate_image tool (imageTool.js). It changes nothing in the
  // project: the images go to the chat and the viewer, and into Media only
  // when the person saves them. Generate is its own approval, because free
  // tiers have daily limits and the prompt may leave this computer.
  generateImage: {
    label: 'Generate images',
    risk: 'medium',
    gates: ['apply', 'send-prompt-off-machine'],
    reversible: false,
    check: (args, _item, env) => {
      const why = checkImageArgs(args)
      if (why) return why
      if (env?.images === null) return 'PointZero could not reach its server to make images. Is it running?'
      if (env?.images && !env.images.configured) return 'Image generation is not set up yet. Choose a provider in Settings, Image generation.'
      return null
    },
    preview: (args, _item, env) => {
      const a = normalizeImageArgs(args)
      return {
        kind: 'image', prompt: a.prompt, original: a.original, style: a.style, aspect_ratio: a.aspect_ratio, count: a.count,
        provider: env?.images?.label ?? 'the image provider', local: !!env?.images?.local,
        text: `Makes ${a.count} ${a.aspect_ratio} image${a.count === 1 ? '' : 's'}. They are AI-generated, appear here, and go into Media only if you save them.`,
      }
    },
  },
  exportPdf: {
    label: 'Export the PDF',
    risk: 'medium',
    gates: ['apply', 'generate-report'],
    reversible: false,
    check: (_a, item) => (!item ? 'Open a project first.' : null),
    preview: () => ({ kind: 'export', text: 'Makes the project report as a PDF and downloads it.' }),
  },
}

/**
 * Validate a proposed action. Returns { ok: true, plan } with everything the
 * card needs, or { ok: false, error } — including for actions Copilot must
 * never take, with the reason.
 */
export function planAction(item, proposal, env = {}) {
  const name = ALIASES[str(proposal?.action)] ?? str(proposal?.action)
  const args = proposal?.args && typeof proposal.args === 'object' ? proposal.args : {}
  if (NEVER[name]) return { ok: false, error: NEVER[name] }
  if (/^(set|update|change|write)(Score|Verdict|Rationale|CompositeScore)/i.test(name)) return { ok: false, error: NEVER.verdict }
  if (/confirm|promote|verify/i.test(name)) return { ok: false, error: NEVER.confirmEvidence }
  if (/delete|remove|clear/i.test(name)) return { ok: false, error: NEVER.delete }
  const def = ACTIONS[name]
  if (!def) return { ok: false, error: `“${name || 'that'}” is not something .0 can do.` }
  const error = def.check(args, item, env)
  if (error) return { ok: false, error }
  return {
    ok: true,
    plan: { action: name, args, label: def.label, risk: def.risk, gates: def.gates, reversible: def.reversible, preview: def.preview(args, item, env) },
  }
}

const iso = () => new Date().toISOString()

/**
 * Run an approved plan through the host (the workspace or the composer).
 * host: { item, save(next), run({ only }), cancelRun(), navigate(to),
 *         exportPdf(), startResearch(body), latest() }
 * Returns { ok, message, undo?: { action, args } } — undo is itself a plan
 * proposal, so undoing goes through the same checks.
 */
export async function applyAction(host, plan) {
  const item = host.latest?.() ?? host.item
  const again = planAction(item, { action: plan.action, args: plan.args }, host.env ?? {})
  if (!again.ok) return { ok: false, message: again.error }
  const { args } = plan
  switch (plan.action) {
    case 'updateField': {
      const before = str(item?.[args.field])
      const origin = item?.provenance?.[args.field] ?? null
      // Who wrote it (provenance.js): the AI, or the AI then you, if you changed the draft before applying.
      await host.updateField(args.field, args.value, { by: plan.edited ? 'ai-edited' : 'ai', via: plan.via ?? 'copilot' })
      return { ok: true, message: `${COPILOT_FIELDS[args.field]} updated.`, undo: before.trim() ? { action: 'updateField', args: { field: args.field, value: before, origin } } : { action: 'restoreEmpty', args: { field: args.field } } }
    }
    case 'runAnalysis': host.run(); return { ok: true, message: 'The analysis has started.' }
    case 'retryStage': host.run({ only: [args.stage] }); return { ok: true, message: `Stage ${STAGE_KEYS.indexOf(args.stage) + 1} is running again.` }
    case 'cancelRun': host.cancelRun(); return { ok: true, message: 'Stopping the analysis.' }
    case 'addEvidenceDraft': {
      const entry = {
        id: `ev_c_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        source: 'llm', confirmedAt: null, url: null, draftedBy: 'copilot',
        claim: str(args.claim).trim(), howToCheck: str(args.howToCheck).trim() || null, addedAt: iso(),
      }
      const p = item.stage5.pillars[args.pillar]
      await host.save({ ...item, stage5: { ...item.stage5, pillars: { ...item.stage5.pillars, [args.pillar]: { ...p, evidence: [...(Array.isArray(p.evidence) ? p.evidence : []), entry] } } }, updatedAt: iso() })
      return { ok: true, message: `Draft added to ${args.pillar}. It does not count until you replace or confirm it.`, undo: { action: 'rejectDraft', args: { pillar: args.pillar, id: entry.id } } }
    }
    case 'startResearch': await host.startResearch({ pillars: args.pillars, ...(args.queries ? { queries: args.queries } : {}) }); return { ok: true, message: 'Web research started. Drafts will appear on the pillars.' }
    case 'navigate': host.navigate(args.to, args); return { ok: true, message: `Opened ${args.to}.` }
    case 'exportPdf': await host.exportPdf(); return { ok: true, message: 'The PDF is being made.' }
    case 'generateImage': {
      if (typeof host.generateImages !== 'function') return { ok: false, message: 'Images can be made from the .0 panel only.' }
      const a = normalizeImageArgs(args)
      const r = await host.generateImages({ prompt: a.prompt, aspect_ratio: a.aspect_ratio, count: a.count, sprintId: item?.id ?? null })
      const n = r.images?.length ?? 0
      return {
        ok: n > 0, images: r.images ?? [], quota: r.quota ?? null,
        message: r.message ?? `${n} image${n === 1 ? '' : 's'} made. They are AI-generated and not saved yet; open one to save it to Media.`,
      }
    }
    case 'createSprint': {
      // outputs: only the path you approved at Do it for me's "Approve the path" (CP-15).
      const outputs = Array.isArray(args.outputs) ? args.outputs.filter((k) => typeof k === 'string') : null
      const sprintId = await host.createSprint({ title: str(args.title).trim(), problemStatement: str(args.problemStatement).trim(), outputs })
      return { ok: true, message: 'The project is created.', sprintId }
    }
    case 'writeQuestions':
    case 'draftDiscovery': {
      const field = plan.action === 'writeQuestions' ? 'followUpQuestions' : 'problemDiscovery'
      const before = str(item?.[field])
      const r = plan.action === 'writeQuestions' ? await host.generateQuestions() : await host.generateDiscovery(str(args.context))
      if (!r?.ok) return { ok: false, message: r?.message ?? 'The model returned nothing.' }
      const origin = item?.provenance?.[field] ?? null
      return { ok: true, message: `${COPILOT_FIELDS[field]} written.`, undo: before.trim() ? { action: 'updateField', args: { field, value: before, origin } } : { action: 'restoreEmpty', args: { field } } }
    }
    case 'runIntentDiscovery': {
      const before = str(item?.intentDiscovery)
      const origin = item?.provenance?.intentDiscovery ?? null
      const r = await host.generateIntentDiscovery()
      const undo = before.trim() ? { action: 'updateField', args: { field: 'intentDiscovery', value: before, origin } } : { action: 'restoreEmpty', args: { field: 'intentDiscovery' } }
      if (!r?.ok) return { ok: false, message: r?.message ?? `Discovery finished ${r?.steps ?? 0} of ${r?.of ?? 'its'} steps.`, steps: r?.steps ?? 0, of: r?.of ?? null, undo: r?.steps ? undo : null }
      return { ok: true, message: `${COPILOT_FIELDS.intentDiscovery} written.`, steps: r.steps, of: r.of, undo }
    }
    case 'draftPeople': {
      const r = await host.draftPeople({ journeys: !!args?.journeys })
      const undo = r?.entryId ? { action: 'undoAgentChange', args: { entryId: r.entryId } } : null
      const n = (x, one, many) => `${x} ${x === 1 ? one : many}`
      const made = [r?.personas ? `${n(r.personas, 'persona', 'personas')}, each with an empathy map` : '', r?.journeys ? n(r.journeys, 'journey map', 'journey maps') : ''].filter(Boolean)
      if (!made.length) return { ok: false, message: r?.problems?.join(' ') || 'The model wrote no new persona.', personas: 0, journeys: 0, undo }
      return { ok: true, message: `${made.join(', and ')} drafted. They wait for you in Review.${r.problems?.length ? ` ${r.problems.join(' ')}` : ''}`, personas: r.personas ?? 0, journeys: r.journeys ?? 0, undo }
    }
    default: return { ok: false, message: 'Unknown action.' }
  }
}

/**
 * Undo an applied action. Undo steps are deliberately narrow: restore a
 * field's previous text, or mark a Copilot draft rejected (nothing is deleted).
 */
export async function undoAction(host, undo) {
  const item = host.latest?.() ?? host.item
  if (undo.action === 'updateField') { await host.updateField(undo.args.field, undo.args.value, { restore: undo.args.origin ?? null }); return { ok: true, message: 'Restored the previous text.' } }
  // A .0 change recorded by the project (agentUndoStore): what .0 added goes; what you changed since stays.
  if (undo.action === 'undoAgentChange') { await host.undoAgentChange(undo.args.entryId); return { ok: true, message: 'Removed what .0 drafted.' } }
  if (undo.action === 'restoreEmpty') { await host.updateField(undo.args.field, '', { restore: null }); return { ok: true, message: 'Restored the empty field.' } }
  if (undo.action === 'rejectDraft') {
    const p = item?.stage5?.pillars?.[undo.args.pillar]
    if (!p) return { ok: false, message: 'That pillar is gone.' }
    const evidence = (p.evidence ?? []).map((e) => (e?.id === undo.args.id && e.draftedBy === 'copilot' ? { ...e, rejectedAt: iso() } : e))
    await host.save({ ...item, stage5: { ...item.stage5, pillars: { ...item.stage5.pillars, [undo.args.pillar]: { ...p, evidence } } }, updatedAt: iso() })
    return { ok: true, message: 'The draft is marked rejected.' }
  }
  return { ok: false, message: 'This cannot be undone.' }
}
