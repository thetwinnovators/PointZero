// Routes declared as data.
//
// The fixture below is shaped like POSCHI's actual router — a
// createBrowserRouter array of { path, Component } under one provider wrapper —
// because that shape is what the JSX reader could not see, and reading zero
// routes from a real product is the failure these tests exist to prevent.

import { describe, it, expect } from 'vitest'
import { parseRouteConfig } from '../configParse.js'
import { deriveSitemap } from '../deriveSitemap.js'

const ROUTER = `
import { createBrowserRouter, Outlet } from "react-router";
const ClientDashboard = lazy(() => import("./pages/client/Dashboard"));

function Root() {
  return <ThemeProvider><Outlet /></ThemeProvider>;
}

export const router = createBrowserRouter([
  {
    element: <Root />,
    children: [
      { path: "/", Component: Login },
      { path: "/login", Component: Login },
      { path: "/client/dashboard", Component: ClientDashboard },
      { path: "/client/lookbooks/:id", Component: ClientLookbookDetail },
      { path: "/admin/users", Component: AdminUsers },
      { path: "*", Component: NotFound },
    ],
  },
]);
`

const parsed = () => parseRouteConfig(ROUTER)
const routes = () => parsed().routes.map((r) => r.route)

describe('reading a config array', () => {
  it('finds the routes inside children rather than stopping at the wrapper', () => {
    expect(routes()).toEqual([
      '/', '/login', '/client/dashboard', '/client/lookbooks/:id', '/admin/users', '/*',
    ])
  })

  it('reads Component as the screen', () => {
    expect(parsed().routes.find((r) => r.route === '/admin/users')?.element).toBe('AdminUsers')
  })

  // The wrapper frames its children; it is not a screen. Emitting it would put
  // a provider stack in the sitemap as a page nobody can navigate to.
  it('does not emit the element that only has children', () => {
    expect(parsed().routes.map((r) => r.element)).not.toContain('Root')
  })

  it('carries the wrapper as a guard for everything inside it', () => {
    expect(parsed().routes[0]!.guards).toEqual(['Root'])
  })

  it('reads element={<X />} as well as Component={X}', () => {
    const r = parseRouteConfig('const routes = [{ path: "/a", element: <Alpha /> }]')
    expect(r.routes[0]).toMatchObject({ route: '/a', element: 'Alpha' })
  })

  it('joins nested paths through children', () => {
    const r = parseRouteConfig(`createBrowserRouter([
      { path: "/admin", element: <AdminLayout />, children: [
        { path: "users", Component: Users },
      ]},
    ])`)
    expect(r.routes.map((x) => x.route)).toEqual(['/admin/users'])
    expect(r.routes[0]!.guards).toEqual(['AdminLayout'])
  })
})

describe('what it will not read', () => {
  // A path from a variable is not a path. Putting a guess in the sitemap would
  // claim the product serves a screen it may not.
  it('ignores a path that is an expression', () => {
    expect(parseRouteConfig('createBrowserRouter([{ path: ROUTES.admin, Component: A }])').routes)
      .toEqual([])
  })

  it('ignores a spread it cannot resolve', () => {
    const r = parseRouteConfig('createBrowserRouter([...adminRoutes, { path: "/a", Component: A }])')
    expect(r.routes.map((x) => x.route)).toEqual(['/a'])
  })

  it('reads nothing from a file that merely mentions routes', () => {
    expect(parseRouteConfig('// the routes live in another file').routes).toEqual([])
  })

  // A quoted bracket or brace inside a path must not close the region early,
  // or every route after it is lost or reparented.
  it('survives a bracket inside a string', () => {
    const r = parseRouteConfig('createBrowserRouter([{ path: "/a]b", Component: A }, { path: "/c", Component: C }])')
    expect(r.routes.map((x) => x.route)).toEqual(['/a]b', '/c'])
  })

  it('does not run away on an unbalanced array', () => {
    expect(() => parseRouteConfig('createBrowserRouter([{ path: "/a", Component: A }')).not.toThrow()
  })
})

describe('what the derived map makes of it', () => {
  // POSCHI's router has no guards at all, which is the case where "not guarded"
  // must NOT be read as "public" — otherwise every admin screen ranks top.
  it('finds no guards in a flat router and leaves roles to the path', () => {
    const d = deriveSitemap(parsed().routes)
    expect(d.guardsFound).toBe(false)
    expect(d.roles['/admin/users']).toMatchObject({ role: 'admin', basis: 'path' })
    expect(d.roles['/client/dashboard']).toMatchObject({ role: 'client', basis: 'path' })
    expect(d.roles['/login']).toMatchObject({ role: 'unknown', basis: 'none' })
  })

  it('names screens from their components', () => {
    const d = deriveSitemap(parsed().routes)
    expect(d.sitemap.find((s) => s.route === '/client/lookbooks/:id')?.name)
      .toBe('Client lookbook detail')
  })
})
