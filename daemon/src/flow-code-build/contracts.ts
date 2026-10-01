/**
 * The shapes everything in Build agrees on, and the runtime schemas that make
 * that agreement real at each boundary.
 *
 * Two boundaries matter enough to validate rather than trust: what comes back
 * from a model, which is a text generator's best guess at JSON, and what comes
 * out of the database, which was written by an older version of this code. Both
 * are parsed; neither is cast.
 */

import { z } from 'zod'

// ── Phases ─────────────────────────────────────────────────────────────────

export const PHASES = [
  'gate0', 'research', 'architecture', 'design',
  'implementation', 'critique', 'hardening', 'done',
] as const
export type Phase = (typeof PHASES)[number]

/** Each phase waits on the one before it. Spec §5: a linear DAG, for now. */
export const PHASE_DEPENDENCIES: Record<Phase, Phase[]> = {
  gate0: [],
  research: ['gate0'],
  architecture: ['research'],
  design: ['architecture'],
  implementation: ['design'],
  critique: ['implementation'],
  hardening: ['critique'],
  done: ['hardening'],
}

export const PhaseStatus = z.enum([
  'pending', 'running', 'awaiting_user', 'blocked', 'done', 'invalidated',
  /**
   * Deliberately not run, because the person said not to.
   *
   * Distinct from `done` and distinct from `pending`: a skipped phase did not
   * happen and is not waiting to. Recording it as done would make the run
   * claim work it never did, which is the one thing this system exists to not
   * do; recording it as pending would make a finished run look unfinished.
   */
  'skipped',
])
export type PhaseStatus = z.infer<typeof PhaseStatus>

export const RunStatus = z.enum([
  'running', 'awaiting_user', 'blocked', 'done', 'cancelled',
])
export type RunStatus = z.infer<typeof RunStatus>

// ── Model roles ────────────────────────────────────────────────────────────

export const ROLES = ['planner', 'designer', 'coder', 'critic'] as const
export type Role = (typeof ROLES)[number]

/** What each role cannot do its job without (spec §3). */
export const ROLE_REQUIREMENTS: Record<Role, { tools: boolean; vision: boolean; why: string }> = {
  planner:  { tools: false, vision: false, why: 'reasons over text and returns JSON' },
  designer: { tools: false, vision: false, why: 'writes directions and token parameters as JSON' },
  coder:    { tools: true,  vision: false, why: 'implements through tool calls; without them it cannot touch the workspace' },
  critic:   { tools: false, vision: true,  why: 'judges screenshots; without image input the critique loop cannot run at all' },
}

export const RoleConfig = z.object({
  provider: z.string().min(1).default('ollama'),
  model: z.string().min(1),
})
export type RoleConfig = z.infer<typeof RoleConfig>

export interface Capabilities {
  tools: boolean
  vision: boolean
  /** 'reported' when the provider said so; 'unknown' when it could not be asked. */
  source: 'reported' | 'unknown'
}

export interface RoleReport {
  role: Role
  model: string
  provider: string
  capabilities: Capabilities
  /** Empty when the role can do its job. */
  problems: string[]
}

// ── Records (spec §7) ──────────────────────────────────────────────────────

export const BuildInput = z.object({
  concept: z.string().default(''),
  htmlFiles: z.array(z.string()).default([]),
  tokenFiles: z.array(z.string()).default([]),
  references: z.array(z.string()).default([]),
  /** Pin the stack instead of deciding it in Architecture. */
  stack: z.string().optional(),
  /** The user already accepted the Gate 0 critique. */
  gateApproved: z.boolean().default(false),
  /** Set by the direction checkpoint; Design compiles tokens once it is here. */
  chosenDirectionId: z.string().optional(),
  /** Rule ids the chosen direction deliberately asks for (spec §4.4). */
  lintWhitelist: z.array(z.string()).default([]),
  /**
   * Phases to leave out of this run.
   *
   * The eight phases are one way to work, not the only one. Somebody arriving
   * with a specification already written should not have to sit through
   * viability scoring and web research to get it built, and a run that is
   * really an edit does not need a design critique.
   *
   * A skipped phase is recorded as `skipped`, never as done: the run says what
   * it did and what it did not, and the completion checks read that honestly.
   */
  skipPhases: z.array(z.enum(PHASES)).default([]),
  /**
   * Let Design choose a direction instead of stopping to ask.
   *
   * The pick halts every build at `awaiting_user`. That is worth it when the
   * three directions genuinely differ and worth nothing when they do not —
   * and whether they do is not something the person should have to discover
   * by being asked.
   */
  autoDirection: z.boolean().default(false),
})
export type BuildInput = z.infer<typeof BuildInput>

export const BuildProject = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  workspacePath: z.string(),
  createdAt: z.string(),
  settings: z.record(z.string(), RoleConfig).default({}),
})
export type BuildProject = z.infer<typeof BuildProject>

export const BuildRun = z.object({
  id: z.string(),
  projectId: z.string(),
  input: BuildInput,
  status: RunStatus,
  currentPhase: z.enum(PHASES).nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  error: z.string().nullable().default(null),
})
export type BuildRun = z.infer<typeof BuildRun>

export const PhaseNode = z.object({
  id: z.string(),
  runId: z.string(),
  phase: z.enum(PHASES),
  status: PhaseStatus,
  dependsOn: z.array(z.enum(PHASES)).default([]),
  inputs: z.array(z.string()).default([]),
  outputs: z.array(z.string()).default([]),
  /** What proves the exit criterion was met, not what was attempted. */
  evidence: z.array(z.string()).default([]),
  decisions: z.array(z.string()).default([]),
  model: z.string().nullable().default(null),
  startedAt: z.string().nullable().default(null),
  completedAt: z.string().nullable().default(null),
  error: z.string().nullable().default(null),
})
export type PhaseNode = z.infer<typeof PhaseNode>

// ── Gate 0 (spec §5) ───────────────────────────────────────────────────────

export const GATE0_DIMENSIONS = [
  'distinctiveness', 'interaction', 'states', 'system', 'architecture',
] as const
export type Gate0Dimension = (typeof GATE0_DIMENSIONS)[number]

/**
 * What the planner is asked to return. Scores are bounded at the schema, so a
 * model that answers 7 out of 10 on a 0–2 scale fails parsing rather than
 * silently passing a gate it should not have.
 */
export const Gate0Verdict = z.object({
  scores: z.object({
    distinctiveness: z.number().int().min(0).max(2),
    interaction: z.number().int().min(0).max(2),
    states: z.number().int().min(0).max(2),
    system: z.number().int().min(0).max(2),
    architecture: z.number().int().min(0).max(2),
  }),
  /** Why this would fall flat — specific to the request, 2–4 of them. */
  critique: z.array(z.string().min(1)).min(1).max(6),
  upgrades: z.array(z.object({
    name: z.string().min(1),
    what: z.string().min(1),
    why: z.string().min(1),
    cost: z.enum(['low', 'medium', 'high']),
  })).default([]),
  /** Small-but-legitimate scopes pass rather than failing (spec §5.2). */
  scopeMinimal: z.boolean().default(false),
})
export type Gate0Verdict = z.infer<typeof Gate0Verdict>

export interface Gate0Result extends Gate0Verdict {
  total: number
  passed: boolean
  /** How the decision was reached, for gate0.json and the halt card. */
  reason: string
}

export const GATE0_PASS_TOTAL = 7

export function scoreGate0(v: Gate0Verdict): { total: number; passed: boolean; reason: string } {
  const values = GATE0_DIMENSIONS.map((d) => v.scores[d])
  const total = values.reduce((a, b) => a + b, 0)
  const zero = GATE0_DIMENSIONS.filter((d) => v.scores[d] === 0)

  // A trivial-by-design request is not a failure; the gate exists to catch
  // builds that would be generic, not builds that are small (spec §5.2).
  if (v.scopeMinimal) {
    return { total, passed: true, reason: `scope: minimal — ${total}/10, gate does not apply` }
  }
  if (zero.length > 0) {
    return { total, passed: false, reason: `${zero.join(', ')} scored 0` }
  }
  if (total < GATE0_PASS_TOTAL) {
    return { total, passed: false, reason: `total ${total}/10 is below the pass mark of ${GATE0_PASS_TOTAL}` }
  }
  return { total, passed: true, reason: `total ${total}/10` }
}

// ── Research & Architecture outputs ────────────────────────────────────────

export const ResearchFindings = z.object({
  users: z.array(z.string().min(1)).min(1),
  jobsToBeDone: z.array(z.string().min(1)).min(1),
  /** At most five for an MVP (spec §5). */
  coreFlows: z.array(z.string().min(1)).min(1).max(5),
  nonGoals: z.array(z.string()).default([]),
  /** Each must be checkable in Hardening, which is the phase's exit criterion. */
  successCriteria: z.array(z.string().min(1)).min(1),
  constraints: z.array(z.string()).default([]),
  targetState: z.string().min(1),
})
export type ResearchFindings = z.infer<typeof ResearchFindings>

/**
 * The concept, in the shape Research would have produced.
 *
 * For a run that skipped Research on purpose. Deliberately thin: it states
 * what is actually known — somebody asked for this — and invents nothing
 * else. No users nobody named, no success criteria nobody set. A richer guess
 * would read like research that was never done, and the point of skipping the
 * phase is that its findings are not available.
 *
 * The one thing that *is* known is the concept, which is what the person
 * wrote, and that is a reasonable thing to plan and design against.
 */
export function conceptAsFindings(concept: string): ResearchFindings {
  const text = String(concept ?? '').trim() || 'an application'
  return {
    users: ['the person who asked for this'],
    jobsToBeDone: [text.slice(0, 300)],
    coreFlows: [text.slice(0, 300)],
    nonGoals: [],
    successCriteria: ['it does what the concept describes'],
    constraints: ['Research was skipped for this run, so nothing here was investigated'],
    targetState: text.slice(0, 300),
  }
}

export const Blueprint = z.object({
  stack: z.object({
    name: z.string().min(1),
    rationale: z.string().min(1),
  }),
  contracts: z.array(z.object({
    name: z.string().min(1),
    fields: z.array(z.string()).default([]),
    notes: z.string().default(''),
  })).default([]),
  stateModel: z.array(z.object({
    concern: z.string().min(1),
    kind: z.enum(['server', 'url', 'form', 'ui-local', 'global']),
    notes: z.string().default(''),
  })).default([]),
  components: z.object({
    primitives: z.array(z.string()).default([]),
    composites: z.array(z.string()).default([]),
    patterns: z.array(z.string()).default([]),
    features: z.array(z.string()).default([]),
    views: z.array(z.string()).default([]),
  }),
  directories: z.array(z.string()).default([]),
  risks: z.array(z.object({ risk: z.string().min(1), mitigation: z.string().min(1) })).default([]),
  /**
   * The phase's exit criterion, stated by the model so it can be checked
   * rather than assumed. Without this the criterion — "every core flow maps to
   * named features, components and contracts" — is a sentence nobody can
   * evaluate, which is the same as not having one.
   */
  flowMapping: z.array(z.object({
    flow: z.string().min(1),
    features: z.array(z.string()).default([]),
    components: z.array(z.string()).default([]),
    contracts: z.array(z.string()).default([]),
  })).default([]),
})
export type Blueprint = z.infer<typeof Blueprint>

/**
 * The plan a run has when Architecture was left out.
 *
 * Not a guess at the one Architecture would have written — that would be
 * fiction with a schema around it. It states the two things that *are* known
 * without that phase: the stack, because the scaffold template is
 * deterministic and pinned, and the concept, because somebody wrote it.
 *
 * Everything Architecture would have decided — the contracts, the state
 * model, the component inventory — is left empty rather than invented, so a
 * reader can see that nobody planned it.
 */
export function templateBlueprint(input: { concept?: string; stack?: string }): Blueprint {
  return {
    stack: {
      name: input.stack?.trim() || 'vite-react-ts',
      rationale: 'Architecture was skipped for this run; the verified scaffold template decides the stack.',
    },
    contracts: [],
    stateModel: [],
    components: { primitives: [], composites: [], patterns: [], features: [], views: [] },
    directories: ['src'],
    risks: [{
      risk: 'Nothing planned the structure before it was built',
      mitigation: 'Architecture was skipped deliberately; the template supplies the scaffold and the '
        + 'concept supplies the intent.',
    }],
    flowMapping: [],
  }
}

/** Which core flows the blueprint does not actually account for. */
export function unmappedFlows(flows: string[], blueprint: Blueprint): string[] {
  const norm = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
  const mapped = new Map(blueprint.flowMapping.map((m) => [norm(m.flow), m]))
  return flows.filter((flow) => {
    const m = mapped.get(norm(flow))
    // Named but empty is not mapped. A row that lists nothing is a row that
    // says the flow has nowhere to live.
    return !m || (m.features.length === 0 && m.components.length === 0)
  })
}
