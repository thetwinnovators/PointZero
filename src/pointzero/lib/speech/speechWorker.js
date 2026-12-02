// src/pointzero/lib/speech/speechWorker.js — dictation's speech-to-text, in a
// worker so the page stays responsive (user, 2026-12-02).
//
// whisper-base runs here with transformers.js on ONNX Runtime's WebAssembly
// engine. Everything is local: the engine comes from this app's own build
// (never a CDN), and the model's files come from the PointZero server, which
// fetched them from huggingface.co once (daemon/src/pointzero/speech/models.ts).
// The audio never leaves this worker.
//
// In:  { type: 'transcribe', id, audio: Float32Array (16 kHz mono), token }
// Out: { type: 'progress', loaded, total }   while the model loads the first time
//      { type: 'ready' }                       once the model is loaded
//      { type: 'result', id, text } | { type: 'error', id, message }

import { pipeline, env } from '@huggingface/transformers'
import ortMjs from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url'
import ortWasm from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url'
import { SPEECH_MODEL } from './model.js'

const origin = self.location.origin
let token = ''

env.allowLocalModels = false
env.remoteHost = `${origin}/api/models/`
env.backends.onnx.wasm.wasmPaths = { mjs: new URL(ortMjs, origin).href, wasm: new URL(ortWasm, origin).href }
// The model files sit behind the server's token; nothing else is fetched.
env.fetch = (url, init = {}) => {
  const href = String(url)
  if (!href.startsWith(`${origin}/`)) return Promise.reject(new Error(`Dictation only loads files from this computer, not ${href}`))
  const headers = new Headers(init.headers)
  if (token) headers.set('authorization', `Bearer ${token}`)
  return fetch(href, { ...init, headers })
}

let asr = null
function load() {
  if (!asr) {
    // Progress over every file of the model, so the bar moves once, start to end.
    const files = new Map()
    asr = pipeline('automatic-speech-recognition', SPEECH_MODEL, {
      dtype: 'q8',
      device: 'wasm',
      progress_callback: (p) => {
        if (p.status !== 'progress' && p.status !== 'done') return
        files.set(p.file, { loaded: p.loaded ?? p.total ?? 0, total: p.total ?? 0 })
        let loaded = 0; let total = 0
        for (const f of files.values()) { loaded += f.loaded; total += f.total }
        self.postMessage({ type: 'progress', loaded, total })
      },
    }).then((p) => { self.postMessage({ type: 'ready' }); return p })
    asr.catch(() => { asr = null })
  }
  return asr
}

self.onmessage = async (e) => {
  const { type, id, audio } = e.data ?? {}
  if (e.data?.token) token = e.data.token
  if (type === 'load') { load().catch((err) => self.postMessage({ type: 'error', id, message: String(err?.message ?? err) })); return }
  if (type !== 'transcribe') return
  try {
    const run = await load()
    const out = await run(audio, { chunk_length_s: 30, stride_length_s: 5, task: 'transcribe' })
    self.postMessage({ type: 'result', id, text: String(out?.text ?? '').trim() })
  } catch (err) {
    self.postMessage({ type: 'error', id, message: String(err?.message ?? err) })
  }
}
