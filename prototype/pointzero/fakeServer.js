// prototype/pointzero/fakeServer.js — the PointZero server, inside the page.
//
// The single-file prototype has no server. This answers the app's /api calls
// in the same shapes the real server does (daemon/src/pointzero), keeping
// projects in this browser's storage. What it cannot do, it simulates and
// says so:
//   - the model: recorded answers from a real run (playback.js)
//   - web research: sample results on .example addresses (samples.js)
//   - the PDF report: a "generating" pause, then the premade report
//     the real server made for that sample (data/report-<sample>.pdf.b64)
//   - uploads: kept in this browser as text, read and searched as the real
//     server does (passages, best match first), and shown in Upload documents
// What it does not do at all (Idea Scout, image generation) is refused with a
// message saying it works in the full app.

import SEED from './data/seed.json'
import { scenarioFor } from '../../src/pointzero/core/copilot/scenarios.js'
import { playback, TAGS } from './playback.js'
import { SAMPLE_NOTE, sampleQueries, sampleSearch, sampleEvidence } from './samples.js'

/* global __PZ_RECORD_TO__ */
const RECORD_TO = typeof __PZ_RECORD_TO__ === 'string' ? __PZ_RECORD_TO__ : ''
const KEY = 'pointzero.prototype.db'
// The premade PDF reports, one per sample (data/report-<sample key>.pdf.b64), made by the real server.
const PDFS = Object.fromEntries(Object.entries(import.meta.glob('./data/report-*.pdf.b64', { query: '?raw', import: 'default', eager: true }))
  .map(([p, b64]) => [p.match(/report-(.+)\.pdf\.b64$/)[1], b64]))
const PILLARS = ['Desirability', 'Feasibility', 'Viability', 'Defensibility', 'Responsibility']
const NOT_HERE = (what) => `${what} is not in this prototype. It works in the full app.`

function load() {
  try {
    const db = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    if (db && db.items) return db
  } catch { /* start again from the seed */ }
  const now = Date.now()
  // The seed: finished sample projects, and the files uploaded to them ({ items, files }; an array of items before).
  const items = Array.isArray(SEED) ? SEED : SEED.items
  return { items: Object.fromEntries(items.map((it, i) => [it.id, { item: it, created: now - (i + 1) * 3600_000 }])), files: Array.isArray(SEED) ? {} : SEED.files ?? {}, audit: [], prefs: {}, proposal: null, backups: [] }
}
let db = load()
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(db)) } catch { /* storage full: keep going in memory */ } }

/** Start the prototype again from its sample data. */
export function resetPrototype() { localStorage.removeItem(KEY); db = load(); save() }

// Uploaded files, per project: the text is kept; the list leaves it out, as the server does.
const filesOf = (id) => db.files?.[id] ?? []
const publicFile = (a) => { const out = { ...a }; delete out.text; return out }
/** A file's passages: its paragraphs, joined up to about 700 characters each. */
function passagesOf(text) {
  const out = []
  let cur = ''
  for (const p of String(text ?? '').split(/\n\s*\n/)) {
    if (cur && cur.length + p.length > 700) { out.push(cur.trim()); cur = '' }
    cur += `${p}\n\n`
  }
  if (cur.trim()) out.push(cur.trim())
  return out
}

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const fail = (status, error) => json({ error }, status)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// The fields the server owns (sprints/merge.ts): research runs, and the evidence research wrote.
const evidenceOf = (p) => (Array.isArray(p?.evidence) ? p.evidence : [])
function mergeServerOwned(incoming, stored) {
  if (!stored) return incoming
  const out = { ...incoming, researchRuns: stored.researchRuns ?? [], researchRaw: stored.researchRaw ?? {} }
  const sp = stored.stage5?.pillars
  if (!sp || typeof sp !== 'object' || !Object.values(sp).some((p) => evidenceOf(p).length)) return out
  const stage5 = incoming.stage5 && typeof incoming.stage5 === 'object' ? { ...incoming.stage5 } : {}
  const pillars = stage5.pillars && typeof stage5.pillars === 'object' ? { ...stage5.pillars } : {}
  for (const [name, p] of Object.entries(sp)) {
    const kept = evidenceOf(p)
    if (!kept.length) continue
    const cur = pillars[name]
    const seen = new Set(evidenceOf(cur).map((e) => e?.id).filter(Boolean))
    pillars[name] = cur && typeof cur === 'object' ? { ...cur, evidence: [...evidenceOf(cur), ...kept.filter((e) => !seen.has(e?.id))] } : { evidence: kept }
  }
  out.stage5 = { ...stage5, pillars }
  return out
}

const getItem = (id) => db.items[id]?.item ?? null
function putItem(item) {
  const prev = db.items[item.id]
  db.items[item.id] = { item, created: prev?.created ?? Date.now() }
  save()
  return item
}

// ── Web research, simulated (research/runner.ts) ──────────────────────────
const RUNNING = new Map()
function saveRun(id, run, evidence) {
  const cur = getItem(id)
  if (!cur) return
  const runs = Array.isArray(cur.researchRuns) ? [...cur.researchRuns] : []
  const i = runs.findIndex((r) => r?.id === run.id)
  if (i >= 0) runs[i] = structuredClone(run); else runs.push(structuredClone(run))
  let stage5 = cur.stage5
  if (evidence && stage5?.pillars) {
    stage5 = structuredClone(stage5)
    for (const [p, items] of Object.entries(evidence)) if (stage5.pillars[p]) stage5.pillars[p].evidence = [...evidenceOf(stage5.pillars[p]), ...items]
  }
  putItem({ ...cur, stage5, researchRuns: runs })
}
async function runResearch(id, run, planned) {
  const cancelled = () => RUNNING.get(run.id)?.cancelled
  await sleep(900)
  run.health = { ok: true, message: null, failedEngines: [] }
  const item = getItem(id)
  for (const pr of run.pillars) {
    if (cancelled()) break
    if (!item?.stage5?.pillars?.[pr.pillar]) {
      pr.status = 'skipped'
      pr.error = 'This pillar has no score yet. Run the analysis first, so there is a pillar to attach evidence to.'
      saveRun(id, run)
      continue
    }
    pr.status = 'searching'
    const queries = (planned[pr.pillar]?.length ? planned[pr.pillar] : sampleQueries(item.title, [pr.pillar])[pr.pillar]).slice(0, 4)
    for (const q of queries) {
      if (cancelled()) break
      await sleep(700 + Math.random() * 600)
      const found = sampleSearch(q.query)
      run.queries.push({ pillar: pr.pillar, query: q.query, category: q.category ?? 'general', timeRange: run.timeRange, appliedTimeRange: run.timeRange, timeRangeIgnored: false, status: 'done', resultCount: found.length, engines: [...new Set(found.map((f) => f.engine))], failedEngines: [], cachedAt: null, error: null })
      saveRun(id, run)
    }
    if (cancelled()) break
    pr.status = 'summarising'
    saveRun(id, run)
    await sleep(1600)
    const ev = sampleEvidence(pr.pillar, run.id, run.timeRange, () => queries[0]?.query ?? '')
    pr.sources = new Set(ev.map((e) => e.url)).size
    pr.claims = new Set(ev.map((e) => e.claim)).size
    pr.status = 'done'
    saveRun(id, run, { [pr.pillar]: ev })
  }
  run.finishedAt = new Date().toISOString()
  run.status = cancelled() ? 'cancelled' : 'complete'
  saveRun(id, run)
  RUNNING.delete(run.id)
}

// ── Routes ────────────────────────────────────────────────────────────────
async function route(method, path, query, body) {
  let m
  if (path === '/api/info') return json({ port: 5180, token: 'prototype', app: 'pointzero' })
  if (path === '/api/health') return json({ ok: true, app: 'pointzero' })

  // The model, played back.
  if (path === '/api/ollama/api/tags') return json(TAGS)
  if (path === '/api/ollama/api/chat' || path === '/api/ollama/api/generate') {
    // A recording build (build.mjs, PZ_RECORD_TO) asks the real model, through the recorder.
    if (RECORD_TO) return realFetch(`${RECORD_TO}${path.replace('/api/ollama', '')}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) })
    return playback(path.replace('/api/ollama', ''), body ?? {})
  }

  if (path === '/api/sprints' && method === 'GET') {
    const all = Object.values(db.items).sort((a, b) => b.created - a.created).map((x) => x.item)
    const off = Number(query.get('offset') ?? 0)
    return json({ items: all.slice(off, off + Number(query.get('limit') ?? 100)) })
  }
  if (path === '/api/sprints/import' && method === 'POST') {
    const items = Array.isArray(body?.items) ? body.items.filter((x) => x?.id && x?.title) : []
    for (const it of items) putItem(mergeServerOwned(it, getItem(it.id)))
    return json({ imported: items.length, skipped: (body?.items?.length ?? 0) - items.length })
  }
  if (path === '/api/sprints/scout') return fail(503, NOT_HERE('Idea Scout'))

  if ((m = path.match(/^\/api\/sprints\/([^/]+)$/))) {
    const id = decodeURIComponent(m[1])
    if (method === 'GET') return getItem(id) ? json(getItem(id)) : fail(404, 'not found')
    if (method === 'PUT') {
      if (!body?.id || !body?.title) return fail(400, 'id, title required')
      if (body.id !== id) return fail(400, 'id in the body does not match the URL')
      return json(putItem(mergeServerOwned(body, getItem(id))))
    }
    if (method === 'DELETE') {
      if (!db.items[id]) return fail(404, 'not found')
      delete db.items[id]; save()
      return new Response(null, { status: 204 })
    }
  }

  // The PDF report: "generated" here, it is the premade sample report.
  if ((m = path.match(/^\/api\/sprints\/([^/]+)\/export-pdf$/))) {
    if (!getItem(decodeURIComponent(m[1]))) return fail(404, 'not found')
    const format = query.get('format') ?? 'pdf'
    if (format !== 'pdf') return fail(503, NOT_HERE(`The ${format === 'md' ? 'Markdown' : 'HTML'} report`))
    await sleep(3200)
    const item = getItem(decodeURIComponent(m[1]))
    // The sample's own report; any other project gets the first sample's, which the report itself names.
    const pdf = PDFS[scenarioFor(item.problemStatement)?.key] ?? Object.values(PDFS)[0]
    if (!pdf) return fail(503, NOT_HERE('The PDF report'))
    const bytes = Uint8Array.from(atob(pdf.trim()), (c) => c.charCodeAt(0))
    return new Response(new Blob([bytes], { type: 'application/pdf' }), { status: 200, headers: { 'content-type': 'application/pdf' } })
  }
  if (path === '/api/export/html-pdf' || path === '/api/export/slides-pdf') return fail(503, NOT_HERE('Printing this output to PDF'))

  // Attachments: kept in this browser, as text (daemon/src/pointzero/attachments/store.ts).
  if (path === '/api/attachments/info') return json({ maxBytes: 20971520, types: ['pdf', 'docx', 'pptx', 'txt', 'md', 'csv'], ollamaRemote: false })
  if ((m = path.match(/^\/api\/sprints\/([^/]+)\/attachments$/))) {
    const id = decodeURIComponent(m[1])
    if (method === 'GET') return json({ attachments: filesOf(id).map(publicFile) })
    const name = String(body?.name ?? '').slice(0, 200)
    const ext = (name.split('.').pop() ?? '').toLowerCase()
    if (!['txt', 'md', 'csv'].includes(ext)) return fail(415, NOT_HERE(`Reading .${ext} files`))
    let text
    try { text = new TextDecoder().decode(Uint8Array.from(atob(String(body?.data ?? '')), (x) => x.charCodeAt(0))) } catch { return fail(400, 'The file could not be read.') }
    await sleep(700)
    const a = { id: `at_${Math.random().toString(36).slice(2, 14)}`, sprintId: id, name, ext, size: text.length, permission: body?.permission === 'stored_only' ? 'stored_only' : 'read',
      status: 'ready', message: null, pages: null, chars: text.length, uploadedAt: new Date().toISOString(), lastReadAt: null, readable: true, notes: null, notesAt: null, text }
    a.passages = passagesOf(text).length
    db.files = { ...(db.files ?? {}), [id]: [...filesOf(id), a] }
    save()
    return json({ attachment: publicFile(a) })
  }
  if ((m = path.match(/^\/api\/sprints\/([^/]+)\/attachments\/retrieve$/))) {
    const id = decodeURIComponent(m[1])
    const ts = String(body?.query ?? '').toLowerCase().match(/[a-z0-9]{3,}/g) ?? []
    const only = Array.isArray(body?.only) && body.only.length ? new Set(body.only) : null
    const once = new Set(body?.allowOnce ?? [])
    const k = Math.max(1, Math.min(8, Number(body?.k) || 3))
    const start = Number(body?.start) || 0
    const open = filesOf(id).filter((a) => (!only || only.has(a.id)) && (a.permission === 'read' || once.has(a.id)))
    const passages = open.flatMap((a) => passagesOf(a.text).map((text, n) => ({ attachmentId: a.id, name: a.name, n, text,
      score: ts.length ? ts.filter((t) => text.toLowerCase().includes(t)).length : (n < start ? 0 : 1 / (n + 1)) })))
      .filter((p) => p.score > 0).sort((x, y) => y.score - x.score || x.n - y.n).slice(0, k)
    // As the server does: a file .0 read from is marked read now.
    const read = new Set(passages.map((p) => p.attachmentId))
    if (read.size) { const at = new Date().toISOString(); db.files[id] = filesOf(id).map((x) => (read.has(x.id) ? { ...x, lastReadAt: at } : x)); save() }
    return json({ passages, storedOnly: [] })
  }
  if ((m = path.match(/^\/api\/sprints\/([^/]+)\/attachments\/([^/]+)(?:\/(text|notes|file|layout))?$/))) {
    const id = decodeURIComponent(m[1])
    const a = filesOf(id).find((x) => x.id === m[2])
    if (!a) return fail(404, 'not found')
    const put = (patch) => { db.files[id] = filesOf(id).map((x) => (x.id === a.id ? { ...x, ...patch } : x)); save(); return { ...a, ...patch } }
    if (m[3] === 'text') return json({ passages: passagesOf(a.text) })
    if (m[3] === 'layout') return json({ kind: 'passages' })
    if (m[3] === 'file') return new Response(new Blob([a.text], { type: 'text/plain' }), { status: 200, headers: { 'content-type': 'application/octet-stream' } })
    if (m[3] === 'notes') return json({ attachment: publicFile(put({ notes: String(body?.notes ?? '').slice(0, 4000), notesAt: new Date().toISOString() })) })
    if (method === 'PATCH') return json({ attachment: publicFile(put({ permission: body?.permission === 'stored_only' ? 'stored_only' : 'read', ...(body?.permission === 'stored_only' ? { notes: null } : {}) })) })
    if (method === 'DELETE') { db.files[id] = filesOf(id).filter((x) => x.id !== a.id); save(); return json({ ok: true }) }
    return fail(405, 'not allowed')
  }

  // Web research, simulated.
  if (path === '/api/research/settings') {
    if (method === 'PUT') { db.research = { ...(db.research ?? {}), ...(body ?? {}) }; save() }
    return json({ searxngUrl: 'http://127.0.0.1:8888', freshMonths: 24, agingMonths: 60, engines: [], ...(db.research ?? {}) })
  }
  if (path === '/api/research/health' || path === '/api/research/test') {
    return json({ health: { checkedAt: new Date().toISOString(), url: 'http://127.0.0.1:8888', reachable: true, jsonEnabled: true, rateLimited: false, failedEngines: [], resultCount: 9, lastSuccessAt: new Date().toISOString(), ok: true, message: null } })
  }
  if (path === '/api/research/search') {
    if (!String(body?.query ?? '').trim()) return fail(400, 'query required')
    await sleep(900)
    return json({ results: sampleSearch(body.query), failedEngines: [], timeRangeIgnored: false, cachedAt: null })
  }
  if ((m = path.match(/^\/api\/sprints\/([^/]+)\/research\/queries$/))) {
    const item = getItem(decodeURIComponent(m[1]))
    if (!item) return fail(404, 'not found')
    await sleep(1200)
    const pillars = (body?.pillars ?? []).filter((p) => PILLARS.includes(p))
    return json({ queries: sampleQueries(item.title, pillars.length ? pillars : PILLARS) })
  }
  if ((m = path.match(/^\/api\/sprints\/([^/]+)\/research$/)) && method === 'POST') {
    const id = decodeURIComponent(m[1])
    const item = getItem(id)
    if (!item) return fail(404, 'not found')
    if (!item.researchSettings?.enabled) return fail(409, 'Web research is off for this project. Turn it on in the project\'s research settings first.')
    const pillars = [...new Set(body?.pillars ?? [])].filter((p) => PILLARS.includes(p))
    if (!pillars.length) return fail(400, `Choose at least one pillar: ${PILLARS.join(', ')}.`)
    if ([...RUNNING.values()].some((r) => r.id === id)) return fail(409, 'A research run is already in progress for this project.')
    const timeRange = body?.timeRange ?? item.researchSettings?.timeRange ?? 'year'
    const run = {
      id: `rr_${Date.now().toString(36)}_${Math.random().toString(16).slice(2, 8)}`,
      startedAt: new Date().toISOString(), finishedAt: null, status: 'running', timeRange,
      health: null, queries: [], warnings: [SAMPLE_NOTE], message: null,
      pillars: pillars.map((p) => ({ pillar: p, status: 'pending', sources: 0, droppedForSpace: 0, claims: 0, unsourced: [], datesFromPages: 0, pageDates: [], error: null })),
    }
    saveRun(id, run)
    RUNNING.set(run.id, { id, cancelled: false })
    runResearch(id, run, body?.queries ?? {})
    return json({ runId: run.id }, 202)
  }
  if ((m = path.match(/^\/api\/sprints\/([^/]+)\/research\/runs\/([^/]+)$/))) {
    const run = (getItem(decodeURIComponent(m[1]))?.researchRuns ?? []).find((r) => r?.id === m[2])
    return run ? json(run) : fail(404, 'not found')
  }
  if ((m = path.match(/^\/api\/sprints\/[^/]+\/research\/runs\/([^/]+)\/cancel$/))) {
    const r = RUNNING.get(m[1])
    if (!r) return fail(404, 'no such run in progress')
    r.cancelled = true
    return json({ cancelled: true })
  }

  // .0's audit log.
  if (path === '/api/copilot/audit') {
    if (method === 'POST') {
      const id = db.audit.length + 1
      db.audit.push({ id, at: new Date().toISOString(), sprintId: body?.sprintId ?? null, action: body?.action, outcome: body?.outcome, args: body?.args ?? null, detail: body?.detail ?? null })
      db.audit = db.audit.slice(-500); save()
      return json({ id }, 201)
    }
    const sid = query.get('sprintId')
    return json({ entries: db.audit.filter((e) => !sid || e.sprintId === sid).slice(-Number(query.get('limit') ?? 500)).reverse() })
  }

  // Settings.
  if (path === '/api/model') return json({ model: body?.model ?? 'qwen2.5:7b', saved: body?.model ?? 'qwen2.5:7b', fallback: 'qwen2.5:7b' })
  if (path === '/api/preferences') {
    if (method === 'PUT') { db.prefs = { ...db.prefs, ...(body ?? {}) }; save() }
    return json(db.prefs)
  }
  if (path === '/api/proposal/settings') {
    const base = { company: { name: '', website: '', positioning: '', contact: '', accent: '', logo: '' }, rates: { currency: 'USD', dayRate: null } }
    if (method === 'PUT') { db.proposal = { ...(db.proposal ?? base), ...(body ?? {}) }; save() }
    return json(db.proposal ?? base)
  }
  if (path === '/api/covers/settings') return method === 'PUT' ? fail(503, NOT_HERE('Card photos')) : json({ configured: false })
  if (path === '/api/covers') return json({ covers: {} })
  if (path.startsWith('/api/covers/')) return fail(503, NOT_HERE('Card photos'))
  if (path === '/api/backups') {
    if (method === 'POST') {
      const at = new Date()
      const b = { id: at.toISOString().replace(/\D/g, '').slice(0, 17), kind: 'manual', createdAt: at.toISOString(), projects: Object.keys(db.items).length, files: 0, bytes: 98304, schemaVersion: 20 }
      db.backups = [b, ...(db.backups ?? [])].slice(0, 7); save()
      return json(b, 201)
    }
    return json({ folder: 'In this browser (prototype)', keep: 7, daily: true, lastBackupAt: db.backups?.[0]?.createdAt ?? null, backups: db.backups ?? [] })
  }
  if ((m = path.match(/^\/api\/backups\/([^/]+)\/check$/))) return json({ ok: true, projects: Object.keys(db.items).length, problems: [] })
  if (path.match(/^\/api\/backups\/[^/]+\/restore$/)) return fail(503, NOT_HERE('Restoring a backup'))
  if (path === '/api/outside') {
    return json({ services: [
      { id: 'model', name: 'The model', on: false, state: 'Off: in this prototype, .0 plays back answers recorded from the local model', sends: 'Nothing.', settingsId: 'settings-model' },
      { id: 'research', name: 'Web research', on: false, state: 'Off: in this prototype, web research returns sample results', sends: 'Nothing.', settingsId: 'settings-research' },
      { id: 'covers', name: 'Card photos', on: false, state: 'Off: not in this prototype', sends: 'Nothing.', settingsId: 'settings-covers' },
      { id: 'images', name: 'Image generation', on: false, state: 'Off: not in this prototype', sends: 'Nothing.', settingsId: 'settings-images' },
    ] })
  }
  if (path === '/api/images/settings') return method === 'PUT' ? fail(503, NOT_HERE('Image generation')) : json({ provider: 'cloudflare', model: '@cf/black-forest-labs/flux-1-schnell', models: {}, providers: [], local: false, configured: false, cloudflare: { accountId: '', hasAccountId: false, hasToken: false, fromEnv: { accountId: false, apiToken: false } }, comfyuiUrl: '', comfyuiFromEnv: false, pollinations: { hasToken: false }, dailyCap: 20 })
  if (path === '/api/images/quota') return json({ used: 0, cap: 20, remaining: 20, resetsAt: new Date(Date.now() + 86400000).toISOString() })
  if (path === '/api/images/saved') return json({ images: [] })
  if (path.startsWith('/api/images')) return fail(503, NOT_HERE('Image generation'))

  return fail(404, 'not found')
}

// ── fetch: /api goes to the routes above; anything else to the browser ─────
const realFetch = window.fetch.bind(window)
window.fetch = async function prototypeFetch(input, init = {}) {
  const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input?.url ?? ''
  let url
  try { url = new URL(raw, 'http://pointzero.local') } catch { return realFetch(input, init) }
  const isApi = raw.startsWith('/api/') || (url.host === 'pointzero.local' && url.pathname.startsWith('/api/'))
  if (!isApi) return realFetch(input, init)
  if (init.signal?.aborted) throw new DOMException('The operation was aborted.', 'AbortError')
  const method = String(init.method ?? (typeof input === 'object' ? input?.method : null) ?? 'GET').toUpperCase()
  let body = null
  if (typeof init.body === 'string') { try { body = JSON.parse(init.body) } catch { body = null } }
  return route(method, url.pathname, url.searchParams, body)
}
