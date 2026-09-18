// daemon/src/integrations/poschi/product/structural.ts
//
// Findings about the shape of the product rather than its measurement.
//
// ── A different kind of evidence, so a different file ────────────────────────
//
// The instrumentation opportunities rest on whether a name appears in source.
// These rest on the router, read whole: what routes exist, what does not, and
// what wraps them. That is stronger evidence about structure and much weaker
// evidence about intent — a missing screen and a deliberate model look
// identical from here.
//
// So each of these says what the router shows and stops. Where the business
// reading would be interesting, it is marked as the hypothesis it is, and the
// validation step is a question for the team rather than a task for a sprint.

import type { Opportunity } from './opportunities.js'

export interface RouteLike {
  route: string
  element: string | null
}

export interface RoleLike {
  role: string
  basis: string
}

/**
 * What the router says about the product.
 *
 * Returns nothing when no routes were read. An empty router is an absence of
 * analysis, and inventing findings from it would be the worst version of this
 * whole exercise.
 */
export function structuralOpportunities(
  routes: RouteLike[],
  roles: Record<string, RoleLike>,
  guardsFound: boolean,
  routerFile: string,
): Opportunity[] {
  const out: Opportunity[] = []
  if (routes.length === 0) return out

  // ── Access control is not in the router ───────────────────────────────────
  const behindRole = Object.values(roles).filter(
    (r) => r.role !== 'unknown' && r.role !== 'anonymous',
  ).length

  if (!guardsFound && behindRole > 0) {
    out.push({
      id: 'route-guards',
      title: 'Confirm where access control actually happens',
      area: 'Product structure',
      need: `${behindRole} of ${routes.length} routes serve a specific audience — client, stylist or `
        + 'admin areas — and the router applies no guard to any of them. If the checks live inside '
        + 'the components, that is a design choice. If any screen is missing one, it is reachable by '
        + 'anybody who types the path.',
      evidence: `Every route in ${routerFile} is a flat child of a single provider wrapper. No `
        + 'guard, loader or wrapper component gates any subtree.',
      files: [routerFile],
      status: 'indicated',
      statusBecause: 'The router is read directly, so the absence of route-level guards is certain. '
        + 'Whether each screen checks permission internally is not something this evaluates — and '
        + 'that is the part deciding whether this matters at all.',
      validation: 'Open each area signed out, and signed in as the wrong role. Ten minutes with a '
        + 'browser settles it, and settles it better than any amount of reading.',
      measure: `Screens that redirect or refuse when reached by the wrong role, out of the `
        + `${behindRole} that should.`,
      dependencies: [],
      prompt: [
        'Audit route-level access control in this application.',
        '',
        `Every route in ${routerFile} is declared flat under one provider wrapper, with no guard`,
        'component gating the client, stylist or admin areas.',
        '',
        '1. For each route under /client, /stylist and /admin, find where the permission check',
        '   happens — a redirect, a loader, a hook, or nothing at all.',
        '2. Produce a table of route, expected role, where it is enforced, and whether an',
        '   unauthenticated visitor reaches it.',
        '3. Change no behaviour in this pass. Report first.',
        '',
        'Acceptance: every route is accounted for, and any route with no check anywhere is listed',
        'separately at the top.',
      ].join('\n'),
    })
  }

  // ── How somebody finds a stylist ──────────────────────────────────────────
  const discovery = routes.filter(
    (r) => /search|browse|discover|explore|directory|stylists$/i.test(r.route),
  )
  const invites = routes.filter((r) => /invite/i.test(r.route))
  const profiles = routes.filter((r) => /\/stylist\/:/i.test(r.route) || /stylist\//i.test(r.route))

  if (discovery.length === 0 && invites.length > 0) {
    const profileNote = profiles.some((p) => p.route.startsWith('/client/stylist'))
      ? ' The one stylist profile a client can open sits at /client/stylist/:stylistId — inside the '
        + 'signed-in client area rather than in front of it.'
      : ''

    out.push({
      id: 'discovery-surface',
      title: 'Decide whether discovery is missing or deliberate',
      area: 'Growth',
      need: 'No route browses or searches for a stylist. The only path into a stylist relationship '
        + `the router shows is invitation: ${invites.length} invitation routes exist and no `
        + 'discovery route does, which makes growth on the client side entirely dependent on '
        + 'stylists inviting people they already know.',
      evidence: `No route matching search, browse, discover or a stylist directory appears in `
        + `${routerFile}. Invitation routes: ${invites.map((r) => r.route).join(', ')}.${profileNote}`,
      files: [routerFile],
      status: 'hypothesis',
      statusBecause: 'The absence of the routes is verified. That it costs the business anything is '
        + 'not — an invitation-led marketplace is a legitimate model, and a route list cannot tell '
        + 'a gap from a strategy.',
      validation: 'Ask the team which it is, before anything is designed. If it is deliberate this '
        + 'item closes. If it is not, the next question is where clients come from today and what '
        + 'they do when a stylist sends them a link — neither of which can be answered until events '
        + 'exist.',
      measure: 'If discovery is wanted: visits to a discovery route, and the share reaching a '
        + 'stylist profile. Nothing is measurable today, and nothing should be built before the '
        + 'question above is answered.',
      dependencies: ['A product decision', 'The event pipeline, before any of it could be judged'],
      awaitingDecision: true,
      prompt: null,
    })
  }

  // ── Roles the analysis could not establish ────────────────────────────────
  const unresolved = Object.entries(roles).filter(([, r]) => r.role === 'unknown')
  if (unresolved.length > 0 && !guardsFound) {
    out.push({
      id: 'unresolved-audience',
      title: `${unresolved.length} screens have no audience this analysis could establish`,
      area: 'Product structure',
      need: 'Error triage orders failures by who can reach them. A screen whose audience is unknown '
        + 'ranks in the middle whatever it is, so a failure hitting everybody can sort below one '
        + 'hitting three staff — the ordering silently stops being about reach.',
      evidence: `${unresolved.length} of ${routes.length} routes carry neither a guard nor a path `
        + `prefix this recognises: ${unresolved.slice(0, 8).map(([r]) => r).join(', ')}`
        + `${unresolved.length > 8 ? ` and ${unresolved.length - 8} more` : ''}.`,
      files: [routerFile],
      status: 'verified',
      statusBecause: 'This is a statement about what the analysis could establish, not about the '
        + 'product. Those screens have an audience; nothing readable from the router says what it is.',
      validation: 'Name the audience for each. Most are auth screens and are open to anybody, which '
        + 'would make them the highest-reach screens in the product rather than the most ambiguous.',
      measure: 'Routes with an established audience, as a share of all routes.',
      dependencies: [],
      prompt: null,
    })
  }

  return out
}
