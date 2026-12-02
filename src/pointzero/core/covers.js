// src/pointzero/core/covers.js — the cover photo on a project card: a small
// fixed set of Unsplash photos that ship with the app, picked on this machine
// by keywords in the project's own text. They are used until an Unsplash
// Access Key is set in Settings, and whenever a search cannot be made; with a
// key, coverStore.js asks the server for a photo that fits the topic (user,
// 2026-12-02). The bundled photos and their sources are in assets/covers/CREDITS.md.

import health from '../assets/covers/health.jpg'
import money from '../assets/covers/money.jpg'
import garden from '../assets/covers/garden.jpg'
import retail from '../assets/covers/retail.jpg'
import work from '../assets/covers/work.jpg'
import learning from '../assets/covers/learning.jpg'
import transport from '../assets/covers/transport.jpg'
import home from '../assets/covers/home.jpg'
import software from '../assets/covers/software.jpg'
import client from '../assets/covers/client.jpg'
import food from '../assets/covers/food.jpg'
import fallback from '../assets/covers/fallback.jpg'

/** Each cover and the word stems that pick it, most specific first. */
export const COVERS = [
  { key: 'health', src: health, words: ['health', 'medic', 'pharmac', 'prescription', 'patient', 'doctor', 'nurse', 'clinic', 'hospital', 'nhs', 'care', 'drug', 'pill', 'otc', 'therapy', 'wellbeing', 'mental'] },
  { key: 'money', src: money, words: ['money', 'financ', 'bank', 'budget', 'pay', 'payment', 'invoice', 'tax', 'account', 'saving', 'loan', 'insur', 'benefit', 'allowance', 'price', 'cost', 'billing', 'expense'] },
  { key: 'garden', src: garden, words: ['garden', 'plot', 'allotment', 'plant', 'farm', 'grow', 'seed', 'green', 'climate', 'environment', 'sustainab'] },
  { key: 'food', src: food, words: ['food', 'meal', 'recipe', 'grocer', 'restaurant', 'kitchen', 'cook', 'diet', 'nutrition', 'vegetable', 'cafe'] },
  { key: 'retail', src: retail, words: ['retail', 'shop', 'store', 'ecommerce', 'e-commerce', 'customer', 'checkout', 'product', 'fashion', 'brand', 'marketplace'] },
  { key: 'learning', src: learning, words: ['learn', 'school', 'student', 'teach', 'course', 'education', 'class', 'tutor', 'training', 'study', 'university'] },
  { key: 'transport', src: transport, words: ['transport', 'travel', 'bus', 'train', 'commut', 'car', 'parking', 'delivery', 'logistic', 'fleet', 'ride', 'trip'] },
  { key: 'home', src: home, words: ['home', 'house', 'housing', 'rent', 'tenant', 'landlord', 'property', 'mortgage', 'estate', 'neighbour'] },
  { key: 'software', src: software, words: ['software', 'code', 'developer', 'api', 'app', 'platform', 'data', 'integration', 'ai', 'automation', 'tool'] },
  { key: 'client', src: client, words: ['client', 'consult', 'workshop', 'stakeholder', 'strategy', 'meeting', 'team', 'agency', 'research'] },
  { key: 'work', src: work, words: ['work', 'freelanc', 'job', 'office', 'staff', 'employee', 'hiring', 'remote', 'productiv', 'time', 'schedul', 'calendar'] },
]
export const FALLBACK = { key: 'fallback', src: fallback }

/** The generic word each cover's topic stands for: what an Unsplash search
 *  sends when the local model's phrase cannot be used (an anonymized client,
 *  or a phrase naming the client). Never the project's own words. */
export const TOPIC_WORDS = {
  health: 'healthcare', money: 'finance', garden: 'garden', food: 'fresh food', retail: 'retail store',
  learning: 'education', transport: 'transport', home: 'house', software: 'software', client: 'business meeting',
  work: 'office work', fallback: 'abstract',
}
export const topicFor = (item) => TOPIC_WORDS[coverFor(item).key] ?? TOPIC_WORDS.fallback

const textOf = (item) => [item?.title, item?.conceptTitle, item?.problemStatement, item?.shortSummary, item?.clientProfile?.industry, item?.clientProfile?.problemYours]
  .filter(Boolean).join(' ').toLowerCase()

/**
 * The cover for a project: the one whose word stems appear most often at the
 * start of a word in its title, summary and problem (the title counts twice);
 * ties go to the earlier, more specific cover; no match gets the fallback.
 */
export function coverFor(item) {
  const [first] = matchesFor(item)
  return first?.cover ?? FALLBACK
}

/** Every cover whose words appear in the project, best first: [{ cover, n }]. */
export function matchesFor(item) {
  const title = String(item?.conceptTitle || item?.title || '').toLowerCase()
  const text = `${title} ${textOf(item)}`
  const out = []
  for (const c of COVERS) {
    let n = 0
    for (const w of c.words) {
      // Short stems ("ai", "bus", "car") match whole words only, so "aim" is not "ai".
      const re = new RegExp(`\\b${w.replace(/[-]/g, '\\-')}${w.length < 4 ? 's?\\b' : ''}`, 'g')
      n += (text.match(re) ?? []).length
    }
    if (n > 0) out.push({ cover: c, n })
  }
  // Stable: ties keep the earlier, more specific cover.
  return out.sort((a, b) => b.n - a.n)
}

/**
 * Bundled covers for the cards on screen, each photo on one card at most
 * (user, 2026-12-02: never the same image on two cards). The projects that
 * match a topic most strongly choose first; each takes its best match nobody
 * has, then the general photo if it is free. A project left with nothing gets
 * null: its card shows a plain cover rather than a photo another card shows.
 * `taken`: photos already on cards some other way (none today; Unsplash
 * photos never repeat these). Returns { [id]: cover | null }.
 */
export function assignBundled(items, taken = new Set()) {
  const used = new Set(taken)
  const ranked = (items ?? []).filter((i) => i?.id).map((item) => ({ item, matches: matchesFor(item) }))
    .sort((a, b) => (b.matches[0]?.n ?? 0) - (a.matches[0]?.n ?? 0) || String(a.item.createdAt ?? '').localeCompare(String(b.item.createdAt ?? '')) || String(a.item.id).localeCompare(String(b.item.id)))
  const out = {}
  for (const { item, matches } of ranked) {
    const pick = matches.map((m) => m.cover).find((c) => !used.has(c.key)) ?? (!used.has(FALLBACK.key) ? FALLBACK : null)
    if (pick) used.add(pick.key)
    out[item.id] = pick
  }
  return out
}
