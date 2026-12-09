// src/pointzero/views/home/HomeView.jsx — the start, PointZero's home page.
//
// One Start (Curated Path update §3.1, CP-1; phase P2): one question, "What
// problem are you working on?" (the user's wording, 2026-12-03; the spec had "What are you trying to figure out?"), one text box, and three examples that only
// fill the box. There is no choice of mode. Continue opens a few quick
// questions (StartQuestions.jsx; the rules are in core/questionnaire.js),
// which never ask what the text already says; the project type is inferred
// from the answers and shown as "Looks like: … Change". Start new project
// saves the answers, the type and the outputs they point to, and opens the
// workspace for that type: Define for client discovery, the discovery
// questions for an idea.
//
// P3: after the questions, Your path (views/path/PathScreen.jsx) shows the
// outputs the answers point to as ordered steps, which you can change before
// anything runs; the start button saves the path with the project and opens
// its first step, which the path shows as step 1 (usability test, 2026-12-03).
//
// Layout from the user's reference (2026-12-01) in the PRD's light palette:
// a headline, one large box on a frosted glass panel above the waves, a strip
// showing who does each step, and a way to the Projects list.

import { useSession } from '../../core/session.js'
import { pickGreeting, recordVisit, lastShown, rememberShown } from '../../core/greeting.js'
import { draftNextGreeting, takeAiGreeting } from '../../core/greetingAi.js'
import { INTENTS, intentByKey, intentAnswers, typeForIntents, outputsForIntents, intentsLabel } from '../../core/intents.js'
import { TechFrame } from '../../design/components/Frame.jsx'
import { PointIcon } from '../../design/components/Logo.jsx'
import { markAI, markEdited, markYou } from '../../core/provenance.js'
import { OLLAMA_CONFIG } from '../../lib/llm/ollamaConfig.js'
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { useArrival } from '../../ui/arrival.js'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { startSample } from '../../core/startSample.js'
import { GraduationCap, Pencil } from 'lucide-react'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import StepTimeline from './StepTimeline.jsx'
import { phasesForIntents } from '../../core/clientIdea.js'
import { TypeTag, Question, PeekPanel, QuestionsSkeleton } from './StartQuestions.jsx'
import PathScreen from '../path/PathScreen.jsx'
import { buildPath, pathPlanOf, timeBox, timeBoxFor } from '../../core/pathBuilder.js'
import { CD_PHASES, DEFAULT_ALIAS, clientProjectTitle, uniqueName, maskClient } from '../../core/clientDiscovery.js'
import { projectName } from '../../core/projectName.js'
import { attachmentInfo } from '../../core/api.js'
import Button from '../../design/components/Button.jsx'
import StickyActionBar from '../../ui/StickyActionBar.jsx'
import DictateButton from '../../ui/DictateButton.jsx'
import { TextArea, TextField, Checkbox } from '../../design/components/Field.jsx'
import { loadItems, saveItem, createItem } from '../../core/storage.js'
import { validateNewSprint, proposeTitle } from '../../core/newSprint.js'
import { answered, readStart, questionsToAsk, questionOf, inferProjectType, explainProjectType, modeForType, recommend, optionLabel, withOutputsDefault, PROJECT_TYPES } from '../../core/questionnaire.js'
import { outputOf } from '../../core/outputs.js'
import { IN_PROGRESS } from '../../core/ideaRows.js'
import { showToast, dismissToast } from '../../ui/toastStore.js'
import { setCopilotHost, askCopilot } from '../../core/copilot/host.js'
import { MousePointerClick } from 'lucide-react'
import { startDoIt } from '../copilot/doitStore.js'
import { StartFilesButton, StartFilesList } from './StartFiles.jsx'
import { uploadStartFiles } from './startFileUpload.js'
import { useAgentTitle } from './useAgentTitle.js'
import { ZERO } from '../../design/components/logoPaths.js'

// The landing page's waves load after the page, as their own chunk.
const LandingWaves = lazy(() => import('../../design/components/LandingWaves.jsx'))

const IDEA_STEPS = [
  { n: 1, key: 'define', phase: 'Define', who: 'You', text: 'Say what you are figuring out and answer a few quick questions.' },
  { n: 2, key: 'analyse', phase: 'Analyze', who: 'PointZero', text: 'The problem, pain points, solutions, feasibility, a scorecard and a report.' },
  { n: 3, key: 'analyse', phase: 'Web research', who: 'PointZero', text: 'Recent sources from the web, for you to confirm.', research: true, offText: 'Only if you allow web research.' },
  { n: 4, key: 'decide', phase: 'Decide', who: 'You', text: 'Read the score, the evidence behind it and the verdict; set what happens next.' },
  { n: 5, key: 'build', phase: 'Build', who: 'PointZero', text: 'A PRD, a technical specification and exports.' },
]
const CLIENT_STEPS = CD_PHASES.map((p) => ({ n: p.n, phase: p.label, who: p.who, text: p.purpose }))

// What you want to do (user, 2026-12-06): one or more intents that set the
// project's curated path and outcomes (core/intents.js). A single intent starts
// the sentence in the box; Other leaves the box for your own words.

/** Who wrote the statement and the title. A proposed title comes from your own statement, by rule, not by the AI: it is yours. */
function withOrigins(it, origin) {
  let out = it
  for (const f of ['title', 'problemStatement']) {
    const by = origin[f] ?? 'you'
    out = by === 'ai' ? markAI(out, f, { model: OLLAMA_CONFIG.model, via: 'copilot' })
      : by === 'ai-edited' ? markEdited(markAI(out, f, { model: OLLAMA_CONFIG.model, via: 'copilot' }), f)
        : markYou(out, f)
  }
  return out
}

/** The answers as stored (intakeAnswers): every question asked, unanswered ones as skipped, with its wording. */
function storedAnswers(asked, answers, at) {
  const out = {}
  for (const key of new Set([...asked, ...Object.keys(answers)])) {
    const q = questionOf(key)
    if (!q) continue
    const a = answers[key] ?? { value: null, by: 'skipped' }
    const label = a.value == null || a.value === '' ? null : q.options ? optionLabel(key, a.value) : a.value
    out[key] = { value: a.value ?? null, label, question: q.title, by: a.by, at }
  }
  return out
}

/**
 * What happens first when the project opens, shown as step 1 of the path and
 * named on the start button, so the button says what it does next.
 */
// How long the questions' placeholders show before the panels cascade in.
const SKELETON_MS = 450
const skeletonPlays = () => import.meta.env.MODE !== 'test' && !(typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)

const FIRST_STEP = {
  idea: {
    // Named for who answers them (user, 2026-12-03: "What discovery questions?"):
    // not the questions just asked here, but ones for the people with the problem.
    name: 'Interview your target user',
    short: 'the interview',
    when: 'You, a few minutes',
    // Says why, then what happens (user, 2026-12-03: "let the user know what they should expect").
    text: 'To make the outputs below, PointZero needs to hear from the people who have this problem.',
    expect: [
      'PointZero helps you write discovery questions for them.',
      'You interview real people, or PointZero interviews simulated users for you.',
      'Their answers shape every output below.',
    ],
    button: 'Start with step 1: interview your target user',
  },
  client: {
    name: 'Define what you know about the client',
    short: 'framing the client',
    when: 'You, a few minutes',
    text: 'To make the outputs below, PointZero needs what you know about the client and the problem.',
    expect: [
      'You record what the client told you.',
      'You add what is public, and mark what you are assuming.',
      'The outputs below draw on it.',
    ],
    button: 'Start with step 1: frame the client',
  },
}

/** The page title and lead for each step of the start (user, 2026-12-03). */
const PAGE_TITLES = {
  start: { text: 'What problem are we solving today', mark: '?', lead: 'Describe it in your own words, and PointZero asks a few questions and guides you towards an outcome.' },
  questions: { text: 'Tell us a little more', mark: '.', lead: 'A few quick questions. Answer, skip, or let Agent .0 decide; you can change everything later.' },
  path: { text: 'Your path to an outcome', mark: '.', lead: 'What happens first, and the outputs you will get. Change any step, then start.' },
}

/** What a screen reader hears on arriving at each step of the start. */
const STEP_NAMES = {
  start: 'Step 1 of 3: your problem',
  questions: 'Step 2 of 3: a few quick questions',
  path: 'Step 3 of 3: your path',
}

export default function HomeView() {
  const navigate = useNavigate()
  const session = useSession()
  // One greeting per visit: the visit is noted once, and one roll picks the line, so it holds still when the name arrives.
  const [visit] = useState(() => recordVisit())
  const [roll] = useState(() => Math.random())
  // A line the local model wrote last time for this part of today, if there is one (core/greetingAi.js).
  const [aiLine] = useState(() => takeAiGreeting())
  // Not the line shown last time (core/greeting.js), so the greeting stays fresh.
  const [avoid] = useState(() => lastShown())
  const picked = useMemo(() => pickGreeting(session?.name, new Date(), { visit, random: () => roll, avoid }), [session?.name, visit, roll, avoid])
  const greeting = aiLine ?? picked.text
  useEffect(() => { if (!aiLine) rememberShown(picked.line) }, [aiLine, picked.line])
  // ?sample=… opens the start filled in at a later step, for Show me (core/startSample.js).
  const [params] = useSearchParams()
  const [sample] = useState(() => startSample(params.get('sample')))
  // A few seconds in, the local model (when available) writes the next visit's greeting. Home never waits for it.
  useEffect(() => {
    if (sample) return undefined
    const ctrl = new AbortController()
    const t = setTimeout(() => { draftNextGreeting({ name: session?.name, visitsToday: (visit?.today ?? 0) + 1, signal: ctrl.signal }) }, 4000)
    return () => { clearTimeout(t); ctrl.abort() }
  }, [sample, session?.name, visit])
  const [step, setStep] = useState(sample?.step ?? 'start')
  // Each step starts at the top with focus on the heading, and says which step it is (usability test, 2026-12-03).
  const heading = useRef(null)
  useArrival(step, { target: heading, message: () => STEP_NAMES[step] })
  const [statement, setStatement] = useState(sample?.statement ?? '')
  const [title, setTitle] = useState('')
  const [titleEdited, setTitleEdited] = useState(false)
  // Who wrote the statement and the title (provenance.js): Copilot's drafts
  // are AI; your typing after that makes them "AI, edited by you".
  const [origin, setOrigin] = useState({})
  const youEdit = (field) => setOrigin((o) => ({ ...o, [field]: o[field] === 'ai' || o[field] === 'ai-edited' ? 'ai-edited' : 'you' }))
  const [touched, setTouched] = useState(false)
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)
  // Files chosen on the start (user, 2026-12-04), attached once the project exists.
  const [files, setFiles] = useState([])
  const filesRef = useRef(files)
  useEffect(() => { filesRef.current = files }, [files])
  /** Attach the files chosen on the start; resolves to how many were attached. */
  async function attachStartFiles(id) {
    const list = filesRef.current
    if (!list.length) return 0
    const failed = await uploadStartFiles(id, list)
    if (failed.length) showToast({ severity: 'error', title: failed.length === list.length ? 'The files were not attached' : 'Some files were not attached', body: `${failed.join('; ')}. Add them under Upload documents in the project.`,
      actions: [{ label: 'Open Upload documents', onClick: (tid) => {
        dismissToast(tid)
        navigate(asClient ? `/sprints/${id}?phase=frame` : `/sprints/${id}?phase=frame`)
        setTimeout(() => document.getElementById('define-files')?.scrollIntoView({ block: 'start' }), 300)
      } }] })
    else showToast({ severity: 'success', title: list.length === 1 ? 'File attached' : `${list.length} files attached`, body: 'Agent .0 can read them. They are in Files in the project.', durationMs: 4000 })
    return list.length - failed.length
  }
  const [inProgress, setInProgress] = useState(null)
  const [taken, setTaken] = useState([])          // names already in use, so a proposed name can be made unique
  // The panel's entrance plays once, on load (user, 2026-12-02).
  const [entering, setEntering] = useState(!sample)
  // The questions show placeholders for a moment, then cascade in (user,
  // 2026-12-03). Not with reduced motion, and not in tests (no timers there).
  const [qsReady, setQsReady] = useState(() => !skeletonPlays())
  useEffect(() => {
    if (step !== 'questions' || qsReady) return
    // The timer starts once the splash has lifted, so the placeholders are seen.
    let t = null
    const root = document.documentElement
    const start = () => { t = setTimeout(() => setQsReady(true), SKELETON_MS) }
    if (!root.hasAttribute('data-pz-splash')) { start(); return () => clearTimeout(t) }
    const watch = new MutationObserver(() => { if (!root.hasAttribute('data-pz-splash')) { watch.disconnect(); start() } })
    watch.observe(root, { attributes: true, attributeFilter: ['data-pz-splash'] })
    return () => { watch.disconnect(); clearTimeout(t) }
  }, [step, qsReady])
  // The quick questions: what the text said, the first round asked, your answers, a type you chose.
  const [fromStart, setFromStart] = useState(sample?.fromStart ?? {})
  const [asked, setAsked] = useState(sample?.asked ?? [])
  const [answers, setAnswers] = useState(sample?.answers ?? {})
  const [typeChoice, setTypeChoice] = useState(sample?.typeChoice ?? null)
  const [intents, setIntents] = useState(sample?.intents ?? [])
  const chosenIntents = intents.map(intentByKey).filter(Boolean)
  const [anonymize, setAnonymize] = useState({ enabled: false, alias: '' })
  // Whether the model server is on another computer (CD-14's warning).
  const [remote, setRemote] = useState(false)
  // Your path: the outputs you chose, your preferred order, depth and skip per
  // output, and which recommendation they started from.
  const [selection, setSelection] = useState(sample?.selection ?? [])
  const [order, setOrder] = useState([])
  const [settings, setSettings] = useState(sample?.settings ?? {})
  const [pathFrom, setPathFrom] = useState(sample?.pathFrom ?? null)
  const [box, setBox] = useState(sample?.box ?? null)              // { minutes, text }: from "How much time do you have now?" (CP-20)

  // The intents set the type; "Change intent" (typeChoice) still wins for Other.
  const intentType = typeForIntents(intents)
  // Question 3 is pre-selected with the recommended preset once the situation is known, as Agent .0's choice (user, 2026-12-09).
  const all = useMemo(() => withOutputsDefault({ ...fromStart, ...answers, ...(typeChoice ? { projectType: { value: typeChoice, by: 'you' } } : intentType ? { projectType: { value: intentType, by: 'you' } } : {}) }), [fromStart, answers, typeChoice, intentType])
  const inferred = inferProjectType(all)
  const typeWhy = useMemo(() => explainProjectType(all, statement), [all, statement])
  const type = step !== 'start' ? inferred.type : intentType ?? inferProjectType(readStart(statement)).type
  // A client plus another intent is still one client project, with the idea phases after its own (user, 2026-12-06).
  const asClient = type === 'client' || intents.includes('client')
  const round2 = step !== 'start' ? questionsToAsk({ ...fromStart, ...Object.fromEntries(asked.map((k) => [k, all[k] ?? { by: 'skipped' }])) }, 2) : []
  const clientName = String(answers.clientName?.value ?? '')

  useEffect(() => {
    if (!asClient) return
    let live = true
    attachmentInfo().then((i) => { if (live) setRemote(!!i?.ollamaRemote) }).catch(() => {})
    return () => { live = false }
  }, [asClient])

  useEffect(() => {
    let live = true
    loadItems()
      .then((items) => { if (live) { setInProgress(items.filter((i) => IN_PROGRESS.includes(i.status)).length); setTaken(items.map((i) => projectName(i))) } })
      .catch(() => { if (live) setInProgress(null) })
    return () => { live = false }
  }, [])

  const anonNow = anonymize.enabled ? { enabled: true, alias: anonymize.alias.trim() } : { enabled: false, alias: '' }
  // One proposed name for either kind of project, from your own words (usability test, 2026-12-03).
  // Agent .0 proposes a name in context once you pause (user, 2026-12-04); the code's name stands until then.
  const agentTitle = useAgentTitle({ statement, client: asClient, clientName: clientName.trim(), anonymize: anonNow, off: titleEdited || step !== 'start' })
  const proposed = agentTitle.title || (asClient ? clientProjectTitle({ clientName: clientName.trim(), problem: statement }, anonNow) : proposeTitle(statement))
  const effectiveTitle = titleEdited ? title : proposed
  const research = all.research?.value === 'yes'

  // Copilot drafts into the start box (PRD CP-3); nothing is saved until the
  // person starts or saves the project.
  useEffect(() => setCopilotHost({
    kind: 'composer',
    item: null,
    latest: () => null,
    env: {},
    composer: () => ({ title: effectiveTitle, problemStatement: statement, research }),
    updateField: (field, value, meta = {}) => {
      if (field === 'problemStatement') setStatement(value)
      if (field === 'title') { setTitle(value); setTitleEdited(true) }
      setOrigin((o) => ({ ...o, [field]: 'restore' in meta ? meta.restore?.by : meta.by ?? 'you' }))
    },
    navigate: () => {},
    typeField: (field, value) => {
      if (field === 'problemStatement') setStatement(value)
      if (field === 'title') { setTitle(value); setTitleEdited(true) }
    },
    // Do it for me's "Create the project": the start's own save, then open it.
    // outputs: the path approved at Do it for me's "Approve the path" (CP-15); saved as on the start screen.
    createSprint: async ({ title: t, problemStatement, outputs: asked = null }) => {
      const at = new Date().toISOString()
      const outputs = (Array.isArray(asked) ? asked : []).filter((k) => outputOf(k))
      const path = outputs.length ? buildPath(outputs) : null
      const start = path ? { projectType: 'idea', desiredOutputs: outputs.map((key) => ({ key, name: outputOf(key).name })), pathPlan: pathPlanOf(path, { at, change: 'approved in Do it for me' }) } : {}
      const created = withOrigins({ ...createItem(t, problemStatement), ...start, deepResearchEnabled: false, researchSettings: null }, origin)
      await saveItem(created)
      await attachStartFiles(created.id)
      return created.id
    },
  }), [effectiveTitle, statement, research, origin])

  const check = useMemo(() => validateNewSprint({ title: 'Untitled', statement }), [statement])
  const statementError = (tried || touched) && check.errors.statement
  const titleCheck = validateNewSprint({ title: effectiveTitle, statement })
  const canStart = asClient ? check.ok : titleCheck.ok
  // "How it runs" shows the path the picked intents make (user, 2026-12-07,
  // approved for this block only); nothing picked keeps the neutral steps.
  const chosen = useMemo(() => phasesForIntents(intents), [intents])
  const steps = chosen?.client
    ? chosen.phases.map((p) => ({ n: p.n, phase: p.label, who: p.who, text: p.purpose }))
    : chosen
      ? IDEA_STEPS.filter((x) => x.key === 'define' || chosen.keys.has(x.key)).map((x, i) => ({ ...x, n: i + 1, off: x.research && !research }))
      : asClient ? CLIENT_STEPS : IDEA_STEPS.map((x) => ({ ...x, off: x.research && !research }))

  function goQuestions() {
    setTried(true)
    if (!check.ok) return
    // The intent answers the situation and the outputs, so they are not asked again.
    const said = { ...readStart(statement), ...intentAnswers(intents) }
    setFromStart(said)
    // Ask only what is not known; answers already given are kept when you come back.
    setAsked(questionsToAsk(said, 1).map((q) => q.key))
    setAnswers((a) => Object.fromEntries(Object.entries(a).filter(([k]) => !said[k])))
    setTried(false)
    setEntering(false)
    setQsReady(!skeletonPlays())
    setStep('questions')
  }

  const setAnswer = (key, a) => setAnswers((prev) => ({ ...prev, [key]: a }))
  // The chosen intents' outputs together; with only Other, from your answers.
  const fromIntents = outputsForIntents(intents)
  const recommended = fromIntents.length ? { outputs: fromIntents, from: intentsLabel(intents.filter((k) => k !== 'other')) } : recommend(all)

  /** Your path. It starts from what the answers recommend (decision 2), and
   *  starts again only when the recommendation changes. */
  function goPath() {
    setTried(true)
    if (!canStart) return
    const minutes = timeBoxFor(all.time?.value)
    const key = `${recommended.outputs.join()}|${minutes ?? ''}`
    if (pathFrom !== key) {
      // 15 minutes or an hour: the shortest useful path that fits, saying what was left out.
      const t = minutes ? timeBox([...recommended.outputs], minutes) : null
      setSelection(t ? t.selection : [...recommended.outputs]); setOrder([]); setSettings(t ? t.settings : {}); setPathFrom(key)
      setBox(t ? { minutes, text: `You have ${minutes === 15 ? '15 minutes' : 'about an hour'}. ${t.text}` } : null)
    }
    setTried(false)
    setStep('path')
  }

  /** Save the project from the start text and the answers; open it, or the Projects list for a draft. */
  async function finish({ draft = false, guess = false } = {}) {
    setTried(true)
    if (draft ? !statement.trim() : !canStart) return
    setBusy(true)
    try {
      const at = new Date().toISOString()
      const keys = [...asked, ...round2.map((q) => q.key), ...(asClient ? ['clientName'] : []), ...Object.keys(fromStart)]
      const intakeAnswers = storedAnswers(keys, { ...fromStart, ...answers, ...(asked.includes('outputs') && all.outputs ? { outputs: all.outputs } : {}) }, at)
      // What you want to do; none picked is your own goal (core/intents.js).
      const own = intents.length ? intents : ['other']
      intakeAnswers.intent = { value: own, label: intentsLabel(own), by: 'you', at }
      const chosen = step === 'path' ? selection : recommended.outputs
      const desiredOutputs = chosen.map((s) => { const key = typeof s === 'string' ? s : s.key; return { ...(settings[key] ?? {}), ...(typeof s === 'string' ? {} : s), key, name: outputOf(key).name } })
      // The path you approved, computed by code (CP-5); a draft keeps only the choice.
      const pathPlan = step === 'path' && !draft ? pathPlanOf(buildPath(selection, { order, settings }), { order, settings, at }) : null
      const start = { projectType: type, intakeAnswers, desiredOutputs, pathPlan }
      const text = statement.trim()
      let item
      if (asClient) {
        const anon = anonNow
        const name = clientName.trim()
        // A name you typed is yours (masked if Anonymize is on); a proposed one gets a date if it clashes.
        const typed = titleEdited && title.trim() ? maskClient(title.trim(), { clientProfile: { clientName: name }, anonymize: anon }) : null
        item = withOrigins({
          ...createItem(typed ?? uniqueName(agentTitle.title ? maskClient(agentTitle.title, { clientProfile: { clientName: name }, anonymize: anon }) : clientProjectTitle({ clientName: name, problem: text }, anon), taken), text, { mode: 'client_discovery', type }),
          // Agent .0's name counts as one you chose: Define does not swap it for the code's (ownName).
          titleSource: typed ? 'user' : agentTitle.title ? 'suggested' : 'proposed',
          ...start,
          clientProfile: { problemYours: text, ...(name ? { clientName: name } : {}) },
          // What you typed about the problem and the client's name came from
          // you; the rest of the intake waits on the next screen.
          knownUnknown: { problemYours: { state: 'known-client' }, ...(name ? { clientName: { state: 'known-client' } } : {}) },
          anonymize: anon,
        }, { ...origin, title: !typed && agentTitle.title ? 'ai' : 'you' })
      } else {
        // researchSettings.enabled is what the server checks before any web
        // search; deepResearchEnabled is kept for older readers.
        item = withOrigins({
          ...createItem(titleEdited ? effectiveTitle.trim() : uniqueName(effectiveTitle.trim(), taken), text, { mode: modeForType(type), type }),
          titleSource: titleEdited ? 'user' : agentTitle.title ? 'suggested' : 'proposed',
          ...start,
          deepResearchEnabled: research, researchSettings: research ? { enabled: true, timeRange: 'year' } : null,
        }, !titleEdited && agentTitle.title ? { ...origin, title: 'ai' } : origin)
      }
      await saveItem(item)
      const attached = await attachStartFiles(item.id)
      if (draft) {
        showToast({ severity: 'success', title: 'Saved as a draft', body: item.title, durationMs: 4000 })
        navigate('/ideas')
      } else if (asClient) {
        // A brief uploaded on the start fills Define as it opens (user, 2026-12-04).
        navigate(`/sprints/${item.id}?phase=frame`, guess || attached ? { state: { guessIntake: guess, fillFromBrief: attached > 0 } } : undefined)
      } else {
        navigate(`/sprints/${item.id}?run=questions`)
      }
    } catch (e) {
      showToast({ severity: 'error', title: 'Could not save the project', body: `${e?.message ?? e}. Check that the PointZero server is running, then try again.`,
        actions: [{ label: 'Try again', onClick: (tid) => { dismissToast(tid); finish({ draft, guess }) } }] })
    } finally {
      setBusy(false)
    }
  }

  return (
    <TechFrame classic backdrop={<Suspense fallback={null}><LandingWaves className="absolute inset-0" /></Suspense>}>
    <div className="mx-auto flex max-w-[1280px] flex-col gap-4 px-6 pb-16 pt-[68px] md:pt-[72px]">
      {/* Centred above the panel (user, 2026-12-02). */}
      <div className="flex flex-col items-center gap-3 text-center">
        {/* The tagline above the heading was removed (user, 2026-12-03); it stays in the footer. */}
        {/* The title says what each step is for (user, 2026-12-03); the final mark stays teal. */}
        {step === 'start' && <p className="text-h1 font-medium text-ink/80">{greeting}</p>}
        <h1 ref={heading} className="pz-gradient-text outline-none text-balance text-display font-semibold tracking-[-0.025em] text-heading md:text-[56px] md:leading-[60px]">{PAGE_TITLES[step].text}<span className="pz-teal-dot">{PAGE_TITLES[step].mark}<span aria-hidden="true">{PAGE_TITLES[step].mark}</span></span></h1>
        <p className="mx-auto mb-6 max-w-[960px] text-h3 font-normal text-heading">{PAGE_TITLES[step].lead}</p>
      </div>

      {/* The start sits on one frosted glass panel, so it reads as a unit above
          the waves (user, 2026-12-02). The logo's point and zero peek out
          behind its corners (base.css, pz-peek, pz-cascade); hidden on phones. */}
      <div className="relative">
      {/* The questions and the path are separate panels (user, 2026-12-03): no single panel for the logo to peek behind. */}
      {step === 'start' && <span aria-hidden="true" className="pz-peek-point pointer-events-none absolute -bottom-4 -left-4 hidden h-12 w-12 bg-signal md:block" />}
      {step === 'start' && <svg aria-hidden="true" focusable="false" viewBox="20 8 40 48" className="pz-peek-zero pointer-events-none absolute -right-6 -top-6 hidden h-[77px] w-16 fill-page md:block">
        <path d={ZERO} fillRule="evenodd" />
      </svg>}
      <div data-pz-id="home.composer" className={`relative ${entering ? 'pz-cascade ' : ''}flex flex-col gap-5 ${step === 'start' ? 'pz-glass rounded-none px-5 py-4 md:px-7 md:py-5' : ''}`}>
      {sample && (
        <p role="note" className="flex items-start gap-2 border border-line bg-subtle px-3 py-2 text-body text-ink">
          <GraduationCap size={16} strokeWidth={1.5} aria-hidden="true" className="mt-1 flex-shrink-0" />
          Sample answers about a made-up gym chain, to show you this step. Change anything; nothing is saved unless you choose to.
        </p>
      )}

      {step === 'start' ? (
      <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); goQuestions() }} noValidate>
        {/* The name comes first on the start (user, 2026-12-03); a client's is optional. */}
        <TextField
          pzId="home.composer.title"
          label="Project name"
          lead
          required={!asClient}
          value={effectiveTitle}
          aiFilled={!titleEdited && !!agentTitle.title}
          onChange={(e) => { setTitle(e.target.value); setTitleEdited(true); youEdit('title') }}
          hint={titleEdited || !statement.trim() ? undefined
            : agentTitle.busy ? 'Agent .0 is proposing a name from what you wrote…'
              : agentTitle.title ? `Proposed by Agent .0 from what you wrote.${asClient ? ' Optional;' : ''} Change it if you like.`
                : asClient ? 'Optional. Proposed from the client and the problem; change it so you can tell projects apart.' : 'Proposed from what you wrote. Edit it if you like.'}
          error={tried && !asClient && titleCheck.errors.title}
          maxLength={160}
        />
        <TextArea
          pzId="home.composer.statement"
          label="In your own words"
          lead
          required
          rows={3}
          value={statement}
          onChange={(e) => { setStatement(e.target.value); youEdit('problemStatement') }}
          onBlur={() => setTouched(true)}
          placeholder="Example: Independent gym owners lose members in the first 90 days because they cannot see who has stopped coming until the membership lapses."
          error={statementError}
          // A short idea is fine (usability test, 2026-12-03): the hint is advice, never an error.
          // No hint while the box is empty (user, 2026-12-03).
          hint={statement.trim() ? (check.hint ?? 'Continue when you\'re ready. You can change it later.') : undefined}
          className="resize-y text-body"
          // Speak instead of typing (user, 2026-12-02): turned into text on this computer.
          // Improve with Copilot sits in the box beside Dictate (user, 2026-12-03).
          action={(
            <span className="flex items-center gap-1">
              <Button pzId="home.composer.improve" size="sm" variant="tertiary" icon={PointIcon} onClick={() => askCopilot('/improve')} disabled={statement.trim().length < 10 || busy}>
                Improve with Agent .0
              </Button>
              <DictateButton pzId="home.composer.dictate" onText={(t) => { setStatement((p) => (p.trim() ? `${p.trimEnd()} ${t}` : t)); youEdit('problemStatement') }} />
            </span>
          )}
        />

        <div className="flex flex-col gap-2">
          <p id="home-examples" className="text-lead font-semibold text-ink">What do you want to do? Pick one or more; they set your path and what you walk away with.</p>
          <div role="group" aria-labelledby="home-examples" className="flex flex-wrap gap-2">
            {INTENTS.map((x) => {
              const on = intents.includes(x.key)
              return (
                <button key={x.key} type="button" role="checkbox" aria-checked={on} data-pz-id="home.start.example" data-pz-entity-id={x.key}
                  onClick={() => {
                    const next = on ? intents.filter((k) => k !== x.key) : INTENTS.map((i) => i.key).filter((k) => k === x.key || intents.includes(k))
                    setIntents(next); setTypeChoice(null)
                    // One intent starts the sentence (or swaps one starter's opening for another's);
                    // with several, or once you have written your own words, the box is left alone.
                    const seeds = INTENTS.map((i) => i.seed).filter(Boolean)
                    const seeded = next.map(intentByKey).filter((i) => i?.seed)
                    const only = seeded.length === 1 ? seeded[0] : null
                    setStatement((p) => (only && (!p.trim() || seeds.includes(p)) ? only.seed : p))
                    youEdit('problemStatement')
                    document.querySelector('textarea[data-pz-id="home.composer.statement"]')?.focus()
                  }}
                  className={`rounded-sm border px-3 py-1.5 text-chip font-medium transition-colors duration-200 ease-out-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus ${on ? 'border-primary bg-primary-tint text-heading' : 'border-line bg-page/80 text-ink hover:border-primary hover:text-primary'}`}>
                  {x.starter}
                </button>
              )
            })}
          </div>
          {chosenIntents.length > 0 && (
            <div data-pz-id="home.start.outcome" className="text-caption font-normal text-ink" aria-live="polite">
              <p className="font-semibold text-heading">You will walk away with:</p>
              <ul className="list-disc pl-5">{chosenIntents.map((x) => <li key={x.key}>{x.outcome}</li>)}</ul>
            </div>
          )}
        </div>


        <StartFilesList files={files} onFiles={setFiles} />

        <div className="flex flex-wrap items-center justify-end gap-3">
          {/* Upload files at the far left (user, 2026-12-04). */}
          <span className="mr-auto"><StartFilesButton files={files} onFiles={setFiles} disabled={busy} /></span>
          {/* Do it for me sits beside Continue (user, 2026-12-02). */}
          <Button pzId="home.composer.do-it" size="lg" variant="secondary" icon={MousePointerClick} onClick={() => startDoIt({ request: statement, research: false })} disabled={busy}>
            Do it for me
          </Button>
          <Button pzId="home.start.continue" type="submit" size="lg" variant="primary" iconRight={ArrowRight} disabled={!check.ok || busy}>
            Continue
          </Button>
        </div>
      </form>
      ) : step === 'questions' && !qsReady ? (
        <QuestionsSkeleton count={asked.length} />
      ) : step === 'questions' ? (
      <form data-pz-id="home.questions" className="flex flex-col gap-10" onSubmit={(e) => { e.preventDefault(); goPath() }} noValidate>
        {/* Your words, with the landing page's marks behind the panel, and a way back to edit them (user, 2026-12-03). */}
        <PeekPanel mark="zero">
        <div className="flex flex-col gap-1 pz-glass rounded-none px-5 py-4 md:px-7 md:py-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="pz-panel-heading text-h3 text-primary">Your project description</p>
            <Button pzId="home.questions.edit-description" size="sm" variant="tertiary" icon={Pencil} onClick={() => { setStep('start'); setTried(false) }} disabled={busy}>Edit</Button>
          </div>
          {/* The project's name above its words (user, 2026-12-03). */}
          {title.trim() && <p className="text-lead font-semibold text-heading">{title.trim()}</p>}
          <p className="line-clamp-3 text-body text-ink">{statement.trim()}</p>
        </div>
        </PeekPanel>

        {/* Until the situation is answered, "Looks like" would only be a default, then asked again (usability test, 2026-12-03). */}
        {/* Asked: it sits in the situation's panel, above Skip (user, 2026-12-03); not asked: on its own. */}
        {!asked.includes('situation') && !intentType && (
          <TypeTag glass why={typeWhy} inferred={inferred} value={inferred.type} onChange={(v) => setTypeChoice(v)} />
        )}

        <div className="flex flex-col gap-10">
          {asked.map((k, i) => (
            <Question key={k} number={i + 1} q={questionOf(k)} answer={k === 'outputs' ? all.outputs : answers[k]} answers={all} onAnswer={setAnswer}
              extra={k === 'situation' && (answered(all.situation) || typeChoice)
                ? <TypeTag why={typeWhy} inferred={inferred} value={inferred.type} onChange={(v) => setTypeChoice(v)} />
                : null} />
          ))}
        </div>

        {asClient && (
          <PeekPanel mark={asked.length + 1}>
          <fieldset data-pz-id="home.questions.client" className="flex flex-col gap-3 pz-glass rounded-none px-5 py-4 md:px-7 md:py-5">
            <legend className="sr-only">One more, about the client</legend>
            <p aria-hidden="true" className="pz-panel-heading text-h3 text-primary">One more, about the client</p>
            <p className="-mt-2 text-caption text-ink-soft">Why we ask: {questionOf('clientName').why}</p>
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField
                pzId="home.client.name"
                label="Client name"
                value={clientName}
                onChange={(e) => setAnswer('clientName', { value: e.target.value, by: 'you' })}
                hint="Optional."
                placeholder={questionOf('clientName').placeholder}
                maxLength={120}
              />
              {anonymize.enabled && (
                <TextField
                  pzId="home.client.alias"
                  label="Call them"
                  value={anonymize.alias}
                  onChange={(e) => setAnonymize((a) => ({ ...a, alias: e.target.value }))}
                  hint={`Used instead of the name. Empty means "${DEFAULT_ALIAS}".`}
                  placeholder={DEFAULT_ALIAS}
                  maxLength={60}
                />
              )}
            </div>
            <Checkbox
              pzId="home.client.anonymize"
              label="Anonymize client"
              description="Replace the client's name in prompts, reports and file names. It stays on this computer either way."
              checked={anonymize.enabled}
              onChange={(e) => setAnonymize((a) => ({ ...a, enabled: e.target.checked }))}
            />
          </fieldset>
          </PeekPanel>
        )}
        {asClient && remote && (
          <p role="note" className="rounded-md border border-park-accent bg-provisional-tint px-3 py-2 text-caption font-normal text-ink-soft">
            Your model server is on another computer, so what you type here is sent there to be analysed. Turn on Anonymize to keep the client&apos;s name out of it.
          </p>
        )}

        {/* The actions stay in a bar at the bottom of the screen, just above the footer (user, 2026-12-03). */}
        <StickyActionBar>
        <p className="pt-1 text-caption text-ink-soft">
          Your answers point to: {recommended.outputs.map((k) => outputOf(k).name).join(', ')}. You can change them on the next screen.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <Button pzId="home.questions.back" variant="tertiary" icon={ArrowLeft} onClick={() => { setStep('start'); setTried(false) }} disabled={busy}>
            Back
          </Button>
          <Button pzId="home.composer.save-draft" variant="tertiary" onClick={() => finish({ draft: true })} disabled={!statement.trim() || busy}>
            Save as draft
          </Button>
          <Button pzId="home.questions.continue" type="submit" variant="primary" iconRight={ArrowRight} className="ml-auto" disabled={!canStart || busy}>
            Continue to your path
          </Button>
        </div>
        {!canStart && (
          <p className="text-right text-caption font-normal text-ink-soft" aria-live="polite">{titleCheck.reason}</p>
        )}
        </StickyActionBar>
      </form>
      ) : (
      <form data-pz-id="home.path" className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); finish() }} noValidate>
        <PathScreen panels
          selection={selection} onSelection={setSelection}
          order={order} onOrder={setOrder}
          settings={settings} onSettings={setSettings}
          recommended={recommended}
          item={{ uxSource: null }}
          key={pathFrom ?? 'path'}
          first={FIRST_STEP[asClient ? 'client' : 'idea']}
          box={box?.minutes ?? null} boxNote={box?.text ?? null} timeAnswered={answered(all.time)}
          context={{ statement, answers: all, item: { anonymize: anonymize.enabled ? { enabled: true, alias: anonymize.alias.trim() } : { enabled: false, alias: '' }, clientProfile: { clientName: clientName.trim() } } }}
          typeTag={<TypeTag brief inferred={inferred} value={inferred.type} onChange={(v) => setTypeChoice(v)} />}
          actions={<>
            <Button pzId="path.back" variant="tertiary" icon={ArrowLeft} onClick={() => setStep('questions')} disabled={busy}>
              Back to questions
            </Button>
            <Button pzId="home.composer.save-draft" variant="tertiary" onClick={() => finish({ draft: true })} disabled={!statement.trim() || busy}>
              Save as draft
            </Button>
            {asClient && (
              // Do it for me (user, 2026-12-02): make the project and let the model fill the rest of Define, each guess marked for you to check.
              <Button pzId="home.client.do-it" className="ml-auto" variant="secondary" icon={MousePointerClick} onClick={() => finish({ guess: true })} disabled={!canStart || !selection.length || busy}>
                Do it for me
              </Button>
            )}
            <Button pzId="home.composer.start" type="submit" variant="primary" iconRight={ArrowRight} className={asClient ? '' : 'ml-auto'} disabled={!canStart || !selection.length || busy} loading={busy}>
              {FIRST_STEP[asClient ? 'client' : 'idea'].button}
            </Button>
          </>}
        />
        {!selection.length && <p className="-mt-3 text-right text-caption text-ink-soft" aria-live="polite">Add at least one output to start.</p>}
      </form>
      )}
      </div>
      </div>

      {/* One way to your projects, with how many are under way: below the
          panel, flush right (user, 2026-12-03). */}
      <div className="flex justify-end">
        <Link to="/ideas" data-pz-id="home.view-all" className="pz-link group inline-flex items-center gap-1.5 underline-offset-2 hover:underline">
          Your projects
          {inProgress > 0 && <span className="tabular-nums text-ink">{` (${inProgress} in progress)`}</span>}
          <ArrowRight size={14} strokeWidth={1.5} className="transition-transform duration-200 ease-out-soft group-hover:translate-x-0.5" aria-hidden="true" />
        </Link>
      </div>

      <section aria-labelledby="how-heading" className="flex flex-col gap-5 pt-6">
        <h2 id="how-heading" className="text-center text-h2 tracking-[-0.01em] text-heading">{asClient ? 'How client discovery runs' : 'How it runs'}</h2>
        <StepTimeline steps={steps} label={asClient ? 'The phases of client discovery' : `The steps of ${PROJECT_TYPES[type].label.toLowerCase()}`} />
        <p className="text-center text-body text-ink-soft">
          {chosen ? 'Your path, from what you picked. ' : 'The usual steps. Pick what you want to do to see your path. '}
          <a href="#home-examples" data-pz-id="home.how.switch" onClick={(e) => { e.preventDefault(); document.getElementById('home-examples')?.scrollIntoView({ block: 'center', behavior: 'smooth' }) }}>
            {chosen ? 'Change it' : 'Pick now'}
          </a>
        </p>
      </section>
    </div>
    </TechFrame>
  )
}
