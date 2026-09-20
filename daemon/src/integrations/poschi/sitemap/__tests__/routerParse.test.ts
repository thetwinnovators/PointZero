// Reading the router, and refusing to guess when it cannot be read.
//
// The fixture is shaped like POSCHI's: the route patterns and component names
// below are the ones their live errors actually name. It is NOT their real
// router — this has never been run against it — so these tests pin the parser's
// behaviour and the derivation's reasoning, not a claim about their codebase.

import { describe, it, expect } from 'vitest'
import { parseRouterSource, joinPath } from '../routerParse.js'
import { deriveSitemap, roleFor, screenName, sectionFor } from '../deriveSitemap.js'

const ROUTER = `
export default function App() {
  return (
    <Routes>
      <Route path="/" element={<PublicLayout />}>
        <Route index element={<Home />} />
        <Route path="search" element={<Search />} />
        <Route path="client/stylist/:stylistId" element={<StylistProfile />} />
      </Route>

      <Route path="/portal" element={<AuthLayout />}>
        <Route path="access" element={<AdminLoginPage />} />
      </Route>

      <Route element={<RequireAuth />}>
        <Route path="/provider" element={<ProviderLayout />}>
          <Route path="marketing" element={<ProviderMarketing />} />
          <Route path="bookings" element={<ProviderBookings />} />
        </Route>
      </Route>

      <Route path="/admin" element={<AdminLayout />}>
        <Route path="users/:id" element={<AdminUserProfile />} />
        <Route path="system-health" element={<AdminSystemHealth />} />
      </Route>
    </Routes>
  )
}
`

const parsed = () => parseRouterSource(ROUTER)
const routeFor = (path: string) => parsed().routes.find((r) => r.route === path)

describe('reading the tree', () => {
  // The reason this is hand-rolled. `element={<PublicLayout />}` puts a `>`
  // inside an attribute, and the obvious regex closes the tag there — every
  // route after it lands under the wrong parent.
  it('does not end a tag at the > inside element={<X />}', () => {
    expect(routeFor('/search')).toBeDefined()
    expect(routeFor('/admin/system-health')).toBeDefined()
  })

  it('joins nested paths onto their parents', () => {
    expect(parsed().routes.map((r) => r.route).sort()).toEqual([
      '/',
      '/admin/system-health',
      '/admin/users/:id',
      '/client/stylist/:stylistId',
      '/portal/access',
      '/provider/bookings',
      '/provider/marketing',
      '/search',
    ])
  })

  it('gives an index route its parent path', () => {
    expect(routeFor('/')?.element).toBe('Home')
    expect(routeFor('/')?.index).toBe(true)
  })

  it('carries the layouts a route sits inside', () => {
    expect(routeFor('/admin/users/:id')?.guards).toEqual(['AdminLayout'])
    expect(routeFor('/provider/marketing')?.guards).toEqual(['RequireAuth', 'ProviderLayout'])
  })

  // A pathless `<Route element={<RequireAuth/>}>` is a guard, not a screen.
  it('does not treat a layout as a screen of its own', () => {
    expect(parsed().routes.map((r) => r.element)).not.toContain('RequireAuth')
    expect(parsed().routes.map((r) => r.element)).not.toContain('AdminLayout')
  })

  it('counts route tags including the wrappers it did not emit', () => {
    const p = parsed()
    expect(p.routeTags).toBeGreaterThan(p.routes.length)
  })
})

describe('what it will not invent', () => {
  // A path built from a variable is not a path this can resolve, and putting a
  // guess in the sitemap would claim the product serves a screen it does not.
  it('ignores a path that is an expression', () => {
    const r = parseRouterSource('<Route path={ROUTES.admin} element={<X />} />')
    expect(r.routes).toEqual([])
  })

  // Routes built from a config array are invisible to this, and invisible is
  // exactly what they must be — not silently half-read.
  it('reads nothing from a route config array', () => {
    const r = parseRouterSource('const routes = [{ path: "/admin", element: <Admin /> }]')
    expect(r.routes).toEqual([])
  })

  it('survives an unbalanced tree without reparenting what follows', () => {
    const r = parseRouterSource(`
      <Route path="/a" element={<A />}>
        <Route path="x" element={<X />} />
      </Fragment>
      <Route path="/b" element={<B />} />
    `)
    expect(r.routes.find((x) => x.element === 'B')?.route).toBe('/b')
  })
})

describe('joining paths', () => {
  it.each([
    ['/', 'search', '/search'],
    ['/admin', 'users/:id', '/admin/users/:id'],
    ['/admin', '/other', '/other'],
    ['/admin', null, '/admin'],
    ['', 'top', '/top'],
  ])('%s + %s = %s', (parent, child, expected) => {
    expect(joinPath(parent, child)).toBe(expected)
  })
})

describe('who can reach it', () => {
  const roles = () => deriveSitemap(parsed().routes).roles

  // The finding the path guess can never make. Nothing guards /search, on a
  // router that guards its other areas — so anybody can reach it, which is the
  // P0 case.
  it('calls an unguarded route on a guarded router anonymous', () => {
    expect(roles()['/search']).toMatchObject({ role: 'anonymous', basis: 'guard' })
    expect(roles()['/client/stylist/:stylistId']?.role).toBe('anonymous')
  })

  it('reads the guard rather than the prefix', () => {
    expect(roles()['/provider/marketing']).toMatchObject({ role: 'provider', basis: 'guard' })
    expect(roles()['/admin/users/:id']).toMatchObject({ role: 'admin', basis: 'guard' })
  })

  it('says what it read the role from', () => {
    expect(roles()['/admin/system-health']?.because).toBe('wrapped in AdminLayout')
  })

  // The innermost guard is the specific one. A provider area inside RequireAuth
  // is provider, not merely signed in.
  it('prefers the innermost guard', () => {
    expect(roles()['/provider/bookings']?.role).toBe('provider')
  })

  it('treats a cron route as a scheduled job', () => {
    expect(roleFor({ route: 'cron:trial-billing', element: null, guards: [], roleHints: [], index: false }).role)
      .toBe('system')
  })
})

describe('the hinge: a router that guards nothing', () => {
  // On an app that checks permissions inside its components, "not guarded"
  // means only that this could not see the check. Calling those screens
  // anonymous would promote every internal admin page to the top of the list —
  // the ranking inverted, confidently.
  const UNGUARDED = `
    <Routes>
      <Route path="/search" element={<Search />} />
      <Route path="/settings" element={<Settings />} />
    </Routes>
  `

  it('reports no guards found', () => {
    expect(deriveSitemap(parseRouterSource(UNGUARDED).routes).guardsFound).toBe(false)
  })

  it('leaves the roles unknown rather than calling everything anonymous', () => {
    const d = deriveSitemap(parseRouterSource(UNGUARDED).routes)
    expect(d.roles['/search']).toMatchObject({ role: 'unknown', basis: 'none' })
    expect(d.unresolved).toBe(2)
  })

  // A path prefix still speaks where it always did, guards or no guards.
  it('still reads an /admin prefix', () => {
    const d = deriveSitemap(parseRouterSource('<Route path="/admin/x" element={<X />} />').routes)
    expect(d.roles['/admin/x']).toMatchObject({ role: 'admin', basis: 'path' })
  })
})

describe('the sitemap', () => {
  const map = () => deriveSitemap(parsed().routes).sitemap

  it('names screens from their components', () => {
    expect(map().find((m) => m.route === '/admin/system-health')?.name).toBe('Admin system health')
    expect(map().find((m) => m.route === '/portal/access')?.name).toBe('Admin login')
  })

  it('sections them by the first path segment', () => {
    expect(map().find((m) => m.route === '/provider/marketing')?.section).toBe('Provider')
    expect(map().find((m) => m.route === '/search')?.section).toBe('Search')
  })

  it('covers the quiet screens, not only the ones that break', () => {
    // The whole reason for deriving it. /provider/bookings has never reported
    // an error, and a map built from the events alone cannot show it exists.
    expect(map().map((m) => m.route)).toContain('/provider/bookings')
  })

  it('collapses a path declared twice', () => {
    const d = deriveSitemap(parseRouterSource(`
      <Route path="/search" element={<Search />} />
      <Route path="/search" element={<SearchV2 />} />
    `).routes)
    expect(d.sitemap).toHaveLength(1)
  })

  it.each([
    ['AdminSystemHealth', 'Admin system health'],
    ['StylistProfile', 'Stylist profile'],
    ['AdminLoginPage', 'Admin login'],
  ])('humanises %s', (component, expected) => {
    expect(screenName(component, '/x')).toBe(expected)
  })

  it('falls back to the route when there is no component', () => {
    expect(screenName(null, '/search')).toBe('/search')
    expect(sectionFor('/:id')).toBeNull()
  })
})

// ── Who a route is for ───────────────────────────────────────────────────────
//
// Both cases here were measured against a real router that gates five separate
// areas. It derived two roles, and attributed the public marketing pages to one
// of them.
describe('the role a route is gated for', () => {
  const roleOf = (src: string, route: string) => {
    const d = deriveSitemap(parseRouterSource(src).routes)
    return d.roles[route]
  }

  // Every React application wraps its tree in context providers, and every one
  // of them matched `/provider/i`. A `SurveyProvider` at the top of the tree
  // made the landing page provider-only.
  it('does not read a React context provider as the provider role', () => {
    const got = roleOf(`
      <QueryClientProvider client={qc}>
        <SurveyProvider>
          <Routes>
            <Route path="/" element={<Landing />} />
          </Routes>
        </SurveyProvider>
      </QueryClientProvider>
    `, '/')
    expect(got!.role).not.toBe('provider')
  })

  // The role is in the prop. Reading only the guard's NAME collapsed five
  // separately-gated areas into one, because they share one guard component.
  it('reads the role a guard names rather than the guard\'s own name', () => {
    const src = `
      <Route path="/provider" element={<ProtectedRoute allowedRoles={['provider']}><Shell /></ProtectedRoute>}>
        <Route path="/provider/calendar" element={<Calendar />} />
      </Route>
      <Route path="/client" element={<ProtectedRoute allowedRoles={['client']}><Shell /></ProtectedRoute>}>
        <Route path="/client/orders" element={<Orders />} />
      </Route>
    `
    expect(roleOf(src, '/provider/calendar')!.role).toBe('provider')
    expect(roleOf(src, '/client/orders')!.role).toBe('client')
    expect(roleOf(src, '/client/orders')!.basis).toBe('prop')
  })

  it('lets a nested gate narrow the one above it', () => {
    const got = roleOf(`
      <Route path="/admin" element={<ProtectedRoute allowedRoles={['admin']}><Shell /></ProtectedRoute>}>
        <Route element={<ProtectedRoute allowedRoles={['super_admin']}><Outlet /></ProtectedRoute>}>
          <Route path="/admin/settings" element={<Settings />} />
        </Route>
      </Route>
    `, '/admin/settings')
    expect(got!.role).toBe('super_admin')
  })

  it('states every role a guard allows, while ranking by the first', () => {
    const got = roleOf(`
      <Route path="/inbox" element={<ProtectedRoute allowedRoles={['buyer','seller']}><Inbox /></ProtectedRoute>} />
    `, '/inbox')
    expect(got!.because).toContain('buyer')
    expect(got!.because).toContain('seller')
  })

  // `role="button"` is ARIA and appears on ordinary markup, which an
  // `element={…}` value can contain in full.
  it('does not invent a role from an aria attribute', () => {
    const got = roleOf(`
      <Route path="/help" element={<div role="button"><Help /></div>} />
    `, '/help')
    expect(got!.role).not.toBe('button')
  })
})
