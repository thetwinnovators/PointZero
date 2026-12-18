#!/usr/bin/env node
// prototype/pointzero/capture.mjs — the prototype's data, from a recorded run.
//
//   node prototype/pointzero/capture.mjs <recording.jsonl> <server url> <seed project id>...
//   node prototype/pointzero/capture.mjs <recording.jsonl> <saved.json> <seed project id>...
//
// The second form reads the projects from a prototype page's own saved data
// (its localStorage database, { items, files }), for samples run in the
// prototype's recording build; their uploaded files go in the seed too.
//
// Writes data/recording.json (each model request and the model's answer, as
// the recorder in README.md logged them) and data/seed.json (the finished
// sample projects, read from the recording server). Only fictional sample
// requests are recorded; nothing of a real project goes in.

import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const [log, server, ...ids] = process.argv.slice(2)
if (!log || !server || !ids.length) { console.error('usage: capture.mjs <recording.jsonl> <server url | saved.json> <seed project id>...'); process.exit(1) }

// Per answer, only what playback needs: the instructions (to know the kind of
// request), the request's text (to find the closest), the last question, and
// the answer in the pieces the model streamed it.
const isChat = (p) => p.endsWith('/api/chat')
const recs = readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l))
  .filter((r) => r.status === 200 && /\/api\/(chat|generate)$/.test(r.path) && r.body)
  .map((r) => {
    const msgs = r.req.messages ?? []
    const sys = isChat(r.path) ? (msgs.find((m) => m.role === 'system')?.content ?? msgs[0]?.content ?? '') : (r.req.system ?? r.req.prompt ?? '')
    const text = isChat(r.path) ? msgs.map((m) => m.content).join('\n') : `${r.req.system ?? ''}\n${r.req.prompt ?? ''}`
    const ask = [...msgs].reverse().find((m) => m.role === 'user')?.content ?? ''
    const lines = r.body.split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l))
    const chunks = lines.map((o) => (isChat(r.path) ? o.message?.content : o.response) ?? '').filter((s, i, a) => s || i === a.length - 1)
    return { path: r.path, sys: sys.slice(0, 400), text: text.slice(0, 12000), ask: ask.slice(0, 2000), chunks }
  })
writeFileSync(join(HERE, 'data', 'recording.json'), JSON.stringify(recs))

let seed = []
if (/\.json$/i.test(server)) {
  const saved = JSON.parse(readFileSync(server, 'utf8'))
  const items = ids.map((id) => { const it = saved.items?.[id]?.item; if (!it) throw new Error(`${id}: not in ${server}`); return it })
  seed = { items, files: Object.fromEntries(ids.filter((id) => saved.files?.[id]).map((id) => [id, saved.files[id]])) }
} else {
  const { token } = await (await fetch(`${server}/api/info`)).json()
  for (const id of ids) {
    const r = await fetch(`${server}/api/sprints/${id}`, { headers: { authorization: `Bearer ${token}` } })
    if (!r.ok) throw new Error(`${id}: HTTP ${r.status}`)
    seed.push(await r.json())
  }
}
const text = JSON.stringify(seed)
if (/[A-Z]:\\\\Users\\\\|\/Users\//.test(text)) throw new Error('A seed project holds a path on this computer; check it before using it.')
writeFileSync(join(HERE, 'data', 'seed.json'), text)
const list = Array.isArray(seed) ? seed : seed.items
console.info(`${recs.length} model answers; ${list.length} seed project(s): ${list.map((s) => s.title).join(', ')}`)
