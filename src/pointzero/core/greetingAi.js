// src/pointzero/core/greetingAi.js — greetings written by the local model
// (user, 2026-12-08), only when it is available. Home never waits for it: Home
// shows a hand-written line (greeting.js) and, a few seconds later, asks the
// local model for a line for the next visit. That line is kept in this browser
// and used once, on the next visit in the same part of the same day; otherwise
// it is dropped and a hand-written line is shown.
//
// The model gets only the first name, the weekday, the time, the season, any
// holiday and how often Home was opened today. Nothing from any project. The
// answer is checked (length, one line, no em dash, no emoji, nothing about AI
// or invented facts) and anything that fails is thrown away.

import { streamChat } from '../lib/llm/ollama.js'
import { getHealth, refreshHealth } from '../lib/llm/health.js'

const KEY = 'pz.home.greeting.next'
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

/** The part of the day a greeting is written for. */
export function partOfDay(now) {
  const h = now.getHours()
  return h < 4 ? 'the middle of the night' : h < 7 ? 'early morning' : h < 12 ? 'morning' : h < 17 ? 'afternoon' : h < 22 ? 'evening' : 'late evening'
}

const season = (m) => (m >= 2 && m <= 4 ? 'spring' : m >= 5 && m <= 7 ? 'summer' : m >= 8 && m <= 10 ? 'autumn' : 'winter')

const HOLIDAYS = { '0-1': "New Year's Day", '1-14': "Valentine's Day", '9-31': 'Halloween', '11-24': 'Christmas Eve', '11-25': 'Christmas Day', '11-26': 'Boxing Day', '11-31': "New Year's Eve" }

const firstName = (name) => String(name ?? '').trim().split(/\s+/)[0]

/** The prompt: the moment as plain facts, and the rules for the line. */
export function greetingPrompt({ name, now, visitsToday = 0 }) {
  const first = firstName(name)
  const h = now.getHours()
  const time = `${h % 12 || 12}${h < 12 ? 'am' : 'pm'}`
  const holiday = HOLIDAYS[`${now.getMonth()}-${now.getDate()}`]
  const facts = [
    first ? `First name: ${first}` : 'First name: not known (do not use a name)',
    `Day: ${WEEKDAYS[now.getDay()]} ${now.getDate()} ${MONTHS[now.getMonth()]}, around ${time} (${partOfDay(now)})`,
    `Season: ${season(now.getMonth())}`,
    holiday ? `Today is ${holiday}` : null,
    `They have opened this page ${visitsToday} ${visitsToday === 1 ? 'time' : 'times'} today, and will see your line the next time they come back to it today.`,
  ].filter(Boolean)
  return [
    { role: 'system', content: [
      'You write the greeting at the top of the home page of PointZero, a tool for working out which problems are worth solving and validating ideas.',
      'Write one greeting, like a friendly colleague would say it: warm, a little playful, human. Fit it to the day and time given.',
      'Rules: at most 12 words. One line. Plain English. No em dashes, no emojis, no hashtags, no quotation marks.',
      'Use the first name at most once, or not at all. Never mention AI, models, PointZero or yourself.',
      'Use only the facts given: never invent weather, news, plans or anything about the person.',
      'Answer with the greeting only.',
    ].join(' ') },
    { role: 'user', content: facts.join('\n') },
  ]
}

const BANNED = /\b(AI|A\.I\.|artificial intelligence|language model|model|assistant|chatbot|copilot|as an)\b|weather|rain|snow|sunny|sunshine|storm|forecast|news/i
const EMOJI = /\p{Extended_Pictographic}/u

/** The model's answer as a greeting, or null when it breaks a rule. */
export function cleanGreeting(text, name) {
  let t = String(text ?? '').trim()
  t = t.replace(/^(greeting|answer)\s*:\s*/i, '').replace(/^["'“‘]+|["'”’]+$/g, '').trim()
  if (!t || /\n/.test(t)) return null
  if (t.length < 3 || t.length > 90) return null
  if (t.split(/\s+/).length > 12) return null
  if (/[—–]|--|#|[<>{}[\]*_`]/.test(t) || EMOJI.test(t)) return null
  if (BANNED.test(t)) return null
  if (!/[.!?]$/.test(t)) return null
  // A name other than theirs would be a stranger's: allow only capitalised words at the start of a sentence, theirs, or the day, month and holiday words.
  const first = firstName(name)
  const allowed = new Set([first, ...WEEKDAYS, ...MONTHS, 'I', 'Christmas', 'Eve', 'Day', 'New', 'Year', "Year's", "Valentine's", 'Halloween', 'Boxing', 'Monday', 'Friday'].filter(Boolean).map((w) => w.toLowerCase()))
  const words = t.split(/\s+/)
  for (let i = 1; i < words.length; i++) {
    const w = words[i].replace(/[^\p{L}']/gu, '')
    if (!/^\p{Lu}/u.test(w)) continue
    if (/[.!?]$/.test(words[i - 1])) continue
    if (!allowed.has(w.toLowerCase())) return null
  }
  return t
}

/**
 * Asks the local model for the next visit's greeting and keeps it, when the
 * model is available. Never throws; returns the line kept, or null.
 */
export async function draftNextGreeting({ name, now = new Date(), visitsToday = 0, store = globalThis.localStorage, chat = streamChat, health = null, signal } = {}) {
  try {
    const h = health ?? getHealth() ?? await refreshHealth()
    if (h?.state !== 'ok' || signal?.aborted) return null
    let text = ''
    for await (const chunk of chat(greetingPrompt({ name, now, visitsToday }), { temperature: 0.9, num_predict: 40, signal })) text += chunk
    const line = cleanGreeting(text, name)
    if (!line || signal?.aborted) return null
    store?.setItem(KEY, JSON.stringify({ text: line, day: now.toDateString(), part: partOfDay(now) }))
    return line
  } catch {
    return null
  }
}

/** The kept greeting, if it was written for this part of this day; used once. */
export function takeAiGreeting(store = globalThis.localStorage, now = new Date()) {
  try {
    const kept = JSON.parse(store?.getItem(KEY) || 'null')
    if (!kept) return null
    store.removeItem(KEY)
    return kept.day === now.toDateString() && kept.part === partOfDay(now) && typeof kept.text === 'string' ? kept.text : null
  } catch {
    return null
  }
}
