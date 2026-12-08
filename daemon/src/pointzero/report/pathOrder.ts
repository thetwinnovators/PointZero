// daemon/src/pointzero/report/pathOrder.ts — the report follows the path
// (One Start, Curated Path update CP-16; phase P5).
//
// A project with a saved path (pathPlan) gets its report sections in the
// order of the path's steps: the sections its outputs print in come first,
// then every other section in the usual order, so nothing is left out. The
// Recommendation stays first when the path ends in a verdict: it is the
// conclusion the rest of the report argues for. A project without a saved
// path keeps the usual order.
//
// The same table is in src/pointzero/core/reportOutline.js (the report panel
// and its section list); pathOrder.test.ts checks the two agree.

type Item = Record<string, unknown>

/** The report sections each output prints in (output keys: src/pointzero/core/outputs.js). */
export const SECTIONS_OF_OUTPUT: Record<string, string[]> = {
  // Idea report
  framing: ['problem'], painMap: ['pains'], concepts: ['solution'], feasibility: ['scoring'],
  scorecard: ['recommendation', 'scoring'], evidence: ['evidence'], summary: ['preparation', 'execution'],
  interviewGuide: ['interview', 'discovery'], competitive: ['documents'], prd: ['documents'], launchKit: ['launch'],
  // Client report
  tracker: ['brief'], businessModel: ['business'], operations: ['business'], stakeholders: ['business'],
  intents: ['intents'], valueProp: ['intents'], personas: ['personas'], empathyMap: ['personas'],
  journey: ['research'], usability: ['research'], researchPlan: ['plan'], register: ['register', 'questions'],
}

/** The path's steps, in order, when the project has a saved path. */
function steps(it: Item): string[] | null {
  const plan = it.pathPlan as { steps?: Array<{ key?: unknown }> } | null | undefined
  if (!plan || !Array.isArray(plan.steps)) return null
  return plan.steps.map((s) => (typeof s?.key === 'string' ? s.key : '')).filter(Boolean)
}

/**
 * `keys` (the report's sections in their usual order) in the path's order:
 * the path's sections first, then the rest as usual. Returns `keys` as they
 * are for a project without a saved path.
 */
export function pathOrder(it: Item, keys: string[]): string[] {
  const path = steps(it)
  if (!path) return keys
  const known = new Set(keys)
  const first: string[] = []
  if (path.includes('scorecard') && known.has('recommendation')) first.push('recommendation')
  for (const k of path) for (const sec of SECTIONS_OF_OUTPUT[k] ?? []) if (known.has(sec) && !first.includes(sec)) first.push(sec)
  return [...first, ...keys.filter((k) => !first.includes(k))]
}

/** Which sections come from the path (for "From your path" in the report panel). */
export function pathSections(it: Item): Set<string> {
  const path = steps(it) ?? []
  return new Set(path.flatMap((k) => SECTIONS_OF_OUTPUT[k] ?? []))
}
