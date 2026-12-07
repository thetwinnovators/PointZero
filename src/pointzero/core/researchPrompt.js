// src/pointzero/core/researchPrompt.js — help finding the data that would
// confirm or rule out what a project still assumes (user, 2026-12-06: "Generate
// a research prompt ... to find the right data", and "Research the web"). Pure.
//
// researchPrompt: a prompt you copy into any research assistant. It is built
// here and never sent anywhere by PointZero; masked when Anonymize is on.
// webQueries: short search queries for the web search set up in Settings. They
// never carry the client's name (or its alias) and are shown before anything
// is sent.
import { maskItem } from './clientDiscovery.js'

const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()

/** The claim without "We believe that" and without the "because …" reason. */
export function claimOf(text) {
  return clean(text)
    .replace(/^we believe (that )?/i, '')
    .replace(/,?\s+because\b.*$/i, '')
    .replace(/[.;:]+$/, '')
}

const STOP = new Set('a an the and or of to in on for with by is are be been it its this that these those their there than then as at from into about would could should will may might can client clients company business very more most some any not no which who what such current currently fully effectively their our we'.split(' '))

/** Short search queries, one per item (at most `limit`), never naming the client. */
export function webQueries(item, texts, { limit = 5 } = {}) {
  const names = [item?.clientProfile?.clientName, item?.anonymize?.alias]
    .flatMap((n) => clean(n).toLowerCase().split(/[^a-z0-9]+/)).filter((w) => w.length > 1)
  const banned = new Set(names)
  const out = []
  for (const t of texts) {
    const words = claimOf(t).toLowerCase().replace(/['’]s\b/g, '').replace(/[^a-z0-9%$.\s-]/g, ' ').split(/\s+/)
      .map((w) => w.replace(/^[.-]+|[.-]+$/g, ''))
      .filter((w) => w.length > 1 && !STOP.has(w) && !banned.has(w.replace(/[^a-z0-9]/g, '')))
    const q = words.slice(0, 9).join(' ').trim()
    if (q.split(' ').length >= 2 && !out.includes(q)) out.push(q)
    if (out.length >= limit) break
  }
  return out
}

/**
 * A research prompt for a group of open items: what would confirm or rule out
 * each one, where that data lives, and how to search for it.
 * items: [{ text, kind }] where kind is 'Hypothesis' or the section's name.
 */
export function researchPrompt(raw, { title, items }) {
  const item = maskItem(raw)
  const client = item.clientProfile?.clientName
  const problem = clean(item.problemStatement || item.clientProfile?.problemYours)
  const industry = clean(item.clientProfile?.industry)
  const lines = [
    `You are a research analyst helping me check assumptions before I rely on them. For each numbered item below, find the data that would confirm or rule it out.`,
    '',
    '## Context',
    client ? `- Client: ${client}` : null,
    industry ? `- Industry: ${industry}` : null,
    problem ? `- The problem: ${problem}` : null,
    `- Area: ${title}`,
    '- Everything below is unconfirmed. Treat each item as a hypothesis, not a fact.',
    '',
    '## Items to check',
    ...items.map((x, i) => `${i + 1}. [${x.kind}] ${clean(x.text)}`),
    '',
    '## For each item, tell me',
    '1. **What would confirm it** and **what would rule it out**: the specific metric, figure or finding, with a threshold where one makes sense.',
    '2. **Where that data is likely to be**: public datasets, regulators and government statistics, industry and analyst reports, academic studies, company filings, trade bodies, review sites or forums, and what the client itself could provide.',
    '3. **Search queries** I can run (3 to 5), and any exact report or dataset names you know of.',
    '4. **What you already know**, with a source, publisher and date for every figure. Say plainly when you are not sure or cannot find a source; never invent a number or a citation.',
    '5. **How strong that evidence would be**: direct or indirect, how recent, and how well it fits this client and its customers.',
    '',
    '## Answer as',
    'A table with one row per item: Item | Confirms it | Rules it out | Where to look | Queries | Known evidence (with sources) | Strength. Then list the three items to check first, and why.',
  ].filter((l) => l !== null)
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim()
}
