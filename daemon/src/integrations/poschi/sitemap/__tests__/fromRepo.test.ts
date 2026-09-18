// Getting the router out of the repository, and what the result may override.
//
// The precedence rules are the part worth guarding. A derived sitemap is an
// inference read out of source; anything POSCHI actually sent is a fact. The
// moment the inference starts winning, the report is asserting things nobody
// told it, and it stops being possible to tell which is which from the page.

import { describe, it, expect } from 'vitest'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { routerCandidates } from '../../../github/repoSource.js'
import {
  deriveFromRepo, applyDerived, writeStoredSitemap, readStoredSitemap, type StoredSitemap,
} from '../fromRepo.js'
import type { GithubCredential } from '../../../github/client.js'

const cred: GithubCredential = { token: 't', allowWrite: false, repos: [] }

const ROUTER = `
  <Routes>
    <Route path="/search" element={<Search />} />
    <Route path="/admin" element={<AdminLayout />}>
      <Route path="users/:id" element={<AdminUserProfile />} />
    </Route>
  </Routes>
`

/** A GitHub that serves a tree, then files by path. */
function githubServing(files: Record<string, string>, opts: { truncated?: boolean } = {}) {
  return (async (url: any) => {
    const u = String(url)
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 })
    if (/\/git\/trees\//.test(u)) {
      return json({
        tree: Object.keys(files).map((p) => ({ path: p, type: 'blob' })),
        truncated: opts.truncated === true,
      })
    }
    if (/\/contents\//.test(u)) {
      const path = decodeURIComponent(u.split('/contents/')[1].split('?')[0])
      const src = files[path]
      if (src === undefined) return new Response('{}', { status: 404 })
      return json({ encoding: 'base64', content: Buffer.from(src, 'utf8').toString('base64') })
    }
    return json({ default_branch: 'main' })
  }) as unknown as typeof fetch
}

describe('finding the router', () => {
  it('prefers a file named for routing over anything else', () => {
    const c = routerCandidates([
      'src/index.tsx', 'src/App.tsx', 'src/routes.tsx', 'README.md', 'src/components/Button.tsx',
    ])
    expect(c[0]).toBe('src/routes.tsx')
    expect(c).toContain('src/App.tsx')
    expect(c).not.toContain('README.md')
  })

  // A router test file declares routes that the product does not serve.
  it('ignores tests, stories and type declarations', () => {
    expect(routerCandidates([
      'src/routes.test.tsx', 'src/routes.stories.tsx', 'src/routes.d.ts',
    ])).toEqual([])
  })
})

describe('deriving from the repository', () => {
  it('reads the router and returns the screens with their provenance', async () => {
    const r = await deriveFromRepo(cred, 'o/n', {
      fetchImpl: githubServing({ 'src/routes.tsx': ROUTER }),
      now: new Date('2026-09-18T00:00:00.000Z'),
    })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.stored.sitemap.map((s) => s.route).sort()).toEqual(['/admin/users/:id', '/search'])
    expect(r.stored.ref).toBe('main')
    expect(r.stored.files[0]).toMatchObject({ path: 'src/routes.tsx', routes: 2 })
  })

  // An app can serve its public and admin areas from separate files, and one
  // file's routes are not the product.
  it('merges routes declared across several files', async () => {
    const r = await deriveFromRepo(cred, 'o/n', {
      fetchImpl: githubServing({
        'src/routes.tsx': '<Route path="/search" element={<Search />} />',
        'src/router.tsx': '<Route path="/help" element={<Help />} />',
      }),
    })
    expect(r.ok && r.stored.sitemap.map((s) => s.route).sort()).toEqual(['/help', '/search'])
  })

  // A capped listing can omit the router entirely, and a map missing screens
  // draws them as "nothing reported here" — a false negative, not a gap.
  it('carries the truncation flag out rather than dropping it', async () => {
    const r = await deriveFromRepo(cred, 'o/n', {
      fetchImpl: githubServing({ 'src/routes.tsx': ROUTER }, { truncated: true }),
    })
    expect(r.ok && r.stored.treeTruncated).toBe(true)
  })

  it('refuses rather than returning an empty product', async () => {
    const r = await deriveFromRepo(cred, 'o/n', {
      fetchImpl: githubServing({ 'src/routes.tsx': 'const routes = [{ path: "/a" }]' }),
    })
    expect(r.ok).toBe(false)
    if (r.ok) return
    expect(r.reason).toMatch(/config array|generated/)
  })

  it('says so when nothing looks like a router', async () => {
    const r = await deriveFromRepo(cred, 'o/n', { fetchImpl: githubServing({ 'README.md': '# hi' }) })
    expect(r.ok).toBe(false)
    if (r.ok) return
    expect(r.reason).toMatch(/looks like a router/)
  })
})

describe('what the derived map may override', () => {
  const stored: StoredSitemap = {
    repo: 'o/n', ref: 'main', derivedAt: '2026-09-18T00:00:00.000Z',
    sitemap: [{ route: '/search', name: 'Search', section: 'Search' }],
    roles: {
      '/search': { role: 'anonymous', basis: 'guard', because: 'no guard wraps it' },
      '/admin/x': { role: 'admin', basis: 'path', because: 'the path begins admin' },
    },
    guardsFound: true, unresolved: 0, files: [], treeTruncated: false,
  }

  const report = () => ({
    sitemap: [] as any[],
    events: [
      { route: '/search', role: 'unknown' },
      { route: '/admin/x', role: 'unknown' },
      { route: '/portal', role: 'client' },
    ],
  })

  it('fills a sitemap the digest did not supply', () => {
    const r = applyDerived(report(), stored)
    expect(r.sitemapFilled).toBe(true)
    expect(r.report.sitemap).toHaveLength(1)
  })

  // POSCHI naming its own screens beats a component name read out of source.
  it('never replaces a sitemap the digest did supply', () => {
    const rep = report()
    rep.sitemap = [{ route: '/x', name: 'Theirs', section: null }]
    const r = applyDerived(rep, stored)
    expect(r.sitemapFilled).toBe(false)
    expect(r.report.sitemap[0].name).toBe('Theirs')
  })

  it('fills a role only where the event arrived unknown', () => {
    const r = applyDerived(report(), stored)
    expect(r.report.events.find((e) => e.route === '/search')?.role).toBe('anonymous')
    expect(r.report.events.find((e) => e.route === '/portal')?.role).toBe('client')
    expect(r.rolesFilled).toBe(1)
  })

  // The pipeline already infers from path prefixes. Layering a second guess on
  // top of the same evidence adds confidence without adding information.
  it('ignores a derived role that came from the path rather than a guard', () => {
    const r = applyDerived(report(), stored)
    expect(r.report.events.find((e) => e.route === '/admin/x')?.role).toBe('unknown')
  })

  it('changes nothing when no map has been derived', () => {
    const r = applyDerived(report(), null)
    expect(r.sitemapFilled).toBe(false)
    expect(r.rolesFilled).toBe(0)
  })
})

describe('keeping it', () => {
  it('round-trips, and reports absence as null rather than as an empty product', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sitemap-'))
    expect(readStoredSitemap(dir)).toBeNull()

    const stored: StoredSitemap = {
      repo: 'o/n', ref: 'main', derivedAt: '2026-09-18T00:00:00.000Z',
      sitemap: [{ route: '/a', name: 'A', section: null }],
      roles: {}, guardsFound: false, unresolved: 1, files: [], treeTruncated: false,
    }
    writeStoredSitemap(dir, stored)
    expect(readStoredSitemap(dir)).toEqual(stored)
  })
})
