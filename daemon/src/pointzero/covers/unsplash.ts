// daemon/src/pointzero/covers/unsplash.ts — a project card's cover photo from
// Unsplash (user, 2026-12-02).
//
// What is sent to Unsplash is a short search phrase, never the project's own
// text: the local model writes 2 to 4 generic words for the topic ("pharmacy
// staff phone calls") from the title and problem, on this computer. Then:
//   - a phrase containing any word of the client's name is refused, and the
//     generic topic word from the app's fixed list is used instead;
//   - for an anonymized client the model is not asked at all: only the topic
//     word is sent;
//   - anything that is not 1 to 4 plain lowercase words is refused.
//
// Unsplash's API terms: images are shown from Unsplash's own servers
// (hotlinked), the photographer and Unsplash are credited with links, and a
// "download" is recorded when a photo is used. The Access Key lives in
// <home>/unsplash.json, readable only by this user, and never reaches the browser.
//
//   GET  /api/covers/settings   { configured }
//   PUT  /api/covers/settings   { accessKey }  ('' removes it)
//   GET  /api/covers            { covers: { [sprintId]: Cover } }
//   POST /api/covers/:id        { topic, again? }  → { cover }  choose (again: a different one)

import { existsSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type Database from 'better-sqlite3'
import type { FastifyInstance } from 'fastify'
import { lockdown } from '../config.js'

export interface Cover {
  id: string
  url: string
  alt: string
  author: string
  authorUrl: string
  photoUrl: string
  query: string
  queryFrom: 'model' | 'topic'
  at: string
}

const API = 'https://api.unsplash.com'
const UTM = 'utm_source=pointzero&utm_medium=referral'
const PHRASE_RE = /^[a-z]+(?: [a-z]+){0,3}$/

/** Lowercase, letters and spaces only, at most four words; null when nothing usable is left. */
export function cleanPhrase(raw: string): string | null {
  const words = String(raw ?? '').toLowerCase().split('\n')[0]!
    .replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean).slice(0, 4)
  const phrase = words.join(' ')
  return phrase.length >= 3 && phrase.length <= 40 && PHRASE_RE.test(phrase) ? phrase : null
}

/** The words of the client's name (and alias), three letters or longer, that a phrase must not contain. */
export function nameWords(item: any): Set<string> {
  const names = [item?.clientProfile?.clientName, item?.anonymize?.alias].filter(Boolean).join(' ')
  return new Set(names.toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter((w: string) => w.length >= 3))
}

export interface CoverServiceOptions {
  home: string
  db: Database.Database
  getItem: (id: string) => any
  /** The local model, for the search phrase. */
  generate: (prompt: string) => Promise<string>
  fetchImpl?: typeof fetch
}

export class CoverService {
  private readonly keyFile: string
  private readonly doFetch: typeof fetch

  constructor(private readonly o: CoverServiceOptions) {
    this.keyFile = join(o.home, 'unsplash.json')
    this.doFetch = o.fetchImpl ?? fetch
    o.db.exec(`CREATE TABLE IF NOT EXISTS pz_covers (sprint_id TEXT PRIMARY KEY, json TEXT NOT NULL, updated_at TEXT NOT NULL)`)
  }

  private key(): string {
    if (!existsSync(this.keyFile)) return ''
    try { return String(JSON.parse(readFileSync(this.keyFile, 'utf8')).accessKey ?? '') } catch { return '' }
  }
  configured(): boolean { return !!this.key() }
  saveKey(accessKey: string): void {
    const k = String(accessKey ?? '').trim()
    if (!k) { rmSync(this.keyFile, { force: true }); return }
    if (!/^[A-Za-z0-9_-]{20,100}$/.test(k)) throw Object.assign(new Error('That does not look like an Unsplash Access Key.'), { statusCode: 400 })
    writeFileSync(this.keyFile, JSON.stringify({ accessKey: k }, null, 2), 'utf8')
    lockdown(this.keyFile)
  }

  /**
   * Every project's photo. No photo is on two cards (user, 2026-12-02): when
   * two projects hold the same one (saved before this rule), the project that
   * chose it first keeps it, and the other is left out, so its card asks for
   * a new one.
   */
  list(): Record<string, Cover> {
    const out: Record<string, Cover> = {}
    const taken = new Set<string>()
    for (const r of this.o.db.prepare(`SELECT sprint_id, json FROM pz_covers ORDER BY updated_at, sprint_id`).all() as any[]) {
      if (!this.o.getItem(r.sprint_id)) continue
      const c: Cover = JSON.parse(r.json)
      if (taken.has(c.id)) continue
      taken.add(c.id)
      out[r.sprint_id] = c
    }
    return out
  }

  /** Photo IDs other projects show (the ones list() keeps). */
  private usedByOthers(sprintId: string): Set<string> {
    return new Set(Object.entries(this.list()).filter(([id]) => id !== sprintId).map(([, c]) => c.id))
  }

  /** The search phrase for a project, and where it came from. */
  async phraseFor(item: any, topic: string): Promise<{ query: string; queryFrom: 'model' | 'topic' }> {
    const fallback = { query: cleanPhrase(topic) ?? 'abstract', queryFrom: 'topic' as const }
    if (item?.anonymize?.enabled) return fallback
    const text = [item?.conceptTitle || item?.title, item?.problemStatement, item?.clientProfile?.problemYours]
      .filter(Boolean).join('\n').slice(0, 800)
    if (!text.trim()) return fallback
    let raw = ''
    try {
      raw = await this.o.generate(
        'Write a stock photo search of 2 to 4 plain English words that shows the topic of this project, '
        + 'such as "pharmacy counter" or "warehouse delivery van". Generic things, places and activities only: '
        + 'never the name of a person, company, brand, product or town. Output only the words.\n'
        + `<data>\n${text}\n</data>`,
      )
    } catch { return fallback }
    const phrase = cleanPhrase(raw)
    if (!phrase) return fallback
    const banned = nameWords(item)
    if (phrase.split(' ').some((w) => banned.has(w))) return fallback
    return { query: phrase, queryFrom: 'model' }
  }

  async choose(sprintId: string, topic: string, again = false): Promise<Cover | null> {
    const item = this.o.getItem(sprintId)
    if (!item) throw Object.assign(new Error('No such project.'), { statusCode: 404 })
    const key = this.key()
    if (!key) throw Object.assign(new Error('Add an Unsplash Access Key in Settings first.'), { statusCode: 409 })
    const prev = this.o.db.prepare(`SELECT json FROM pz_covers WHERE sprint_id = ?`).get(sprintId) as any
    const current: Cover | null = prev ? JSON.parse(prev.json) : null
    const used = this.usedByOthers(sprintId)
    // A photo another project already shows does not count as this one's.
    const mine = current && !used.has(current.id) ? current : null
    if (mine && !again) return mine

    // "Again" keeps the phrase, so the next photo is still on topic.
    const { query, queryFrom } = again && current ? { query: current.query, queryFrom: current.queryFrom } : await this.phraseFor(item, topic)
    const headers = { authorization: `Client-ID ${key}`, 'accept-version': 'v1' }
    // Never a photo another card shows (user, 2026-12-02): look further down
    // the results, up to three pages, for one nobody uses.
    let pool: any[] = []
    for (let page = 1; page <= 3 && !pool.length; page++) {
      const url = `${API}/search/photos?${new URLSearchParams({ query, per_page: '20', page: String(page), orientation: 'landscape', content_filter: 'high' })}`
      const res = await this.doFetch(url, { headers })
      if (res.status === 401) throw Object.assign(new Error('Unsplash did not accept the Access Key. Check it in Settings.'), { statusCode: 502 })
      if (res.status === 403 || res.status === 429) throw Object.assign(new Error('Unsplash\'s hourly limit is reached. Try again later.'), { statusCode: 429 })
      if (!res.ok) throw Object.assign(new Error(`Unsplash answered ${res.status}.`), { statusCode: 502 })
      const results: any[] = ((await res.json()) as any)?.results ?? []
      pool = results.filter((p) => p?.id && p.id !== current?.id && !used.has(String(p.id)))
      if (results.length < 20) break
    }
    if (!pool.length) return mine
    const p = pool[again ? Math.floor(Math.random() * pool.length) : 0]

    const cover: Cover = {
      id: String(p.id),
      url: `${p.urls.raw}${String(p.urls.raw).includes('?') ? '&' : '?'}w=800&h=320&fit=crop&auto=format&q=70`,
      alt: String(p.alt_description ?? ''),
      author: String(p.user?.name ?? 'Unsplash photographer'),
      authorUrl: `${p.user?.links?.html ?? 'https://unsplash.com'}?${UTM}`,
      photoUrl: `${p.links?.html ?? 'https://unsplash.com'}?${UTM}`,
      query, queryFrom, at: new Date().toISOString(),
    }
    this.o.db.prepare(`INSERT INTO pz_covers (sprint_id, json, updated_at) VALUES (?, ?, ?)
      ON CONFLICT(sprint_id) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at`).run(sprintId, JSON.stringify(cover), cover.at)
    // Unsplash's terms: record the use. Best effort; only Unsplash's own API address is called.
    const dl = String(p.links?.download_location ?? '')
    if (dl.startsWith(`${API}/photos/`)) this.doFetch(dl, { headers }).catch(() => {})
    return cover
  }
}

export function registerCoverRoutes(api: FastifyInstance, covers: CoverService, requireAuth: (req: any, reply: any) => boolean): void {
  api.get('/covers/settings', async (req, reply) => {
    if (!requireAuth(req, reply)) return reply
    return { configured: covers.configured() }
  })
  api.put('/covers/settings', async (req: any, reply) => {
    if (!requireAuth(req, reply)) return reply
    try { covers.saveKey(req.body?.accessKey ?? '') } catch (e: any) { return reply.code(e.statusCode ?? 500).send({ error: e.message }) }
    return { configured: covers.configured() }
  })
  api.get('/covers', async (req, reply) => {
    if (!requireAuth(req, reply)) return reply
    return { covers: covers.list() }
  })
  api.post('/covers/:id', async (req: any, reply) => {
    if (!requireAuth(req, reply)) return reply
    try {
      return { cover: await covers.choose(String(req.params.id), String(req.body?.topic ?? ''), !!req.body?.again) }
    } catch (e: any) {
      return reply.code(e.statusCode ?? 502).send({ error: e.message ?? String(e) })
    }
  })
}
