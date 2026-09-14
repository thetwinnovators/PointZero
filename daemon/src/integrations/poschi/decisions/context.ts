// daemon/src/integrations/poschi/decisions/context.ts
//
// What FlowAgent is allowed to know about Poschi's business.
//
// ── Why this is a file and not a model ──────────────────────────────────────
//
// A report says provider activation moved. Turning that into a decision needs
// to know what Poschi can change, what was already tried, and what it costs —
// none of which is in the data and none of which a model can derive. It is
// produced by Poschi's own Claude project, which has the repository in front of
// it, using docs/poschi/poschi-context-prompt.md.
//
// ── It can add or sharpen, never remove ─────────────────────────────────────
//
// This file is owner-written, will be incomplete, and will go stale. If it
// could rule explanations out, an out-of-date file would make the report more
// confident than the evidence. So it may only make the report more specific or
// more cautious — see `sharpen` in decide.ts.
//
// ── Every enum fails cautious ───────────────────────────────────────────────
//
// `verification`, `status`, `scope` and `rolloutMechanism` say how sure the
// author was, not what they found. A value this build cannot read means the
// author's intent is unknown, and unknown must never normalise to confirmed —
// so each falls back to its most cautious member, not its most useful one.
//
// ── Same gate as inbound data ───────────────────────────────────────────────
//
// It is generated text that lands in a report which leaves the machine. One PII
// hit refuses the whole file, and the report says so rather than quietly
// rendering without it.

import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { scanValue, isForbiddenKey } from '../pii.js'

/** 1.0 was drafted but never shipped; the prompt specifies 1.1. */
export const CONTEXT_SCHEMA_VERSIONS: readonly string[] = ['1.1'] as const

export const POSCHI_CONTEXT_PATH = join(homedir(), '.flowagent', 'poschi-context.json')

/** A context file of levers and prose does not reach this size. */
export const MAX_CONTEXT_BYTES = 512_000

export type LeverKind = 'code' | 'business' | 'ops'
export type Effort = 'hours' | 'days' | 'weeks' | 'months' | 'unknown'
export type LifecycleStatus = 'active' | 'experimental' | 'deprecated' | 'disabled' | 'unknown'
export type Verification = 'verified' | 'inferred' | 'corrected' | 'unknown'
export type RolloutMechanism =
  | 'feature_flag' | 'percentage_rollout' | 'segment_rollout' | 'direct_release'
  | 'configuration_change' | 'database_migration' | 'manual_ops_change' | 'unknown'

export const EFFORTS: readonly Effort[] = ['hours', 'days', 'weeks', 'months', 'unknown'] as const
export const LEVER_KINDS: readonly LeverKind[] = ['code', 'business', 'ops'] as const
export const LIFECYCLE_STATUSES: readonly LifecycleStatus[] =
  ['active', 'experimental', 'deprecated', 'disabled', 'unknown'] as const
export const VERIFICATIONS: readonly Verification[] =
  ['verified', 'inferred', 'corrected', 'unknown'] as const
export const ROLLOUT_MECHANISMS: readonly RolloutMechanism[] = [
  'feature_flag', 'percentage_rollout', 'segment_rollout', 'direct_release',
  'configuration_change', 'database_migration', 'manual_ops_change', 'unknown',
] as const

/** Scopes that never reached a real user, so they cannot explain a production
 *  metric. Treating a staging release as a candidate cause would invent a
 *  reason for a movement it could not have produced. */
export const NON_PRODUCTION_SCOPES: readonly string[] = ['internal_only', 'staging_only', 'unknown'] as const

export interface PoschiSide { id: string; name: string; description: string }

export interface PoschiMetricDefinition {
  id: string
  name: string
  definition: string
  numerator: string
  denominator: string
  primarySide: string
  /** Travels into the report's limitations. What this metric cannot see is a
   *  property of the metric, not of any one week's figures. */
  knownLimitations: string[]
  note: string
}

export interface PoschiSurfaceStep {
  id: string
  name: string
  instrumented: boolean
  event: string | null
  eventLocation: string | null
  platformCoverage: string[]
  note: string
}

export interface PoschiSurface {
  id: string
  name: string
  side: string
  status: LifecycleStatus
  description: string
  steps: PoschiSurfaceStep[]
  repoPaths: string[]
  note: string
}

export interface PoschiLever {
  id: string
  name: string
  status: LifecycleStatus
  what: string
  kind: LeverKind
  affects: string[]
  surfaces: string[]
  repoPaths: string[]
  effort: Effort
  reversible: boolean
  canStageRollout: boolean
  featureFlagOrConfig: string | null
  verification: Verification
  note: string
}

export interface PoschiChange {
  /** Stable and unique. The merge is keyed on it, and corrections reference it. */
  changeId: string
  /** ISO date, or the literal 'unknown'. An undatable change still matters. */
  date: string
  what: string
  levers: string[]
  surfaces: string[]
  scope: string
  rolloutMechanism: RolloutMechanism
  source: { type: string; reference: string }
  intended: string | null
  outcome: string | null
  verification: Verification
  /** Set when this entry corrects an earlier one. History is append-only. */
  correctsChangeId: string | null
  note: string
}

export interface PoschiInstrumentationGap {
  id: string
  /** Links the gap to a surface, and through it to the levers and metrics it
   *  affects. Precise, unlike matching on prose. */
  surfaceId: string
  description: string
  impact: string
  recommendedMeasurement: string
  note: string
}

export interface PoschiConstraint { id: string; description: string; source: string; note: string }

export interface PoschiCoverage {
  /** How far back the repository history was actually reviewed. Absence of a
   *  recorded change is only informative inside this range. */
  reviewedFrom: string
  reviewedTo: string
  notes: string[]
}

export interface PoschiContext {
  schemaVersion: string
  contextId: string
  contextVersion: string
  generatedAt: string
  lastVerifiedAt: string
  coverage: PoschiCoverage
  business: { summary: string; sides: PoschiSide[]; healthyWeekDefinition: string[]; note: string }
  metricDefinitions: PoschiMetricDefinition[]
  surfaces: PoschiSurface[]
  levers: PoschiLever[]
  changes: PoschiChange[]
  instrumentationGaps: PoschiInstrumentationGap[]
  constraints: PoschiConstraint[]
}

export type ContextLoad =
  | { state: 'loaded'; context: PoschiContext; warnings: string[] }
  | { state: 'absent'; path: string }
  | { state: 'malformed'; path: string; detail: string }
  | { state: 'refused'; path: string; rejections: Array<{ path: string; detail: string }> }

function str(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback
}
function strList(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
}
function bool(v: unknown, fallback = false): boolean {
  return typeof v === 'boolean' ? v : fallback
}
function objList(v: unknown): Array<Record<string, unknown>> {
  return Array.isArray(v)
    ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x))
    : []
}
/** Every enum reader falls back to the member that claims least. */
function oneOf<T extends string>(v: unknown, allowed: readonly T[], fallback: T): T {
  const s = str(v)
  return (allowed as readonly string[]).includes(s) ? (s as T) : fallback
}

/**
 * Validate the shape. Structural problems drop the offending entry and warn;
 * only a file that is not a usable context at all is `malformed`.
 *
 * Dropping beats refusing here because a single bad lever should not cost the
 * owner the whole feature — but a dropped entry is always warned about, so a
 * file that keeps losing levers is visible rather than silently thin.
 */
export function checkPoschiContext(raw: unknown, path = POSCHI_CONTEXT_PATH): ContextLoad {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { state: 'malformed', path, detail: 'the context file is not a JSON object' }
  }
  const o = raw as Record<string, unknown>

  const version = str(o.schemaVersion)
  if (!CONTEXT_SCHEMA_VERSIONS.includes(version)) {
    return {
      state: 'malformed',
      path,
      detail: `schema version "${version || 'missing'}" is not one this build reads `
        + `(${CONTEXT_SCHEMA_VERSIONS.join(', ')})`,
    }
  }

  const warnings: string[] = []

  const metricDefinitions: PoschiMetricDefinition[] = []
  for (const [i, m] of objList(o.metricDefinitions).entries()) {
    const id = str(m.id)
    if (!id) { warnings.push(`metricDefinitions[${i}] has no id and was dropped`); continue }
    metricDefinitions.push({
      id,
      name: str(m.name, id),
      definition: str(m.definition),
      numerator: str(m.numerator),
      denominator: str(m.denominator),
      primarySide: str(m.primarySide),
      knownLimitations: strList(m.knownLimitations),
      note: str(m.note),
    })
  }

  const surfaces: PoschiSurface[] = []
  for (const [i, sv] of objList(o.surfaces).entries()) {
    const id = str(sv.id)
    if (!id) { warnings.push(`surfaces[${i}] has no id and was dropped`); continue }
    surfaces.push({
      id,
      name: str(sv.name, id),
      side: str(sv.side),
      status: oneOf(sv.status, LIFECYCLE_STATUSES, 'unknown'),
      description: str(sv.description),
      steps: objList(sv.steps).map((st, j) => ({
        id: str(st.id, `step_${j}`),
        name: str(st.name),
        // True only when an event is named. A step claiming instrumentation
        // with no event is the blind spot the gaps list exists to surface.
        instrumented: bool(st.instrumented) && typeof st.event === 'string' && st.event.length > 0,
        event: typeof st.event === 'string' && st.event ? st.event : null,
        eventLocation: typeof st.eventLocation === 'string' && st.eventLocation ? st.eventLocation : null,
        platformCoverage: strList(st.platformCoverage),
        note: str(st.note),
      })),
      repoPaths: strList(sv.repoPaths),
      note: str(sv.note),
    })
  }

  const levers: PoschiLever[] = []
  for (const [i, lv] of objList(o.levers).entries()) {
    const id = str(lv.id)
    if (!id) { warnings.push(`levers[${i}] has no id and was dropped`); continue }
    const surfaceIds = strList(lv.surfaces)
    for (const sid of surfaceIds) {
      if (!surfaces.some((s) => s.id === sid)) warnings.push(`lever "${id}" names unknown surface "${sid}"`)
    }
    levers.push({
      id,
      name: str(lv.name, id),
      // An unreadable status is not an active one. Acting on a lever that no
      // longer exists is the failure this field prevents.
      status: oneOf(lv.status, LIFECYCLE_STATUSES, 'unknown'),
      what: str(lv.what),
      // An unreadable kind is the owner's call, never Claude Code's: proposing
      // a code change against something that is not code wastes a run at best.
      kind: oneOf(lv.kind, LEVER_KINDS, 'business'),
      affects: strList(lv.affects),
      surfaces: surfaceIds,
      repoPaths: strList(lv.repoPaths),
      effort: oneOf(lv.effort, EFFORTS, 'unknown'),
      reversible: bool(lv.reversible),
      canStageRollout: bool(lv.canStageRollout),
      featureFlagOrConfig: typeof lv.featureFlagOrConfig === 'string' && lv.featureFlagOrConfig
        ? lv.featureFlagOrConfig
        : null,
      verification: oneOf(lv.verification, VERIFICATIONS, 'unknown'),
      note: str(lv.note),
    })
  }

  const changes: PoschiChange[] = []
  for (const [i, cv] of objList(o.changes).entries()) {
    const changeId = str(cv.changeId)
    const what = str(cv.what)
    if (!changeId) { warnings.push(`changes[${i}] has no changeId and was dropped`); continue }
    if (!what) { warnings.push(`change "${changeId}" says nothing and was dropped`); continue }
    const leverIds = strList(cv.levers)
    for (const lid of leverIds) {
      if (!levers.some((l) => l.id === lid)) warnings.push(`change "${changeId}" names unknown lever "${lid}"`)
    }
    const src = (cv.source ?? {}) as Record<string, unknown>
    changes.push({
      changeId,
      date: str(cv.date, 'unknown'),
      what,
      levers: leverIds,
      surfaces: strList(cv.surfaces),
      // Free text: the schema allows `segment:<name>` and `random_N_percent`,
      // so it is kept verbatim and read by isProductionScope / isRandomisedScope.
      scope: str(cv.scope, 'unknown'),
      rolloutMechanism: oneOf(cv.rolloutMechanism, ROLLOUT_MECHANISMS, 'unknown'),
      source: { type: str(src.type, 'unknown'), reference: str(src.reference) },
      intended: typeof cv.intended === 'string' && cv.intended.trim() ? cv.intended : null,
      outcome: typeof cv.outcome === 'string' && cv.outcome.trim() ? cv.outcome : null,
      verification: oneOf(cv.verification, VERIFICATIONS, 'unknown'),
      correctsChangeId: typeof cv.correctsChangeId === 'string' && cv.correctsChangeId
        ? cv.correctsChangeId
        : null,
      note: str(cv.note),
    })
  }

  const instrumentationGaps: PoschiInstrumentationGap[] = []
  for (const [i, g] of objList(o.instrumentationGaps).entries()) {
    const description = str(g.description)
    if (!description) { warnings.push(`instrumentationGaps[${i}] says nothing and was dropped`); continue }
    const surfaceId = str(g.surfaceId)
    if (surfaceId && !surfaces.some((s) => s.id === surfaceId)) {
      warnings.push(`instrumentation gap "${str(g.id, String(i))}" names unknown surface "${surfaceId}"`)
    }
    instrumentationGaps.push({
      id: str(g.id, `gap_${i}`),
      surfaceId,
      description,
      impact: str(g.impact, 'unknown'),
      recommendedMeasurement: str(g.recommendedMeasurement),
      note: str(g.note),
    })
  }

  const constraints: PoschiConstraint[] = []
  for (const [i, c] of objList(o.constraints).entries()) {
    const description = str(c.description)
    if (!description) { warnings.push(`constraints[${i}] says nothing and was dropped`); continue }
    constraints.push({
      id: str(c.id, `constraint_${i}`),
      description,
      source: str(c.source),
      note: str(c.note),
    })
  }

  const cov = (o.coverage ?? {}) as Record<string, unknown>
  const b = (o.business ?? {}) as Record<string, unknown>

  const context: PoschiContext = {
    schemaVersion: version,
    contextId: str(o.contextId, 'poschi_product_context'),
    contextVersion: str(o.contextVersion),
    generatedAt: str(o.generatedAt),
    lastVerifiedAt: str(o.lastVerifiedAt),
    coverage: {
      reviewedFrom: str(cov.repoHistoryReviewedFrom, 'unknown'),
      reviewedTo: str(cov.repoHistoryReviewedTo, 'unknown'),
      notes: strList(cov.notes),
    },
    business: {
      summary: str(b.summary),
      sides: objList(b.sides).map((s, i) => ({
        id: str(s.id, `side_${i}`), name: str(s.name), description: str(s.description),
      })),
      healthyWeekDefinition: strList(b.healthyWeekDefinition),
      note: str(b.note),
    },
    metricDefinitions,
    surfaces,
    levers,
    changes,
    instrumentationGaps,
    constraints,
  }

  // ── The gate ──
  //
  // Runs last, over the normalised structure, so it sees exactly the strings
  // that will reach a report rather than whatever shape arrived.
  const rejections: Array<{ path: string; detail: string }> = []

  for (const key of Object.keys(o)) {
    if (isForbiddenKey(key, o[key])) {
      rejections.push({ path: key, detail: 'this key may hold personal records' })
    }
  }
  for (const [p, text] of contextStrings(context)) {
    for (const hit of scanValue(text)) {
      rejections.push({ path: p, detail: `contains what looks like ${hit.label}` })
    }
  }
  if (rejections.length > 0) return { state: 'refused', path, rejections }

  return { state: 'loaded', warnings, context }
}

/** Every free-text string in the file, with a path a reader can act on.
 *
 *  One list, used by the gate here and available to anything else that needs to
 *  know what prose the file contributes. A field added to the schema and not
 *  added here is a field that never gets scanned. */
export function contextStrings(c: PoschiContext): Array<[string, string]> {
  return [
    ['business.summary', c.business.summary],
    ['business.note', c.business.note],
    ...c.business.sides.flatMap((s, i) => [
      [`business.sides[${i}].name`, s.name], [`business.sides[${i}].description`, s.description],
    ] as Array<[string, string]>),
    ...c.business.healthyWeekDefinition.map((h, i) => [`business.healthyWeekDefinition[${i}]`, h] as [string, string]),
    ...c.coverage.notes.map((n, i) => [`coverage.notes[${i}]`, n] as [string, string]),
    ...c.metricDefinitions.flatMap((m, i) => [
      [`metricDefinitions[${i}].name`, m.name], [`metricDefinitions[${i}].definition`, m.definition],
      [`metricDefinitions[${i}].numerator`, m.numerator], [`metricDefinitions[${i}].denominator`, m.denominator],
      [`metricDefinitions[${i}].note`, m.note],
      ...m.knownLimitations.map((k, j) => [`metricDefinitions[${i}].knownLimitations[${j}]`, k] as [string, string]),
    ] as Array<[string, string]>),
    ...c.surfaces.flatMap((s, i) => [
      [`surfaces[${i}].name`, s.name], [`surfaces[${i}].description`, s.description], [`surfaces[${i}].note`, s.note],
      ...s.steps.flatMap((st, j) => [
        [`surfaces[${i}].steps[${j}].name`, st.name], [`surfaces[${i}].steps[${j}].note`, st.note],
      ] as Array<[string, string]>),
    ] as Array<[string, string]>),
    ...c.levers.flatMap((l, i) => [
      [`levers[${i}].name`, l.name], [`levers[${i}].what`, l.what], [`levers[${i}].note`, l.note],
    ] as Array<[string, string]>),
    ...c.changes.flatMap((ch, i) => [
      [`changes[${i}].what`, ch.what], [`changes[${i}].intended`, ch.intended ?? ''],
      [`changes[${i}].outcome`, ch.outcome ?? ''], [`changes[${i}].note`, ch.note],
    ] as Array<[string, string]>),
    ...c.instrumentationGaps.flatMap((g, i) => [
      [`instrumentationGaps[${i}].description`, g.description],
      [`instrumentationGaps[${i}].recommendedMeasurement`, g.recommendedMeasurement],
      [`instrumentationGaps[${i}].note`, g.note],
    ] as Array<[string, string]>),
    ...c.constraints.flatMap((k, i) => [
      [`constraints[${i}].description`, k.description], [`constraints[${i}].note`, k.note],
    ] as Array<[string, string]>),
  ]
}

/**
 * Read the context file from disk.
 *
 * Every failure is a distinct state rather than a null, because "there is no
 * context file" and "the context file was refused" must not render identically
 * — the second is something the owner needs to fix.
 */
export function loadPoschiContext(path = POSCHI_CONTEXT_PATH): ContextLoad {
  if (!existsSync(path)) return { state: 'absent', path }

  let text: string
  try {
    text = readFileSync(path, 'utf8')
  } catch (e) {
    return { state: 'malformed', path, detail: `could not be read: ${(e as Error).message}` }
  }

  // Checked before parsing, so an oversized file costs a length comparison.
  if (Buffer.byteLength(text, 'utf8') > MAX_CONTEXT_BYTES) {
    return {
      state: 'malformed',
      path,
      detail: `the file is larger than the ${MAX_CONTEXT_BYTES} byte cap for a context file`,
    }
  }

  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch (e) {
    return { state: 'malformed', path, detail: `is not valid JSON: ${(e as Error).message}` }
  }
  return checkPoschiContext(raw, path)
}

/**
 * Merge an incoming change list onto the existing one.
 *
 * Keyed on `changeId`, which the schema requires to be stable and unique, so
 * re-running the prompt updates what it re-finds and leaves everything else
 * alone. Regenerating the file must not be able to erase history the owner
 * accumulated — a change from four months ago is what makes a current movement
 * interpretable.
 */
export function mergeChanges(existing: PoschiChange[], incoming: PoschiChange[]): PoschiChange[] {
  const byId = new Map<string, PoschiChange>()
  for (const c of existing) byId.set(c.changeId, c)
  for (const c of incoming) byId.set(c.changeId, c)

  // Newest first; undated last, because a change nobody could date cannot be
  // placed against a window and should not push a dated one down.
  return [...byId.values()].sort((a, b) => {
    const ad = a.date === 'unknown', bd = b.date === 'unknown'
    if (ad !== bd) return ad ? 1 : -1
    if (ad && bd) return a.changeId.localeCompare(b.changeId)
    return b.date.localeCompare(a.date)
  })
}

/**
 * The changes that still describe reality.
 *
 * History is append-only: a correction is a new record and the original stays
 * in the file. Reasoning has to use the correction and not both, or a rollout
 * that was corrected from "everyone" to "a random tenth" would be counted
 * twice, under two different scopes.
 */
export function activeChanges(changes: PoschiChange[]): PoschiChange[] {
  const corrected = new Set(
    changes.map((c) => c.correctsChangeId).filter((x): x is string => typeof x === 'string'),
  )
  return changes.filter((c) => !corrected.has(c.changeId))
}

export type ContextSave =
  | { ok: true; context: PoschiContext; warnings: string[]; changesKept: number; changesAdded: number }
  | { ok: false; state: 'malformed'; detail: string }
  | { ok: false; state: 'refused'; rejections: Array<{ path: string; detail: string }> }

/**
 * Accept an uploaded context file and write it.
 *
 * Validated and gated exactly as a file read from disk would be — an upload is
 * not a more trusted source than the filesystem, it is a less trusted one.
 *
 * History is merged rather than replaced. Re-running the prompt produces
 * whatever the repository shows today, and a change from four months ago is
 * what makes a current movement interpretable; letting an upload shorten the
 * history would quietly cost the reports their context. The incoming version of
 * a change wins on `changeId`, so corrections still land.
 */
export function savePoschiContext(raw: unknown, path = POSCHI_CONTEXT_PATH): ContextSave {
  const checked = checkPoschiContext(raw, path)
  if (checked.state === 'malformed') return { ok: false, state: 'malformed', detail: checked.detail }
  if (checked.state === 'refused') return { ok: false, state: 'refused', rejections: checked.rejections }
  if (checked.state === 'absent') return { ok: false, state: 'malformed', detail: 'nothing to save' }

  const existing = loadPoschiContext(path)
  const priorChanges = existing.state === 'loaded' ? existing.context.changes : []
  const merged = mergeChanges(priorChanges, checked.context.changes)

  const incomingIds = new Set(checked.context.changes.map((c) => c.changeId))
  const context: PoschiContext = { ...checked.context, changes: merged }

  writeFileSync(path, JSON.stringify(toFileShape(context), null, 2), 'utf8')
  return {
    ok: true,
    context,
    warnings: checked.warnings,
    changesKept: merged.filter((c) => !incomingIds.has(c.changeId)).length,
    changesAdded: merged.filter((c) => incomingIds.has(c.changeId)).length,
  }
}

/** Back to the shape the prompt produces, so a file written here is one the
 *  next run can be handed as its starting point. `coverage` is the only field
 *  whose names differ between the file and the parsed form. */
function toFileShape(c: PoschiContext): Record<string, unknown> {
  const { coverage, ...rest } = c
  return {
    ...rest,
    coverage: {
      repoHistoryReviewedFrom: coverage.reviewedFrom,
      repoHistoryReviewedTo: coverage.reviewedTo,
      notes: coverage.notes,
    },
  }
}

/** Whether a rollout reached real users at all.
 *
 *  A staging or internal-only release cannot have moved a production metric, so
 *  offering it as a candidate cause would invent a reason for a movement it
 *  could not have produced. An unreadable scope is excluded for the same
 *  reason: it is not known to have reached anyone. */
export function isProductionScope(scope: string): boolean {
  const s = String(scope ?? '').trim()
  if (!s) return false
  return !NON_PRODUCTION_SCOPES.includes(s)
}

/** Whether a rollout assigned people at random.
 *
 *  The only thing in this system that can lift a finding above correlation, so
 *  it matches one explicit shape and nothing else. A named segment is a
 *  self-selected group and treating it as randomised would let a report claim
 *  strength it has not got. */
export function isRandomisedScope(scope: string): boolean {
  return /^random_\d+(?:_percent)?$/.test(String(scope ?? '').trim())
}

/**
 * Whether the repository history was actually read across this window.
 *
 * Gates one specific inference. "No recorded change touches this metric" is
 * informative — it makes composition and external likelier — but only when
 * somebody looked. If the review started after the window began, absence of a
 * record says nothing at all about absence of a change, and the report must not
 * reason from it.
 */
export function coversWindow(coverage: PoschiCoverage, from: string, to: string): boolean {
  const f = Date.parse(coverage.reviewedFrom)
  const t = Date.parse(coverage.reviewedTo)
  const wf = Date.parse(from)
  const wt = Date.parse(to)
  if (![f, t, wf, wt].every(Number.isFinite)) return false
  return f <= wf && t >= wt
}
