// src/lib/moneyFlow/visionExtract.js
//
// On-device image extraction for Money Flow. Two stages:
//   1. Tesseract.js OCR (browser WASM) gives a text layer.
//   2. Ollama vision model (local) reads image + OCR text, returns JSON.
//
// Nothing leaves the machine. See FlowAgent-Vision-Pipeline-Spec.md.

import Tesseract from 'tesseract.js'
import { streamChat, probeOllama } from '../llm/ollama.js'
import { OLLAMA_CONFIG } from '../llm/ollamaConfig.js'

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

export async function extractFromImage(file, kind = 'statement') {
  if (!KIND_PROMPTS[kind]) throw new Error(`Unknown kind: ${kind}`)

  const probe = await probeOllama()
  if (probe !== 'ok') {
    return { ok: false, error: 'ollama-unavailable', detail: probe }
  }

  // Verify the vision model is available. probeOllama only checks the configured
  // chat model — we need qwen2.5-vl:7b specifically for image extraction.
  try {
    const tagsRes = await fetch(`${OLLAMA_CONFIG.baseUrl}/api/tags`)
    if (tagsRes.ok) {
      const { models = [] } = await tagsRes.json()
      const pulled = models.some(m => {
        const name = typeof m === 'string' ? m : m.name ?? ''
        return name === 'qwen2.5-vl:7b' || name.startsWith('qwen2.5-vl:')
      })
      if (!pulled) {
        return { ok: false, error: 'vision-model-missing', detail: 'qwen2.5-vl:7b not pulled. Run: docker exec ollama ollama pull qwen2.5-vl:7b' }
      }
    }
  } catch { /* non-fatal */ }

  // Stage 1. Tesseract OCR. Browser WASM. Free, local.
  const dataUrl = await fileToDataUrl(file)
  let ocrText = ''
  try {
    const result = await Tesseract.recognize(dataUrl, 'eng', {
      logger: () => {},   // suppress noisy progress logs in production
    })
    ocrText = result?.data?.text ?? ''
  } catch (err) {
    // OCR failure is non-fatal. Stage 2 still runs against the raw image.
    if (import.meta.env.DEV) console.warn('[visionExtract] Tesseract failed, proceeding with image only.', err)
  }

  // Stage 2. Ollama vision call. Pass image + OCR transcript.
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
  for await (const chunk of streamChat(messages, {
    model: 'qwen2.5-vl:7b',
    temperature: 0.1,
    num_ctx: 8192,
  })) {
    raw += chunk
  }

  // Robust JSON extraction. Models sometimes wrap in ```json ... ``` despite the prompt.
  const json = parseJsonLoose(raw)
  if (!json) {
    return { ok: false, error: 'parse-failed', raw, ocrText }
  }

  return { ok: true, data: json, ocrText, raw }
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
  try { return JSON.parse(body) } catch {}
  // Try array-only or object-only extraction.
  const arr = body.match(/\[[\s\S]+\]/)
  if (arr) { try { return JSON.parse(arr[0]) } catch {} }
  const obj = body.match(/\{[\s\S]+\}/)
  if (obj) { try { return JSON.parse(obj[0]) } catch {} }
  return null
}
