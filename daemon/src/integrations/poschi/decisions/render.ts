// daemon/src/integrations/poschi/decisions/render.ts
//
// The section as lines, shared by the markdown and PDF renderers.
//
// One source for both, because the honesty properties have to hold in either
// format or they hold in neither — a reader given the PDF must be able to tell
// a branch that was checked and excluded from one nobody could check.
//
// ── Noise is reported as a magnitude ────────────────────────────────────────
//
// "About 4.8x the variation ordinarily seen at this sample size" is a size
// comparison. It is not a significance test, there is no p-value behind it and
// no hypothesis was stated in advance, so nothing here may use that vocabulary.

import { EXPLANATION_LABEL, type Explanation } from './explanations.js'
import type { ContextLoad } from './context.js'
import type { DecisionAction, MetricDecision } from './decide.js'

export const SECTION_TITLE = 'What to consider next'

export const NO_CONTEXT_NOTE =
  'No business context is configured, so only diagnostic actions could be derived. '
  + 'What Poschi could do about any of this is not something the report data contains.'

/**
 * What to say about the context file itself.
 *
 * Exported and computed at draft time rather than at render time: the renderers
 * are pure functions of the record, and a renderer that re-read the file could
 * describe a different file from the one the decisions were built from.
 */
export function contextNote(ctx: ContextLoad): string[] {
  switch (ctx.state) {
    case 'loaded':
      return ctx.warnings.length
        ? [`Business context loaded with ${ctx.warnings.length} warning(s): ${ctx.warnings.join('; ')}`]
        : []
    case 'absent':
      return [NO_CONTEXT_NOTE]
    case 'malformed':
      return [
        `The business context file at ${ctx.path} could not be read (${ctx.detail}), so only diagnostic `
        + 'actions could be derived.',
      ]
    case 'refused':
      return [
        `The business context file at ${ctx.path} was refused because it carries what looks like personal `
        + 'data, so only diagnostic actions could be derived. Fix and re-supply it:',
        ...ctx.rejections.slice(0, 5).map((r) => `  - ${r.path}: ${r.detail}`),
      ]
  }
}

/**
 * Whether two actions are the same one.
 *
 * Compared on content, not by reference. The decisions are written onto the
 * report record and read back out of storage, so by the time a renderer sees
 * them `bestDiagnostic` and its twin inside `actionsByBranch` are separate
 * objects that happen to be equal. Reference equality held in process and
 * silently stopped holding after the round trip, which printed the headline
 * diagnostic a second time under its own branch.
 */
function sameAction(a: DecisionAction, b: DecisionAction | null): boolean {
  return !!b && a.kind === b.kind && a.branch === b.branch && a.text === b.text
}

function costOf(a: DecisionAction): string {
  const bits = [
    a.executor === 'claude_code' ? 'Claude Code' : 'Your call',
    a.effort === 'unknown' ? 'effort unstated' : a.effort,
  ]
  if (a.reversible === true) bits.push('reversible')
  if (a.reversible === false) bits.push('NOT reversible')
  return bits.join(' · ')
}

/** A kind the label table does not carry yet.
 *
 *  It used to print the word "undefined" against a real reason, and two lines
 *  below it called `.toLowerCase()` on the same missing value and threw. Adding
 *  an explanation kind should not be able to do either — the raw kind is worse
 *  writing than the label and is still true. */
const labelFor = (kind: string): string =>
  EXPLANATION_LABEL[kind as keyof typeof EXPLANATION_LABEL] ?? String(kind).replace(/_/g, ' ')

function explanationLines(explanations: Explanation[]): string[] {
  const live = explanations.filter((e) => e.liveness === 'live')
  const out: string[] = []

  if (live.length === 0) {
    out.push('No explanation is left open for this metric.')
    return out
  }

  out.push(`${live.length} explanation(s) fit this data equally well. Nothing here separates them:`)
  for (const e of live) {
    out.push(`  - ${labelFor(e.kind)}${e.isDefault ? ' (default)' : ''} — ${e.reason}`)
  }

  for (const e of explanations.filter((x) => x.liveness === 'ruled_out')) {
    out.push(`Ruled out: ${labelFor(e.kind).toLowerCase()} — ${e.reason}`)
  }
  for (const e of explanations.filter((x) => x.liveness === 'undetermined')) {
    out.push(`Cannot be assessed: ${labelFor(e.kind).toLowerCase()} — ${e.reason}`)
  }
  return out
}

/**
 * The section as lines.
 *
 * Takes the context note rather than the context, so a renderer never touches
 * the filesystem and the note always describes the file the decisions were
 * actually built from.
 */
export function renderDecisionLines(decisions: MetricDecision[], note: string[] = []): string[] {
  const out: string[] = [...note]
  if (out.length) out.push('')

  if (decisions.length === 0) {
    out.push('This report carries no metrics, so there is nothing to decide about.')
    return out
  }

  for (const d of decisions) {
    out.push(d.headline, '')
    out.push(...explanationLines(d.explanations), '')

    // Above the branches: a blind stage qualifies every explanation below it,
    // and read afterwards it looks like one more thing to consider rather than
    // the reason none of them can be settled.
    for (const gap of d.measurementGaps ?? []) out.push(`! ${gap}`)
    if ((d.measurementGaps ?? []).length > 0) out.push('')
    if (d.leverGapNote) out.push(d.leverGapNote, '')

    if (d.causalUpgrade) {
      out.push(
        `A randomised rollout on ${d.causalUpgrade.changeDate} — "${d.causalUpgrade.changeWhat}" — makes this `
        + 'the one finding here entitled to more than "these moved together". It still stops short of a '
        + 'controlled result:',
        ...d.causalUpgrade.limits.map((l) => `  - ${l}`),
        '',
      )
    }

    if (d.bestDiagnostic) {
      out.push(
        'Cheapest thing that separates them',
        `  ${d.bestDiagnostic.text}`,
        `  ${costOf(d.bestDiagnostic)}`,
        '',
      )
    }

    for (const group of d.actionsByBranch) {
      const actions = group.actions.filter((a) => !sameAction(a, d.bestDiagnostic))
      if (actions.length === 0) continue
      out.push(`If "${EXPLANATION_LABEL[group.branch].toLowerCase()}"`)
      for (const a of actions) {
        out.push(`  ${a.text}`, `  ${costOf(a)}`)
        if (a.priorAttempt) {
          out.push(`  Tried ${a.priorAttempt.date}: ${a.priorAttempt.outcome ?? 'outcome never recorded'}`)
        }
      }
      out.push('')
    }
  }
  return out
}

/** Every free-text string this section will render, for the PII scan.
 *
 *  Defence in depth: the context file was gated at load, and is gated again
 *  here because a lever name reaching a PDF is the same exposure however it
 *  arrived. */
export function decisionStrings(decisions: MetricDecision[]): Array<[string, string]> {
  return decisions.flatMap((d, i) => [
    [`decisions[${i}].headline`, d.headline] as [string, string],
    ...d.explanations.map((e, j) => [`decisions[${i}].explanation[${j}]`, e.reason] as [string, string]),
    ...(d.causalUpgrade ? [[`decisions[${i}].upgrade`, d.causalUpgrade.changeWhat] as [string, string]] : []),
    ...(d.leverGapNote ? [[`decisions[${i}].leverGap`, d.leverGapNote] as [string, string]] : []),
    ...(d.measurementGaps ?? []).map((g, j) => [`decisions[${i}].measurementGap[${j}]`, g] as [string, string]),
    ...d.actionsByBranch.flatMap((g, j) => g.actions.flatMap((a, k) => [
      [`decisions[${i}].action[${j}.${k}]`, a.text] as [string, string],
      ...(a.priorAttempt?.outcome
        ? [[`decisions[${i}].action[${j}.${k}].prior`, a.priorAttempt.outcome] as [string, string]]
        : []),
    ])),
  ])
}
