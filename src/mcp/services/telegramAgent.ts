/**
 * Telegram agent loop — intent classifier + per-chat state machine + task dispatcher.
 *
 * Architecture:
 *   handleTelegramMessage(text, chatId, fromName)
 *     → check pending clarification state
 *     → classifyIntent (Ollama JSON-schema prompt)
 *     → resolve missing task slots (ask user)
 *     → resolve missing output channel (ask user, FILE_OUTPUT_TASKS only)
 *     → dispatchTask → doFlightSearch | doGenerateImage | doGeneratePptx | doWebSearch | null (chat)
 *
 * Returns: reply string for sendMessage, or null/'' if the task will deliver
 * its own result asynchronously via sendTelegramPhoto / sendTelegramDocument.
 */

import { generateResponse } from '../../lib/llm/ollama.js'
import { fetchCheapestPrice, buildLinks } from '../../flow-globe/flightUtils.js'
import { generateImage, subscribeJobEvents } from '../../lib/mediaGeneration.js'
import { sendTelegramText, sendTelegramPhoto, sendTelegramDocument } from './telegramSender.js'

// ─── Types ────────────────────────────────────────────────────────────────────

export type TaskType =
  | 'flight_search'
  | 'generate_image'
  | 'generate_video'
  | 'generate_pptx'
  | 'web_search'
  | 'chat'

export type OutputChannel =
  | 'telegram_text'
  | 'telegram_photo'
  | 'telegram_document'
  | 'link'

export interface PendingTask {
  task: TaskType
  slots: Record<string, string | number | null | undefined>
  awaiting: 'output_channel' | string
  createdAt: number
}

// ─── Pending-clarification state ─────────────────────────────────────────────
// Stored per chatId in localStorage so a page refresh doesn't lose the context.

const PENDING_KEY = 'fm_telegram_pending_tasks'
const PENDING_TTL_MS = 10 * 60 * 1000  // 10 min — clarifications expire

export function loadPending(): Record<string, PendingTask> {
  try { return JSON.parse(localStorage.getItem(PENDING_KEY) ?? '{}') } catch { return {} }
}
function savePending(state: Record<string, PendingTask>): void {
  localStorage.setItem(PENDING_KEY, JSON.stringify(state))
}
export function getPending(chatId: string): PendingTask | null {
  const all = loadPending()
  const p = all[chatId]
  if (!p) return null
  if (Date.now() - p.createdAt > PENDING_TTL_MS) {
    delete all[chatId]; savePending(all); return null
  }
  return p
}
export function setPending(chatId: string, p: PendingTask): void {
  const all = loadPending(); all[chatId] = p; savePending(all)
}
export function clearPending(chatId: string): void {
  const all = loadPending(); delete all[chatId]; savePending(all)
}

// ─── Intent classification ────────────────────────────────────────────────────

// llama3.2:3b sometimes wraps JSON in code fences or prepends explanation —
// extract the first balanced {...} block.
export function extractJsonObject(s: string): string {
  const start = s.indexOf('{')
  if (start === -1) return '{}'
  let depth = 0
  for (let i = start; i < s.length; i++) {
    if (s[i] === '{') depth++
    else if (s[i] === '}') { depth--; if (depth === 0) return s.slice(start, i + 1) }
  }
  return '{}'
}

export interface ClassifiedIntent {
  task: TaskType
  slots: Record<string, string | number | null | undefined>
  output_channel: OutputChannel | null
  confidence: number
}

export async function classifyIntent(text: string): Promise<ClassifiedIntent> {
  const today = new Date().toISOString().slice(0, 10)
  const thisYear = new Date().getFullYear()

  const prompt = `You are an intent parser for a personal-research assistant. Output ONLY a single JSON object.
No prose, no markdown, no explanation. No code fences.

Schema:
{
  "task": "flight_search" | "generate_image" | "generate_video" | "generate_pptx" | "web_search" | "chat",
  "slots": {
    "origin": string|null,
    "destination": string|null,
    "depart_date": string|null,
    "return_date": string|null,
    "stay_days": number|null,
    "image_prompt": string|null,
    "deck_topic": string|null,
    "search_query": string|null
  },
  "output_channel": "telegram_text" | "telegram_photo" | "telegram_document" | "link" | null,
  "confidence": 0.0
}

Rules:
- Today's date is ${today}. Resolve relative dates ("June 1" -> "${thisYear}-06-01"; use next year if date is past).
- If stay_days is given AND return_date is null, compute return_date = depart_date + stay_days.
- "Send the link", "send me the link" -> output_channel "link".
- "Send it to me on telegram" with image/video -> output_channel "telegram_photo" or "telegram_document".
- If output_channel not stated and task produces a file/image, return output_channel null (caller will ask).
- For "chat" task, all slots are null and output_channel is "telegram_text".
- Airport codes: uppercase 3-letter IATA (ATL, MCO, JFK, LHR, etc.).

User: "${text.replace(/"/g, '\\"')}"`

  const raw = await generateResponse(prompt)
  try {
    const parsed = JSON.parse(extractJsonObject(raw ?? ''))
    return {
      task: parsed.task ?? 'chat',
      slots: parsed.slots ?? {},
      output_channel: parsed.output_channel ?? null,
      confidence: parsed.confidence ?? 0,
    }
  } catch {
    return { task: 'chat', slots: {}, output_channel: null, confidence: 0 }
  }
}

// ─── Task + slot config ───────────────────────────────────────────────────────

const REQUIRED_SLOTS: Record<TaskType, string[]> = {
  flight_search:  ['origin', 'destination', 'depart_date'],
  generate_image: ['image_prompt'],
  generate_video: ['image_prompt'],
  generate_pptx:  ['deck_topic'],
  web_search:     ['search_query'],
  chat:           [],
}

// Tasks that produce a downloadable artifact — require output channel clarification
// if the user didn't specify one.
const FILE_OUTPUT_TASKS = new Set<TaskType>([
  'generate_image',
  'generate_video',
  'generate_pptx',
])

// ─── Slot / channel prompts ───────────────────────────────────────────────────

function askForSlot(task: TaskType, slot: string): string {
  if (task === 'flight_search' && slot === 'origin')        return '✈️ Which airport are you leaving from?'
  if (task === 'flight_search' && slot === 'destination')   return '✈️ Where to?'
  if (task === 'flight_search' && slot === 'depart_date')   return '✈️ What date do you want to leave? (e.g. June 1)'
  if (task === 'generate_image' && slot === 'image_prompt') return '🎨 What should I generate?'
  if (task === 'generate_video' && slot === 'image_prompt') return '🎬 What should the video show?'
  if (task === 'generate_pptx' && slot === 'deck_topic')   return '📊 What topic should the presentation cover?'
  if (task === 'web_search' && slot === 'search_query')    return '🔍 What would you like me to search for?'
  return `I need one more detail: ${slot}`
}

function askForOutputChannel(task: TaskType): string {
  if (task === 'generate_image') return '🎨 Got it. How would you like me to send the image — straight to Telegram, or just a link?'
  if (task === 'generate_video') return '🎬 Got it. How would you like the video — Telegram upload, or a link?'
  if (task === 'generate_pptx') return '📊 Got it. How would you like me to send the presentation? (Telegram file or download link)'
  return 'How would you like me to send the result?'
}

function parseOutputChannel(text: string, task: TaskType): OutputChannel {
  const t = text.toLowerCase()
  // Explicit link request overrides everything
  if (/\blink\b|\burl\b|\bdownload\b/.test(t)) return 'link'
  // "telegram" / "here" / "in chat" → photo for images, document otherwise
  if (/\btelegram\b|\bhere\b|\bin chat\b/.test(t)) {
    return (task === 'generate_image' || task === 'generate_video')
      ? 'telegram_photo'
      : 'telegram_document'
  }
  if (/\bphoto\b|\bimage\b/.test(t)) return 'telegram_photo'
  if (/\bfile\b|\bdoc\b/.test(t)) return 'telegram_document'
  // Safe default: photo for images/video, document for everything else
  return (task === 'generate_image' || task === 'generate_video')
    ? 'telegram_photo'
    : 'telegram_document'
}

// ─── Utility ──────────────────────────────────────────────────────────────────

function addDays(dateStr: string, days: number): string {
  const d = new Date(dateStr)
  d.setDate(d.getDate() + days)
  return d.toISOString().slice(0, 10)
}

// Normalise a user-supplied date string to ISO YYYY-MM-DD.
// Handles "June 1", "6/1", "2026-06-01" etc.  Returns null if unparseable.
function normalizeDate(s: string): string | null {
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s
  // Append current year when the string lacks a 4-digit year
  const withYear = /\d{4}/.test(s) ? s : `${s} ${new Date().getFullYear()}`
  const d = new Date(withYear)
  if (isNaN(d.getTime())) return null
  // If the resolved date is already in the past, bump a year
  // (e.g. user says "June 1" in December — they mean next June)
  if (d < new Date()) d.setFullYear(d.getFullYear() + 1)
  return d.toISOString().slice(0, 10)
}

// ─── Task implementations ─────────────────────────────────────────────────────

async function doFlightSearch(
  slots: Record<string, any>,
  _output: string,
  chatId: string,
): Promise<string> {
  // Immediate ack — flight pricing can take 10–20 s via the MCP tool
  void sendTelegramText(chatId, `🔎 Looking for ${slots.origin} → ${slots.destination} on ${slots.depart_date}…`)

  const departDate: string = slots.depart_date
  const returnDate: string | null = slots.return_date ??
    (slots.stay_days ? addDays(slots.depart_date, Number(slots.stay_days)) : null)
  const tripType = returnDate ? 'roundtrip' : 'oneway'

  const { price, options } = await fetchCheapestPrice({
    origin: slots.origin,
    dest: slots.destination,
    departDate,
    returnDate,
    tripType,
  })

  const linkArgs = { origin: slots.origin, dest: slots.destination, departDate, returnDate, tripType }
  const googleUrl = buildLinks(linkArgs)[0].url

  if (price == null) {
    return [
      "I couldn't fetch a live price right now.",
      'Here\'s the search link:',
      googleUrl,
    ].join('\n')
  }

  const lines = [
    `✈️ <b>${slots.origin} → ${slots.destination}</b>`,
    `${departDate}${returnDate ? ` – ${returnDate}` : ''} · ${tripType === 'roundtrip' ? 'Round-trip' : 'One-way'}`,
    '',
    `Cheapest found: <b>$${price}</b>`,
  ]
  if (options?.[0]) lines.push(`${options[0].airline ?? ''} · ${options[0].duration ?? ''}`.trim())
  lines.push('', `<a href="${googleUrl}">Book on Google Flights →</a>`)

  return lines.filter(Boolean).join('\n')
}

// ── Telegram image dispatch ──────────────────────────────────────────────
// Policy: Higgsfield "Soul" only. Default 1:1. User can override to 16:9 / 9:16.
// No other models or providers — Telegram is intentionally locked.

const SOUL_MODEL_ID = 'higgsfield-ai/soul/standard'  // maps to POST https://platform.higgsfield.ai/higgsfield-ai/soul/standard

type AspectRatio = '1:1' | '16:9' | '9:16'

function parseAspectRatio(text: string): AspectRatio {
  const t = text.toLowerCase()
  // Order matters — match the longest/most-specific patterns first.
  if (/\b16:9\b|\b16x9\b|\blandscape\b|\bwidescreen\b|\bhorizontal\b/.test(t)) return '16:9'
  if (/\b9:16\b|\b9x16\b|\bportrait\b|\bvertical\b|\bphone\b|\bstory\b|\breel\b/.test(t)) return '9:16'
  return '1:1'  // default: square
}

function aspectRatioToDimensions(ar: AspectRatio): { width: number; height: number } {
  // The daemon derives aspect ratio from width vs height (mediaService.ts:81):
  //   w === h  → '1:1'
  //   w >  h   → '16:9'
  //   w <  h   → '9:16'
  if (ar === '16:9') return { width: 1024, height: 576 }
  if (ar === '9:16') return { width: 576,  height: 1024 }
  return { width: 1024, height: 1024 }
}

async function doGenerateImage(
  slots: Record<string, any>,
  output: string,
  chatId: string,
): Promise<null> {
  void sendTelegramText(chatId, '🎨 Generating your image — this usually takes 10–30 seconds…')

  // Parse aspect ratio from the user's original prompt. Default 1:1.
  const aspectRatio = parseAspectRatio(slots.image_prompt ?? '')
  const { width, height } = aspectRatioToDimensions(aspectRatio)

  // Submit the job. Surface the real error reason on failure.
  let job: any
  try {
    job = await generateImage({
      prompt: slots.image_prompt,
      model: SOUL_MODEL_ID,
      width,
      height,
      provider: 'higgsfield',
    })
  } catch (err: any) {
    const code = err?.code ?? 'error'
    const msg  = err?.message ?? err?.error ?? 'unknown error'
    console.error('[telegramAgent] generateImage failed', { code, msg, err })
    const help =
      code === 'no_credentials'  ? '\nAdd your Higgsfield API key in Connections, then try again.' :
      code === 'busy'            ? '\nWait for the current image to finish, then try again.' :
      code === 'daemon_offline'  ? '\nMake sure the FlowAgent daemon is running.' :
      ''
    await sendTelegramText(chatId, `⚠️ Image generation failed: ${msg}${help}`)
    return null
  }

  if (!job?.id) {
    await sendTelegramText(chatId, '⚠️ Daemon accepted the request but returned no job ID.')
    return null
  }

  // SSE subscription with race guard.
  let unsubscribe: (() => void) | null = null
  let done = false

  const handler = async (update: any) => {
    if (done) return

    const url: string | undefined =
      update?.resultUrl ?? update?.outputUrl ?? update?.thumbnailUrl

    if (update?.status === 'done' && url) {
      done = true
      unsubscribe?.()
      if (output === 'telegram_photo') {
        await sendTelegramPhoto(chatId, url, slots.image_prompt)
      } else if (output === 'link') {
        await sendTelegramText(chatId, `🎨 Done.\n${url}`)
      } else {
        await sendTelegramDocument(chatId, url, `flowagent-${job.id}.png`)
      }
    } else if (update?.status === 'done') {
      done = true
      unsubscribe?.()
      await sendTelegramText(chatId, '🎨 Image finished but no URL was returned. Check the FlowCreate page in the app.')
    } else if (update?.status === 'failed' || update?.status === 'error' || update?.status === 'cancelled') {
      done = true
      unsubscribe?.()
      const reason = update?.error ?? 'unknown error'
      await sendTelegramText(chatId, `⚠️ Image generation failed: ${reason}`)
    }
  }

  unsubscribe = await subscribeJobEvents(job.id, handler).catch(async () => {
    await sendTelegramText(chatId, '⚠️ Could not subscribe to image job events.')
    return () => {}
  })
  if (done) unsubscribe?.()  // race: event fired before assign — clean up now

  return null
}

async function doGeneratePptx(
  slots: Record<string, any>,
  output: string,
  chatId: string,
): Promise<null> {
  void sendTelegramText(chatId, `📊 Building a presentation on "${slots.deck_topic}"…`)

  const res = await fetch('/api/daemon-proxy/tools/generate-pptx', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ topic: slots.deck_topic }),
  }).catch(() => null)

  if (!res?.ok) {
    await sendTelegramText(chatId, '⚠️ PPTX generation failed. The daemon endpoint may not be set up yet.')
    return null
  }

  const { fileUrl, filename } = await res.json()

  if (output === 'telegram_document') {
    await sendTelegramDocument(chatId, fileUrl, filename)
  } else {
    await sendTelegramText(chatId, `📊 Done.\n${fileUrl}`)
  }
  return null
}

async function doWebSearch(
  slots: Record<string, any>,
  _output: string,
  chatId: string,
): Promise<string> {
  void sendTelegramText(chatId, `🔍 Searching for "${slots.search_query}"…`)

  // Use SearXNG via the existing proxy if available; fall back to Ollama knowledge.
  try {
    const res = await fetch(`/api/searxng/search?q=${encodeURIComponent(slots.search_query)}&format=json`)
    if (res.ok) {
      const data = await res.json()
      const results: any[] = data.results ?? []
      if (results.length > 0) {
        const top = results.slice(0, 3)
          .map((r: any, i: number) => `${i + 1}. <b>${r.title}</b>\n${r.url}`)
          .join('\n\n')
        return `🔍 <b>Results for "${slots.search_query}"</b>\n\n${top}`
      }
    }
  } catch { /* fall through to Ollama */ }

  // Ollama fallback
  const reply = await generateResponse(
    `Answer this research question concisely (2–4 sentences): ${slots.search_query}`
  ).catch(() => null)

  return reply?.trim() || `I couldn't find results for "${slots.search_query}".`
}

// ─── Dispatcher ───────────────────────────────────────────────────────────────

async function dispatchTask(
  task: TaskType,
  slots: Record<string, any>,
  output: string,
  chatId: string,
): Promise<string> {
  if (task === 'flight_search') return doFlightSearch(slots, output, chatId)
  // Async tasks: await so the SSE subscription is registered, then return ''
  // (empty string = "dispatched, no immediate reply needed"). Returning null
  // would be misread by the responder as "agent couldn't classify — fall through."
  if (task === 'generate_image') { await doGenerateImage(slots, output, chatId); return '' }
  if (task === 'generate_video') {
    await sendTelegramText(chatId, "Video generation from Telegram isn't wired yet. I can generate an image instead, or use FlowCreate in the app.")
    return ''
  }
  if (task === 'generate_pptx') { await doGeneratePptx(slots, output, chatId); return '' }
  if (task === 'web_search')    return doWebSearch(slots, output, chatId)
  return ''  // unreachable — 'chat' is filtered out before dispatchTask is called
}

// ─── Main entry point ─────────────────────────────────────────────────────────

export async function handleTelegramMessage(
  text: string,
  chatId: string,
  fromName: string,
): Promise<string | null> {
  let task: TaskType
  let slots: Record<string, any>
  let output_channel: string | null

  // 1. Merge pending clarification state if any
  const pending = getPending(chatId)
  if (pending) {
    if (pending.awaiting === 'output_channel') {
      output_channel = parseOutputChannel(text, pending.task)
      task = pending.task
      slots = pending.slots
    } else {
      // User is filling a missing task slot
      const rawValue = text.trim()
      // Date slots: normalise to ISO YYYY-MM-DD so the MCP tool gets a clean value.
      // The classifier prompt does this on the initial pass but the clarification
      // path bypasses it — apply the same resolution here.
      const normalized =
        (pending.awaiting === 'depart_date' || pending.awaiting === 'return_date')
          ? (normalizeDate(rawValue) ?? rawValue)
          : rawValue
      slots = { ...pending.slots, [pending.awaiting]: normalized }
      task = pending.task
      output_channel = null
    }
    clearPending(chatId)
  } else {
    // 2. Fresh classification
    const c = await classifyIntent(text)
    task = c.task
    slots = c.slots as Record<string, any>
    output_channel = c.output_channel ?? null

    // 'chat' means the model couldn't classify a task — fall through to Ollama
    if (task === 'chat') return null
  }

  // 3. Resolve missing required task slots
  const missing = REQUIRED_SLOTS[task].filter((k) => !slots[k])
  if (missing.length > 0) {
    setPending(chatId, { task, slots, awaiting: missing[0], createdAt: Date.now() })
    return askForSlot(task, missing[0])
  }

  // 4. Resolve missing output channel for file-producing tasks
  if (FILE_OUTPUT_TASKS.has(task) && !output_channel) {
    setPending(chatId, { task, slots, awaiting: 'output_channel', createdAt: Date.now() })
    return askForOutputChannel(task)
  }

  // 5. Dispatch
  return dispatchTask(task, slots, output_channel ?? 'telegram_text', chatId)
}
