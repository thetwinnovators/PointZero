// src/pointzero/views/copilot/doitStore.js — Do it for me, the running part
// (Copilot update §4; clarify-first §4 of the unattended update).
//
// Two layers (§4.2):
//  - execution: every step that changes something runs through the action
//    registry (planAction → applyAction) against the page's own functions,
//    so it is validated, logged and, where possible, undoable, exactly as a
//    person's click would be;
//  - presentation: the Copilot cursor glides to the control the step uses
//    (by its manifest anchor), clicks with a ripple and types at a human
//    pace. If the control is not on screen, Copilot says what it is doing in
//    words and logs help drift; the work is the same either way.
//
// The session is one state machine (core/copilot/doit.js: reduce). Esc and
// End stop it after the step in progress; a person using the page pauses
// it. After every step the session is saved on the sprint (DF-11) and the
// audit log gets the step, its inputs and who approved it (DF-12).

import { manifest } from '../../manifest/index.js'
import {
  taskFor, fillFromRequest, nextQuestions, answer, assumeTheRest, sufficient, buildPlan, newSession, reduce,
  overLimit, storedSessions, completedSessionCount, trustLevel, statementMessages, parseStatement, discoveryContext,
  assumptionsFrom, projectContextFrom, JUST_START_RE, DOIT_RE, MAX_ROUNDS, TERMINAL, IN_CONTROL, unattendedPolicy, defaultPreauth, replayTour, peopleOnPath,
} from '../../core/copilot/doit.js'
import { newReviewItem, addReviewItems } from '../../core/review.js'
import { showToast } from '../../ui/toastStore.js'
import { planAction, applyAction, undoAction, COPILOT_FIELDS } from '../../core/copilot/actions.js'
import { getCopilotHost, setPanelOpen, postToCopilot } from '../../core/copilot/host.js'
import { explainVerdict } from '../../core/copilot/engine.js'
import { stageStates, needsWork, PHASE_LABELS } from '../../core/sprintFlow.js'
import { STAGES as PROJECT_STAGES } from '../../core/stages.js'
import { STAGE_HOME } from '../../core/navigation.js'
import { removeOutput, addOutput, removalEffect } from '../../core/pathBuilder.js'
import { STAGE_KEYS } from '../../core/stageMeta.js'
import { PILLAR_NAMES } from '../../core/pillars.js'
import { isDetailed, STATEMENT_MIN } from '../../core/newSprint.js'
import { addAssumptions } from '../../core/assumptions.js'
import { loadItems } from '../../core/storage.js'
import { auditCopilot, uploadAttachment, listAttachments } from '../../core/api.js'
import { ATTACHMENTS_CHANGED } from '../../core/fileKnowledge.js'
import { addDiscoveryEvidence, checkEvidence } from '../../core/evidenceOps.js'
import { computeCompositeScore } from '../../core/shared.js'
import { OWNER } from '../../core/team.js'
import { scenarioFor, evidenceItems } from '../../core/copilot/scenarios.js'
import { refreshHealth } from '../../lib/llm/health.js'
import { streamChat } from '../../lib/llm/ollama.js'
import { OLLAMA_CONFIG } from '../../lib/llm/ollamaConfig.js'
import { locate, waitFor, startTour, reducedMotion } from './guideStore.js'
import { openEditPath, closeEditPath } from '../path/editPath.js'
import { getTrustSetting } from '../../core/copilot/trustSetting.js'
import { canTailor, tailorMessages, parseTailored, applyTailored, bankProbes, withBank } from '../../core/copilot/tailorQuestions.js'
import { pathForDoit, proposedOutputs, analysisLabel } from '../../core/copilot/doitPath.js'
import { CONTINUE_TASK, remainingWork, continuePlanOpts, continueContext, nothingLeftText } from '../../core/copilot/doitContinue.js'

// No Instant speed (user, 2026-12-18: "Nothing should be silent or hidden"): the
// cursor always moves, clicks and types where you can follow it. Tests alone
// run without the pauses.
export const SPEEDS = { slow: { glide: 1100, type: 5000 }, normal: { glide: 650, type: 3000 }, fast: { glide: 300, type: 1200 } }
const TIMING = { ...SPEEDS, ...(import.meta.env?.MODE === 'test' ? { instant: { glide: 0, type: 0 } } : {}) }
const SPEED_KEY = 'pz_copilot_speed'
const readSpeed = () => { try { const v = localStorage.getItem(SPEED_KEY); return SPEEDS[v] ? v : 'normal' } catch { return 'normal' } }

const blankCursor = { visible: false, x: 0, y: 0, caption: '', ripple: 0 }
let state = { session: null, questions: [], tailoring: false, health: null, exclude: [], cursor: blankCursor, speed: readSpeed(), showSummary: false, notice: null, preauth: null, typing: false, prefill: null, runMode: 'unattended' }
// Review items made before the sprint exists (or while it cannot be saved), saved with the next step.
let reviewBuffer = []
const listeners = new Set()
const emit = () => { for (const fn of listeners) fn(state) }
const set = (patch) => { state = { ...state, ...patch }; emit() }

export function subscribeDoIt(fn) { listeners.add(fn); fn(state); return () => listeners.delete(fn) }
export function getDoIt() { return state }

let nav = { navigate: () => {} }
/** The control layer hands over the router's navigate (paths) once mounted. */
export function configureDoIt(n) { nav = { ...nav, ...n } }

/** Test hook: start from a clean slate. */
export function _resetDoIt() { tailorAbort?.abort(); epoch += 1; state = { session: null, questions: [], tailoring: false, health: null, exclude: [], cursor: blankCursor, speed: 'normal', showSummary: false, notice: null, preauth: null, typing: false, prefill: null, runMode: 'unattended' }; typingStopped = true; looping = false; reviewBuffer = []; emit() }

/** The task of the session in progress: a new project, or finishing the open one. */
const task = () => taskFor(manifest, session()?.task ?? 'task.new-sprint')
const taskOf = (id) => taskFor(manifest, id ?? 'task.new-sprint')
const session = () => state.session
function dispatch(event) {
  const before = state.session
  const next = reduce(before, event)
  if (next !== before) set({ session: next })
  return next
}

function audit(action, outcome, args, detail) {
  const s = session()
  auditCopilot({ sprintId: s?.sprintId ?? null, action: `doit.${action}`, outcome, args: args ?? null, detail: detail ?? null })
}

// ── Clarify-first ────────────────────────────────────────────────────────────

/**
 * Start Do it for me from a request (the composer's Do it for me, /do, or a
 * "Start a research on…" message). Asks only what is missing (CF-1, CF-2).
 */
export async function startDoIt({ request, research } = {}) {
  const t = taskOf('task.new-sprint')
  if (!t) return
  if (session() && IN_CONTROL.has(session().state)) { set({ notice: '.0 is already working on a task. End it first.' }); return }
  const host = getCopilotHost()
  const context = host?.kind === 'sprint' ? host.latest()?.projectContext : null
  // What is already in the composer is the request (user, 2026-12-02): Copilot
  // neither asks for it again nor rewrites it.
  const typed = host?.kind === 'composer' ? String(host.composer?.()?.problemStatement ?? '').trim() : ''
  if (!String(request ?? '').trim() && typed) request = typed
  // A request ("Start a research about…") is not a statement: that one Copilot still writes.
  const ownStatement = !!typed && !DOIT_RE.test(typed) && isDetailed(typed)
  let known = fillFromRequest(t, request, { research, context })
  if (JUST_START_RE.test(String(request ?? ''))) known = assumeTheRest(t, known, request)
  set({ session: { ...newSession({ request, task: t, known }), ownStatement }, questions: [], health: null, exclude: [], showSummary: false, notice: null })
  setPanelOpen(true)
  audit('start', 'requested', { request: String(request ?? '').slice(0, 300) })
  await clarifyOrPlan()
}

let typingStopped = false

/**
 * Put answers into the questions card, for you to read, change and continue
 * (the prototype's sample answers). { [questionId]: { value } }. Nothing is
 * sent: the card's own Continue does that.
 */
export function fillAnswers(answers) {
  if (session()?.state !== 'clarifying' || !answers || typeof answers !== 'object') return
  set({ prefill: { at: Date.now(), answers } })
  audit('clarify', 'proposed', { questions: Object.keys(answers).length })
}

/** The cursor at a control, before a run has started (typeRequest). Returns the element or null. */
async function showAt(anchor, caption, click = false) {
  const el = await waitFor(() => locate(anchor), 2500)
  if (!el || typingStopped) return null
  el.scrollIntoView?.({ block: 'center', behavior: 'auto' })
  const r = el.getBoundingClientRect()
  set({ cursor: { ...state.cursor, visible: true, x: Math.round(r.left + Math.min(28, r.width / 2)), y: Math.round(r.top + Math.min(18, r.height / 2)), caption } })
  await sleep(speed().glide)
  if (click && !typingStopped) { set({ cursor: { ...state.cursor, ripple: state.cursor.ripple + 1 } }); await sleep(speed().glide ? 300 : 0) }
  return el
}

/**
 * .0 types a request into New project in front of you, then selects Let .0 do
 * it for me and runs as usual (user, 2026-12-18: "show the .0 cursor typing the
 * problem statement and simulate the process from end to end"). Esc stops it.
 */
export async function typeRequest({ title = '', statement = '' } = {}) {
  if (state.typing || (session() && IN_CONTROL.has(session().state))) { set({ notice: '.0 is already working on a task. End it first.' }); return }
  typingStopped = false
  set({ typing: true, notice: null })
  try {
    if (getCopilotHost()?.kind !== 'composer') {
      await showAt('shell.nav.new', 'Opening New project', true)
      nav.navigate('/')
      if (!await waitFor(() => getCopilotHost()?.kind === 'composer', 5000)) return
    }
    for (const [anchor, field, value, words] of [
      ['home.composer.title', 'title', title, 'Typing the project name'],
      ['home.composer.statement', 'problemStatement', statement, 'Typing the problem statement'],
    ]) {
      if (!value || typingStopped) continue
      await showAt(anchor, words)
      const n = Math.min(60, value.length)
      for (let i = 1; i <= n && !typingStopped; i++) {
        getCopilotHost()?.typeField?.(field, value.slice(0, Math.round((value.length * i) / n)))
        await sleep(speed().type / n)
      }
      if (typingStopped) return
      await act('updateField', { field, value })
      await waitFor(() => getCopilotHost()?.composer?.()?.[field] === value, 3000)
    }
    if (typingStopped) return
    await showAt('home.composer.do-it', 'Selecting Let .0 do it for me', true)
  } catch (e) {
    set({ notice: `.0 could not type the request: ${e?.message ?? e}` })
    typingStopped = true
  } finally {
    const go = !typingStopped
    set({ typing: false, cursor: { ...state.cursor, visible: false } })
    if (go) await startDoIt({ request: statement, research: false })
  }
}

/**
 * "Do it for me", "take over", "finish this project" with a project open:
 * Copilot takes over the rest of it. The plan holds only what is still to
 * do on the project's saved path (core/copilot/doitContinue.js); the gates,
 * trust levels, review queue and both modes are the same as for a new project.
 */
export async function startContinue({ request = '' } = {}) {
  if (session() && IN_CONTROL.has(session().state)) { set({ notice: '.0 is already working on a task. End it first.' }); return }
  const t = taskOf(CONTINUE_TASK)
  const host = getCopilotHost()
  const item = host?.kind === 'sprint' ? host.latest() : null
  if (!t || !item) { set({ notice: 'Open a project first.' }); return }
  const work = remainingWork(item, { running: host.env?.running })
  if (!work.ok || !work.todo.length) { set({ notice: work.ok ? nothingLeftText(work) : work.reason }); return }
  let known = fillFromRequest(t, request, { research: item.researchSettings?.enabled ? true : undefined, context: item.projectContext })
  // No evidence step on this path: there is nothing to ask about web research.
  if (!work.research) known = { ...known, webResearch: { value: 'No', origin: 'path' } }
  if (JUST_START_RE.test(String(request ?? ''))) known = assumeTheRest(t, known, request)
  set({ session: { ...newSession({ request, task: t, known }), sprintId: item.id }, questions: [], health: null, exclude: [], showSummary: false, notice: null })
  setPanelOpen(true)
  audit('start', 'requested', { request: String(request ?? '').slice(0, 300), task: CONTINUE_TASK, todo: work.todo })
  await clarifyOrPlan()
}

async function clarifyOrPlan() {
  const t = task()
  let s = session()
  if (sufficient(t, s.known)) { await makePlan(); return }
  dispatch({ type: 'round' })
  set({ prefill: null })
  let questions = nextQuestions(t, s.known, s.request)
  if (s.tailored === undefined) {
    // First round: the model fits the questions to this request, or says it is clear (tailorQuestions.js).
    const topic = s.known.problem?.value ?? ''
    const tailored = canTailor(topic, questions) ? await tailor(topic, questions) : null
    if (session()?.id !== s.id || session().state !== 'clarifying') return
    s = { ...session(), tailored }
    set({ session: s, tailoring: false })
    if (tailored?.clear) {
      // A clear request is not questioned (user, 2026-12-02): what it implies is assumed, and listed for review.
      set({ session: { ...s, clear: true, known: assumeTheRest(t, s.known, s.request, tailored) } })
      audit('clarify', 'clear')
      await makePlan()
      return
    }
    // The problem questions come from the discovery bank, one from each of what, who, when,
    // where and why or how (user, 2026-12-18): in the model's words for this request where
    // it wrote them, as written where it did not.
    questions = applyTailored(questions, { fit: tailored?.fit ?? {}, probes: withBank(tailored?.probes ?? [], bankProbes(topic, questions)) })
  } else if (s.tailored) {
    questions = applyTailored(questions, { fit: s.tailored.fit, probes: [] })
  }
  set({ questions })
}

let tailorAbort = null
/** Ask the local model to fit the questions. null when it fails or takes too long: the declared questions are used. */
async function tailor(topic, questions) {
  tailorAbort?.abort()
  const ctrl = new AbortController()
  tailorAbort = ctrl
  const timer = setTimeout(() => ctrl.abort(), 30000)
  set({ questions: [], tailoring: true })
  let text = ''
  try {
    for await (const chunk of streamChat(tailorMessages(topic, questions), { signal: ctrl.signal, format: 'json', temperature: 0.4, num_predict: 900 })) text += chunk
  } catch { return null } finally { clearTimeout(timer); if (tailorAbort === ctrl) tailorAbort = null }
  if (ctrl.signal.aborted) return null
  const r = parseTailored(text, questions)
  return r.ok ? r : null
}

/** "Ask the declared questions instead": stop fitting them. */
export function skipTailoring() { tailorAbort?.abort() }

/**
 * Answers for this round: { [inputId]: { value } | { assume: true } | { skip: true } }.
 * justStart: assume the rest (CF-8). After the second round, the rest is
 * assumed and listed; only the problem itself is never assumed.
 */
export async function answerQuestions(answers = {}, { justStart = false } = {}) {
  const t = task()
  let s = session()
  if (!s || s.state !== 'clarifying') return
  let known = s.known
  for (const [id, a] of Object.entries(answers)) known = answer(t, known, id, a, s.request, s.tailored)
  if (justStart || s.round >= MAX_ROUNDS) known = assumeTheRest(t, known, s.request, s.tailored)
  s = { ...s, known }
  set({ session: s })
  audit('clarify', 'answered', Object.fromEntries(Object.entries(known).map(([k, v]) => [k, v.origin])))
  await clarifyOrPlan()
  // The last question's button is Create project & continue (user, 2026-12-18): no plan
  // screen in between; .0 creates the project and opens its overview.
  const n = session()
  if (n?.state === 'awaiting-approval' && n.task !== CONTINUE_TASK && !n.sprintId) await createProject()
}

// ── The plan ─────────────────────────────────────────────────────────────────

/**
 * What the plan is built from, besides the answers: for a new project the
 * proposed path; for the open one, what is still to do on its saved path,
 * read from the project as it is now.
 */
function planOptsFor(s) {
  if (s.task !== CONTINUE_TASK) return { keepStatement: !!s.ownStatement, path: pathForDoit(s.known, s.outputs), scenario: scenarioOf(s)?.key ?? null }
  const host = sprintHostFor(s)
  const work = host ? remainingWork(host.latest(), { running: host.env?.running }) : null
  return work?.ok ? continuePlanOpts(task(), work) : { done: (task()?.steps ?? []).map((x) => x.id), notes: [work?.reason ?? 'Open the project first.'] }
}
/** The sample request with files this session runs, if it is one (core/copilot/scenarios.js). */
const scenarioOf = (s) => scenarioFor(s?.request) ?? scenarioFor(s?.known?.problem?.value)
const sprintHostFor = (s) => { const h = getCopilotHost(); return h?.kind === 'sprint' && h.latest()?.id === s?.sprintId ? h : null }

async function makePlan() {
  const items = await loadItems().catch(() => [])
  const trustSetting = getTrustSetting()
  const trust = trustLevel(completedSessionCount(items), trustSetting)
  const planOpts = planOptsFor(session())
  const s = { ...session(), planOpts }
  set({ session: s })
  const plan = buildPlan(task(), s.known, { trust, trustSetting, model: OLLAMA_CONFIG.model, exclude: state.exclude, ...planOpts })
  dispatch({ type: 'plan', plan, known: s.known })
  set({ preauth: defaultPreauth(plan, s.known) })
  set({ questions: [] })
  checkHealth()
}

/** DF-14: the model must answer before Copilot starts, so it does not fail half way. */
async function checkHealth() {
  set({ health: { state: 'checking' } })
  const h = await refreshHealth().catch((e) => ({ state: 'no-instance', message: String(e?.message ?? e) }))
  set({ health: h })
  return h
}
export const recheckHealth = checkHealth

/** Edit plan: leave optional steps out (and what depends on them). */
export function setExcluded(ids) {
  const s = session()
  if (!s || s.state !== 'awaiting-approval') return
  set({ exclude: ids })
  const planOpts = s.planOpts ?? { keepStatement: !!s.plan.keepStatement, path: s.plan.path ?? null }
  dispatch({ type: 'replan', plan: buildPlan(task(), s.known, { trust: s.plan.trust, trustSetting: s.plan.trustSetting, model: s.plan.model, exclude: ids, ...planOpts }) })
}

/**
 * The outcomes, before the run starts (user, 2026-12-18: ".0 should ask if you
 * would like to add or remove an outcome"). `change`: { add: key } or
 * { remove: key }; removing one also removes what needs it, and says so.
 */
export function changeOutcomes(change) {
  const s = session()
  if (!s || s.state !== 'awaiting-approval' || s.task === CONTINUE_TASK) return
  const now = s.plan?.path?.outputs ?? proposedOutputs(s.known)
  let outputs = now
  let note = null
  if (change?.add) outputs = addOutput(now, change.add)
  if (change?.remove) {
    const effect = removalEffect(now, change.remove)
    outputs = removeOutput(now, change.remove, { confirmed: true })
    if (!outputs.length) { set({ session: { ...s, outcomeNote: 'Keep at least one outcome.' } }); return }
    note = effect.confirm ? effect.text : null
  }
  const planOpts = { ...(s.planOpts ?? {}), keepStatement: !!s.ownStatement, path: pathForDoit(s.known, outputs) }
  set({ session: { ...s, outputs, planOpts, outcomeNote: note } })
  audit('outcomes', change?.add ? 'added' : 'removed', { key: change?.add ?? change?.remove })
  dispatch({ type: 'replan', plan: buildPlan(task(), s.known, { trust: s.plan.trust, trustSetting: s.plan.trustSetting, model: s.plan.model, exclude: state.exclude, ...planOpts }) })
}

export function cancelPlan() {
  tailorAbort?.abort()
  dispatch({ type: 'stop', reason: 'cancelled' })
  audit('plan', 'cancelled')
  set({ session: null, questions: [], tailoring: false })
}

/** The limits you set on the pre-authorization screen, kept when the plan is redone. */
const pickLimits = (p) => (p ? { maxMinutes: p.maxMinutes, maxSteps: p.maxSteps, maxModelCalls: p.maxModelCalls } : {})

/** Start (Watch me) or Walk me through it (dry run, DF-17). */
/** The pre-authorization screen (UA-1): what an unattended run may do without asking. */
export function setPreauth(patch) { set({ preauth: { ...state.preauth, ...patch } }) }

/** Watch me or Run unattended, for the plan and the resume point. Run unattended is the default (user, 2026-12-18). */
export function setRunMode(mode) { if (mode === 'watch' || mode === 'unattended') set({ runMode: mode }) }

/**
 * Create project & continue (user, 2026-12-18): .0 sets the project up in front
 * of you, the cursor clicking and typing as usual, up to the first checkpoint:
 * the overview, with Path: Select an outcome open. Your click approves the
 * path proposed for now (you change it in that panel) and lets .0's draft of the
 * problem statement, if it wrote one, be used provisionally: it waits for you in
 * Review. Nothing else is pre-authorized; the run then waits for you to resume.
 */
export async function createProject() {
  const s = session()
  if (!s || s.state !== 'awaiting-approval' || s.task === CONTINUE_TASK || s.sprintId) return
  const h = state.health?.state === 'ok' ? state.health : await checkHealth()
  if (h?.state !== 'ok' || session()?.id !== s.id) return
  const pre = { ...defaultPreauth(s.plan, s.known), allow: ['approve-path'], provisional: ['problem-statement'], research: false }
  dispatch({ type: 'start', mode: 'unattended', preauth: pre, setup: true })
  audit('plan', 'approved', { mode: 'create', steps: s.steps.filter((x) => x.status === 'pending').map((x) => x.id) }, 'you: Create project & continue')
  runLoop()
}

/** The path saved on the project, when it differs from the one the plan was made with. */
function changedPath(s) {
  const item = sprintHostFor(s)?.latest()
  const saved = Array.isArray(item?.desiredOutputs) ? item.desiredOutputs.map((o) => (typeof o === 'string' ? o : o?.key)).filter(Boolean) : null
  const now = s.plan?.path?.outputs ?? []
  if (!saved?.length || (saved.length === now.length && saved.every((k) => now.includes(k)))) return null
  return saved
}

export async function approvePlan({ mode = 'watch' } = {}) {
  let s = session()
  if (!s || s.state !== 'awaiting-approval') return
  // Resuming a new project after its checkpoint: the path you saved there is the one
  // the rest of the run follows (the analysis runs only the stages it needs).
  if (s.sprintId && s.task !== CONTINUE_TASK) {
    const outputs = changedPath(s)
    if (outputs) {
      const finished = s.steps.filter((x) => x.status !== 'pending')
      const path = pathForDoit(s.known, outputs)
      const planOpts = { ...(s.planOpts ?? {}), path, done: finished.map((x) => x.id) }
      const rest = buildPlan(task(), s.known, { trust: s.plan.trust, trustSetting: s.plan.trustSetting, model: s.plan.model, exclude: state.exclude, ...planOpts })
      s = { ...s, planOpts, outputs, plan: { ...rest, path, steps: [...finished, ...rest.steps] }, steps: [...finished, ...rest.steps] }
      set({ session: s, preauth: { ...defaultPreauth({ ...rest }, s.known), ...pickLimits(state.preauth) } })
      audit('outcomes', 'saved on the project', { outputs })
    }
    closeEditPath()
  }
  if (mode !== 'dry') {
    const h = state.health?.state === 'ok' ? state.health : await checkHealth()
    if (h?.state !== 'ok') return
  }
  dispatch({ type: 'start', mode, preauth: mode === 'unattended' ? { ...state.preauth } : null })
  audit('plan', s.sprintId && s.task !== CONTINUE_TASK ? 'resumed' : 'approved', { mode, steps: s.steps.filter((x) => x.status === 'pending').map((x) => x.id) }, 'you')
  // Finishing an open project: what Copilot assumed goes on its ledger now (CF-4).
  const h = s.task === CONTINUE_TASK && mode !== 'dry' ? sprintHostFor(s) : null
  const ledger = h ? assumptionsFrom(task(), s.known).filter((a) => !(h.latest()?.copilotAssumptions ?? []).some((x) => x.id === a.id)) : []
  if (ledger.length) await h.saveCopilot(addAssumptions(h.latest(), ledger))
  runLoop()
}

// ── Gates, pauses, stop ──────────────────────────────────────────────────────

/**
 * A decision card's answer: approve (with edits) or skip (DF-5). `changes`
 * ({ field: text }) are your edits to what Copilot wrote earlier in the
 * session (user, 2026-12-02: a gate is where you and Copilot work on it
 * together). They are saved first, as Copilot's draft edited by you, through
 * the same path as any Copilot write, whichever way you decide; Copilot
 * continues from your version. Returns { ok, message } so the card can say
 * when an edit could not be saved (and Copilot then waits).
 */
export async function gateDecision(decision, edits = null, changes = null) {
  const s = session()
  if (!s || s.state !== 'awaiting-gate') return { ok: false, message: '.0 is not waiting for you.' }
  const step = s.steps[s.cursor]
  const host = getCopilotHost()
  const live = generatedContent(s)
  for (const [field, value] of Object.entries(changes ?? {})) {
    const was = live.find((c) => c.field === field)
    if (!was || String(value) === was.value) continue
    try {
      await act('updateField', { field, value: String(value) }, { edited: true })
      audit(step.id, 'edited', { field }, 'you')
    } catch (e) {
      return { ok: false, message: `${COPILOT_FIELDS[field] ?? field} could not be saved: ${e?.message ?? e}` }
    }
    if (host?.kind === 'composer' && !await waitFor(() => getCopilotHost()?.composer?.()?.[field] === String(value), 3000)) {
      return { ok: false, message: `${COPILOT_FIELDS[field] ?? field} did not reach the page. Try again.` }
    }
  }
  if (session()?.state !== 'awaiting-gate') return { ok: false, message: 'The session ended while your edits were saved.' }
  if (decision === 'approve') { dispatch({ type: 'approve', edits }); audit(step.id, 'approved', edits ? { edited: true } : null, 'you') }
  else if (decision === 'skip') { dispatch({ type: 'skip' }); audit(step.id, 'skipped', null, 'you') }
  persist()
  runLoop()
  return { ok: true, message: null }
}

/** The fields each step writes, so a decision card can offer them for editing. */
const WRITES = {
  'draft-statement': ['title', 'problemStatement'],
  'write-questions': ['followUpQuestions'],
  'draft-discovery': ['problemDiscovery'],
  'intent-discovery': ['intentDiscovery'],
}

/**
 * What Copilot has written so far in this session and you can still change:
 * [{ field, label, value }], read from the page as it is now, so a change you
 * made on the page shows here too.
 */
export function generatedContent(s) {
  const host = getCopilotHost()
  const item = host?.kind === 'sprint' && host.latest()?.id === s?.sprintId ? host.latest() : null
  const draft = host?.kind === 'composer' ? host.composer?.() ?? null : null
  const out = []
  for (const st of s?.steps ?? []) {
    if (st.status !== 'done') continue
    for (const field of WRITES[st.id] ?? []) {
      const value = item ? item[field] : draft ? draft[field] : null
      if (typeof value === 'string' && value.trim() && !out.some((c) => c.field === field)) out.push({ field, label: COPILOT_FIELDS[field], value })
    }
  }
  return out
}

/** The person used the page while Copilot was working (DF-7). */
export function pauseDoIt(message) {
  const s = session()
  if (s?.state !== 'running') return
  dispatch({ type: 'interrupt', message })
  audit('control', 'paused', null, message)
}

export function resumeDoIt() { dispatch({ type: 'resume' }); runLoop() }
export function retryStep() { dispatch({ type: 'retry' }); runLoop() }
export function skipStep() { const s = session(); audit(s?.steps[s.cursor]?.id ?? 'step', 'skipped', null, 'you'); dispatch({ type: 'skip' }); persist(); runLoop() }
export function extendLimit() { dispatch({ type: 'extend' }); runLoop() }
export function takeOver() { dispatch({ type: 'take-over' }); finish() }

/** Esc or End Do it for me (DF-6): stop after the step in progress, from any state. */
export function stopDoIt(by = 'button') {
  if (state.typing) { typingStopped = true; set({ typing: false, cursor: { ...state.cursor, visible: false } }); return }
  const s = session()
  if (!s || TERMINAL.has(s.state)) return
  if (s.state === 'clarifying' || s.state === 'awaiting-approval') { cancelPlan(); return }
  const n = dispatch({ type: 'stop', by, reason: by })
  audit('control', 'stop', null, by)
  if (n.state === 'stopped') finish()
}

/** Pick up a stopped session saved on this sprint (DF-11). */
export function resumeStored(record) {
  if (!record || (session() && IN_CONTROL.has(session().state))) return
  const base = { ...newSession({ request: record.request, task: taskOf(record.task), known: record.known ?? {} }), ...record, log: record.log ?? [], executed: 0, extendedMs: 0, extendedSteps: 0, pause: null }
  const n = reduce({ ...base, state: 'stopped' }, { type: 'resume-session' })
  if (n.state !== 'running') return
  set({ session: { ...n, startedAt: new Date().toISOString() }, showSummary: false })
  setPanelOpen(true)
  audit('control', 'resumed', { from: n.steps[n.cursor]?.id }, 'you')
  runLoop()
}

export function closeSummary() { set({ showSummary: false, session: null }) }

/**
 * Teach-back (Copilot update §6.1, UA-12): replay the finished run as a
 * guided tour you step through. Nothing runs; the tour only shows.
 */
export function replayRun(s = session()) {
  const tour = replayTour(s, manifest.components)
  if (!tour) return false
  audit('replay', 'started', { steps: tour.steps.length }, 'you')
  startTour(tour)
  return true
}

export function setSpeed(speed) {
  if (!TIMING[speed]) return
  try { localStorage.setItem(SPEED_KEY, speed) } catch { /* per-viewer convenience only */ }
  set({ speed })
}

/** Undo a reversible step from the summary (DF-13). */
export async function undoStep(stepId) {
  const s = session()
  const step = s?.steps.find((x) => x.id === stepId)
  const host = getCopilotHost()
  if (!step?.undo || !host) return
  if (host.kind === 'sprint' && host.latest()?.id !== s.sprintId) { set({ notice: 'Open the project this session worked on to undo its steps.' }); return }
  const r = await undoAction(host, step.undo)
  audit(stepId, r.ok ? 'undone' : 'failed', step.undo.args, r.message)
  set({ session: { ...s, steps: s.steps.map((x) => (x.id === stepId ? { ...x, undo: null, result: r.ok ? `${x.result ?? ''} Undone.`.trim() : x.result } : x)) }, notice: r.message })
  persist()
}

function finish() {
  set({ cursor: blankCursor, showSummary: true })
  persist()
  const s = session()
  if (s?.mode === 'unattended') {
    // UA-9: say so in the app (OS notifications are off by default and not built).
    const queued = s.steps.filter((x) => x.status === 'queued').length
    showToast(s.state === 'completed'
      ? { severity: 'success', title: 'The unattended run finished', body: 'Everything it made is pending your review.', durationMs: 10000 }
      : { severity: 'warning', title: '.0 is waiting for you', body: `${queued ? `${queued} ${queued === 1 ? 'decision' : 'decisions'} and ` : ''}its work are in Review.${s.limitMessage ? ` ${s.limitMessage}` : ''}`, durationMs: 12000 })
  }
  audit('control', session()?.state ?? 'ended', { done: session()?.steps.filter((x) => x.status === 'done').length })
}

// ── Saving (DF-11) ───────────────────────────────────────────────────────────

let pendingSave = false
async function persist() {
  const s = session()
  const host = getCopilotHost()
  if (!s?.sprintId || s.mode === 'dry') return
  if (host?.kind !== 'sprint' || host.latest()?.id !== s.sprintId || host.env?.running) { pendingSave = true; return }
  pendingSave = false
  const item = host.latest()
  const withReview = reviewBuffer.length ? addReviewItems(item, reviewBuffer.map((r) => ({ ...r, sessionId: s.id }))) : item
  reviewBuffer = []
  await host.saveCopilot({ copilotSessions: storedSessions(item.copilotSessions, s), reviewItems: withReview.reviewItems ?? item.reviewItems ?? [] })
}

/** Something for the person to review (unattended runs, §2.3). */
function queueReview(...items) { reviewBuffer.push(...items) }

/** A queued decision (a hard gate, or a soft one not pre-authorized). */
function decisionItem(s, step) {
  const info = gateInfo({ ...s, cursor: s.steps.indexOf(step) }) ?? {}
  return newReviewItem({
    id: `rv_${s.id}_${step.id}`, group: 'decision', kind: 'decision', stepId: step.id, sessionId: s.id, risk: 'high',
    title: info.title ?? step.label, what: `${info.proposes ?? step.does} The unattended run did not do this: it needs your decision.`,
    why: step.why, alternatives: info.alternatives ?? '', anchor: step.anchor, entity: step.entity,
  })
}

// ── Presentation: cursor, ripple, typing, narration ─────────────────────────

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
// Unattended runs have no cursor choreography (UA-12): narration only, at once.
// Every run shows its work at your speed, unattended ones too (user, 2026-12-18). With
// reduced motion the cursor jumps instead of gliding (HumanCursor), with the same pauses.
const speed = () => TIMING[state.speed] ?? SPEEDS.normal
const halted = () => { const st = session()?.state; return st !== 'running' }

function narrate(caption) { set({ cursor: { ...state.cursor, caption } }) }

/** Glide to a control. Returns the element, or null (narration only, drift logged). */
async function pointAt(anchor, entity, caption) {
  narrate(caption)
  if (!anchor) return null
  const el = await waitFor(() => locate(anchor, entity), 2500)
  if (!el) {
    set({ cursor: { ...state.cursor, visible: false, caption } })
    auditCopilot({ sprintId: session()?.sprintId ?? null, action: 'help.drift', outcome: 'missing-anchor', args: { anchor, entity }, detail: `Do it for me: ${caption}` })
    return null
  }
  el.scrollIntoView?.({ block: 'center', behavior: 'auto' })
  const r = el.getBoundingClientRect()
  set({ cursor: { ...state.cursor, visible: true, x: Math.round(r.left + Math.min(28, r.width / 2)), y: Math.round(r.top + Math.min(18, r.height / 2)), caption } })
  const ms = speed().glide
  if (ms && !halted()) await sleep(ms)
  return el
}

async function clickAt(anchor, entity, caption) {
  const el = await pointAt(anchor, entity, caption)
  if (el) { set({ cursor: { ...state.cursor, ripple: state.cursor.ripple + 1 } }); if (speed().glide) await sleep(300) }
  return el
}

/** Type a value into a field at a human pace (DF-3), then set it through the registry. */
async function typeInto(anchor, entity, field, value, caption, opts = {}) {
  const host = getCopilotHost()
  await pointAt(anchor, entity, caption)
  const total = speed().type
  if (total && host?.typeField && value.length > 1) {
    const steps = 24
    for (let i = 1; i < steps && !halted(); i++) {
      host.typeField(field, value.slice(0, Math.round((value.length * i) / steps)))
      await sleep(total / steps)
    }
  }
  await act('updateField', { field, value }, opts)
  // The composer keeps its fields in React state: wait until the page shows
  // the new value, or the next step (no pause between steps when unattended)
  // reads the old one.
  if (getCopilotHost()?.kind === 'composer') {
    if (!await waitFor(() => getCopilotHost()?.composer?.()?.[field] === value, 3000)) throw new StepError(`The ${field === 'title' ? 'title' : 'problem statement'} did not reach the page.`, { fix: 'Retry.' })
  }
}

// ── Execution through the registry ───────────────────────────────────────────

class StepError extends Error {
  constructor(message, { fix = null, canRetry = true } = {}) { super(message); this.fix = fix; this.canRetry = canRetry }
}

/** Plan and apply one registered action on the current page (validated, logged). */
async function act(action, args = {}, opts = {}) {
  const host = getCopilotHost()
  if (!host) throw new StepError('No page is open for .0 to work on.')
  const r = planAction(host.latest?.() ?? null, { action, args }, host.env ?? {})
  if (!r.ok) { auditCopilot({ sprintId: session()?.sprintId ?? null, action, outcome: 'refused', args, detail: r.error }); throw new StepError(r.error) }
  // Your edit at a decision card, typed in for you: Copilot's draft, edited by
  // you, never "AI" alone (provenance, Phase 5e fix).
  const out = await applyAction(host, opts.edited ? { ...r.plan, edited: true } : r.plan).catch((e) => ({ ok: false, message: String(e?.message ?? e) }))
  auditCopilot({ sprintId: session()?.sprintId ?? out.sprintId ?? null, action, outcome: out.ok ? 'applied' : 'failed', args: action === 'updateField' ? { field: args.field } : args, detail: `Do it for me${out.ok ? '' : `: ${out.message}`}` })
  if (!out.ok) throw new StepError(out.message)
  return out
}

const sprintHost = () => { const h = getCopilotHost(); return h?.kind === 'sprint' && h.latest()?.id === session()?.sprintId ? h : null }

async function needSprintHost() {
  const h = await waitFor(sprintHost, 8000)
  if (!h) throw new StepError('The project page did not open.', { fix: 'Open the project from Projects, then select Retry.' })
  return h
}

/**
 * Open a phase of the project the way a person would (user, 2026-12-18: "always
 * show the cursor clicking/navigating to the next screen"): the cursor goes to
 * the phase in the stage rail, or to its stage when that is closed, and clicks.
 */
async function goPhase(p, caption = null) {
  const h = await needSprintHost()
  // On the overview, the stage cards' page links (user, 2026-12-18: the cursor clicks
  // Upload documents in the Brief & files card).
  if (h.overview) {
    const words = caption ?? `Opening ${PHASE_LABELS[p] ?? 'the next page'}`
    const link = [...document.querySelectorAll('[data-pz-id="stage.card.output"]')].find((el) => !el.disabled && el.getAttribute('data-pz-entity-id')?.startsWith(`${p}:`))
    if (link) await clickAt('stage.card.output', link.getAttribute('data-pz-entity-id'), words)
    else narrate(words)
    h.navigate(p)
    await waitFor(() => sprintHost() && !sprintHost().overview && sprintHost().phase === p, 3000)
    return sprintHost() ?? h
  }
  if (h.phase !== p) {
    const stage = PROJECT_STAGES.find((st) => st.phases.includes(p))
    const words = caption ?? `Opening ${PHASE_LABELS[p] ?? stage?.label ?? 'the next page'}`
    if (locate('stage.rail.tab', p)) await clickAt('stage.rail.tab', p, words)
    else if (stage && locate('stage.rail.stage', stage.key)) await clickAt('stage.rail.stage', stage.key, words)
    else narrate(words)
    h.navigate(p)
    await waitFor(() => sprintHost()?.phase === p, 3000)
  }
  return sprintHost() ?? h
}

/**
 * While the analysis runs, follow the stage being generated (user, 2026-12-18:
 * "show the cursor ... generating the content"): open the page it writes to and
 * point at it, so you watch each result arrive. Returns a stop function.
 */
function followAnalysis() {
  let shown = null
  let busy = false
  const tick = async () => {
    if (busy || halted()) return
    const h = sprintHost()
    if (!h?.env?.running) return
    const now = stageStates(h.latest(), { running: h.env.running }).find((x) => x.state === 'running')
    if (!now || now.key === shown) return
    shown = now.key
    busy = true
    try {
      const [phase, part] = STAGE_HOME[now.key] ?? []
      if (phase) await goPhase(phase, `Opening ${PHASE_LABELS[phase] ?? 'the page'} to show ${now.label}`)
      const where = part && locate('stage.rail.part', `${phase}:${part}`) ? ['stage.rail.part', `${phase}:${part}`] : ['stage.rail.tab', phase]
      await pointAt(where[0], where[1], `Generating ${now.label}. It appears here as it is written.`)
    } catch { /* following is presentation only; the analysis carries on */ } finally { busy = false }
  }
  const timer = setInterval(tick, 1200)
  tick()
  return () => clearInterval(timer)
}

/** The steps that write on the page, so their text is followed as it arrives (followWriting). */
const WRITING_STEPS = new Set(['draft-statement', 'write-questions', 'draft-discovery', 'intent-discovery', 'run-analysis', 'upload-files'])
// Not the page: .0's own panel and banner, the prototype's guide, dialogs and toasts.
const NOT_PAGE = '[data-pz-guide], [data-pz-control-ui], aside[aria-label=".0"], [role="dialog"], [role="status"], [role="alert"]'

/**
 * Keep what .0 writes in view (user, 2026-12-18: "If generation happens below the
 * fold, scroll down automatically so the user can follow along. Nothing may run
 * silently or stay hidden"): while a step that writes runs, text the page adds
 * below or above the window is scrolled into view as it arrives, and the cursor
 * moves to it. Returns a stop function.
 */
export function followWriting() {
  if (typeof MutationObserver !== 'function' || typeof document === 'undefined') return () => {}
  let target = null
  let timer = null
  const pageEl = (n) => {
    const el = n?.nodeType === 3 ? n.parentElement : n
    if (!el?.closest || !el.closest('main') || el.closest(NOT_PAGE)) return null
    return el
  }
  const flush = () => {
    timer = null
    const el = target
    target = null
    if (!el?.isConnected || halted()) return
    const r = el.getBoundingClientRect()
    if (!r.height || (r.bottom <= window.innerHeight - 24 && r.top >= 0)) return
    el.scrollIntoView?.({ block: r.height > window.innerHeight ? 'end' : 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' })
    setTimeout(() => {
      if (!el.isConnected || halted()) return
      const b = el.getBoundingClientRect()
      set({ cursor: { ...state.cursor, visible: true, x: Math.round(b.left + Math.min(28, b.width / 2)), y: Math.round(Math.min(window.innerHeight - 48, Math.max(16, b.bottom - 16))) } })
    }, reducedMotion() ? 0 : 400)
  }
  const obs = new MutationObserver((list) => {
    for (const m of list) {
      // Text arriving: changed text, or a small new piece (a paragraph, a list item).
      // A whole page opening is not followed, so the page does not jump to its end.
      const n = m.type === 'characterData' ? m.target : m.addedNodes[m.addedNodes.length - 1]
      if (!n || (n.nodeType === 1 && n.querySelectorAll('*').length > 20)) continue
      const el = pageEl(n)
      if (el && (el.textContent ?? '').trim()) target = el
    }
    if (target && !timer) timer = setTimeout(flush, 500)
  })
  obs.observe(document.body, { subtree: true, childList: true, characterData: true })
  return () => { obs.disconnect(); clearTimeout(timer) }
}

async function model(messages) {
  let text = ''
  const meta = {}
  try { for await (const chunk of streamChat(messages, { num_predict: 400, meta })) text += chunk }
  catch (e) { throw new StepError(`The model could not be reached: ${e?.message ?? e}.`, { fix: 'Check that Ollama is running, or pick another model in Settings.' }) }
  if (!text.trim()) throw new StepError(meta.thinking ? 'The model spent its whole answer thinking and wrote nothing.' : 'The model returned nothing.', { fix: 'Pick a non-thinking model, such as qwen2.5:7b, in Settings, then Retry.' })
  return text
}

/** Wait for a condition while the session is not stopped. 'released' if Copilot was stopped first. */
async function watch(cond, ms) {
  const start = Date.now()
  for (;;) {
    if (cond()) return 'ok'
    if (session()?.state === 'stopping' || session()?.state === 'stopped') return 'released'
    if (Date.now() - start > ms) return 'timeout'
    await sleep(400)
  }
}

/** A file's text as base64, for the upload API. */
const base64 = (text) => { let b = ''; for (const x of new TextEncoder().encode(String(text ?? ''))) b += String.fromCharCode(x); return btoa(b) }

/** Open one page of a phase (Upload documents, Pillars and evidence) the way a person would. */
async function goPart(phase, part, caption) {
  // From the overview: straight to the page, by its link on the stage card.
  const on = await needSprintHost()
  if (on.overview && locate('stage.card.output', `${phase}:${part}`)) {
    await clickAt('stage.card.output', `${phase}:${part}`, caption)
    on.navigate(phase, { part })
    await waitFor(() => sprintHost() && !sprintHost().overview, 3000)
    await sleep(300)
    return sprintHost() ?? on
  }
  let h = await goPhase(phase, caption)
  if (locate('stage.rail.part', `${phase}:${part}`)) await clickAt('stage.rail.part', `${phase}:${part}`, caption)
  h.navigate(phase, { part })
  await sleep(300)
  h = sprintHost() ?? h
  return h
}

/** Upload files to the project in front of you, one at a time, the cursor on Upload. */
async function uploadShown(sprintId, files, permission) {
  for (const f of files) {
    await clickAt('define.files.attach', null, `Uploading “${f.name}”`)
    await uploadAttachment(sprintId, { name: f.name, data: base64(f.text), permission })
    window.dispatchEvent(new CustomEvent(ATTACHMENTS_CHANGED, { detail: { sprintId } }))
  }
  auditCopilot({ sprintId, action: 'uploadFiles', outcome: 'applied', args: { files: files.map((f) => f.name), permission }, detail: 'Do it for me' })
}

const backed = (e) => e && !e.rejectedAt && e.source !== 'llm' && (e.source === 'user_discovery' || e.confirmedAt)

/** What each step does. Each returns { result, entered?, undo?, sprintId? }. */
export const EXECUTORS = {
  'open-composer': async () => {
    // Shown, not jumped to (user, 2026-12-18): the cursor clicks New project.
    if (getCopilotHost()?.kind !== 'composer') { await clickAt('shell.nav.new', null, 'Opening New project'); nav.navigate('/') }
    if (!await waitFor(() => getCopilotHost()?.kind === 'composer', 5000)) throw new StepError('The New project page did not open.')
    await pointAt('home.composer.statement', null, 'Opening New project')
    return { result: 'The composer is open.' }
  },
  'draft-statement': async (s) => {
    if (s.plan?.keepStatement) {
      const c = getCopilotHost()?.composer?.() ?? {}
      if (String(c.problemStatement ?? '').trim()) {
        await pointAt('home.composer.statement', null, 'Using your problem statement')
        return { result: 'Kept your problem statement as written.', entered: { title: c.title, statement: c.problemStatement } }
      }
    }
    narrate('Writing a title and a problem statement')
    const { title, statement } = parseStatement(await model(statementMessages(s.request, s.known)))
    // A statement the model wrote must say enough on its own; a person's may be short (usability test, 2026-12-03).
    if (!isDetailed(statement)) throw new StepError(`The model's statement is not usable: ${statement ? `it is under ${STATEMENT_MIN} characters` : 'it is empty'}.`, { fix: 'Retry, or Skip and write the statement yourself.' })
    await typeInto('home.composer.statement', null, 'problemStatement', statement, 'Entering the problem statement')
    if (title) await typeInto('home.composer.title', null, 'title', title, 'Entering the title')
    return { result: 'Drafted.', entered: { title, statement } }
  },
  // CP-15: the path is approved at its gate (or pre-authorized for an unattended run, from the list shown there).
  'approve-path': async (s) => {
    const p = s.plan?.path
    return { result: `Path approved: ${(p?.steps ?? []).map((x) => x.name).join(', ')}.`, entered: { outputs: p?.outputs ?? [] } }
  },
  'approve-statement': async (s, step) => {
    const host = getCopilotHost()
    const now = host?.composer?.() ?? {}
    const e = step.edits
    if (e?.statement && e.statement !== now.problemStatement) await typeInto('home.composer.statement', null, 'problemStatement', e.statement, 'Entering your edit', { edited: true })
    if (e?.title && e.title !== now.title) await typeInto('home.composer.title', null, 'title', e.title, 'Entering your title', { edited: true })
    const final = getCopilotHost()?.composer?.() ?? {}
    return { result: step.provisional ? '.0\'s draft is used provisionally; it waits for you in Review.' : 'You approved the problem statement.', entered: { title: final.title, statement: final.problemStatement } }
  },
  'create-sprint': async (s) => {
    const c = getCopilotHost()?.composer?.()
    if (!c) throw new StepError('The composer is not open.', { fix: 'Retry opens it.' })
    await clickAt('home.composer.start', null, 'Creating the project')
    // The path you approved at "Approve the path" (CP-15) is saved with the project.
    const out = await act('createSprint', { title: c.title, problemStatement: c.problemStatement, outputs: session().plan?.path?.outputs ?? null })
    set({ session: { ...session(), sprintId: out.sprintId } })
    // The project opens on its overview (user, 2026-12-18), as one you open yourself.
    nav.navigate(`/sprints/${out.sprintId}`)
    const h = await needSprintHost()
    // The ledger and the answers go on the sprint (CF-4, CF-9).
    await h.saveCopilot({ ...addAssumptions(h.latest(), assumptionsFrom(task(), s.known)), projectContext: projectContextFrom(s.known) })
    return { result: `Created “${c.title}”.`, entered: { title: c.title }, sprintId: out.sprintId }
  },
  // The checkpoint (user, 2026-12-18): the cursor opens Path: Select an outcome on the
  // overview, so you see every outcome and artifact; then the run waits for you.
  'show-outcomes': async () => {
    const h = await needSprintHost()
    if (!h.overview) { nav.navigate(`/sprints/${encodeURIComponent(session().sprintId)}`); await waitFor(() => sprintHost()?.overview, 3000) }
    const el = await clickAt('overview.path.edit', null, 'Opening Path: Select an outcome, to show every outcome and artifact you can get')
    openEditPath()
    if (!el) narrate('Showing every outcome and artifact you can get')
    return { result: 'Showed the outcomes and artifacts you can get. .0 waits for you to resume.' }
  },
  // A sample request with files (core/copilot/scenarios.js): you attach them on
  // New project (user, 2026-12-18: ".0 doesn't upload the documents, you should
  // upload the documents in the beginning"). .0 opens Upload documents and waits
  // while it reads each and writes the notes every later step reads; a file you
  // did not attach is uploaded first, so the run still has what it needs.
  'upload-files': async (s) => {
    const files = scenarioOf(s)?.files ?? []
    if (!files.length) return { result: 'No files come with this request.' }
    await goPart('frame', 'files', 'Opening Upload documents')
    let there = []
    try { there = (await listAttachments(s.sprintId))?.attachments ?? [] } catch { /* none known yet */ }
    const missing = files.filter((f) => !there.some((a) => a.name === f.name))
    if (missing.length) await uploadShown(s.sprintId, missing, 'read')
    let list = []
    const poll = async () => { try { list = (await listAttachments(s.sprintId))?.attachments ?? [] } catch { /* try again */ } }
    const timer = setInterval(poll, 1500)
    let shown = null
    try {
      const w = await watch(() => {
        const mine = list.filter((a) => files.some((f) => f.name === a.name))
        const next = mine.find((a) => !a.notes)
        if (next && next.id !== shown) { shown = next.id; pointAt('define.files.open', next.id, `Reading “${next.name}” and writing notes on it`) }
        return mine.length === files.length && mine.every((a) => a.notes)
      }, 20 * 60 * 1000)
      if (w === 'released') return { result: '.0 stopped watching. The files are uploaded and are read on the page.' }
      if (w === 'timeout') throw new StepError('Reading the files is taking longer than 20 minutes.', { fix: 'Retry waits again. You can follow it in Upload documents.' })
    } finally { clearInterval(timer) }
    const yours = files.length - missing.length
    const how = missing.length ? (yours ? `Read your ${yours} and uploaded ${missing.length} you had not attached` : 'Uploaded and read') : 'Read your'
    return { result: `${how} ${files.length} ${files.length === 1 ? 'file' : 'files'}: ${files.map((f) => f.name).join(', ')}.`, entered: { files: files.map((f) => f.name), uploaded: missing.map((f) => f.name) } }
  },
  'write-questions': async () => {
    await goPhase('research')
    await clickAt('define.questions.generate', null, 'Writing the discovery questions')
    const out = await act('writeQuestions')
    return { result: 'Questions written.', undo: out.undo }
  },
  'draft-discovery': async (s) => {
    await goPhase('research')
    await clickAt('define.interview.generate', null, 'Drafting answers from what you told .0')
    // Finishing an open project: what the person told Copilot when it was made, too.
    const out = await act('draftDiscovery', { context: discoveryContext(s.task === CONTINUE_TASK ? continueContext(sprintHost()?.latest(), s.known) : s.known) })
    return { result: 'Answers drafted.', undo: out.undo, entered: { text: String(sprintHost()?.latest()?.problemDiscovery ?? '').slice(0, 400) } }
  },
  'approve-discovery': async (s, step) => {
    const h = await goPhase('research')
    if (step.edits?.text && step.edits.text !== h.latest()?.problemDiscovery) await typeInto('sprint.generated.text', 'define.interview.generate', 'problemDiscovery', step.edits.text, 'Entering your edit', { edited: true })
    const latest = sprintHost()?.latest() ?? h.latest()
    await (sprintHost() ?? h).saveCopilot(addAssumptions(latest, [{
      id: 'as_discovery', inputId: 'problemDiscovery', origin: 'copilot-draft', affects: 'analysis', createdAt: new Date().toISOString(), reviewedAt: null,
      text: 'Discovery answers: drafted by .0 from your answers, not from interviews (.0 drafted this)',
    }]))
    return { result: step.provisional ? 'The drafted answers are used provisionally. They are listed as an assumption until you review them in Decide.' : 'You approved the drafted answers. They are listed as an assumption until you review them in Decide.' }
  },
  'intent-discovery': async () => {
    await goPhase('define')
    await clickAt('define.intent.generate', null, 'Running Intent-driven discovery')
    narrate('Running Intent-driven discovery, one exercise at a time. It takes a few minutes.')
    const out = await act('runIntentDiscovery')
    return { result: `Intent-driven discovery written (${out.steps} of ${out.of} exercises).`, undo: out.undo }
  },
  // Personas with their empathy maps, then a journey map for each, when the path has them
  // (user, 2026-12-21). The cursor shows the page; the drafting is the page's own.
  'draft-people': async (s) => {
    const journeys = peopleOnPath(s.plan?.path).journeys
    await goPart('research', 'personas', 'Opening Personas & empathy maps')
    const button = locate('define.personas.empty.draft') ? 'define.personas.empty.draft' : 'define.personas.draft'
    await clickAt(button, null, journeys ? 'Drafting personas with their empathy maps, then a journey map for each' : 'Drafting personas with their empathy maps')
    narrate(journeys ? 'Drafting personas, then a journey map for each. It takes a few minutes.' : 'Drafting personas and their empathy maps.')
    const out = await act('draftPeople', { journeys })
    if (journeys && out.journeys) await goPart('define', 'journeys', 'Opening Journey maps')
    return { result: out.message, undo: out.undo, entered: { personas: out.personas, journeys: out.journeys } }
  },
  'run-analysis': async (s) => {
    // The analysis is run from the header's Analysis menu, on any tab; its first results are in Problem definition.
    let h = await goPhase('define')
    const states = stageStates(h.latest())
    const failedNow = states.filter(needsWork).map((x) => x.key)
    // Some stages on the path are done (a retry, or a project Copilot took
    // over part-way): run only the ones still to do, and keep the rest.
    if (failedNow.length && failedNow.length < states.filter((x) => x.state !== 'skipped').length) {
      const fresh = states.filter((x) => failedNow.includes(x.key)).every((x) => x.state === 'not-started')
      await clickAt('analyse.stages.open', null, fresh ? `Running ${failedNow.length === 1 ? 'the stage' : 'the stages'} still to do` : `Retrying ${failedNow.length === 1 ? 'the failed stage' : 'the failed stages'}`)
      for (const k of failedNow) { const r = planAction(h.latest(), { action: 'retryStage', args: { stage: k } }, h.env); if (!r.ok) throw new StepError(r.error) }
      auditCopilot({ sprintId: s.sprintId, action: 'retryStage', outcome: 'applied', args: { stages: failedNow }, detail: 'Do it for me' })
      h.run({ only: failedNow })
    } else {
      await clickAt('analyse.run.start', null, 'Starting the analysis')
      await act('runAnalysis')
    }
    narrate('Waiting for the analysis stages. Esc ends .0\'s control; Cancel run stops the analysis.')
    await waitFor(() => sprintHost()?.env?.running, 5000)
    const unfollow = followAnalysis()
    const w = await watch(() => sprintHost() && !sprintHost().env.running, 45 * 60 * 1000).finally(unfollow)
    if (w === 'released') return { result: '.0 stopped watching. The analysis carries on.' }
    if (w === 'timeout') throw new StepError('The analysis is taking longer than 45 minutes.', { fix: 'It may still finish. Retry waits again; Cancel run stops it.' })
    h = sprintHost()
    await h.refresh?.()
    const broken = stageStates(sprintHost().latest()).filter(needsWork)
    if (broken.length) {
      const which = broken.map((x) => `stage ${STAGE_KEYS.indexOf(x.key) + 1} (${x.label})`).join(', ')
      throw new StepError(`The analysis finished, but ${which} did not produce output.`, { fix: 'Retry runs only those stages. Skip carries on with what there is; the verdict uses the stages that worked.' })
    }
    // Unattended: every stage it produced is content to verify (RV-1, UA-3).
    const reviewItems = s.mode === 'unattended' ? STAGE_KEYS.filter((k) => sprintHost()?.latest()?.[k] != null).map((k) => newReviewItem({
      id: `rv_${s.id}_${k}`, group: 'content', kind: 'stage', target: k, title: `Stage ${STAGE_KEYS.indexOf(k) + 1}: ${stageStates(sprintHost().latest()).find((x) => x.key === k)?.label ?? k}`,
      what: 'Generated by the analysis during an unattended run.', why: k === 'stage5' ? 'The score and the verdict are computed from it.' : 'Later stages, the score and the verdict read it.',
      alternatives: 'Approve it, mark a detail as incorrect, or reject it and re-run.', anchor: 'analyse.run.retry-stage', entity: k, risk: k === 'stage5' ? 'high' : 'medium',
    })) : null
    const ran = stageStates(sprintHost().latest()).filter((x) => x.state !== 'skipped').length
    return { result: ran === STAGE_KEYS.length ? 'All six stages finished.' : `The ${ran} ${ran === 1 ? 'stage' : 'stages'} your path needs finished.`, reviewItems }
  },
  // The validation files of a sample request: uploaded, then each finding added
  // as evidence on its pillar, unchecked. It moves nothing until you check it.
  'add-evidence': async (s) => {
    const sc = scenarioOf(s)
    const items = evidenceItems(sc)
    if (!items.length) return { result: 'No evidence comes with this request.' }
    await goPart('frame', 'files', 'Opening Upload documents')
    await uploadShown(s.sprintId, sc.evidence.map((e) => e.file), 'stored_only')
    const h = await goPart('decide', 'decision', 'Opening Pillars and evidence')
    let item = h.latest()
    const added = []
    for (const it of items) {
      await pointAt('decide.pillar.toggle', it.pillar, `Adding evidence to ${it.pillar}: ${it.claim}`)
      const before = new Set((item?.stage5?.pillars?.[it.pillar]?.evidence ?? []).map((e) => e.id))
      // The evidence operations return { item, change }: change is a verdict change, recorded on the item.
      item = addDiscoveryEvidence(item, it.pillar, { claim: it.claim, kind: it.kind, date: it.date, sourceFile: it.sourceFile, detail: `Added by .0 from “${it.sourceFile}”. Not checked yet.` }, new Date(), null).item
      const e = (item.stage5.pillars[it.pillar].evidence ?? []).find((x) => !before.has(x.id))
      if (e) added.push({ pillar: it.pillar, id: e.id, claim: it.claim, kind: it.kind, file: it.sourceFile })
    }
    await (sprintHost() ?? h).saveCopilot(item)
    auditCopilot({ sprintId: s.sprintId, action: 'addEvidence', outcome: 'applied', args: { items: added.length }, detail: 'Do it for me; unchecked' })
    return { result: `Added ${added.length} evidence items from ${sc.evidence.length} files. They are not checked, so they do not move the score yet.`, entered: { added } }
  },
  // Approved at its decision point: you checked the items, so your name goes on them.
  'check-evidence': async (s) => {
    const added = s.steps.find((x) => x.id === 'add-evidence')?.entered?.added ?? []
    if (!added.length) return { result: 'There was no evidence to check.' }
    const h = await goPart('decide', 'decision', 'Opening Pillars and evidence')
    let item = h.latest()
    let change = null
    for (const a of added) {
      await pointAt('decide.pillar.toggle', a.pillar, `Recording you as the person who checked: ${a.claim}`)
      const r = checkEvidence(item, a.pillar, a.id, new Date(), OWNER)
      item = r.item
      change = r.change ?? change
    }
    await (sprintHost() ?? h).saveCopilot(item)
    auditCopilot({ sprintId: s.sprintId, action: 'checkEvidence', outcome: 'applied', args: { items: added.length }, detail: 'approved by you at the evidence decision point' })
    const score = computeCompositeScore(item?.stage5?.pillars)
    const model = computeCompositeScore(item?.stage5?.pillars, { evidence: false })
    return { result: `You checked ${added.length} evidence items. The score is ${score ?? 'not set'}${model != null ? `; the model's own score is ${model}` : ''}.${change?.note ? ` ${change.note}` : ''}`, entered: { score, model } }
  },
  'explain-scorecard': async () => {
    const h = await goPhase('decide')
    await pointAt('decide.verdict', null, 'Explaining the score and the verdict')
    const out = explainVerdict(h.latest())
    postToCopilot({ role: 'copilot', text: out.text, source: out.source, refs: out.refs })
    return { result: 'Explained in .0, from PointZero\'s own calculation.' }
  },
  research: async (s) => {
    let h = await goPhase('decide')
    if (!h.latest()?.researchSettings?.enabled) {
      // The person approved this decision point a moment ago: turning web
      // research on is their act, recorded as such. Copilot cannot propose it.
      await clickAt('decide.research.enable', null, 'Turning on web research, as you approved')
      await h.enableResearchApproved()
      auditCopilot({ sprintId: s.sprintId, action: 'enableResearch', outcome: 'applied', args: null, detail: 'approved by you at the web research decision point' })
      h = sprintHost() ?? h
    }
    const pillars = PILLAR_NAMES.filter((p) => !(h.latest()?.stage5?.pillars?.[p]?.evidence ?? []).some(backed))
    const runsBefore = (h.latest()?.researchRuns ?? []).length
    await clickAt('decide.research.run', null, 'Searching the web')
    await act('startResearch', { pillars: pillars.length ? pillars : PILLAR_NAMES })
    narrate('Waiting for web research. Sources arrive as drafts on the pillars.')
    const done = () => {
      const runs = sprintHost()?.latest()?.researchRuns ?? []
      return runs.length > runsBefore && runs[runs.length - 1]?.status !== 'running'
    }
    const poll = setInterval(() => { sprintHost()?.refresh?.() }, 4000)
    try {
      const w = await watch(done, 20 * 60 * 1000)
      if (w === 'released') return { result: '.0 stopped watching. The search carries on.' }
      if (w === 'timeout') throw new StepError('Web research is taking longer than 20 minutes.', { fix: 'Retry waits again. You can follow it in Decide, Web research.' })
    } finally { clearInterval(poll) }
    const run = (sprintHost()?.latest()?.researchRuns ?? []).at(-1)
    return { result: `Web research ${run?.status === 'complete' ? 'finished' : `ended (${run?.status})`}. Sources are drafts until you confirm them.` }
  },
  'confirm-sources': async () => ({ result: 'You reviewed the sources.' }),
  'export-report': async () => {
    await goPhase('build')
    await clickAt('build.export.pdf', null, 'Making the PDF report')
    await act('exportPdf')
    return { result: 'The PDF report is made.' }
  },
}

/** Walk me through it (DF-17): the cursor and narration only; nothing changes. */
async function dryStep(step) {
  const onSprint = getCopilotHost()?.kind === 'sprint'
  const pageOf = (anchor) => manifest.components.find((c) => c.id === anchor)?.appearsOn?.[0] ?? ''
  const page = pageOf(step.anchor)
  if (page === 'page.home' && getCopilotHost()?.kind !== 'composer') { nav.navigate('/'); await waitFor(() => getCopilotHost()?.kind === 'composer', 4000) }
  if (page.startsWith('page.sprint.') && onSprint) { const p = page.split('.').pop(); getCopilotHost().navigate(p); await sleep(150) }
  const prefix = step.gate ? 'Here .0 waits for you: ' : ''
  const el = page.startsWith('page.sprint.') && !onSprint ? null : await pointAt(step.anchor, step.entity, `${prefix}${step.label}`)
  if (!el) narrate(`${prefix}${step.label}. ${step.does}`)
  await sleep(Math.max(900, speed().glide * 2))
  return { result: 'Walk-through: nothing was changed.' }
}

// ── The loop ─────────────────────────────────────────────────────────────────

let looping = false
// Bumped by a reset: a loop still waiting on a step from before it stops
// there, instead of acting on the new session (a step that outlived its run).
let epoch = 0
async function runLoop() {
  if (looping) return
  looping = true
  const mine = epoch
  const stale = () => mine !== epoch
  try {
    for (;;) {
      const s = session()
      if (!s || s.state !== 'running') break
      const limit = overLimit(s)
      if (limit) { dispatch({ type: 'limit', message: limit }); break }
      const step = s.steps[s.cursor]
      if (!step) { dispatch({ type: 'complete' }); break }
      if (step.approval && !step.approved && s.mode === 'unattended') {
        const policy = unattendedPolicy(step, s.preAuthorization)
        if (policy === 'queue') {
          queueReview(decisionItem(s, step))
          dispatch({ type: 'queue' })
          audit(step.id, 'queued', null, 'waits for you in Review')
          await persist()
          continue
        }
        dispatch({ type: policy === 'provisional' ? 'provisional' : 'preauth' })
        audit(step.id, policy === 'provisional' ? 'provisional' : 'approved', null, policy === 'provisional' ? 'provisional choice, pending your review' : 'pre-authorized by you')
        continue
      }
      // "Ask only for risky steps": a soft approval goes ahead as a provisional
      // draft, queued for your review. Hard and human gates still ask below.
      if (step.approval && !step.approved && s.mode === 'watch' && step.provisionalByTrust) {
        const n = dispatch({ type: 'provisional' })
        // Refused (never expected): ask as usual rather than loop.
        if (!n?.steps?.[n.cursor]?.approved) { dispatch({ type: 'gate' }); await presentGate(step); persist(); break }
        audit(step.id, 'provisional', null, 'your trust level: a provisional draft, pending your review')
        continue
      }
      if (step.approval && !step.approved && s.mode !== 'dry') {
        dispatch({ type: 'gate' })
        await presentGate(step)
        if (stale()) return
        persist()
        // Approved (or skipped) while the cursor was still on its way: carry on.
        if (session()?.state === 'running') continue
        break
      }
      dispatch({ type: 'step-start' })
      let out
      // What the step writes stays in view as it is written (both modes; not on a walk-through).
      const unfollow = s.mode !== 'dry' && WRITING_STEPS.has(step.id) ? followWriting() : null
      try {
        out = s.mode === 'dry' ? await dryStep(step) : await EXECUTORS[step.id](session(), session().steps[session().cursor])
        unfollow?.()
        if (stale()) return
      } catch (e) {
        unfollow?.()
        if (stale()) return
        dispatch({ type: 'step-failed', message: e?.message ?? String(e), fix: e?.fix ?? null, canRetry: e?.canRetry !== false })
        audit(step.id, 'failed', null, e?.message ?? String(e))
        narrate('')
        if (s.mode === 'unattended' && !s.setup) {
          // UA-7: recorded, queued for you, and the run carries on with what does not need it.
          queueReview(newReviewItem({ id: `rv_${s.id}_${step.id}_error`, group: 'error', kind: 'error', stepId: step.id, title: `${step.label}: failed`, what: e?.message ?? String(e), why: e?.fix ?? 'The unattended run could not resolve it safely.', alternatives: 'Fix the cause, then continue the run from Review, or do the step yourself.', anchor: step.anchor, entity: step.entity, risk: 'high' }))
          await persist()
          continue
        }
        await persist()
        break
      }
      const done = session().steps[session().cursor]
      if (done?.provisional && done.id === 'approve-statement') {
        queueReview(newReviewItem({ id: `rv_${s.id}_statement`, group: 'provisional', kind: 'provisional', target: 'problemStatement', title: 'Problem statement: .0\'s draft, used provisionally', text: out?.entered?.statement ?? null,
          what: s.setup ? 'You selected Create project & continue, so .0 used its draft of the problem statement without asking.' : s.mode === 'unattended' ? 'The unattended run used .0\'s draft of the problem statement without your approval.' : 'Your trust level (Ask only for risky steps) let .0 use its draft of the problem statement without asking.',
          why: 'Every stage reads it.', alternatives: 'Approve it, edit it, or replace it with your own; the stages after it then need a re-run.', anchor: 'define.problem.edit', risk: 'medium' }))
      }
      if (s.mode === 'unattended' && out?.reviewItems) queueReview(...out.reviewItems)
      const after = dispatch({ type: 'step-done', ...out })
      audit(step.id, 'done', out?.entered ?? null, step.approvedBy ? 'approved by you' : 'automatic')
      // A checkpoint: the page is yours again until you resume, watched or unattended.
      if (after?.state === 'awaiting-approval') {
        set({ cursor: { ...blankCursor, caption: '' }, preauth: defaultPreauth({ ...after.plan, steps: after.steps.filter((x) => x.status === 'pending') }, after.known) })
        audit('control', 'checkpoint', { step: step.id }, 'waits for you to resume')
      }
      await persist()
      if (pendingSave) await persist()
    }
  } finally {
    if (!stale()) {
    looping = false
    const s = session()
    if (s && TERMINAL.has(s.state) && !state.showSummary) finish()
    // A resume or an approval that arrived while this loop was finishing.
    else if (s?.state === 'running') setTimeout(runLoop, 0)
    }
  }
}

/** Before a decision card: go to its page and point at its control. */
async function presentGate(step) {
  try {
    const page = manifest.components.find((c) => c.id === step.anchor)?.appearsOn?.[0] ?? ''
    if (page.startsWith('page.sprint.') && sprintHost()) await goPhase(page.split('.').pop())
    await pointAt(step.anchor, step.entity, step.gate?.class === 'human' ? `Your turn: ${step.label.replace(/^Your turn:\s*/, '')}` : `Waiting for your approval: ${step.label}`)
  } catch { narrate(`Waiting for your approval: ${step.label}`) }
}

/** Fields a card already edits as its own proposal, so they are not listed twice. */
const OWN_EDIT = { 'approve-statement': ['title', 'problemStatement'], 'approve-discovery': ['problemDiscovery'] }

/**
 * What a decision card shows (DF-5): proposal, why, alternatives,
 * consequences, editable fields, and `content`: everything else Copilot has
 * written in this session, for you to change before it continues.
 */
export function gateInfo(s) {
  const card = gateCard(s)
  if (!card) return null
  const own = OWN_EDIT[card.step.id] ?? []
  return { ...card, content: generatedContent(s).filter((c) => !own.includes(c.field)) }
}

function gateCard(s) {
  const step = s?.steps[s.cursor]
  if (!step) return null
  const prev = (id) => s.steps.find((x) => x.id === id)
  const host = getCopilotHost()
  switch (step.id) {
    case 'approve-statement': {
      const c = host?.composer?.() ?? prev('draft-statement')?.entered ?? {}
      return { step, kind: 'soft', title: 'Approve this problem statement?', proposes: 'This title and statement, as .0 drafted them.', why: step.why,
        alternatives: 'Edit it here or in the composer, or Skip and write it yourself later.', consequences: 'The project is created from what you approve. Every stage reads it.',
        edit: { title: c.title ?? '', text: c.problemStatement ?? c.statement ?? '' } }
    }
    case 'approve-discovery':
      return { step, kind: 'soft', title: 'Approve the drafted answers?', proposes: 'Answers to the discovery questions, in the target user\'s voice, from what you told .0.', why: step.why,
        alternatives: 'Edit them, or Skip: the analysis then waits for answers you write yourself.', consequences: 'They are listed under Assumptions, and the verdict stays Provisional until you review them.',
        edit: { text: String(sprintHost()?.latest()?.problemDiscovery ?? '') } }
    case 'approve-path': {
      const p = s.plan?.path
      return { step, kind: 'hard', title: 'Approve this path?', proposes: p ? `${p.steps.map((x, i) => `${i + 1}. ${x.name}${x.autoAdded ? ' (needed by another output)' : ''}`).join('; ')}. ${p.text}` : 'The outputs PointZero proposes for this project.', why: step.why,
        alternatives: 'Skip: .0 stops before creating the project, and you choose your own outputs on the start screen. After the project exists you can change the path any time under Outputs.', consequences: 'Only these outputs are made, and the analysis runs only the stages they need.' }
    }
    case 'run-analysis': {
      const n = analysisLabel(s.plan?.path).n
      return { step, kind: 'hard', title: `Start the analysis (${n} ${n === 1 ? 'stage' : 'stages'})?`, proposes: `Run the ${n === 1 ? 'stage' : `${n} stages`} your path needs with ${OLLAMA_CONFIG.model}.`, why: step.why,
        alternatives: 'Skip it and run it yourself later from the Analysis menu.', consequences: 'It takes a few minutes with a local model. .0 waits and shows the progress; Cancel run stops it.' }
    }
    case 'research':
      return { step, kind: 'hard', title: 'Search the web for this project?', proposes: 'Turn on web research for this project and send search queries for the pillars without backed evidence.', why: step.why,
        alternatives: 'Skip: the verdict then rests on the model\'s analysis and your own evidence.', consequences: 'Your queries leave this computer and go to your search service. Results arrive as drafts; none count until you confirm them.' }
    case 'confirm-sources':
      return { step, kind: 'human', title: 'Your turn: confirm the sources you trust', proposes: 'Open each pillar in Decide and confirm or reject its draft sources.', why: step.why,
        alternatives: 'Skip, and confirm them another time.', consequences: '.0 cannot confirm evidence. Select Done when you have finished.' }
    case 'check-evidence': {
      const added = prev('add-evidence')?.entered?.added ?? []
      return { step, kind: 'hard', title: 'Check the validation evidence?', proposes: added.length
        ? added.map((a) => `${a.pillar}: ${a.claim} (${a.kind}, “${a.file}”)`).join('; ')
        : 'The evidence .0 added from the validation files.', why: step.why,
        alternatives: 'Skip: the evidence stays unchecked and does not move the score. You can check items one by one in Decide, under each pillar.',
        consequences: 'You are recorded as the person who checked each item. A checked pilot result, signed commitment or approved budget lifts its pillar to at least 8, and two from different files to at least 9. The model\'s own score stays shown beside the score.' }
    }
    case 'export-report':
      return { step, kind: 'hard', title: 'Make the PDF report?', proposes: 'Make the project report as a PDF and download it.', why: step.why,
        alternatives: 'Skip, or make it later from Build.', consequences: s.sprintId ? 'The report shows the verdict as Provisional while any assumption is unreviewed.' : 'The report is downloaded to this computer.' }
    default:
      return { step, kind: 'step', title: `Next: ${step.label}`, proposes: step.does, why: step.why, alternatives: 'Skip this step, or Stop.', consequences: step.action && !step.reversible ? 'This step cannot be undone.' : 'Nothing is final until the project is saved.' }
  }
}

/**
 * A decision an unattended run queued was approved in Review: carry on from
 * that step, watched, with the steps that were waiting for it (§2.5).
 */
export async function continueDecision(item, r) {
  if (session() && IN_CONTROL.has(session().state)) { set({ notice: '.0 is already working on a task. End it first.' }); return }
  const rec = (item?.copilotSessions ?? []).find((x) => x.id === r.sessionId)
  const idx = rec ? rec.steps.findIndex((x) => x.id === r.stepId) : -1
  if (idx === -1) return
  const freed = new Set([r.stepId])
  const steps = rec.steps.map((x, j) => {
    if (j === idx) return { ...x, status: 'pending', approved: true, approvedBy: 'user', result: null }
    if (j > idx && ['blocked', 'failed'].includes(x.status) && [...x.dependsOn, ...(x.waitsFor ?? [])].some((d) => freed.has(d))) { freed.add(x.id); return { ...x, status: 'pending', result: null } }
    return x
  })
  const at = new Date().toISOString()
  set({
    session: {
      ...newSession({ request: rec.request, task: taskOf(rec.task), known: rec.known ?? {} }), ...rec, steps, cursor: idx, state: 'running', mode: 'watch',
      pause: null, endedAt: null, stopReason: null, executed: 0, modelCalls: 0, extendedMs: 0, extendedSteps: 0, startedAt: at,
      log: [...(rec.log ?? []), { at, event: 'decision approved in Review', step: r.stepId, by: 'user' }],
    },
    showSummary: false,
  })
  setPanelOpen(true)
  audit(r.stepId, 'approved', null, 'in Review; continuing, watched')
  runLoop()
}

/** From the summary of a run that ended waiting: carry on with you present; each queued decision asks you as usual. */
export function continueWatched() {
  const s = session()
  if (!s || s.state !== 'waiting') return
  const steps = s.steps.map((x) => (['queued', 'blocked'].includes(x.status) ? { ...x, status: 'pending', result: null } : x))
  const cursor = steps.findIndex((x) => x.status === 'pending')
  if (cursor === -1) return
  const at = new Date().toISOString()
  set({ session: { ...s, steps, cursor, state: 'running', mode: 'watch', endedAt: null, stopReason: null, executed: 0, modelCalls: 0, startedAt: at, log: [...s.log, { at, event: 'continued, watched', by: 'user' }] }, showSummary: false })
  runLoop()
}
