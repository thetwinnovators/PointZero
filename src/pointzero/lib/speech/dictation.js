// src/pointzero/lib/speech/dictation.js — record from the microphone and turn
// it into text on this computer (user, 2026-12-02).
//
// Recording uses the browser's MediaRecorder; the clip is decoded to 16 kHz
// mono and handed to the speech worker (speechWorker.js), which runs
// whisper-base locally. Nothing is sent anywhere.

import { getToken } from '../../core/api.js'

let worker = null
let seq = 0
const waiting = new Map()
const progressListeners = new Set()
let modelReady = false

function getWorker() {
  if (!worker) {
    worker = new Worker(new URL('./speechWorker.js', import.meta.url), { type: 'module' })
    worker.onmessage = (e) => {
      const m = e.data ?? {}
      if (m.type === 'progress') for (const fn of progressListeners) fn(m)
      else if (m.type === 'ready') modelReady = true
      else if (m.type === 'result' || m.type === 'error') {
        const w = waiting.get(m.id)
        if (!w) return
        waiting.delete(m.id)
        if (m.type === 'result') w.resolve(m.text)
        else w.reject(new Error(m.message))
      }
    }
    worker.onerror = (e) => {
      for (const w of waiting.values()) w.reject(new Error(e.message || 'The speech engine stopped.'))
      waiting.clear()
      worker = null
    }
  }
  return worker
}

/** Whether the model has loaded in this session (later uses skip the download message). */
export const isModelReady = () => modelReady

/** Start loading the model early, while the person is still speaking. */
export async function warmUp() {
  getWorker().postMessage({ type: 'load', token: await getToken() })
}

/** Text for a clip of 16 kHz mono audio. `onProgress({ loaded, total })` while the model downloads. */
export async function transcribe(audio, { onProgress } = {}) {
  const w = getWorker()
  const id = ++seq
  if (onProgress) progressListeners.add(onProgress)
  try {
    const token = await getToken()
    return await new Promise((resolve, reject) => {
      waiting.set(id, { resolve, reject })
      w.postMessage({ type: 'transcribe', id, audio, token }, [audio.buffer])
    })
  } finally {
    if (onProgress) progressListeners.delete(onProgress)
  }
}

/** Decode a recorded clip to 16 kHz mono samples. */
async function toSamples(blob) {
  const Ctx = window.AudioContext ?? window.webkitAudioContext
  const ctx = new Ctx({ sampleRate: 16000 })
  try {
    const buf = await ctx.decodeAudioData(await blob.arrayBuffer())
    if (buf.numberOfChannels === 1) return new Float32Array(buf.getChannelData(0))
    const out = new Float32Array(buf.length)
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const ch = buf.getChannelData(c)
      for (let i = 0; i < ch.length; i++) out[i] += ch[i] / buf.numberOfChannels
    }
    return out
  } finally {
    ctx.close?.()
  }
}

/**
 * Start recording. Resolves once the microphone is on, with
 * { stop(): Promise<Float32Array>, cancel() }. Rejects with err.name
 * 'NotAllowedError' when the person or the browser refuses the microphone.
 */
export async function startRecording() {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } })
  const rec = new MediaRecorder(stream)
  const chunks = []
  rec.ondataavailable = (e) => { if (e.data?.size) chunks.push(e.data) }
  const ended = new Promise((resolve) => { rec.onstop = resolve })
  const release = () => stream.getTracks().forEach((t) => t.stop())
  rec.start()
  return {
    async stop() {
      if (rec.state !== 'inactive') rec.stop()
      await ended
      release()
      return toSamples(new Blob(chunks, { type: rec.mimeType || 'audio/webm' }))
    },
    cancel() {
      if (rec.state !== 'inactive') rec.stop()
      release()
    },
  }
}

export const canDictate = () => typeof window !== 'undefined'
  && !!navigator.mediaDevices?.getUserMedia && typeof window.MediaRecorder !== 'undefined' && typeof window.Worker !== 'undefined'
