// Dictation's speech model: only whisper-base's own files, behind auth,
// downloaded once from huggingface.co and then served from disk.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import Fastify, { type FastifyInstance } from 'fastify'
import { mkdtempSync, rmSync, existsSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { registerSpeechModelRoutes, isModelFile } from '../models.js'

let tmp: string
let app: FastifyInstance
let fetchImpl: ReturnType<typeof vi.fn>
const URL_BASE = '/api/models/onnx-community/whisper-base/resolve/main'
const ok = { authorization: 'Bearer t' }

beforeEach(async () => {
  tmp = mkdtempSync(join(tmpdir(), 'pz-speech-'))
  fetchImpl = vi.fn(async (url: string) => (url.endsWith('missing.json')
    ? new Response('no', { status: 404 })
    : new Response(`bytes of ${url.split('/').pop()}`, { status: 200, headers: { 'content-length': String(`bytes of ${url.split('/').pop()}`.length) } })))
  app = Fastify()
  await app.register(async (api) => registerSpeechModelRoutes(api, {
    home: tmp,
    requireAuth: (req, reply) => { if (req.headers.authorization === 'Bearer t') return true; reply.code(401).send({ error: 'unauthorized' }); return false },
    fetchImpl: fetchImpl as any,
  }), { prefix: '/api' })
  await app.ready()
})
afterEach(async () => { await app.close(); rmSync(tmp, { recursive: true, force: true }) })

describe('speech model files', () => {
  it('accepts only the file names a Whisper model has', () => {
    expect(isModelFile('config.json')).toBe(true)
    expect(isModelFile('onnx/encoder_model_quantized.onnx')).toBe(true)
    expect(isModelFile('onnx/../../secret.json')).toBe(false)
    expect(isModelFile('../server.json')).toBe(false)
    expect(isModelFile('model.bin')).toBe(false)
  })

  it('needs the token', async () => {
    const r = await app.inject({ method: 'GET', url: `${URL_BASE}/config.json` })
    expect(r.statusCode).toBe(401)
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('downloads a file from huggingface.co once, then serves it from disk', async () => {
    const r1 = await app.inject({ method: 'GET', url: `${URL_BASE}/onnx/encoder_model_quantized.onnx`, headers: ok })
    expect(r1.statusCode).toBe(200)
    expect(r1.body).toBe('bytes of encoder_model_quantized.onnx')
    expect(fetchImpl).toHaveBeenCalledWith('https://huggingface.co/onnx-community/whisper-base/resolve/main/onnx/encoder_model_quantized.onnx', expect.anything())
    await vi.waitFor(() => expect(existsSync(join(tmp, 'models', 'onnx-community', 'whisper-base', 'onnx', 'encoder_model_quantized.onnx'))).toBe(true))
    expect(readFileSync(join(tmp, 'models', 'onnx-community', 'whisper-base', 'onnx', 'encoder_model_quantized.onnx'), 'utf8')).toBe('bytes of encoder_model_quantized.onnx')

    const r2 = await app.inject({ method: 'GET', url: `${URL_BASE}/onnx/encoder_model_quantized.onnx`, headers: ok })
    expect(r2.body).toBe('bytes of encoder_model_quantized.onnx')
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('passes a missing optional file on as 404, and refuses other paths without fetching', async () => {
    expect((await app.inject({ method: 'GET', url: `${URL_BASE}/missing.json`, headers: ok })).statusCode).toBe(404)
    expect((await app.inject({ method: 'GET', url: `${URL_BASE}/weights.bin`, headers: ok })).statusCode).toBe(404)
    expect((await app.inject({ method: 'GET', url: '/api/models/someone/else/resolve/main/config.json', headers: ok })).statusCode).toBe(404)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })
})
