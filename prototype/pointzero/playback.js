// prototype/pointzero/playback.js — the model, played back.
//
// The prototype has no model. Every answer .0 gives here was written by the
// local model (qwen2.5:7b) in a real run of PointZero on the sample requests,
// recorded at the model's door (scripts in prototype/pointzero/README.md), and
// is streamed back at a model's pace. A request is matched to the recorded one
// with the same instructions and the closest content. A request with no
// recorded match gets a plain note that says so: nothing is made up.

import RECORDING from './data/recording.json'

const norm = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()
const words = (s) => new Set(norm(s).toLowerCase().match(/[a-z]{3,}/g) ?? [])

/** The instructions of a request: what kind of request it is, without its data. */
const sysOf = (path, req) => (path.endsWith('/api/chat')
  ? ((req.messages ?? []).find((m) => m.role === 'system')?.content ?? req.messages?.[0]?.content ?? '')
  : (req.system ?? req.prompt ?? ''))
const kindFrom = (path, sys) => norm(sys).replace(/\d+/g, '#').slice(0, path.endsWith('/api/chat') ? 260 : 160)
const kindOf = (path, req) => kindFrom(path, sysOf(path, req))
const textOf = (req) => (req.messages ? req.messages.map((m) => m.content).join('\n') : `${req.system ?? ''}\n${req.prompt ?? ''}`).slice(0, 12000)

const lastUser = (req) => [...(req.messages ?? [])].reverse().find((m) => m.role === 'user')?.content ?? ''
/** .0's chat: a question typed to it gets a recorded answer only if the same question was recorded. */
const isChat = (kind) => kind.startsWith('You are PointZero .#')   // digits are # in a kind
const RECS = RECORDING.map((r, i) => ({ ...r, i, kind: kindFrom(r.path, r.sys), bag: words(r.text), ask: words(r.ask), uses: 0 }))

function similarity(a, b) {
  if (!a.size || !b.size) return 0
  let shared = 0
  for (const w of a) if (b.has(w)) shared++
  return shared / (a.size + b.size - shared)
}

/** The recorded answer for this request, or null. */
export function findRecording(path, req) {
  const kind = kindOf(path, req)
  const route = path.endsWith('/api/chat') ? '/api/chat' : '/api/generate'
  let pool = RECS.filter((r) => r.path === route && r.kind === kind)
  if (!pool.length) pool = RECS.filter((r) => r.path === route && r.kind.slice(0, 70) === kind.slice(0, 70))
  if (!pool.length) return null
  const bag = words(textOf(req))
  const chat = isChat(kind)
  const ask = words(lastUser(req))
  let best = null
  let bestScore = -Infinity
  // .0's chat: only the same question counts; of those, the one asked about the closest project.
  if (chat) pool = pool.filter((r) => similarity(ask, r.ask) >= 0.6)
  if (!pool.length) return null
  for (const r of pool) {
    const s = similarity(bag, r.bag) - r.uses * 0.02
    if (s > bestScore) { best = r; bestScore = s }
  }
  best.uses++
  return best
}

const NO_MATCH = 'This prototype plays back answers recorded from a real run of PointZero on the local model, and it has none for this request. In the full app, .0 answers it with the model on your computer.'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** The answer as Ollama would send it: NDJSON lines for a stream, one JSON object otherwise. */
export function playback(path, req) {
  const rec = findRecording(path, req)
  const stream = req.stream !== false
  const chat = path.endsWith('/api/chat')
  const pieces = rec ? rec.chunks : chat ? [...NO_MATCH.match(/\S+\s*/g), ''] : [req.format ? '{}' : NO_MATCH]
  const model = req.model ?? 'qwen2.5:7b'
  const line = (content, done) => JSON.stringify(chat
    ? { model, created_at: new Date().toISOString(), message: { role: 'assistant', content }, done, ...(done ? { done_reason: 'stop', eval_count: pieces.length } : {}) }
    : { model, created_at: new Date().toISOString(), response: content, done, ...(done ? { done_reason: 'stop', eval_count: pieces.length } : {}) })
  const lines = pieces.map((s, i) => line(s, i === pieces.length - 1))

  if (!stream) {
    // A recorded stream asked for whole: join it into one answer.
    if (lines.length === 1) return new Response(lines[0], { headers: { 'content-type': 'application/json' } })
    const objs = lines.map((l) => JSON.parse(l))
    const last = { ...objs.at(-1) }
    if (path.endsWith('/api/chat')) last.message = { role: 'assistant', content: objs.map((o) => o.message?.content ?? '').join('') }
    else last.response = objs.map((o) => o.response ?? '').join('')
    return new Response(JSON.stringify(last), { headers: { 'content-type': 'application/json' } })
  }
  // At a model's pace, but never longer than about eight seconds an answer.
  const gap = Math.max(2, Math.min(14, 8000 / Math.max(lines.length, 1)))
  const enc = new TextEncoder()
  const body = new ReadableStream({
    async start(ctrl) {
      await sleep(350)
      for (const l of lines) { ctrl.enqueue(enc.encode(l + '\n')); await sleep(gap) }
      ctrl.close()
    },
  })
  return new Response(body, { headers: { 'content-type': 'application/x-ndjson' } })
}

/** The model list, as Ollama gives it. */
export const TAGS = { models: [{ name: 'qwen2.5:7b', model: 'qwen2.5:7b', size: 4683087332, details: { family: 'qwen2', parameter_size: '7.6B', quantization_level: 'Q4_K_M' } }] }
