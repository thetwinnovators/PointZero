// daemon/src/pointzero/llm/modelSetting.ts — the one model setting (F-2).
//
// The model chosen in Settings, kept by this server in <home>/model.json so
// that research, cover phrases and Idea Scout use it as the browser does.
// The browser sends its choice here (PUT /api/model) when a person picks a
// model and when the app starts. Nothing saved: POINTZERO_MODEL, then
// qwen2.5:7b, as before this setting existed.
//
//   GET /api/model   { model, saved, fallback }
//   PUT /api/model   { model }   ('' clears the saved choice)

import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { FastifyInstance } from 'fastify'
import { lockdown } from '../config.js'
import { DEFAULT_MODEL } from './ollama.js'

const bad = (message: string) => Object.assign(new Error(message), { statusCode: 400 })

/** An Ollama model tag: "qwen2.5:7b", "library/llama3.1:8b-instruct-q4_K_M". */
export const MODEL_NAME = /^[A-Za-z0-9][A-Za-z0-9._:/@-]{0,199}$/

export class ModelSetting {
  private readonly file: string
  private cached: { model?: string } | null = null

  constructor(home: string, private readonly env: Record<string, string | undefined> = process.env) {
    this.file = join(home, 'model.json')
  }

  private read(): { model?: string } {
    if (this.cached) return this.cached
    let s: { model?: string } = {}
    if (existsSync(this.file)) {
      try { s = JSON.parse(readFileSync(this.file, 'utf8')) ?? {} } catch { s = {} }
    }
    if (typeof s.model !== 'string' || !MODEL_NAME.test(s.model)) s = {}
    this.cached = s
    return s
  }

  /** The saved choice, or undefined. */
  saved(): string | undefined { return this.read().model }

  /** What a call without a model uses when nothing is saved. */
  fallback(): string { return this.env['POINTZERO_MODEL'] || DEFAULT_MODEL }

  /** The model server calls use. */
  resolve(): string { return this.saved() ?? this.fallback() }

  view() { return { model: this.resolve(), saved: this.saved() ?? null, fallback: this.fallback() } }

  save(model: unknown): void {
    const m = String(model ?? '').trim()
    if (m && !MODEL_NAME.test(m)) throw bad('A model name is one word of letters, digits and . _ : / @ -, at most 200 characters.')
    const next = m ? { model: m } : {}
    writeFileSync(this.file, JSON.stringify(next, null, 2), 'utf8')
    lockdown(this.file)
    this.cached = next
  }
}

export function registerModelRoutes(api: FastifyInstance, setting: ModelSetting, requireAuth: (req: any, reply: any) => boolean): void {
  api.get('/model', async (req, reply) => {
    if (!requireAuth(req, reply)) return reply
    return setting.view()
  })
  api.put('/model', async (req: any, reply) => {
    if (!requireAuth(req, reply)) return reply
    try { setting.save(req.body?.model) } catch (e: any) { return reply.code(e.statusCode ?? 500).send({ error: e.message }) }
    return setting.view()
  })
}
