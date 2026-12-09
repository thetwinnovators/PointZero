// src/pointzero/core/outputs.js — the output catalog (One Start, Curated
// Path update §3.3, CP-3; phase P1). Outputs are what a person walks away
// with; a path is a set of them, ordered by pathBuilder.js. Pure; no React.
//
// Every entry says, in plain words, what it is, what it is good for, what it
// needs first, how long it takes, and how many model runs it costs. `needs`
// are the dependency rules: code resolves them, never the model (CP-5,
// invariant 1). `makes` says what produces it today:
//   stage      one of the six analysis stages (runner.js; P4 runs only those a path needs)
//   generator  an on-demand document (a stored text field)
//   section    a client-discovery section (discovery.js SECTIONS, hypotheses.js)
//   view       computed from other outputs, no model run of its own
//   research   web research and your own evidence (research runner, evidenceOps.js)
//   new        not built yet: listed so the catalog is complete, marked `ready: false`
//
// Minutes are for Standard depth; Quick and Deep scale them (DEPTHS). They
// are estimates to plan by, shown as "about", not promises.

export const GROUPS = [
  { key: 'situation', title: 'Understand the situation' },
  { key: 'people', title: 'Understand people' },
  { key: 'solution', title: 'Shape the solution' },
  { key: 'decide', title: 'Decide' },
  { key: 'handoff', title: 'Plan and hand off' },
]

/** Depth per output (§3.4). Each has a one-line description (UX §5). */
export const DEPTHS = [
  { key: 'quick', label: 'Quick', text: 'A first pass to react to.', factor: 0.6 },
  { key: 'standard', label: 'Standard', text: 'The usual level of detail.', factor: 1 },
  { key: 'deep', label: 'Deep', text: 'More detail, more checking, takes longer.', factor: 1.8 },
]
export const DEFAULT_DEPTH = 'standard'

/**
 * Labels every output carries whatever the path (CP-12, invariant 3):
 * `ai` marks model-written content; `hypothesis` marks content that is a
 * hypothesis until the client or real users confirm it. They are part of the
 * output, not a choice.
 */
export const CATALOG = [
  // ── Understand the situation ──
  { key: 'framing', name: 'Problem framing', group: 'situation', makes: { kind: 'stage', ref: 'stage1' }, needs: [], minutes: 3, runs: 1, labels: ['ai'],
    description: 'Who has the problem, what it is, when and where it happens, and its likely root cause.', goodFor: 'Agreeing what problem you are solving before anything else.', why: 'Every later step reads it.' },
  { key: 'tracker', name: 'Known vs unknown tracker', group: 'situation', makes: { kind: 'section', ref: 'clientProfile' }, needs: [], minutes: 5, runs: 0, labels: ['hypothesis'],
    description: 'What you know about the client and the problem, and where each fact came from.', goodFor: 'Seeing what to ask the client first.', why: 'It is what PointZero knows about the client; client outputs are built from it.' },
  { key: 'businessModel', name: 'Business canvas hypotheses', group: 'situation', makes: { kind: 'section', ref: 'canvas' }, needs: ['tracker'], minutes: 4, runs: 1, labels: ['ai', 'hypothesis'],
    description: 'How the client probably makes money, as Business Model Canvas cards.', goodFor: 'Talking about the business, not just the product.', why: 'Shows what the business depends on.' },
  { key: 'operations', name: 'Operations map', group: 'situation', makes: { kind: 'section', ref: 'operations' }, needs: ['tracker'], minutes: 4, runs: 1, labels: ['ai', 'hypothesis'],
    description: 'How work probably flows: steps, who does them, systems used, likely bottlenecks.', goodFor: 'Finding where time and money are lost.', why: 'Bottlenecks are often where the problem lives.' },
  { key: 'stakeholders', name: 'Stakeholder map', group: 'situation', makes: { kind: 'section', ref: 'stakeholders' }, needs: ['tracker'], minutes: 3, runs: 1, labels: ['ai', 'hypothesis'],
    description: 'Who has a say, what they want, what worries them, and whether you have heard from them.', goodFor: 'Knowing who to talk to and who can stop the work.', why: 'Shows whose view is still missing.' },

  // Names match the page each output is on, so the stage cards and the pages agree
  // (user, 2026-12-09: "Make sure the nomenclature matches").
  // ── Understand people ──
  { key: 'intents', name: 'Intent map', group: 'people', makes: { kind: 'section', ref: 'intents' }, needs: ['tracker'], minutes: 5, runs: 1, labels: ['ai', 'hypothesis'],
    description: 'What the business, its users and each screen are trying to do, linked, with the gaps.', goodFor: 'Checking that what users want and what the business wants line up.', why: 'People outputs build on what users are trying to do.' },
  { key: 'personas', name: 'Personas (hypothesis)', group: 'people', makes: { kind: 'section', ref: 'personas' }, needs: ['tracker'], minutes: 4, runs: 1, labels: ['ai', 'hypothesis'],
    description: 'Who the users probably are: goals, frustrations, what they do today. Not real people.', goodFor: 'Keeping specific users in mind.', why: 'Empathy maps and journeys are drawn per persona.' },
  { key: 'empathyMap', name: 'Empathy map', group: 'people', makes: { kind: 'view', ref: 'personas.empathy' }, needs: ['personas'], minutes: 2, runs: 0, labels: ['ai', 'hypothesis'],
    description: 'For each persona: what they may say, think, feel and do, their pains and gains.', goodFor: 'Seeing the problem from the user\'s side.', why: 'Puts each persona\'s feelings and frustrations side by side.' },
  { key: 'jobs', name: 'Jobs to be done', group: 'people', makes: { kind: 'new', ref: 'jobsToBeDone' }, needs: ['intents'], minutes: 4, runs: 1, labels: ['ai', 'hypothesis'], ready: false,
    description: 'The progress users are trying to make, as "When…, I want to…, so I can…".', goodFor: 'Describing need without describing a solution.', why: 'States the need apart from any product.' },
  { key: 'journey', name: 'Journey map', group: 'people', makes: { kind: 'section', ref: 'journeys' }, needs: ['personas'], minutes: 6, runs: 1, labels: ['ai', 'hypothesis'],
    description: 'A persona\'s steps, actions, thoughts, feelings and pains, each cell labelled.', goodFor: 'Finding the moments that go wrong.', why: 'Shows where in the experience things break.' },
  { key: 'painMap', name: 'Pain points', group: 'people', makes: { kind: 'stage', ref: 'stage2' }, needs: ['framing'], minutes: 3, runs: 1, labels: ['ai'],
    description: 'The problems people hit, with how severe each is and who it affects.', goodFor: 'Choosing which pain to solve first.', why: 'Solutions are judged by the pains they address.' },
  { key: 'usability', name: 'Experience review', group: 'people', makes: { kind: 'section', ref: 'heuristics' }, needs: [], minutes: 5, runs: 1, labels: ['ai', 'hypothesis'],
    input: { key: 'uxSource', ask: 'Add screenshots or describe the current screens: the review reads them.' },
    description: 'Likely usability issues in the current product, from a heuristic review.', goodFor: 'Spotting fixable problems before testing with users.', why: 'Finds issues to check with real users.' },

  // ── Shape the solution ──
  { key: 'valueProp', name: 'Value proposition', group: 'solution', makes: { kind: 'section', ref: 'valueProp' }, needs: ['intents'], minutes: 4, runs: 1, labels: ['ai', 'hypothesis'],
    description: 'What users want, what gets in their way, and how an offer would help, as a Value Proposition Canvas.', goodFor: 'Checking an offer fits what users need.', why: 'Connects user needs to what you offer.' },
  { key: 'concepts', name: 'Solution concepts', group: 'solution', makes: { kind: 'stage', ref: 'stage3' }, needs: ['framing', 'painMap'], minutes: 3, runs: 1, labels: ['ai'],
    description: 'A few concepts, each with a pitch and the pains it addresses.', goodFor: 'Having options before choosing one.', why: 'Gives the scorecard something to score.' },
  { key: 'competitive', name: 'Competitors & market', group: 'solution', makes: { kind: 'generator', ref: 'competitiveResearch' }, needs: ['framing'], minutes: 4, runs: 1, labels: ['ai'],
    description: 'Who else solves this today and how, and where the gap is.', goodFor: 'Knowing what you are up against.', why: 'Shows whether the gap is real.' },
  { key: 'feasibility', name: 'Feasibility matrix', group: 'solution', makes: { kind: 'stage', ref: 'stage4' }, needs: ['concepts'], minutes: 3, runs: 1, labels: ['ai'],
    description: 'How hard the leading concept would be to build, criterion by criterion.', goodFor: 'Spotting what makes it hard before you start.', why: 'The scorecard weighs feasibility.' },

  // ── Decide ──
  { key: 'scorecard', name: 'Idea scorecard and verdict', group: 'decide', makes: { kind: 'stage', ref: 'stage5' }, needs: ['feasibility'], minutes: 3, runs: 1, labels: ['ai'], verdict: true,
    description: 'Five pillars scored, and a verdict (Build, Validate, Park or Drop) computed by PointZero, not the model.', goodFor: 'Deciding whether the idea is worth building.', why: 'The only output that gives a verdict.' },
  { key: 'evidence', name: 'Evidence panel', group: 'decide', makes: { kind: 'research', ref: 'stage5.evidence' }, needs: ['scorecard'], minutes: 6, runs: 1, labels: ['ai'],
    description: 'Sources and your own findings behind each pillar, with their age; you confirm what counts.', goodFor: 'Backing the verdict with something other than the model.', why: 'Without evidence the verdict stays provisional.' },
  { key: 'register', name: 'Hypothesis register and validation plan', group: 'decide', makes: { kind: 'section', ref: 'hypotheses' }, needs: ['tracker'], minutes: 6, runs: 1, labels: ['ai', 'hypothesis'],
    description: 'Every hypothesis with what backs it, its risk, and how to check it; readiness is computed by PointZero.', goodFor: 'Knowing what to test first.', why: 'Turns assumptions into a plan to check them.' },

  // ── Plan and hand off ──
  { key: 'interviewGuide', name: 'Interview guide', group: 'handoff', makes: { kind: 'generator', ref: 'followUpQuestions' }, needs: [], minutes: 2, runs: 1, labels: ['ai'],
    description: 'Questions to ask in interviews, with room for the answers.', goodFor: 'Going into a conversation prepared.', why: 'Live answers sharpen every later step.' },
  { key: 'researchPlan', name: 'Research plan', group: 'handoff', makes: { kind: 'section', ref: 'questions' }, needs: ['register'], minutes: 4, runs: 1, labels: ['ai', 'hypothesis'],
    description: 'What to learn, by which method, from whom.', goodFor: 'Planning research time and recruitment.', why: 'Plans how to check the riskiest hypotheses.' },
  { key: 'dataRequest', name: 'Data request list', group: 'handoff', makes: { kind: 'new', ref: 'dataRequest' }, needs: ['tracker'], minutes: 2, runs: 1, labels: ['ai'], ready: false,
    description: 'The data and access to ask the client for, and why each is needed.', goodFor: 'Asking for access early; it often takes longest.', why: 'Access is often the slowest part.' },
  { key: 'prd', name: 'PRD', group: 'handoff', makes: { kind: 'generator', ref: 'prdNotes' }, needs: ['concepts'], minutes: 4, runs: 1, labels: ['ai'],
    description: 'Product requirements for the leading concept: users, scope, requirements, risks.', goodFor: 'Handing the idea to people who will build it.', why: 'Turns the concept into something buildable.' },
  { key: 'launchKit', name: 'Launch kit', group: 'handoff', makes: { kind: 'generator', ref: 'buildKit' }, needs: ['concepts'], minutes: 5, runs: 2, labels: ['ai'],
    description: 'A one-pager, a landing page and an experiment plan to test demand.', goodFor: 'Testing interest before building.', why: 'Tests demand cheaply.' },
  { key: 'summary', name: 'Executive summary', group: 'handoff', makes: { kind: 'stage', ref: 'stage6' }, needs: ['scorecard'], minutes: 2, runs: 1, labels: ['ai'],
    description: 'The concept in two sentences, the assumptions to settle, and the next 30 days.', goodFor: 'Telling someone busy what you found.', why: 'The short version for others.' },
]

export const OUTPUT_KEYS = CATALOG.map((o) => o.key)
const BY_KEY = Object.fromEntries(CATALOG.map((o) => [o.key, o]))
export const outputOf = (key) => BY_KEY[key] ?? null

/** Fixed presets (decision 2026-12-02: user-defined ones come with templates, CP-18). */
export const PRESETS = [
  { key: 'clientMeeting', name: 'Prep for a client meeting', text: 'What you know, what you don\'t, and what to ask.',
    outputs: ['tracker', 'businessModel', 'stakeholders', 'register', 'interviewGuide', 'dataRequest'] },
  { key: 'shouldIBuild', name: 'Should I build this?', text: 'Framing, pains, concepts and a verdict computed by PointZero.',
    outputs: ['framing', 'painMap', 'concepts', 'scorecard', 'evidence', 'summary'] },
  { key: 'understandUsers', name: 'Understand my users', text: 'Who they are, what they want, and where things go wrong.',
    outputs: ['intents', 'personas', 'empathyMap', 'journey', 'interviewGuide'] },
  // The curated paths of two intents (core/intents.js, user, 2026-12-06).
  { key: 'solveProblem', name: 'Solve a problem', text: 'Framing, pains, concepts, feasibility and a PRD to build from.',
    outputs: ['framing', 'painMap', 'concepts', 'feasibility', 'prd'] },
  // The business model and who has a say, so Business context is on every client path (user, 2026-12-09).
  { key: 'clientNeeds', name: "Understand a client's needs", text: 'What you know, how the business works and who has a say, what users want, and hypotheses to check with an interview guide.',
    outputs: ['tracker', 'businessModel', 'stakeholders', 'intents', 'personas', 'register', 'researchPlan', 'interviewGuide'] },
]
export const presetOf = (key) => PRESETS.find((p) => p.key === key) ?? null

/** Search the catalog by name, description or what it is good for (CP-3). */
export function searchCatalog(query) {
  const q = String(query ?? '').trim().toLowerCase()
  if (!q) return CATALOG
  return CATALOG.filter((o) => [o.name, o.description, o.goodFor].some((t) => t.toLowerCase().includes(q)))
}
