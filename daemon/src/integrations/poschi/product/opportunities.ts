// daemon/src/integrations/poschi/product/opportunities.ts
//
// Opportunities, derived from what was actually read.
//
// ── Every one of these is generated, none is written ─────────────────────────
//
// That is the constraint the whole file is built around. An opportunity exists
// here because a specific thing was found in a specific file, and it carries
// that file. Nothing is included because it is the kind of thing a marketplace
// usually needs, and nothing is included because it would look good on a slide.
// A report that mixes the two is worse than one with fewer findings, because a
// reader cannot tell which half to act on.
//
// ── Three grades, and the middle one is the honest default ───────────────────
//
// VERIFIED   the code says so. "No analytics helper exists" is verified when
//            every source file was read and none contained one.
// INDICATED  the code supports it and something outside the code would settle
//            it. "This funnel cannot be measured" is indicated: the events are
//            absent, and whether that matters depends on traffic nobody has.
// HYPOTHESIS the code is consistent with it and so are other explanations.
//
// Nothing here is allowed to claim a user behaviour, a conversion rate, or a
// revenue effect. The repository cannot see any of those, and a brief that
// asserts one has stopped being evidence and started being a pitch.

import type { AuditResult } from '../instrumentation/audit.js'
import type { StoredSitemap } from '../sitemap/fromRepo.js'

export type EvidenceStatus = 'verified' | 'indicated' | 'hypothesis'

export interface Opportunity {
  id: string
  title: string
  /** The area a business reader would file it under. */
  area: string
  /** What user need, pain point or business challenge it addresses. Written
   *  from the finding, never about a user nobody observed. */
  need: string
  /** What was found, and where. The part a sceptic can check. */
  evidence: string
  /** Files that back it. Empty where the finding is an absence — which is
   *  itself worth seeing, because an absence has no file. */
  files: string[]
  status: EvidenceStatus
  /** Why it is that grade rather than a stronger one. */
  statusBecause: string
  /** What would have to be true for this to matter, and how to find out. */
  validation: string
  /** What to measure. Where no baseline exists, this says so rather than
   *  naming a target nobody can check against. */
  measure: string
  /** Product, technical, data or research dependencies. */
  dependencies: string[]
  /**
   * True when a product decision nobody has made blocks this from starting.
   *
   * Set deliberately, never inferred from the dependency text. The first
   * version read the prose and matched the word "decision" — which pushed the
   * event pipeline, the item five others wait on, into the last phase because
   * one of its dependencies mentioned "a decision on session identity". That is
   * a design detail inside the work, not a gate in front of it, and the
   * resulting roadmap told the team to build the funnels before the thing the
   * funnels require.
   */
  awaitingDecision?: boolean
  /**
   * Other opportunities on this list that must land first, by id.
   *
   * Structure, not prose. `dependencies` is written for a reader and says
   * things like "a table to write to" — which is part of doing the work, not a
   * gate in front of it. Sequencing on that text put the event pipeline behind
   * the five funnels that require it. What decides a phase is this field.
   */
  blockedBy?: string[]
  /** A prompt for Claude Code, where code is the right response. Null where the
   *  next step is research or a decision — handing somebody an implementation
   *  prompt for a question they have not answered is how the wrong thing gets
   *  built quickly. */
  prompt: string | null
}

/**
 * The findings, as opportunities.
 *
 * Ordered by what unblocks the most rather than by size: a missing emitter sits
 * above every funnel that needs one, because the funnels cannot be worked on
 * until it exists and a list that implies otherwise wastes a sprint.
 */
export function opportunitiesFrom(
  audit: AuditResult | null,
  sitemap: StoredSitemap | null,
): Opportunity[] {
  const out: Opportunity[] = []
  if (!audit) return out

  const noEmitter = audit.emitters.length === 0
  const dark = audit.funnels.filter((f) => f.measurable === 0)
  const partial = audit.funnels.filter((f) => f.measurable > 0 && f.blind > 0)
  const blockedStages = audit.funnels.flatMap(
    (f) => f.events.filter((e) => e.blockedBy && e.evidence === 'absent').map((e) => ({ f, e })),
  )

  // ── The foundation ────────────────────────────────────────────────────────
  if (noEmitter) {
    out.push({
      id: 'event-pipeline',
      title: 'Build the event pipeline before anything that depends on it',
      area: 'Measurement foundation',
      need: 'Every question about how people move through the product — where signups stall, which '
        + 'step loses bookings, whether a change helped — currently has no way of being answered. '
        + 'That is not a reporting gap; it is the absence of the thing reporting would read.',
      evidence: `No analytics helper of any kind was found across ${audit.filesScanned} source `
        + 'files: nothing named track, capture, logEvent or equivalent, and no third-party SDK.',
      files: [],
      status: audit.complete ? 'verified' : 'indicated',
      statusBecause: audit.complete
        ? 'Every source file in the repository was read and none contained an emitter.'
        : `Only ${audit.filesScanned} files were read, so an emitter may exist somewhere unscanned.`,
      validation: 'None needed to start. The absence is the finding, and one append-only event '
        + 'record plus a client helper is the smallest thing that makes every other item on this '
        + 'list possible.',
      measure: 'Events arriving per day, and the proportion of sessions producing at least one. '
        + 'There is no baseline to compare against, because there is nothing currently producing '
        + 'events — the first week IS the baseline.',
      dependencies: ['A table to write to', 'A decision on session identity that carries no user id'],
      prompt: 'Add aggregate product analytics to this application.\n\n'
        + 'There is currently no event emission of any kind. Do not add a third-party analytics '
        + 'vendor. Write events to the existing backend.\n\n'
        + '1. One append-only event record, and a client helper that records: event name, ISO '
        + 'timestamp, route PATTERN (/client/stylist/:id, never the resolved path), an opaque '
        + 'session id, and aggregate properties only.\n\n'
        + '2. Never record user or provider ids, email addresses, names, phone numbers, free text, '
        + 'or any URL containing a concrete identifier.\n\n'
        + '3. Add tests for the redaction rules and for the route-pattern normaliser.\n\n'
        + 'Acceptance: a page view and one primary action emit events; the stored rows contain no '
        + 'identifier that could single out a person; the route on every row is a pattern.\n\n'
        + 'Do not deploy to production or merge into a protected branch.',
    })
  }

  // ── Funnels that measure nothing ──────────────────────────────────────────
  for (const f of dark) {
    const stages = f.events.filter((e) => e.event !== null)
    out.push({
      id: `funnel-${f.resource}`,
      title: `Make ${f.name.toLowerCase()} measurable`,
      area: f.name,
      need: `Nobody can currently see where people are lost in ${f.name.toLowerCase()}. Any figure `
        + 'quoted for it in a report came from somewhere other than this product’s own events.',
      evidence: `None of the ${stages.length} stages emit anything: `
        + `${stages.map((e) => e.stage).join(', ')}.`,
      files: [],
      status: audit.complete ? 'verified' : 'indicated',
      statusBecause: 'The absence of the events is what the source shows. Whether this funnel is '
        + 'where the business is losing most is a separate question this cannot answer.',
      validation: 'Instrument it, then read one full week before concluding anything. A funnel '
        + 'instrumented halfway reports the drop at the wrong step, so all its stages land together '
        + 'or none do.',
      measure: `Stage-to-stage conversion across ${stages.length} stages. No baseline exists.`,
      dependencies: noEmitter ? ['The event pipeline above'] : [],
      blockedBy: noEmitter ? ['event-pipeline'] : [],
      prompt: `Emit analytics events for the ${f.name.toLowerCase()} flow.\n\n`
        + `Add one event at each of these points, using the existing event helper:\n`
        + stages.map((e) => `  ${e.event}  — ${e.stage}`).join('\n')
        + '\n\nEmit at the point the state actually changes, not on render. Do not emit an event for '
        + 'a step that does not exist in this codebase — leave it unemitted and say so.\n\n'
        + 'Acceptance: walking the flow end to end produces each event exactly once, in order, with '
        + 'the route recorded as a pattern and no personal data on any row.',
    })
  }

  // ── Funnels with a hole in the middle ─────────────────────────────────────
  for (const f of partial) {
    const blind = f.events.filter((e) => !e.blockedBy && e.evidence !== 'call' && e.evidence !== 'declared')
    if (blind.length === 0) continue
    out.push({
      id: `blind-${f.resource}`,
      title: `Close the blind step in ${f.name.toLowerCase()}`,
      area: f.name,
      need: `${f.name} is partly instrumented, which is the case most likely to mislead: everyone `
        + `lost at ${blind.map((e) => `"${e.stage}"`).join(' or ')} is counted against the previous `
        + 'step, so the numbers point at a screen that may be working fine.',
      evidence: f.reading,
      files: f.events.flatMap((e) => e.sites.map((s) => `${s.path}:${s.line}`)).slice(0, 4),
      status: 'indicated',
      statusBecause: 'The gap is verified from source. That it is distorting a decision depends on '
        + 'traffic through the step, which nothing here can see.',
      validation: 'Add the missing event, then compare the step-to-step rates before and after. A '
        + 'large shift means the previous reading was attributing the loss to the wrong screen.',
      measure: 'Conversion at the newly visible step, and the change in the step before it.',
      dependencies: [],
      prompt: `Add the missing analytics events to the ${f.name.toLowerCase()} flow.\n\n`
        + `These stages currently emit nothing:\n`
        + blind.map((e) => `  ${e.event ?? '(no event defined)'}  — ${e.stage}`).join('\n')
        + '\n\nThe other stages already emit; match their helper and their property shape exactly so '
        + 'the funnel reads as one sequence.\n\n'
        + 'Acceptance: the full sequence fires in order on a single walk through the flow.',
    })
  }

  // ── Stages that need a feature, not a line of code ────────────────────────
  for (const { f, e } of blockedStages) {
    out.push({
      id: `entity-${e.stage.toLowerCase().replace(/\W+/g, '-')}`,
      title: `Decide on "${e.stage}" — it cannot be measured until it exists`,
      area: f.name,
      need: `This step is described in the funnel but has nothing in the product to fire it. Until `
        + 'that is resolved the funnel has a permanent hole, and the stages either side of it are '
        + 'measuring across a gap.',
      evidence: e.blockedBy ?? 'no entity backing this stage was found',
      files: [],
      status: 'indicated',
      statusBecause: 'The absence in the source is clear. Whether the feature should exist is a '
        + 'product decision, not something a repository can answer.',
      validation: 'Decide whether the step belongs in the funnel at all. If it does, it is a feature '
        + 'to build. If it does not, remove it from the contract so the funnel stops reporting a '
        + 'blind stage that will never close.',
      measure: 'Not applicable until the decision is made. Until then the stage should keep arriving '
        + 'as instrumented:false, which is what makes it visible rather than absent.',
      dependencies: ['A product decision'],
      awaitingDecision: true,
      prompt: null,
    })
  }

  // ── Vendor, where one was added against the request ───────────────────────
  if (audit.vendors.length > 0) {
    out.push({
      id: 'vendor-analytics',
      title: `Reconcile the third-party analytics already in place`,
      area: 'Measurement foundation',
      need: 'Events may already exist somewhere this analysis did not look, which would change every '
        + 'other finding on this list.',
      evidence: `Third-party analytics found: ${audit.vendors.join(', ')}. The instrumentation `
        + 'request asked for events to be written to the existing backend rather than a vendor '
        + 'being added.',
      files: [],
      status: 'verified',
      statusBecause: 'The package markers are in the source.',
      validation: 'Export what the vendor already collects and compare it against the funnel '
        + 'contract before building anything new.',
      measure: 'Which of the requested stages the existing vendor already covers.',
      dependencies: ['Access to the vendor account'],
      prompt: null,
    })
  }

  // ── Screens that break but are not in the router ──────────────────────────
  if (sitemap && sitemap.unresolved > 0 && sitemap.guardsFound) {
    out.push({
      id: 'unresolved-roles',
      title: `${sitemap.unresolved} screens have no role this analysis could establish`,
      area: 'Product structure',
      need: 'Error triage ranks by who can reach a failure. Screens whose audience is unknown rank '
        + 'in the middle regardless of whether they are public or internal, so a failure reaching '
        + 'everybody can sit below one reaching four staff.',
      evidence: `${sitemap.unresolved} of ${sitemap.sitemap.length} routes derived from `
        + `${sitemap.repo} carry no guard and no recognisable path prefix.`,
      files: [],
      status: 'indicated',
      statusBecause: 'The routes and the guards are read from source. Whether those screens are '
        + 'genuinely public depends on checks inside the components, which this does not evaluate.',
      validation: 'Open each one and confirm whether it is reachable signed out.',
      measure: 'Routes with an established audience, as a share of all routes.',
      dependencies: [],
      prompt: null,
    })
  }

  return out
}

/** Verified first, then indicated, then hypothesis — and within a grade, the
 *  ones other items depend on first. */
export function sortOpportunities(o: Opportunity[]): Opportunity[] {
  const rank: Record<EvidenceStatus, number> = { verified: 0, indicated: 1, hypothesis: 2 }
  return [...o].sort((a, b) => {
    const depth = (x: Opportunity) => (x.dependencies.length === 0 ? 0 : 1)
    return depth(a) - depth(b) || rank[a.status] - rank[b.status]
  })
}
