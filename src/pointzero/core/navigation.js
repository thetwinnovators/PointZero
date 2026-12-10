// src/pointzero/core/navigation.js — where each piece of a project's work lives:
// its tab (phase) and sub-tab (part). Pure.
//
// The tabs follow the discovery and ideation process (user, 2026-12-08,
// docs/pointzero/navigation/innovation-nav-draft.md): Define (the brief),
// Business context and Research (discover), Problem definition (define),
// Ideate, Hypotheses & validation plan (validate), Decide, Build (deliver).
// Every project has Problem definition right after Define (user, 2026-12-09;
// sprintFlow.PHASES, clientIdea.js).
// The analysis is no longer a tab: each stage's result is shown in the tab of
// its step, and the run is in the header's Analysis menu.

/** Each output on a path: [phase, part]. A part of null is the phase itself. */
export const OUTPUT_HOME = {
  tracker: ['frame', null],
  businessModel: ['business', 'canvas'],
  operations: ['business', 'operations'],
  stakeholders: ['business', 'stakeholders'],
  interviewGuide: ['research', 'interview'],
  personas: ['research', 'personas'],
  empathyMap: ['research', 'personas'],
  intents: ['research', 'intents'],
  usability: ['research', 'review'],
  competitive: ['research', 'competitors'],
  framing: ['define', 'problem'],
  journey: ['define', 'journeys'],
  painMap: ['define', 'pains'],
  concepts: ['ideate', 'concepts'],
  valueProp: ['ideate', 'value'],
  register: ['validate', 'register'],
  researchPlan: ['validate', 'plan'],
  feasibility: ['decide', 'feasibility'],
  scorecard: ['decide', 'decision'],
  // Web research and its evidence are in Pillars and evidence, on the Decision page (user, 2026-12-09).
  evidence: ['decide', 'decision'],
  launchKit: ['build', 'tasks'],
  prd: ['build', 'prd'],
  summary: ['build', 'report'],
}

/** Each analysis stage: where its result is read. */
export const STAGE_HOME = {
  stage1: ['define', 'problem'],
  stage2: ['define', 'pains'],
  stage3: ['ideate', 'concepts'],
  stage4: ['decide', 'feasibility'],
  stage5: ['decide', 'decision'],
  stage6: ['build', 'report'],
}

/**
 * The sub-tabs of each tab, in order. `outputs` are the outputs a sub-tab
 * shows: it is kept when one of them is in use; one with none is always kept.
 * `client` / `idea` limit a sub-tab to one project type.
 */
export const PARTS = {
  research: [
    { id: 'interview', label: 'User interview', outputs: [], clientOutputs: ['interviewGuide'] },
    { id: 'personas', label: 'Personas & empathy maps', outputs: ['personas', 'empathyMap'] },
    { id: 'intents', label: 'Intent map', outputs: [], clientOutputs: ['intents'] },
    // Its own sub-tab, not a switch inside Intent map (user, 2026-12-09: "please no sub-sub tabs").
    { id: 'inventory', label: 'Screen inventory', outputs: [], clientOutputs: ['intents'], client: true },
    { id: 'review', label: 'Experience review', outputs: ['usability'], client: true },
    { id: 'competitors', label: 'Competitors & market', outputs: ['competitive'] },
  ],
  define: [
    { id: 'problem', label: 'Problem framing', outputs: [], clientOutputs: ['framing'] },
    // Journey maps and their pain points are two sub-tabs (user, 2026-12-09: "please no sub-sub tabs").
    // An idea project shows it too once Journey map is on its path (ideaOutputs): its personas are the input.
    { id: 'journeys', label: 'Journey maps', outputs: [], clientOutputs: ['journey'], ideaOutputs: ['journey'], client: true },
    { id: 'pains', label: 'Pain points', outputs: ['painMap'] },
    { id: 'intent', label: 'Intent discovery', outputs: [], idea: true },
  ],
  ideate: [
    { id: 'concepts', label: 'Solution concepts', outputs: ['concepts'] },
    { id: 'value', label: 'Value proposition', outputs: ['valueProp'], client: true },
  ],
  validate: [
    { id: 'register', label: 'Hypotheses', outputs: [] },
    { id: 'questions', label: 'Questions to ask', outputs: [] },
    { id: 'plan', label: 'Research plan', outputs: ['researchPlan'], client: true },
    { id: 'sources', label: 'Research sources', outputs: [] },
  ],
  // Decision first: the page for leadership, the detail after it (user, 2026-12-09: "build the new decision page").
  decide: [
    { id: 'decision', label: 'Decision', outputs: [] },
    { id: 'feasibility', label: 'Priority matrix', outputs: ['feasibility'] },
    { id: 'assumptions', label: 'Assumptions', outputs: [] },
  ],
  build: [
    { id: 'tasks', label: 'Launch readiness tasks', outputs: [] },
    { id: 'prd', label: 'Complete PRD', outputs: [] },
    // Named for what it holds (user, 2026-12-10: was Report).
    { id: 'report', label: 'Executive summary', outputs: ['summary'] },
    // The report's exports and the client proposal (user, 2026-12-10: was Export).
    { id: 'export', label: 'Report & proposal', outputs: [] },
  ],
}

/**
 * The sub-tabs a project shows in a tab. `inUse` is the set of outputs the
 * project uses (outputState.outputsInUse); `client` says the project type.
 * Never empty: with none in use, every sub-tab of that type is kept.
 */
export function partsFor(phase, { inUse, client }) {
  const ofType = (PARTS[phase] ?? []).filter((p) => (client ? !p.idea : !p.client || !!p.ideaOutputs?.some((k) => inUse.has(k))))
  const kept = ofType.filter((p) => {
    const keys = client && p.clientOutputs ? p.clientOutputs : client ? p.outputs : p.ideaOutputs ?? p.outputs
    return !keys.length || keys.some((k) => inUse.has(k))
  })
  return kept.length ? kept : ofType
}

/** Business context keeps its own sub-tabs (views/client/BusinessPhase.jsx); their names here. */
const BUSINESS_PARTS = { canvas: 'Business canvas', operations: 'Operations', stakeholders: 'Stakeholders' }

/** A sub-tab's name, for links such as Outputs' Show me; null when there is none. */
export function partLabel(phase, part) {
  if (!part) return null
  if (phase === 'business') return BUSINESS_PARTS[part] ?? null
  if (phase === 'frame') return { brief: 'Define', files: 'Upload documents' }[part] ?? null
  return (PARTS[phase] ?? []).find((p) => p.id === part)?.label ?? null
}

/** Old addresses: Analyze's result tabs and the client's Intent discovery tab, by where they live now. */
export const LEGACY_PHASE = {
  analyse: { ideation: ['ideate', 'concepts'], feasibility: ['decide', 'feasibility'], report: ['build', 'report'], competitors: ['research', 'competitors'], '': ['define', 'pains'] },
  users: { '': ['research', 'intents'] },
}
