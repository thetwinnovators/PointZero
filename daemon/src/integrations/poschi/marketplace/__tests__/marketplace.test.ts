// The marketplace loop, and the journeys through it.
//
// The judgement encoded here is that a repository shows a CEILING, never a
// level. Which primitives exist caps what liquidity is possible; how much of it
// is used is behaviour, and behaviour is not in the code. Every test below is
// about keeping that line intact.

import { describe, it, expect } from 'vitest'
import { analyseMarketplace, type SourceFile } from '../analyse.js'
import { analyseJourneys, STAGES } from '../../journeys/analyse.js'

const f = (path: string, text: string): SourceFile => ({ path, text })
const find = <T extends { id: string }>(xs: T[], id: string) => xs.find((x) => x.id === id)

/** A backend with most of the loop, shaped like POSCHI's. */
const API = [
  f('api/index.ts', [
    'app.get("/profile")',
    'app.get("/client/stylists/available")',
    'app.post("/invitations/send")',
    'app.post("/appointments/request")',
    'app.post("/send-appointment-confirmation")',
    'app.get("/stylist-client")',
    'app.get("/lookbooks")',
    "const s = 'client_cancelled'",
    "const t = 'stylist_cancelled'",
    "const u = 'no_show'",
    "const v = 'completed'",
  ].join('\n')),
]

const ROUTES = [
  '/login', '/signup', '/client/dashboard', '/client/appointments', '/client/lookbooks',
  '/client/stylist/:id', '/stylist/dashboard', '/stylist/profile', '/stylist/invite-client',
]

describe('the marketplace loop', () => {
  // The finding that needs both sides read. From the API alone the product
  // looks complete; from the router alone it looks like discovery was never
  // considered.
  it('finds a capability that exists with no screen reaching it', () => {
    const r = analyseMarketplace(API, { routes: ROUTES })
    const f2 = find(r.findings, 'unsurfaced-demand-discovery')
    expect(f2?.severity).toBe('high')
    expect(f2?.title).toMatch(/built, but no screen reaches it/)
    // Indicated, not verified: a component could use it without a route.
    expect(f2?.confidence).toBe('indicated')
  })

  it('does not call a primitive unsurfaced when a route reaches it', () => {
    const r = analyseMarketplace(API, { routes: ROUTES })
    expect(find(r.findings, 'unsurfaced-demand-profile-view')).toBeUndefined()
    expect(find(r.primitives, 'demand-profile-view')?.hasRoute).toBe(true)
  })

  it('reports a primitive nothing implements as an absence', () => {
    const r = analyseMarketplace(API, { routes: ROUTES })
    const a = find(r.findings, 'missing-supply-availability')
    expect(a?.isAbsence).toBe(true)
    expect(a?.detail).toMatch(/every booking becomes a negotiation/i)
  })

  // A missing primitive can be a business model rather than a gap.
  it('says a missing primitive may be deliberate', () => {
    const r = analyseMarketplace(API, { routes: ROUTES })
    expect(find(r.findings, 'missing-supply-availability')?.next)
      .toMatch(/business model rather than a gap/)
  })

  it('rates a supply or demand gap above a repeat one', () => {
    const r = analyseMarketplace(API, { routes: ROUTES })
    expect(find(r.findings, 'missing-supply-availability')?.severity).toBe('high')
    expect(find(r.findings, 'missing-repeat-rebooking')?.severity).toBe('medium')
  })

  // ── The comparison this module opens with, in a field ──
  //
  // "A thing that exists and is unreachable is cheaper to fix than a thing that
  // does not exist" was true in a comment and invisible everywhere else. Only
  // this module can say it: an unsurfaced primitive cites the files that
  // implement it, so anything counting them downstream measures what is built
  // rather than what is left to do, and concludes the opposite.
  it('says a built-but-unreachable capability is the cheap case', () => {
    const r = analyseMarketplace(API, { routes: ROUTES })
    expect(find(r.findings, 'unsurfaced-demand-discovery')?.effort).toBe('low')
  })

  it('says a capability nothing implements is the expensive one', () => {
    const r = analyseMarketplace(API, { routes: ROUTES })
    expect(find(r.findings, 'missing-supply-availability')?.effort).toBe('high')
  })

  // ── A citation somebody can open ──
  //
  // Only three files are cited, and they used to be the first three in scan
  // order. A repository with its documentation at the root cited a to-do list
  // and a business-model document as the evidence that a provider profile is
  // implemented, while the component that implements it matched and was never
  // shown. The finding was correct and the citation led nowhere.
  it('cites the code that implements a capability, not the docs that mention it', () => {
    const files = [
      { path: 'docs/OPEN-ITEMS.md', text: 'the /profile page is still to do' },
      { path: 'House_of_Style.md', text: 'each stylist profile shows their work' },
      { path: 'scripts/check.ps1', text: '# hits /profile' },
      { path: 'src/pages/ProviderProfile.tsx', text: 'fetch("/profile")' },
    ]
    const r = analyseMarketplace(files as never, { routes: [] })
    expect(find(r.findings, 'unsurfaced-supply-profile')?.files[0])
      .toBe('src/pages/ProviderProfile.tsx')
  })

  // Ordered, not filtered. A capability only prose mentions still says so,
  // rather than losing its evidence and looking unsupported.
  it('still cites prose when prose is all that matched', () => {
    const files = [{ path: 'docs/OPEN-ITEMS.md', text: 'the /profile page' }]
    const r = analyseMarketplace(files as never, { routes: [] })
    expect(find(r.findings, 'unsurfaced-supply-profile')?.files)
      .toEqual(['docs/OPEN-ITEMS.md'])
  })

  // ── What "no routes" means ──
  //
  // `hasRoute` is `routes.some(...)`, which over an empty list is false for
  // every primitive — so a caller that passes no routes is told that nothing
  // has a screen. That is the shape of the bug that reported four of POSCHI's
  // existing screens as unreachable: the caller never read the router, and an
  // unasked question came back as a confident no.
  //
  // This pins the behaviour rather than defending it. The analyser cannot tell
  // "no routes exist" from "nobody looked"; the caller must pass what it read,
  // and `adapters.ts` now does.
  it('reports everything as unsurfaced when the caller passes no routes', () => {
    const files = [{ path: 'src/api.ts', text: 'fetch("/profile")' }]
    const r = analyseMarketplace(files as never, { routes: [] })
    expect(find(r.findings, 'unsurfaced-supply-profile')).toBeDefined()
  })

  it('reports nothing unsurfaced once the route is passed in', () => {
    const files = [{ path: 'src/api.ts', text: 'fetch("/profile")' }]
    const r = analyseMarketplace(files as never, { routes: ['/stylist/profile'] })
    expect(find(r.findings, 'unsurfaced-supply-profile')).toBeUndefined()
  })

  // ── The word the product happens to use ──
  //
  // These patterns were written against a product that said "stylist". POSCHI
  // renamed everything to "provider" and serves /provider/profile; the pattern
  // matched none of its 177 routes, so a screen it has was reported as one it
  // lacks. That reached the report and was struck by the model that checks
  // findings against the code — which is luck, not a mechanism.
  it('recognises the supply side under the name this product gives it', () => {
    const files = [{ path: 'src/api.ts', text: 'fetch("/profile")' }]
    for (const route of ['/provider/profile', '/vendors/profile', '/seller/profile']) {
      const r = analyseMarketplace(files as never, { routes: [route] })
      expect(find(r.findings, 'unsurfaced-supply-profile'), route).toBeUndefined()
    }
  })

  it('still reports a screen that genuinely is not there', () => {
    const files = [{ path: 'src/api.ts', text: 'fetch("/profile")' }]
    const r = analyseMarketplace(files as never, { routes: ['/about', '/pricing'] })
    expect(find(r.findings, 'unsurfaced-supply-profile')).toBeDefined()
  })
})

describe('the measurement hazard', () => {
  // The number still looks reasonable, which is what makes it dangerous.
  it('flags two live status vocabularies', () => {
    const r = analyseMarketplace([
      ...API,
      f('api/admin.ts', "if (s === 'COMPLETED' || s === 'CANCELLED') return"),
    ], { routes: ROUTES })
    const v = find(r.findings, 'two-vocabularies')
    expect(v?.severity).toBe('high')
    expect(v?.detail).toMatch(/wrong denominator/)
    expect(v?.prompt).toMatch(/fail loudly on an unrecognised status/)
  })

  it('does not flag one vocabulary used consistently', () => {
    expect(find(analyseMarketplace(API, { routes: ROUTES }).findings, 'two-vocabularies'))
      .toBeUndefined()
  })
})

describe('what the code cannot say', () => {
  it('refuses liquidity outright', () => {
    const r = analyseMarketplace(API, { routes: ROUTES })
    const l = find(r.findings, 'liquidity-needs-data')
    expect(l?.detail).toMatch(/never which happen/)
    expect(l?.next).toMatch(/neither is a substitute for the other/i)
  })
})

describe('role journeys', () => {
  const roles = {
    '/login': { role: 'unknown' },
    '/signup': { role: 'unknown' },
    '/client/dashboard': { role: 'client' },
    '/client/appointments': { role: 'client' },
    '/client/lookbooks': { role: 'client' },
    '/stylist/dashboard': { role: 'stylist' },
    '/stylist/profile': { role: 'stylist' },
    'cron:x': { role: 'system' },
  }

  const report = () => analyseJourneys(API, { roles })

  it('builds one journey per real role, and none for unknown or system', () => {
    expect(report().journeys.map((j) => j.role)).toEqual(['client', 'stylist'])
  })

  // Everybody comes through the same doors, so the unauthenticated screens
  // belong to every role's journey.
  it('counts the shared signup screens towards every role', () => {
    const client = report().journeys.find((j) => j.role === 'client')!
    expect(client.steps.find((s) => s.stage === 'sign_up')!.routes).toContain('/signup')
  })

  // The stage nobody builds.
  it('reports that nobody can close their own account', () => {
    const r = report()
    expect(find(r.findings, 'no-exit')?.severity).toBe('medium')
    expect(find(r.findings, 'no-exit')?.detail).toMatch(/somewhere there is a regulation/)
  })

  it('does not report it when a self-service endpoint serves it', () => {
    const r = analyseJourneys([...API, f('api/me.ts', 'app.post("/delete-account")')], { roles })
    expect(find(r.findings, 'no-exit')).toBeUndefined()
  })

  // An administrator deleting somebody is the opposite of the thing being
  // asked about. The first version matched it and reported that all three
  // roles could close their own accounts.
  it('does not count an admin bulk-delete as somebody leaving', () => {
    const r = analyseJourneys([...API, f('api/a.ts', 'app.post("/admin/users/bulk-delete")')], { roles })
    expect(find(r.findings, 'no-exit')).toBeDefined()
  })

  // `contact` appears in ordinary prose in almost any codebase.
  it('does not count the word contact as a support surface', () => {
    const r = analyseJourneys([...API, f('src/a.tsx', 'const t = "contact your stylist"')], { roles })
    expect(find(r.findings, 'no-support')).toBeDefined()
  })

  // The root route serves the login screen, and that is the finding rather
  // than the answer to it.
  it('does not count the root route as somewhere to arrive', () => {
    const r = analyseJourneys(API, { roles: { ...roles, '/': { role: 'unknown' } } })
    expect(find(r.findings, 'no-arrival')).toBeDefined()
  })

  it('reports the missing help surface', () => {
    expect(find(report().findings, 'no-support')?.detail).toMatch(/only the last of those is visible/)
  })

  // Coherent for an invited product, which the finding says rather than
  // reporting it as a failure.
  it('treats opening on a login screen as low and explains why', () => {
    const r = report()
    expect(find(r.findings, 'no-arrival')?.severity).toBe('low')
    expect(find(r.findings, 'no-arrival')?.detail).toMatch(/the invitation does the explaining/)
  })

  it('summarises every journey, including the intact stages', () => {
    const r = report()
    for (const j of r.journeys) {
      const s = find(r.findings, `journey-${j.role}`)
      expect(s?.title).toMatch(new RegExp(`${j.role}: \\d of ${STAGES.length} stages`))
    }
  })

  // A screen can do several things at once, so a gap is a place to look.
  it('says a gap is a place to look rather than a proven hole', () => {
    expect(find(report().findings, 'journey-client')?.because)
      .toMatch(/place to look rather than a proven hole/)
  })
})
