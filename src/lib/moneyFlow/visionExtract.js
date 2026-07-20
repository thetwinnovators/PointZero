// src/lib/moneyFlow/visionExtract.js
//
// On-device document extraction for Money Flow. Stages:
//   0. (PDF only) pdfjs-dist rasterizes pages to images.
//   1. Tesseract.js OCR (browser WASM) gives a text layer.
//   2. Ollama vision model (local) reads image + OCR text, returns JSON.
//
// The vision model is resolved from what is ACTUALLY pulled in the local Ollama
// (qwen2.5-vl preferred, llava/llama3.2-vision/etc accepted) — never hardcoded
// to a model that may not exist. Nothing leaves the machine.
// See FlowAgent-Vision-Pipeline-Spec.md.

import Tesseract from 'tesseract.js'
import { streamChat, probeOllama } from '../llm/ollama.js'
import { OLLAMA_CONFIG } from '../llm/ollamaConfig.js'
// Static top-level import so Vite resolves the worker to a real asset URL
// (same pattern as src/lib/document/pdf.js — a dynamic `?url` import returns
// the module object, not the URL string, and pdfjs v5 throws on it).
import PDFJS_WORKER_URL from 'pdfjs-dist/build/pdf.worker.mjs?url'

const KIND_PROMPTS = {
  statement: `You are reading a bank or credit card statement. Extract every transaction.
Output ONLY a JSON array. No prose. Each object must have:
  { date: "YYYY-MM-DD", merchant: string, amount: number (negative for debits),
    category: "food"|"transport"|"shopping"|"bills"|"income"|"other",
    confidence: 0..1 }`,
  receipt: `You are reading a single receipt. Extract one transaction.
Output ONLY a JSON object: { date, merchant, amount (negative), category, confidence }.`,
  paystub: `You are reading a paystub. Output ONLY a JSON object:
  { payDate: "YYYY-MM-DD", gross: number, net: number, periodHours: number,
    payFrequency: "weekly"|"biweekly"|"semimonthly"|"monthly", confidence: 0..1 }`,
  retirement: `You are reading a 401k or IRA statement. Output ONLY a JSON object:
  { accountType: "401k"|"trad-ira"|"roth-ira"|"hsa"|"brokerage",
    balance: number, asOfDate: "YYYY-MM-DD", employerMatch: number|null,
    confidence: 0..1 }`,
  loan: `You are reading a loan document or debt statement. Output ONLY a JSON object:
  { type: "credit-card"|"student"|"auto"|"mortgage"|"personal",
    balance: number, apr: number, minPayment: number, confidence: 0..1 }`,
}

// Vision-capable Ollama model families, in preference order. Matched against
// /api/tags by exact name or "family:" prefix.
const VISION_MODEL_PREFS = [
  'qwen2.5-vl', 'qwen2-vl', 'llama3.2-vision', 'minicpm-v',
  'llava-llama3', 'llava-phi3', 'llava', 'bakllava', 'moondream',
]

// Shown verbatim in error states so the user knows exactly what to run.
export const VISION_INSTALL_HINT =
  'docker exec ollama ollama pull qwen2.5-vl:7b  (or: docker exec ollama ollama pull llava)'

// Max PDF pages rasterized per import — each page is a full OCR + vision pass
// on a local GPU, so this bounds worst-case latency.
export const PDF_MAX_PAGES = 4

/**
 * Find the best vision model actually pulled in the local Ollama.
 * @returns {{ok:true, model:string} | {ok:false, error:'ollama-unavailable'|'vision-model-missing', detail:string}}
 */
export async function resolveVisionModel() {
  if (!OLLAMA_CONFIG.enabled) {
    return { ok: false, error: 'ollama-unavailable', detail: 'Ollama is toggled off (gear menu).' }
  }
  let names
  try {
    const res = await fetch(`${OLLAMA_CONFIG.baseUrl}/api/tags`)
    if (!res.ok) return { ok: false, error: 'ollama-unavailable', detail: `Ollama answered HTTP ${res.status}.` }
    const { models = [] } = await res.json()
    names = models.map((m) => (typeof m === 'string' ? m : m?.name ?? '')).filter(Boolean)
  } catch (err) {
    return { ok: false, error: 'ollama-unavailable', detail: err?.message || 'Network error reaching Ollama.' }
  }
  for (const pref of VISION_MODEL_PREFS) {
    const hit = names.find((n) => n === pref || n.startsWith(`${pref}:`))
    if (hit) return { ok: true, model: hit }
  }
  return {
    ok: false,
    error: 'vision-model-missing',
    detail: `No vision model is pulled (installed: ${names.join(', ') || 'none'}). Run: ${VISION_INSTALL_HINT}`,
  }
}

/**
 * Extract structured data from a single image file.
 * opts: { model?, onProgress?({stage:'ocr'|'ai', pct?}), signal? }
 * Returns { ok:true, data, ocrText, raw } or { ok:false, error, detail?, raw?, ocrText? }.
 */
export async function extractFromImage(file, kind = 'statement', opts = {}) {
  if (!KIND_PROMPTS[kind]) throw new Error(`Unknown kind: ${kind}`)

  const ready = await ensureVision(opts)
  if (!ready.ok) return ready

  const dataUrl = await fileToDataUrl(file)
  return extractFromDataUrl(dataUrl, kind, { ...opts, model: ready.model })
}

/**
 * Extract from an image OR a PDF file (pages rasterized via pdfjs, capped at
 * PDF_MAX_PAGES). For 'statement' every page is read and the per-page arrays
 * merge; other kinds read page 1 only. Same return contract as
 * extractFromImage, plus { pagesRead, pagesTotal } for PDFs.
 */
export async function extractFromFile(file, kind = 'statement', opts = {}) {
  if (!KIND_PROMPTS[kind]) throw new Error(`Unknown kind: ${kind}`)
  const isPdf = file?.type === 'application/pdf' || /\.pdf$/i.test(file?.name || '')
  if (!isPdf) return extractFromImage(file, kind, opts)

  // Fail fast (model/instance missing) before the heavy rasterize step.
  const ready = await ensureVision(opts)
  if (!ready.ok) return ready

  let pages
  try {
    pages = await pdfToImages(file, { maxPages: opts.maxPages ?? PDF_MAX_PAGES, onProgress: opts.onProgress })
  } catch (err) {
    return { ok: false, error: 'pdf-failed', detail: err?.message || 'Could not render the PDF.' }
  }
  if (!pages.urls.length) return { ok: false, error: 'pdf-failed', detail: 'The PDF has no renderable pages.' }

  const pageUrls = kind === 'statement' ? pages.urls : pages.urls.slice(0, 1)
  const merged = []
  let ocrText = ''
  let lastFail = null
  for (let i = 0; i < pageUrls.length; i += 1) {
    const res = await extractFromDataUrl(pageUrls[i], kind, {
      ...opts,
      model: ready.model,
      page: i + 1,
      pages: pageUrls.length,
    })
    if (opts.signal?.aborted) return { ok: false, error: 'aborted' }
    if (!res.ok) { lastFail = res; continue }
    ocrText += (ocrText ? '\n\n' : '') + (res.ocrText || '')
    if (kind === 'statement') {
      merged.push(...(Array.isArray(res.data) ? res.data : [res.data]))
    } else {
      return { ...res, pagesRead: 1, pagesTotal: pages.numPages }
    }
  }
  if (kind === 'statement') {
    if (!merged.length && lastFail) return lastFail
    return { ok: true, data: merged, ocrText, pagesRead: pageUrls.length, pagesTotal: pages.numPages }
  }
  return lastFail || { ok: false, error: 'parse-failed' }
}

// ── internals ────────────────────────────────────────────────────────────────

/** Probe the Ollama instance + resolve a pulled vision model. */
async function ensureVision(opts = {}) {
  if (opts.model) return { ok: true, model: opts.model }
  const probe = await probeOllama()
  if (probe === 'disabled' || probe === 'no-instance') {
    return {
      ok: false,
      error: 'ollama-unavailable',
      detail: probe === 'disabled' ? 'Ollama is toggled off (gear menu).' : 'The Ollama container is not reachable.',
    }
  }
  return resolveVisionModel()
}

async function extractFromDataUrl(dataUrl, kind, opts = {}) {
  const { model, onProgress, signal, page, pages } = opts

  // Stage 1. Tesseract OCR. Browser WASM. Free, local. Failure is non-fatal —
  // stage 2 still runs against the raw image.
  let ocrText = ''
  try {
    const result = await Tesseract.recognize(dataUrl, 'eng', {
      logger: (m) => {
        if (m?.status === 'recognizing text') {
          onProgress?.({ stage: 'ocr', pct: Number(m.progress) || 0, page, pages })
        }
      },
    })
    ocrText = result?.data?.text ?? ''
  } catch (err) {
    if (import.meta.env.DEV) console.warn('[visionExtract] Tesseract failed, proceeding with image only.', err)
  }
  if (signal?.aborted) return { ok: false, error: 'aborted' }

  // Stage 2. Ollama vision call. Pass image + OCR transcript.
  onProgress?.({ stage: 'ai', pct: 0, page, pages })
  const base64 = dataUrl.replace(/^data:[^,]+,/, '')
  const messages = [
    {
      role: 'system',
      content: KIND_PROMPTS[kind] + `\n\nIMPORTANT: If the OCR transcript below contains a dollar amount, use it verbatim. Only infer when OCR is missing.`,
    },
    {
      role: 'user',
      content: `OCR transcript:\n${ocrText.slice(0, 8000) || '(empty)'}\n\nNow extract from the image.`,
      images: [base64],
    },
  ]

  let raw = ''
  try {
    for await (const chunk of streamChat(messages, { model, temperature: 0.1, num_ctx: 8192, signal })) {
      raw += chunk
      onProgress?.({ stage: 'ai', chars: raw.length, page, pages })
    }
  } catch (err) {
    return { ok: false, error: 'ollama-unavailable', detail: err?.message === 'ollama_busy' ? 'Ollama is busy with another request — try again in a moment.' : (err?.message || 'Vision call failed.') }
  }
  if (signal?.aborted) return { ok: false, error: 'aborted' }
  if (!raw.trim()) {
    return { ok: false, error: 'ollama-unavailable', detail: `The vision model (${model}) returned nothing — check \`docker logs ollama\`.` }
  }

  // Robust JSON extraction. Models sometimes wrap in ```json ... ``` despite the prompt.
  const json = parseJsonLoose(raw)
  if (!json) {
    return { ok: false, error: 'parse-failed', raw, ocrText, detail: `The vision model (${model}) replied, but not with parseable JSON.` }
  }

  return { ok: true, data: json, ocrText, raw }
}

/** Rasterize the first `maxPages` pages of a PDF to PNG data URLs. */
async function pdfToImages(file, { maxPages = PDF_MAX_PAGES, onProgress } = {}) {
  const pdfjs = await import('pdfjs-dist')
  if (!pdfjs.GlobalWorkerOptions.workerSrc) {
    pdfjs.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_URL
  }
  const buf = await file.arrayBuffer()
  const doc = await pdfjs.getDocument({ data: buf }).promise
  const n = Math.min(doc.numPages, maxPages)
  const urls = []
  for (let p = 1; p <= n; p += 1) {
    onProgress?.({ stage: 'render', page: p, pages: n })
    const pdfPage = await doc.getPage(p)
    const base = pdfPage.getViewport({ scale: 1 })
    // ~1600px wide gives Tesseract enough resolution without ballooning memory.
    const scale = Math.min(3, Math.max(1, 1600 / (base.width || 800)))
    const viewport = pdfPage.getViewport({ scale })
    const canvas = document.createElement('canvas')
    canvas.width = Math.ceil(viewport.width)
    canvas.height = Math.ceil(viewport.height)
    const ctx = canvas.getContext('2d')
    // Pass both canvas + canvasContext — pdfjs v5 accepts either spelling.
    await pdfPage.render({ canvas, canvasContext: ctx, viewport }).promise
    urls.push(canvas.toDataURL('image/png'))
  }
  return { urls, numPages: doc.numPages }
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result))
    r.onerror = reject
    r.readAsDataURL(file)
  })
}

function parseJsonLoose(text) {
  if (!text) return null
  // Strip code fences.
  const fenced = text.match(/```(?:json)?\s*([\s\S]+?)```/i)
  const body = fenced ? fenced[1] : text
  try { return JSON.parse(body) } catch { /* try narrower extraction */ }
  // Try array-only or object-only extraction.
  const arr = body.match(/\[[\s\S]+\]/)
  if (arr) { try { return JSON.parse(arr[0]) } catch { /* fall through */ } }
  const obj = body.match(/\{[\s\S]+\}/)
  if (obj) { try { return JSON.parse(obj[0]) } catch { /* fall through */ } }
  return null
}
