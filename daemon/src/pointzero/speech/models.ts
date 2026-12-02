// daemon/src/pointzero/speech/models.ts
//
// The speech model for dictation (user, 2026-12-02): whisper-base, run in the
// browser by transformers.js. The browser never talks to Hugging Face. It asks
// this server for the model's files; the first time a file is asked for, this
// server downloads it from huggingface.co into <home>/models/ and streams it
// on; after that it is served from disk. Audio and transcripts never reach
// this server at all.
//
//   GET /api/models/onnx-community/whisper-base/resolve/main/<file>
//
// Only that one model, and only the file names a Whisper model has, can be
// fetched: this is not a general proxy.

import { createReadStream, createWriteStream, existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { FastifyInstance } from 'fastify'

export const SPEECH_MODEL = 'onnx-community/whisper-base'
const UPSTREAM = 'https://huggingface.co'

/** The files a Whisper model in transformers.js can ask for. */
const FILE_RE = /^(?:[a-z_]+\.json|merges\.txt|onnx\/[a-z0-9_]+\.onnx(?:_data(?:_\d+)?)?)$/

export function isModelFile(file: string): boolean {
  return FILE_RE.test(file) && !file.includes('..')
}

export interface SpeechModelOptions {
  home: string
  requireAuth: (req: any, reply: any) => boolean
  /** For tests; the global fetch otherwise. */
  fetchImpl?: typeof fetch
}

export function registerSpeechModelRoutes(api: FastifyInstance, o: SpeechModelOptions): void {
  const root = join(o.home, 'models', ...SPEECH_MODEL.split('/'))
  const doFetch = o.fetchImpl ?? fetch
  // One download per file at a time; a second request waits for it.
  const inFlight = new Map<string, Promise<void>>()

  api.get(`/models/${SPEECH_MODEL}/resolve/main/*`, async (req: any, reply) => {
    if (!o.requireAuth(req, reply)) return reply
    const file = String(req.params['*'] ?? '')
    if (!isModelFile(file)) return reply.code(404).send({ error: 'not a model file' })
    const path = join(root, ...file.split('/'))

    const pending = inFlight.get(file)
    if (pending) await pending.catch(() => {})

    if (existsSync(path)) {
      return reply
        .header('content-length', statSync(path).size)
        .type(file.endsWith('.json') ? 'application/json' : 'application/octet-stream')
        .send(createReadStream(path))
    }

    let res: Response
    try {
      res = await doFetch(`${UPSTREAM}/${SPEECH_MODEL}/resolve/main/${file}`, { redirect: 'follow' })
    } catch (e: any) {
      return reply.code(502).send({ error: `Could not reach huggingface.co: ${e?.cause?.message ?? e?.message ?? e}` })
    }
    // transformers.js looks for optional files and expects a 404 when one is missing.
    if (res.status === 404) return reply.code(404).send({ error: 'not found' })
    if (!res.ok || !res.body) return reply.code(502).send({ error: `huggingface.co answered ${res.status}` })

    // Stream to the browser and to disk at once, so the first download shows
    // progress; the file only takes its real name once it is complete.
    mkdirSync(dirname(path), { recursive: true })
    const part = `${path}.part`
    const body = Readable.fromWeb(res.body as any)
    const done = pipeline(body, createWriteStream(part))
      .then(() => renameSync(part, path))
      .catch((e) => { rmSync(part, { force: true }); throw e })
      .finally(() => inFlight.delete(file))
    inFlight.set(file, done)
    done.catch(() => {})

    const size = res.headers.get('content-length')
    if (size) reply.header('content-length', size)
    reply.type(file.endsWith('.json') ? 'application/json' : 'application/octet-stream')
    const out = new Readable({ read() {} })
    body.on('data', (chunk) => out.push(chunk))
    body.on('end', () => out.push(null))
    body.on('error', (e) => out.destroy(e))
    return reply.send(out)
  })
}
