// Card covers from Unsplash: only a short phrase leaves the computer, never
// the client's name; anonymized clients send only the topic word; a chosen
// photo is kept, credited and its use recorded.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import Database from '../../sqlite.js'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CoverService, cleanPhrase } from '../unsplash.js'

const KEY = 'abcdefghijklmnopqrstuvwxyz012345'
const photo = (id: string) => ({
  id, alt_description: `photo ${id}`,
  urls: { raw: `https://images.unsplash.com/photo-${id}?ixid=x` },
  user: { name: `Author ${id}`, links: { html: `https://unsplash.com/@a${id}` } },
  links: { html: `https://unsplash.com/photos/${id}`, download_location: `https://api.unsplash.com/photos/${id}/download?ixid=x` },
})

let tmp: string
let db: Database.Database
let items: Record<string, any>
let generate: ReturnType<typeof vi.fn>
let fetchImpl: ReturnType<typeof vi.fn>
let svc: CoverService

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'pz-covers-'))
  db = new Database(':memory:')
  items = {
    a: { id: 'a', title: 'SM Pharma: staff waste time', problemStatement: 'Pharmacy staff answer the phone all day.', clientProfile: { clientName: 'SM Pharma' } },
    anon: { id: 'anon', title: 'Client A', problemStatement: 'Patients chase prescriptions.', anonymize: { enabled: true, alias: 'Client A' } },
  }
  generate = vi.fn(async () => 'Pharmacy counter phone.')
  fetchImpl = vi.fn(async (url: string) => (String(url).includes('/search/photos')
    ? new Response(JSON.stringify({ results: [photo('p1'), photo('p2'), photo('p3')] }), { status: 200 })
    : new Response('{}', { status: 200 })))
  svc = new CoverService({ home: tmp, db, getItem: (id) => items[id], generate: generate as any, fetchImpl: fetchImpl as any })
})
afterEach(() => { db.close(); rmSync(tmp, { recursive: true, force: true }) })

const searched = () => fetchImpl.mock.calls.map((c) => String(c[0])).filter((u) => u.includes('/search/photos'))
const queryOf = (u: string) => new URL(u).searchParams.get('query')

describe('cover phrases', () => {
  it('keeps one to four plain words', () => {
    expect(cleanPhrase('"Pharmacy counter, phone!"')).toBe('pharmacy counter phone')
    expect(cleanPhrase('one two three four five')).toBe('one two three four')
    expect(cleanPhrase('42')).toBeNull()
  })
})

describe('CoverService', () => {
  it('needs a key, which never comes back out', async () => {
    await expect(svc.choose('a', 'pharmacy')).rejects.toMatchObject({ statusCode: 409 })
    svc.saveKey(KEY)
    expect(svc.configured()).toBe(true)
    expect(() => svc.saveKey('not a key')).toThrow()
    svc.saveKey('')
    expect(svc.configured()).toBe(false)
  })

  it('searches with the local model\'s phrase, credits the photo and records its use', async () => {
    svc.saveKey(KEY)
    const c = await svc.choose('a', 'pharmacy')
    expect(queryOf(searched()[0]!)).toBe('pharmacy counter phone')
    expect(fetchImpl.mock.calls[0][1].headers.authorization).toBe(`Client-ID ${KEY}`)
    expect(c).toMatchObject({ id: 'p1', author: 'Author p1', query: 'pharmacy counter phone', queryFrom: 'model' })
    expect(c!.url).toContain('images.unsplash.com')
    expect(c!.authorUrl).toContain('utm_source=pointzero')
    expect(fetchImpl.mock.calls.some((x) => String(x[0]).startsWith('https://api.unsplash.com/photos/p1/download'))).toBe(true)
    // Kept: asking again without "again" does not search.
    expect((await svc.choose('a', 'pharmacy'))!.id).toBe('p1')
    expect(searched()).toHaveLength(1)
    expect(svc.list()).toMatchObject({ a: { id: 'p1' } })
  })

  it('never sends a word of the client\'s name: the topic word goes instead', async () => {
    svc.saveKey(KEY)
    generate.mockResolvedValueOnce('SM Pharma pharmacy')
    const c = await svc.choose('a', 'pharmacy')
    expect(queryOf(searched()[0]!)).toBe('pharmacy')
    expect(c!.queryFrom).toBe('topic')
  })

  it('an anonymized client sends only the topic word, and the model is not asked', async () => {
    svc.saveKey(KEY)
    await svc.choose('anon', 'healthcare')
    expect(generate).not.toHaveBeenCalled()
    expect(queryOf(searched()[0]!)).toBe('healthcare')
  })

  it('"again" picks a different photo for the same phrase', async () => {
    svc.saveKey(KEY)
    const first = await svc.choose('a', 'pharmacy')
    const next = await svc.choose('a', 'pharmacy', true)
    expect(next!.id).not.toBe(first!.id)
    expect(queryOf(searched()[1]!)).toBe('pharmacy counter phone')
    expect(generate).toHaveBeenCalledTimes(1)
  })
})

describe('no photo on two cards (user, 2026-12-02)', () => {
  beforeEach(() => {
    items.b = { id: 'b', title: 'Pharmacy queues', problemStatement: 'Pharmacy customers wait in line.' }
    svc.saveKey(KEY)
  })

  it('skips a photo another project already shows', async () => {
    expect((await svc.choose('a', 'healthcare'))?.id).toBe('p1')
    expect((await svc.choose('b', 'healthcare'))?.id).toBe('p2')
    expect((await svc.choose('b', 'healthcare', true))?.id).toBe('p3')
  })

  it('looks at the next page when every result is taken, and keeps the bundled cover when none is free', async () => {
    await svc.choose('a', 'healthcare')
    fetchImpl.mockImplementation(async (url: string) => {
      if (!String(url).includes('/search/photos')) return new Response('{}', { status: 200 })
      const page = new URL(url).searchParams.get('page')
      const results = page === '1' ? Array.from({ length: 20 }, () => photo('p1')) : page === '2' ? [photo('p9')] : []
      return new Response(JSON.stringify({ results }), { status: 200 })
    })
    expect((await svc.choose('b', 'healthcare'))?.id).toBe('p9')
    fetchImpl.mockImplementation(async (url: string) => new Response(JSON.stringify({ results: String(url).includes('/search/photos') ? [photo('p1'), photo('p9')] : [] }), { status: 200 }))
    items.c = { id: 'c', title: 'Pharmacy stock', problemStatement: 'Pharmacies run out of stock.' }
    expect(await svc.choose('c', 'healthcare')).toBeNull()
  })

  it('a photo saved on two projects before this rule stays with the first, and the other gets a new one', async () => {
    const at = (s: string) => new Date(s).toISOString()
    const c = (id: string) => JSON.stringify({ id, url: 'u', alt: '', author: 'x', authorUrl: 'x', photoUrl: 'x', query: 'pharmacy counter', queryFrom: 'model', at: 'x' })
    db.prepare(`INSERT INTO pz_covers (sprint_id, json, updated_at) VALUES (?, ?, ?)`).run('a', c('p1'), at('2026-01-01'))
    db.prepare(`INSERT INTO pz_covers (sprint_id, json, updated_at) VALUES (?, ?, ?)`).run('b', c('p1'), at('2026-02-01'))
    expect(Object.keys(svc.list())).toEqual(['a'])
    expect((await svc.choose('b', 'healthcare'))?.id).toBe('p2')
    expect(Object.fromEntries(Object.entries(svc.list()).map(([k, v]) => [k, v.id]))).toEqual({ a: 'p1', b: 'p2' })
  })
})
