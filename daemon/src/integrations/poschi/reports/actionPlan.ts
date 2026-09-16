// daemon/src/integrations/poschi/reports/actionPlan.ts
//
// What to do, in what order, and how you would know it worked.
//
// ── The report had findings and no plan ──────────────────────────────────────
//
// Every piece of this already existed on the record and was printed as a flat
// list: the cheapest diagnostic per metric, the remedial actions under each
// branch, the measurement gaps, the effort on every action, and the baseline
// each figure moved away from. What was missing was the shape a reader needs —
// an order to work in, a window for each piece of work, something to hand over
// at the end of each window, and a number that says whether it worked.
//
// ── Nothing here is invented ─────────────────────────────────────────────────
//
// The ranking is a rule applied to what the decisions already say, and the rule
// is stated on the page:
//
//   P0  A measurement gap, or a repair the diagnosis depends on. It goes first
//       because until it is done the numbers under it cannot be acted on at
//       all — not because it is the largest number.
//   P1  The metrics that moved worst against their own direction.
//   P2  Everything else that has an action attached.
//
// The 30-day windows are a sequence, not a schedule: diagnose, fix what the
// diagnosis confirmed, test what it did not settle, then measure. Work lands in
// a window by its own `effort` and `kind`, so a report with nothing to fix
// produces a fix window that says so rather than one filled to look busy.
//
// ── The targets are the report's own baselines ───────────────────────────────
//
// A target invented here would be a forecast, and a forecast from one week of
// aggregates is a guess with a decimal point on it. So the target for a metric
// that fell is the figure it fell FROM — a number this business has already
// achieved — and for one that held or improved it is "do not give this back".
// That is the one target this data can support, and the page says so.

import type { PoschiIntelligenceReport } from './types.js'
import type { DecisionAction, MetricDecision } from '../decisions/decide.js'
import { EFFORT_RANK } from '../decisions/decide.js'

export type Rank = 'P0' | 'P1' | 'P2'

export interface PlanPriority {
  rank: Rank
  /** The metric, in the reader's words. */
  title: string
  /** What the work is. */
  detail: string
  /** What the business gets, stated as the movement it would produce. */
  outcome: string
  /** Why it is ranked where it is. Printed, so the order can be argued with. */
  because: string
  metric: string
  owner: string | null
}

export interface PlanPhase {
  window: string
  title: string
  steps: string[]
  /** What exists at the end of the window that did not exist at the start. */
  deliverable: string
  /** Set when the window has nothing in it, and says why rather than padding. */
  emptyReason: string | null
}

export interface SuccessMeasure {
  metric: string
  current: string
  target: string
  /** Where the target came from. Never a forecast. */
  basis: string
}

export interface LeadershipAsk {
  title: string
  detail: string
}

export interface ActionPlan {
  /** One paragraph: what this business should do about this week. */
  recommendation: string
  /** What this recommendation is and is not, before anyone acts on it. */
  caveat: string
  priorities: PlanPriority[]
  phases: PlanPhase[]
  measures: SuccessMeasure[]
  asks: LeadershipAsk[]
  bottomLine: string
}

const words = (s: string) => String(s ?? '').replace(/_/g, ' ')

/** A metric id where a sentence starts. Metric ids are lower_snake_case, and
 *  left alone they opened bullets in lower case beside prose that did not. */
const Words = (s: string) => {
  const t = words(s).trim()
  return t.charAt(0).toUpperCase() + t.slice(1)
}

const gapsOf = (d: MetricDecision): string[] =>
  Array.isArray(d?.measurementGaps) ? d.measurementGaps : []

const actionsOf = (d: MetricDecision): DecisionAction[] =>
  (d?.actionsByBranch ?? []).flatMap((g) => g.actions ?? [])

const num = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null

/** A figure as the reader sees it elsewhere in the document. */
function show(v: number, isRate: boolean): string {
  return isRate ? `${(v * 100).toFixed(v < 0.1 ? 2 : 1)}%` : v.toLocaleString('en-US')
}

interface Movement {
  metric: string
  title: string
  current: number
  baseline: number
  isRate: boolean
  /** Negative when the metric moved the wrong way for its own direction. */
  goodness: number
  higherIsBetter: boolean | null
  /** True when the two figures describe the same population. False for two
   *  cohorts, which is still a movement between periods but carries a caveat
   *  that has to travel with every sentence derived from it. */
  sameGroup: boolean
}

/**
 * How each metric moved, against the direction that metric is supposed to move.
 *
 * `goodness` is signed relative change corrected for directionality, so an
 * error rate going up and an activation rate going down are both negative and
 * can be ranked against each other. A metric whose direction is `neutral` is
 * left out of the ranking entirely rather than assumed: calling a movement bad
 * is a judgement, and a wrong one here would put the wrong work first.
 */
function movements(report: PoschiIntelligenceReport): Movement[] {
  const out: Movement[] = []
  for (const spec of report.charts ?? []) {
    const pts = spec.points ?? []
    if (pts.length < 2) continue

    // ── Which comparisons are a movement at all ──
    //
    // `same_population_over_time` plainly is. `different_cohorts` is too — two
    // successive intakes measured the same way — and excluding it emptied the
    // priority list of the metric that matters most on a marketplace, because
    // activation is almost always a cohort comparison. It carries a caveat
    // rather than a veto, and the caveat travels with every sentence below.
    //
    // `different_segments` is NOT a movement. Mobile against desktop is two
    // groups at one moment; ranking it as "the metric fell 30%" would invent a
    // decline out of a split. `unknown` is refused for the same reason: a
    // comparison nobody described cannot be read as a change.
    const design = spec.metric?.comparisonDesign
    if (design !== 'same_population_over_time' && design !== 'different_cohorts') continue

    const baseline = num(pts[0]!.value)
    const current = num(pts[1]!.value)
    if (baseline === null || current === null || baseline === 0) continue
    const dir = spec.metric.directionality
    if (dir === 'neutral') continue
    const higherIsBetter = dir === 'higher_is_better'
    const rel = (current - baseline) / Math.abs(baseline)
    out.push({
      metric: spec.metric.metricId,
      title: spec.metric.title || words(spec.metric.metricId),
      current, baseline,
      isRate: spec.metric.unit === 'rate',
      goodness: higherIsBetter ? rel : -rel,
      higherIsBetter,
      sameGroup: design === 'same_population_over_time',
    })
  }
  return out.sort((a, b) => a.goodness - b.goodness)
}

/** The team a metric's work would land with, when the decisions named one. */
function ownerFor(report: PoschiIntelligenceReport, metric: string): string | null {
  const rec = (report.recommendations ?? []).find((r: any) => r.metric === metric && (r as any).owner)
  return (rec as any)?.owner ?? null
}

function prioritiesFrom(report: PoschiIntelligenceReport, moves: Movement[]): PlanPriority[] {
  const decisions = report.decisions ?? []
  const out: PlanPriority[] = []
  const byMetric = new Map(moves.map((m) => [m.metric, m]))

  // ── P0: what has to be true before anything else here is worth doing ──
  for (const d of decisions) {
    const gaps = gapsOf(d)
    if (gaps.length === 0) continue
    out.push({
      rank: 'P0',
      title: `Close the tracking gaps in ${words(d.metric)}`,
      detail: gaps.slice(0, 2).join(' '),
      outcome: 'Drop-off in this flow becomes measurable at all, so the work below can be aimed at a '
        + 'specific step instead of at the whole funnel.',
      because: 'Ranked first because it is not a number that moved — it is the reason a number cannot be '
        + 'read. Every figure for this metric is currently being attributed to the last step that '
        + 'happens to report.',
      metric: d.metric,
      owner: ownerFor(report, d.metric),
    })
  }

  // ── P1 and P2: the metrics that moved, worst first ──
  for (const [i, m] of moves.entries()) {
    if (m.goodness >= 0) continue
    const d = decisions.find((x) => x.metric === m.metric)
    const best = d?.bestDiagnostic ?? null
    const remedial = d ? actionsOf(d).filter((a) => a.kind === 'remedial') : []
    const rank: Rank = i < 2 ? 'P1' : 'P2'
    const drop = Math.abs(m.goodness * 100).toFixed(1)
    out.push({
      rank,
      title: m.title,
      detail: best
        ? best.text
        : remedial[0]?.text
          ?? 'No action is attached to this metric yet. The first step is the diagnosis in days 1 to 3.',
      outcome: `${m.title} back toward ${show(m.baseline, m.isRate)}, from ${show(m.current, m.isRate)} `
        + 'today — a level this business has already reached once.',
      because: `It moved ${drop}% the wrong way this period, the ${
        i === 0 ? 'largest' : i === 1 ? 'second largest' : `${i + 1}th largest`} adverse movement in the `
        + `report.${m.sameGroup
          ? ''
          : ' The two figures are different intakes rather than the same people measured twice, so part '
            + 'of the movement may be a change in who signed up.'}`,
      metric: m.metric,
      owner: ownerFor(report, m.metric),
    })
  }

  // Everything with an action but no comparable movement still belongs on the
  // list. Dropping it would make "nothing moved" read as "nothing to do".
  for (const d of decisions) {
    if (out.some((p) => p.metric === d.metric)) continue
    if (byMetric.has(d.metric)) continue
    const best = d.bestDiagnostic ?? actionsOf(d)[0] ?? null
    if (!best) continue
    out.push({
      rank: 'P2',
      title: Words(d.metric),
      detail: best.text,
      outcome: 'The explanations still open for this metric are narrowed to one.',
      because: 'No comparable baseline was supplied for this metric, so it cannot be ranked by movement. '
        + 'It carries an action, so it is listed rather than dropped.',
      metric: d.metric,
      owner: ownerFor(report, d.metric),
    })
  }

  const order: Record<Rank, number> = { P0: 0, P1: 1, P2: 2 }
  return out.sort((a, b) => order[a.rank] - order[b.rank])
}

/**
 * The four windows.
 *
 * Work lands in a window by what it IS, not by how many slots need filling. A
 * window with nothing in it says why it is empty, because a plan that invents
 * a fix before anything has been diagnosed is the failure this whole pipeline
 * is built to avoid.
 */
function phasesFrom(report: PoschiIntelligenceReport): PlanPhase[] {
  const decisions = report.decisions ?? []
  const all = decisions.flatMap((d) => actionsOf(d).map((a) => ({ d, a })))

  const diagnostics = decisions
    .filter((d) => d.bestDiagnostic)
    .map((d) => `${Words(d.metric)}: ${d.bestDiagnostic!.text}`)
  const gaps = decisions.flatMap((d) => gapsOf(d))
  const quick = all
    .filter(({ a }) => a.kind === 'remedial' && EFFORT_RANK[a.effort] <= 2)
    .map(({ d, a }) => `${Words(d.metric)}: ${a.text}`)
  const slow = all
    .filter(({ a }) => a.kind === 'remedial' && EFFORT_RANK[a.effort] > 2)
    .map(({ d, a }) => `${Words(d.metric)}: ${a.text}`)
  const open = decisions.filter((d) =>
    (d.explanations ?? []).filter((e: any) => e.liveness === 'live').length > 1)

  return [
    {
      window: 'Days 1–3',
      title: 'Find out what is actually happening',
      steps: [...diagnostics.slice(0, 4), ...gaps.slice(0, 2)],
      deliverable: 'A ranked list of confirmed causes, and a baseline for every step in the funnel that '
        + 'does not currently have one.',
      emptyReason: diagnostics.length + gaps.length === 0
        ? 'Nothing in this period needs diagnosing: no metric has more than one explanation still open, '
          + 'and no step is missing its tracking.'
        : null,
    },
    {
      window: 'Days 4–10',
      title: 'Fix what the diagnosis confirmed',
      steps: quick.slice(0, 5),
      deliverable: 'Verified fixes, checked end to end on the same journey a customer takes.',
      emptyReason: quick.length === 0
        ? 'No fix in this report can be completed inside a week. That is not a gap — it means nothing '
          + 'here has been narrowed to a specific cause yet, and days 1 to 3 are what would narrow it.'
        : null,
    },
    {
      window: 'Days 11–20',
      title: 'Test what the diagnosis could not settle',
      steps: [
        ...open.slice(0, 3).map((d) => `${Words(d.metric)}: change one thing for a randomly chosen group `
          + 'and compare against a group left alone. Nothing in this week\'s data separates the '
          + 'explanations, so only an intervention will.'),
        ...slow.slice(0, 2),
      ],
      deliverable: 'Experiment results with the conversion and guardrail metrics stated up front, so the '
        + 'result cannot be read after the fact as whichever outcome is convenient.',
      emptyReason: open.length + slow.length === 0
        ? 'Nothing here needs an experiment: every metric that moved has one explanation left, and that '
          + 'explanation is being acted on directly.'
        : null,
    },
    {
      window: 'Days 21–30',
      title: 'Check whether any of it worked',
      steps: [
        'Compare each metric in the table opposite against the target beside it, on the same population '
          + 'and the same length of window.',
        'Look at completed outcomes, not attempts — a booking started is not a booking kept.',
        'Check the guardrails as well as the target: a metric that improves while another gets worse has '
          + 'moved the problem rather than fixed it.',
        ...(gaps.length
          ? ['Confirm the tracking added in days 1 to 3 is reporting, before reading any drop-off figure '
            + 'derived from it.']
          : []),
      ],
      deliverable: 'A 30-day review against the measures opposite, and a decision on what to fund next.',
      emptyReason: null,
    },
  ]
}

function measuresFrom(moves: Movement[]): SuccessMeasure[] {
  return moves.map((m) => ({
    metric: m.title,
    current: show(m.current, m.isRate),
    target: m.goodness < 0
      ? `${m.higherIsBetter ? '≥' : '≤'} ${show(m.baseline, m.isRate)}`
      : `hold at ${m.higherIsBetter ? 'or above' : 'or below'} ${show(m.current, m.isRate)}`,
    basis: (m.goodness < 0
      ? 'Its own figure from the previous period — a level already reached once, not a forecast.'
      : 'It did not move the wrong way this period. The target is to keep it there.')
      + (m.sameGroup ? '' : ' Compare on a cohort old enough to have had the chance to convert: these '
        + 'two figures are different intakes.'),
  }))
}

/**
 * What a decision-maker should ask for before committing money.
 *
 * Two sources, and the page distinguishes them. The first is what THIS report
 * says it could not see. The second is what the report's own schema has no
 * field for — which is a fact about the format, not a claim that the business
 * does not measure it, and saying otherwise would be an accusation drawn from
 * an absence.
 */
function asksFrom(report: PoschiIntelligenceReport): LeadershipAsk[] {
  const out: LeadershipAsk[] = []
  const gaps = (report.decisions ?? []).flatMap((d) => gapsOf(d))
  if (gaps.length) {
    out.push({
      title: 'Funnel diagnostics',
      detail: `${gaps.length} step${gaps.length === 1 ? '' : 's'} in this report send back no data. Ask for `
        + 'those events, split by device, so drop-off can be attributed to a screen instead of to '
        + 'whichever step happens to report.',
    })
  }
  for (const q of (report.dataQuality ?? []).slice(0, 2)) {
    out.push({ title: 'Data quality', detail: q })
  }
  out.push(
    {
      title: 'Revenue and unit economics',
      detail: 'Gross booking value, revenue per completed booking, refunds, payment failures and '
        + 'acquisition cost. None of it has a field in this report format, so no recommendation here has '
        + 'been weighed against what it earns or costs.',
    },
    {
      title: 'Server-side reliability',
      detail: 'Errors and timeouts as the server saw them, with the number of bookings each one affected. '
        + 'This report carries client-side aggregates only, which show that something failed but not how '
        + 'much business it cost.',
    },
    {
      title: 'Cohort lifecycle',
      detail: 'Activation and retention by acquisition channel and by onboarding stage. Comparisons here '
        + 'are between whole periods, which cannot separate a real change from a change in who signed up.',
    },
  )
  return out
}

export function buildActionPlan(report: PoschiIntelligenceReport): ActionPlan {
  const moves = movements(report)
  const priorities = prioritiesFrom(report, moves)
  const worst = moves.filter((m) => m.goodness < 0)
  const p0 = priorities.filter((p) => p.rank === 'P0')

  const recommendation = priorities.length === 0
    ? 'Nothing in this period\'s data supports a change of direction. That is a statement about how much '
      + 'this report can see, not a finding that everything is working — read the limitations at the back '
      + 'before treating it as reassurance.'
    : p0.length > 0
      ? `Fix the tracking before funding anything else. ${p0.length} part${p0.length === 1 ? '' : 's'} of `
        + `the funnel report nothing at all, which means ${
          worst.length > 0
            ? `the ${worst.length} metric${worst.length === 1 ? '' : 's'} that moved the wrong way this `
              + 'period cannot yet be attributed to a specific step'
            : 'no drop-off figure in this report can be attributed to a specific step'
        }. Once those steps report, the priorities below can be worked in order, worst movement first.`
      : `Work the ${priorities.length} priorit${priorities.length === 1 ? 'y' : 'ies'} below in order, `
        + `starting with ${priorities[0]!.title.toLowerCase()} — the largest adverse movement in this `
        + 'period. Each one names the cheapest thing that would confirm the cause before anything is '
        + 'built.'

  // ── The causal clause is the Critic's to give, not this file's ──
  //
  // It read "Nobody intervened in this data" on every report, including one the
  // Critic had graded as a controlled comparison — where somebody had. The rest
  // of the document drops that sentence for a controlled design, and a
  // recommendations page that kept it would be the one place the report
  // understated its own evidence.
  const controlled = report.criticReview?.causalConfidence === 'controlled'
  const caveat = 'This is a prioritization based on the aggregates supplied for this period. '
      + (controlled
        ? 'The ordering is a judgement about risk and sequence rather than a diagnosis, and it is no '
          + 'stronger than the comparison behind each figure. '
        : 'Nobody intervened in this data, so nothing here has been shown to cause anything else, and '
          + 'the ordering is a judgement about risk and sequence rather than a diagnosis. ')
      + 'The report format carries no revenue, acquisition cost, individual journey or server-side '
      + 'telemetry, so none of these recommendations has been weighed against what it would earn or cost.'

  const bottomLine = p0.length > 0
    ? 'Instrument first, then fix, then test. Holding acquisition spend until the funnel can be read end '
      + 'to end is the cheaper mistake: money spent bringing people into a flow nobody can measure buys '
      + 'no information about why they leave it.'
    : worst.length > 0
      ? `Start with ${worst[0]!.title.toLowerCase()}, confirm the cause before building anything, and `
        + 'judge the month on completed outcomes rather than on attempts.'
      : 'Nothing here requires a change of course this period. Keep the measures opposite under watch, '
        + 'and revisit when a metric moves outside its usual range.'

  return {
    recommendation,
    caveat,
    priorities,
    phases: phasesFrom(report),
    measures: measuresFrom(moves),
    asks: asksFrom(report),
    bottomLine,
  }
}

/**
 * Every string the plan will print, for the PII scan.
 *
 * Derived text is not safe text. Each priority's `detail` is a diagnostic or a
 * measurement gap written from the sender's own stage names, and the phases
 * quote the same actions again — so a name that should never have reached a
 * document would reach it here twice over, through a section the gate had
 * never heard of.
 */
export function actionPlanStrings(plan: ActionPlan): Array<[string, string]> {
  return [
    ['plan.recommendation', plan.recommendation] as [string, string],
    ['plan.bottomLine', plan.bottomLine] as [string, string],
    ...plan.priorities.flatMap((p, i) => [
      [`plan.priority[${i}].title`, p.title] as [string, string],
      [`plan.priority[${i}].detail`, p.detail] as [string, string],
      [`plan.priority[${i}].outcome`, p.outcome] as [string, string],
      [`plan.priority[${i}].because`, p.because] as [string, string],
      [`plan.priority[${i}].owner`, p.owner ?? ''] as [string, string],
    ]),
    ...plan.phases.flatMap((ph, i) => [
      [`plan.phase[${i}].title`, ph.title] as [string, string],
      [`plan.phase[${i}].deliverable`, ph.deliverable] as [string, string],
      [`plan.phase[${i}].emptyReason`, ph.emptyReason ?? ''] as [string, string],
      ...ph.steps.map((t, j) => [`plan.phase[${i}].step[${j}]`, t] as [string, string]),
    ]),
    ...plan.measures.flatMap((m, i) => [
      [`plan.measure[${i}].metric`, m.metric] as [string, string],
      [`plan.measure[${i}].basis`, m.basis] as [string, string],
    ]),
    ...plan.asks.flatMap((a, i) => [
      [`plan.ask[${i}].title`, a.title] as [string, string],
      [`plan.ask[${i}].detail`, a.detail] as [string, string],
    ]),
  ]
}
