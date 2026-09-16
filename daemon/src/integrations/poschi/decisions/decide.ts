// daemon/src/integrations/poschi/decisions/decide.ts
//
// The decision a movement puts in front of the owner.
//
// Base liveness comes from the measurement (explanations.ts). This file applies
// the business context on top, then builds the actions.
//
// ── Sharpening only ever adds ───────────────────────────────────────────────
//
// `sharpen` may change a reason, or move an explanation from `undetermined` to
// `live`. It may never move one to `ruled_out`, and there is a test asserting
// the live set with any context is a superset of the live set with none. The
// context file is owner-written and will go stale; a stale file that could rule
// things out would make the report more confident than the evidence.

import { headlineValues, formatValue } from '../analysis.js'
import { isFunnel, readFunnel } from './funnel.js'
import type { PoschiMetricInput, PoschiReportInput } from '../ingest/schema.js'
import {
  baseExplanations, cohortComparisonOf, EXPLANATION_ORDER,
  type Explanation, type ExplanationKind,
} from './explanations.js'
import {
  activeChanges, coversWindow, isProductionScope, isRandomisedScope,
  type ContextLoad, type Effort, type PoschiChange, type PoschiLever,
} from './context.js'

export type Period = PoschiReportInput['period']

/** Days between two ISO dates, or null when either is undatable. */
function daysBetween(a: string, b: string): number | null {
  const ta = Date.parse(a), tb = Date.parse(b)
  if (!Number.isFinite(ta) || !Number.isFinite(tb)) return null
  return Math.round((tb - ta) / 86_400_000)
}

/** Levers a metric can be reached from. */
export function leversFor(ctx: ContextLoad, metric: string): PoschiLever[] {
  if (ctx.state !== 'loaded') return []
  return ctx.context.levers.filter((l) => l.affects.includes(metric))
}

/**
 * Changes that could show up in this window.
 *
 * Inside the window, or up to one window-length before it: a change seven days
 * before a seven-day window is still visible in that window's figures.
 *
 * Three filters, and each drops something that would otherwise be offered as a
 * cause it cannot be. Corrected records, because the correction supersedes them
 * and counting both would place one rollout under two scopes. Undated records,
 * because they cannot be placed against a window. And non-production scopes —
 * a staging or internal-only release never reached a user, so it cannot have
 * moved a production metric.
 */
export function changesInWindow(ctx: ContextLoad, metric: string, period: Period): PoschiChange[] {
  if (ctx.state !== 'loaded') return []
  const leverIds = new Set(leversFor(ctx, metric).map((l) => l.id))
  if (leverIds.size === 0) return []

  const span = daysBetween(period.from, period.to) ?? 7
  return activeChanges(ctx.context.changes).filter((c) => {
    if (c.date === 'unknown') return false
    if (!isProductionScope(c.scope)) return false
    if (!c.levers.some((id) => leverIds.has(id))) return false
    const fromStart = daysBetween(period.from, c.date)
    const toEnd = daysBetween(c.date, period.to)
    if (fromStart === null || toEnd === null) return false
    // Within the window, or within one window-length before its start.
    return toEnd >= 0 && fromStart >= -Math.max(span, 1)
  })
}

/**
 * Instrumentation gaps reachable from this metric.
 *
 * Linked by id — metric → levers → surfaces → `gap.surfaceId` — rather than by
 * matching prose. A gap naming no surface is kept: the author recorded a blind
 * spot and could not attribute it, which is still worth a reader knowing.
 */
export function gapsFor(ctx: ContextLoad, metric: string): string[] {
  if (ctx.state !== 'loaded') return []
  const surfaces = new Set(leversFor(ctx, metric).flatMap((l) => l.surfaces))
  if (surfaces.size === 0) return []
  return ctx.context.instrumentationGaps
    .filter((g) => !g.surfaceId || surfaces.has(g.surfaceId))
    .map((g) => g.description)
}

/** Uninstrumented steps on the surfaces this metric can be reached from.
 *
 *  A gap the author did not write down but the step list implies. A step that
 *  exists in the UI and emits nothing is a blind spot whether or not anybody
 *  listed it. */
export function uninstrumentedStepsFor(ctx: ContextLoad, metric: string): string[] {
  if (ctx.state !== 'loaded') return []
  const surfaces = new Set(leversFor(ctx, metric).flatMap((l) => l.surfaces))
  return ctx.context.surfaces
    .filter((s) => surfaces.has(s.id))
    .flatMap((s) => s.steps.filter((st) => !st.instrumented).map((st) => `${s.name}: ${st.name}`))
}

/**
 * Apply the business context to base liveness.
 *
 * Adds and sharpens only. Never sets `ruled_out`.
 */
export function sharpen(
  base: Explanation[], metric: PoschiMetricInput, ctx: ContextLoad, period: Period,
): Explanation[] {
  const changes = changesInWindow(ctx, metric.resource, period)
  const gaps = [...gapsFor(ctx, metric.resource), ...uninstrumentedStepsFor(ctx, metric.resource)]

  return base.map((e) => {
    if (e.kind === 'mechanism') {
      if (changes.length > 0) {
        const c = changes[0]!
        const more = changes.length > 1 ? ` (and ${changes.length - 1} other recorded change(s))` : ''
        const hedge = c.verification === 'verified'
          ? ''
          : ` This change is recorded as "${c.verification}" rather than verified.`
        return {
          ...e,
          reason: `${c.date}: ${c.what}${more} This landed close enough to the window to show up in it.${hedge}`,
        }
      }
      // Only say "nothing changed" when somebody actually looked. If the
      // history review started after the window began, absence of a record says
      // nothing about absence of a change, and reasoning from it would invent
      // evidence out of the author having stopped reading.
      if (
        ctx.state === 'loaded'
        && leversFor(ctx, metric.resource).length > 0
        && coversWindow(ctx.context.coverage, period.from, period.to)
      ) {
        return {
          ...e,
          reason: 'No recorded change in this window touches this metric, which makes a change in who was '
            + 'measured, or something outside Poschi, the likelier account.',
        }
      }
      if (ctx.state === 'loaded' && !coversWindow(ctx.context.coverage, period.from, period.to)) {
        return {
          ...e,
          reason: 'Something about the product or the process may have changed. The change history was '
            + `reviewed from ${ctx.context.coverage.reviewedFrom} to ${ctx.context.coverage.reviewedTo}, which `
            + 'does not span this window, so nothing here can be read as evidence that nothing changed.',
        }
      }
      return e
    }

    // A gap is named but does NOT make the branch live, and the distinction is
    // the same one the note classifier draws. An instrumentation gap is a
    // standing property: the step emitted no event last period and emits none
    // this period. Something that was equally true on both sides of a
    // comparison cannot be what moved it. Marking it live put "confirm the
    // event definition did not change" at the top of the section on the
    // strength of a step that was never instrumented in the first place —
    // asking the reader to rule out a change to something that does not exist.
    //
    // It still belongs in the reason: a gap is why the metric cannot be taken
    // at face value, which is worth reading even though it explains nothing.
    // Nothing is lost by leaving the branch undetermined — gaps generate no
    // actions of their own, and the only thing gated on this branch being live
    // is the event-definition diagnostic.
    if (e.kind === 'measurement' && e.liveness !== 'live' && gaps.length > 0) {
      return {
        ...e,
        reason: `${gaps[0]} Movement inside that gap is invisible. That is a standing gap rather than `
          + 'something that happened during this window, so it limits what this figure can settle rather '
          + 'than explaining why it moved.',
      }
    }

    return e
  })
}

export type ActionKind = 'diagnostic' | 'remedial' | 'measure_unmeasured'
export type Executor = 'claude_code' | 'owner'

export interface DecisionAction {
  kind: ActionKind
  /** Which explanation this sits under. */
  branch: ExplanationKind
  /** What it would settle. Empty for a remedial, which acts rather than settles. */
  settles: ExplanationKind[]
  text: string
  executor: Executor
  effort: Effort
  /** Null when no lever backs it, which is normal for a diagnostic. */
  reversible: boolean | null
  leverId: string | null
  repoPaths: string[]
  /** The flag or config key that gates this lever, when the context names one.
   *  What a staged rollout would actually be switched on with. */
  featureFlag: string | null
  priorAttempt: { date: string; outcome: string | null } | null
}

export const EFFORT_RANK: Record<Effort, number> = {
  hours: 1, days: 2, weeks: 3, months: 4, unknown: 5,
}

/**
 * Which question to settle first when two cost the same.
 *
 * Not arbitrary: each of these can make the ones below it moot. If the
 * instrumentation changed, the figures are not comparable and nothing else is
 * worth asking. If the movement is inside ordinary variation, there may be
 * nothing to explain at all. Only once the number is real and the move is real
 * does it matter who was measured, and only then why.
 *
 * Without this, equal-effort diagnostics fell through to sorting on their own
 * text, and the headline "cheapest thing that separates them" was chosen
 * alphabetically.
 */
export const DIAGNOSTIC_PRECEDENCE: Record<ExplanationKind, number> = {
  measurement: 1,
  noise: 2,
  composition: 3,
  mechanism: 4,
  external: 5,
}

/** One comparator for both pools. Ordering is total, so a report rendered twice
 *  reads the same way — the approval fingerprint depends on it. */
export function compareActions(a: DecisionAction, b: DecisionAction): number {
  if (a.settles.length !== b.settles.length) return b.settles.length - a.settles.length
  if (EFFORT_RANK[a.effort] !== EFFORT_RANK[b.effort]) return EFFORT_RANK[a.effort] - EFFORT_RANK[b.effort]
  // Only meaningful between diagnostics; remedials all settle nothing and sit
  // under one branch each, so this is a no-op among them.
  if (a.settles.length > 0 && b.settles.length > 0) {
    const ap = DIAGNOSTIC_PRECEDENCE[a.branch], bp = DIAGNOSTIC_PRECEDENCE[b.branch]
    if (ap !== bp) return ap - bp
  }
  const ar = a.reversible === false ? 1 : 0, br = b.reversible === false ? 1 : 0
  if (ar !== br) return ar - br
  const at = a.priorAttempt ? 1 : 0, bt = b.priorAttempt ? 1 : 0
  if (at !== bt) return at - bt
  return `${a.leverId ?? ''}${a.text}`.localeCompare(`${b.leverId ?? ''}${b.text}`)
}

/**
 * What would rule each live branch in or out.
 *
 * Derived from the branch type, so these exist with no context file at all —
 * which is what keeps the section useful before the owner has written one.
 */
export function diagnosticsFor(
  explanations: Explanation[], metric: PoschiMetricInput, ctx: ContextLoad, period: Period,
): DecisionAction[] {
  const live = new Set(explanations.filter((e) => e.liveness === 'live').map((e) => e.kind))
  const cc = cohortComparisonOf(metric)
  const changes = changesInWindow(ctx, metric.resource, period)
  const out: DecisionAction[] = []

  const base = {
    kind: 'diagnostic' as const,
    reversible: null,
    leverId: null,
    repoPaths: [] as string[],
    featureFlag: null,
    priorAttempt: null,
  }

  if (live.has('composition')) {
    out.push({
      ...base,
      branch: 'composition',
      settles: ['composition'],
      text: cc
        ? `Recompute ${metric.resource.replace(/_/g, ' ')} for "${cc.previousLabel}" restricted to the `
          + `characteristics present in "${cc.currentLabel}" as well. If the gap closes, the population `
          + 'changed and the product did not.'
        : `Establish whether the comparison figure for ${metric.resource.replace(/_/g, ' ')} describes the `
          + 'same population as the current one. Until that is known, nothing can be called a change.',
      executor: 'claude_code',
      effort: 'hours',
    })
  }

  if (live.has('mechanism')) {
    const c = changes[0]
    out.push({
      ...base,
      branch: 'mechanism',
      settles: ['mechanism'],
      text: c
        ? `Split the window at ${c.date} — "${c.what}" — and compare ${metric.resource.replace(/_/g, ' ')} `
          + 'either side of it. A step at that date points at the change; a gradual slope does not.'
        : `Plot ${metric.resource.replace(/_/g, ' ')} by day across the window. A step points at something `
          + 'that happened on a date; a slope does not.',
      executor: 'claude_code',
      effort: 'hours',
    })

    // The intervention already happened and the data already exists.
    for (const ch of changes.filter((x) => x.outcome === null)) {
      out.push({
        ...base,
        branch: 'mechanism',
        settles: ['mechanism'],
        text: `You shipped "${ch.what}" on ${ch.date} and recorded no outcome. Measuring it now costs no new `
          + `work — the change happened and the data exists.${ch.intended ? ` It was meant to: ${ch.intended}` : ''}`,
        kind: 'measure_unmeasured',
        executor: 'claude_code',
        effort: 'hours',
      })
    }
  }

  if (live.has('measurement')) {
    out.push({
      ...base,
      branch: 'measurement',
      settles: ['measurement'],
      text: `Confirm the event definition behind ${metric.resource.replace(/_/g, ' ')} did not change during `
        + 'the window. A renamed or re-fired event produces a movement with nothing behind it.',
      executor: 'claude_code',
      effort: 'hours',
    })
  }

  if (live.has('noise')) {
    out.push({
      ...base,
      branch: 'noise',
      settles: ['noise'],
      text: `Widen the window until ${metric.resource.replace(/_/g, ' ')} rests on enough records for the `
        + 'movement to exceed ordinary variation. Until then there may be nothing here to explain.',
      executor: 'claude_code',
      effort: 'hours',
    })
  }

  if (live.has('external')) {
    out.push({
      ...base,
      branch: 'external',
      settles: ['external'],
      text: 'Find an independently gathered series covering the same window — a market index, a channel '
        + 'report, anything not produced by Poschi. Product data cannot see outside itself.',
      executor: 'owner',
      effort: 'weeks',
    })
  }

  return out.sort(compareActions)
}

/**
 * What could be done about a branch if it turns out to be true.
 *
 * Empty without a context file, and that is honest: FlowAgent does not know
 * what Poschi can change until somebody tells it.
 *
 * Deprecated and disabled levers are skipped outright. Everything else that is
 * less than certain — an experimental lever, one the author only inferred — is
 * kept and labelled, because a reader can weigh a caveat but cannot weigh a
 * recommendation that hid one.
 */
export function remedialsFor(metric: string, ctx: ContextLoad): DecisionAction[] {
  if (ctx.state !== 'loaded') return []

  return leversFor(ctx, metric)
    .filter((l) => l.status !== 'deprecated' && l.status !== 'disabled')
    .map((lever) => {
      const prior = activeChanges(ctx.context.changes)
        .filter((c) => c.levers.includes(lever.id) && c.outcome !== null)
        .sort((a, b) => b.date.localeCompare(a.date))[0]

      const caveats: string[] = []
      if (lever.status !== 'active') caveats.push(`this lever is recorded as ${lever.status}`)
      if (lever.verification !== 'verified') {
        caveats.push(`it was ${lever.verification} rather than verified in the repository`)
      }

      return {
        kind: 'remedial' as const,
        branch: 'mechanism' as const,
        settles: [],
        text: `${lever.name}. ${lever.what}`.trim()
          + (caveats.length ? ` (Note: ${caveats.join('; ')}.)` : ''),
        executor: lever.kind === 'code' ? ('claude_code' as const) : ('owner' as const),
        effort: lever.effort,
        reversible: lever.reversible,
        leverId: lever.id,
        repoPaths: lever.kind === 'code' ? lever.repoPaths : [],
        featureFlag: lever.featureFlagOrConfig,
        priorAttempt: prior ? { date: prior.date, outcome: prior.outcome } : null,
      }
    }).sort(compareActions)
}

export interface CausalUpgrade {
  to: 'quasi_experimental'
  changeDate: string
  changeWhat: string
  /** Why it stops here and does not reach `controlled`. */
  limits: string[]
}

/**
 * Whether a randomised partial rollout in this window lets a finding rise
 * above correlation.
 *
 * The only such route in the system. It stops at quasi-experimental and says
 * why: the rollout was not designed as an experiment, assignment was never
 * verified, and no comparison was registered in advance.
 */
export function causalUpgradeFor(metric: string, ctx: ContextLoad, period: Period): CausalUpgrade | null {
  const change = changesInWindow(ctx, metric, period).find((c) =>
    // Three conditions, and all three have to hold. The scope has to say people
    // were assigned at random. The mechanism has to be one that could actually
    // do that — a scope reading "random_10_percent" against a direct release is
    // a contradiction in the file, and the reading that claims less wins. And
    // the record has to be verified, or an inference about the repository would
    // become a claim about causation.
    isRandomisedScope(c.scope)
    && (c.rolloutMechanism === 'percentage_rollout' || c.rolloutMechanism === 'feature_flag')
    && c.verification === 'verified')
  if (!change) return null
  return {
    to: 'quasi_experimental',
    changeDate: change.date,
    changeWhat: change.what,
    limits: [
      'The rollout was not designed as an experiment, so nothing was decided in advance about what would '
        + 'count as a result.',
      `Assignment was recorded in the context file as "${change.scope}" via ${change.rolloutMechanism}, but `
        + 'has not been verified against the rollout itself.',
      'No comparison was registered before the change shipped, so the figures were chosen after seeing them.',
    ],
  }
}

export interface MetricDecision {
  metric: string
  /** What moved, in one line. */
  headline: string
  explanations: Explanation[]
  /** The cheapest thing that separates the live branches. Null when none is live. */
  bestDiagnostic: DecisionAction | null
  /** Every action, grouped under the branch it belongs to, in EXPLANATION_ORDER. */
  actionsByBranch: Array<{ branch: ExplanationKind; actions: DecisionAction[] }>
  causalUpgrade: CausalUpgrade | null
  /** Set when a context file loaded but named no lever for this metric.
   *
   *  The join is `lever.affects[]` against the report's `metric.resource`, and
   *  a typo on either side produces a context that loads cleanly, warns about
   *  nothing, and yields no remedial actions at all. Without this the reader
   *  sees a thin section and no reason for it — the failure looks exactly like
   *  "there is nothing to do". */
  leverGapNote: string | null

  /**
   * Stages of this funnel that emit nothing, and what that costs.
   *
   * Deliberately NOT an explanation-branch action. A blind stage is not a
   * candidate reason the number moved — it is the reason no reason can be
   * attributed, which outranks every branch and survives all of them being
   * undetermined. Routed through a branch it was filtered out by liveness
   * exactly when it mattered most: the report with the biggest holes in it
   * showed none of them.
   */
  measurementGaps: string[]
}


/**
 * What this metric cannot see, in the sender's own structure.
 *
 * Reads the funnel rather than the context file: the report says which stages
 * emit an event, which is better evidence about today than an owner-written
 * file that may be months old.
 */
export function measurementGapsFor(metric: PoschiMetricInput): string[] {
  if (!isFunnel(metric)) return []
  const funnel = readFunnel(metric)
  const out: string[] = []
  for (const blind of funnel.blindSegments) {
    const names = blind.stageNames.map((n) => `"${n}"`).join(', ')
    const where = blind.afterName && blind.beforeName
      ? `between "${blind.afterName}" and "${blind.beforeName}"`
      : blind.afterName ? `after "${blind.afterName}"`
        : blind.beforeName ? `before "${blind.beforeName}"` : 'across the flow'
    // Plain language, because this is read by the person who has to decide
    // whether to pay for the tracking. "That stage emits nothing" is the fact;
    // the reason it matters is that a number they already trust is wrong.
    const blamed = blind.afterName ? `"${blind.afterName}"` : 'the step before it'
    out.push(
      `Add tracking to ${names}, ${where}. `
      + `${blind.stageIds.length > 1 ? 'Those steps send' : 'That step sends'} back no data at all, so `
      + `anyone who gives up there is still counted in the total for ${blamed}, the last step that does `
      + `report. Two things follow: ${blamed} looks better than it really is, and nothing in this funnel `
      + 'can be blamed on a specific screen until the missing steps start reporting.',
    )
  }
  if (funnel.blindSegments.length > 0 && funnel.largestDrop) {
    const d = funnel.largestDrop
    out.push(
      `The biggest drop we can currently see is ${Math.round(d.dropRate * 1000) / 10}% between `
      + `"${d.fromName}" and "${d.toName}" — ${d.lost.toLocaleString('en-US')} of the `
      + `${d.fromReached.toLocaleString('en-US')} people who got that far. Treat it as the biggest drop `
      + 'among the steps being watched, not the biggest drop overall: a step that sends no data cannot '
      + 'show a drop, however many people leave there.',
    )
  } else if (funnel.stageCount >= 2 && !funnel.largestDrop) {
    out.push(
      'No two steps in a row both send back data, so drop-off cannot be measured anywhere in this funnel. '
      + 'There is no number here to act on yet — the first piece of work is the tracking itself.',
    )
  }
  return out
}

export function decideFor(metric: PoschiMetricInput, ctx: ContextLoad, period: Period): MetricDecision {
  const { current, previous } = headlineValues(metric)
  const cc = cohortComparisonOf(metric)

  const headline = previous === null
    ? `${metric.resource.replace(/_/g, ' ')}: ${formatValue(current)}, with nothing to compare it to`
    : `${metric.resource.replace(/_/g, ' ')}: ${formatValue(previous)} to ${formatValue(current)}`
      + (cc
        ? ` (${cc.previousLabel} n=${cc.previousN ?? 'unstated'}, ${cc.currentLabel} n=${cc.currentN ?? 'unstated'})`
        : '')

  const explanations = sharpen(baseExplanations(metric), metric, ctx, period)
  const diagnostics = diagnosticsFor(explanations, metric, ctx, period)
  const remedials = remedialsFor(metric.resource, ctx)

  const live = new Set(explanations.filter((e) => e.liveness === 'live').map((e) => e.kind))
  const all = [...diagnostics, ...remedials]
  const actionsByBranch = EXPLANATION_ORDER
    .filter((b) => live.has(b))
    .map((branch) => ({ branch, actions: all.filter((a) => a.branch === branch).sort(compareActions) }))
    .filter((g) => g.actions.length > 0)

  return {
    metric: metric.resource,
    headline,
    explanations,
    // Ranked among diagnostics only. Ranking them against remedials would put a
    // diagnostic above everything, since only a diagnostic settles a branch —
    // and a report that answers every question with "go measure it" is the
    // problem this replaces.
    bestDiagnostic: diagnostics[0] ?? null,
    actionsByBranch,
    causalUpgrade: causalUpgradeFor(metric.resource, ctx, period),
    measurementGaps: measurementGapsFor(metric),
    leverGapNote: ctx.state === 'loaded' && leversFor(ctx, metric.resource).length === 0
      ? `No lever in the business context names "${metric.resource}" in its \`affects\` list, so nothing `
        + 'here knows what could be changed about it. Either no lever touches this metric, or the identifier '
        + 'does not match the one Poschi sends.'
      : null,
  }
}

export function decideAll(report: PoschiReportInput, ctx: ContextLoad): MetricDecision[] {
  return report.metrics.map((m) => decideFor(m, ctx, report.period))
}

export { EXPLANATION_ORDER }
export type { ExplanationKind }
