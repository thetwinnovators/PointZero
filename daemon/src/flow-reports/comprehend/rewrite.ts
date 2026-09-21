// daemon/src/flow-reports/comprehend/rewrite.ts
//
// Saying a measured finding in this product's own words.
//
// ── What this fixes ──────────────────────────────────────────────────────────
//
// Every sentence in a finding — the title, the reason, the recommendation, the
// steps — came from a fixed catalogue written in advance. The measurements
// varied per repository; the words did not. Run against three unrelated
// projects the same paragraphs came out, because a template that must fit any
// repository can only say what somebody anticipated about all of them.
//
// This takes the finding that was measured, plus the description of what the
// product is, and rewrites the prose for THAT product: its actors, its
// entities, its flows.
//
// ── The measurement is not up for rewriting ──────────────────────────────────
//
// The model receives the finding and returns prose. It cannot change a
// severity, cannot cite a file, cannot add a finding and cannot remove one:
// the caller matches what comes back to the findings it sent by id and discards
// anything else. Evidence, paths, counts and scores are untouched, and the
// analyser's own statement is still printed beside the rewrite — so a reader
// can always see what was measured next to what was said about it.
//
// That boundary is the whole reason this is safe. A model that could introduce
// a finding would make the report unfalsifiable; a model that can only
// paraphrase one cannot invent a problem, only describe a real one badly.
//
// ── Failure is silent and total, per section ─────────────────────────────────
//
// If the model is unreachable, times out, or returns something that does not
// match, the section keeps its catalogue prose. A half-rewritten section would
// read as two documents spliced together.

import { chatJson, chooseModel, modelStatus, DEFAULT_MODEL } from './ollama.js'
import type { ProductModel } from './understand.js'
import { termsOf, excerpt } from './adjudicate.js'
import type { Finding } from '../types.js'

/** The prose a rewrite may replace. Nothing structural is in here. */
export interface TailoredText {
  /** A claim about this product, replacing a catalogue title. */
  title: string
  /** What it means here, in ordinary words. */
  whatItMeans: string
  /** Why it matters to THIS product, naming its own actors and flows. */
  whyItMatters: string
  /** Ordered, concrete, and about this codebase. */
  whatToDo: string[]
}

const SYSTEM = `You rewrite software audit findings so they are about one specific product.

You are given a description of a product and a list of findings measured in its
code. For each finding, rewrite the prose so it speaks about THIS product — its
users, its data, its flows — instead of software in general.

Rules you must not break:
- Never change what was found. The measurement is fixed: same problem, same
  files, same severity. You are changing the words, not the claim.
- Never mention a file, a count or a number that is not in the finding you were
  given.
- Never add a finding, drop a finding, or merge two findings.
- Use ONLY the product's own vocabulary — the actors and entities you were
  given. If the finding you are rewriting uses words that do not belong to
  this product (for example it talks about bookings, providers or stylists and
  this product has none of those), drop those words entirely. Never carry a
  noun across from the finding's wording into yours.
- If a finding has nothing to do with this product's domain, say it plainly and
  briefly rather than inventing a connection.
- "whatToDo" is 2 to 4 concrete steps for this codebase. No generic advice.

Be SPECIFIC or say nothing. You are shown the code each finding was measured
from. Every rewrite must name something real from it — a file, a function, a
table, a route, or one of this product's own entities — and say what happens in
THIS product when the problem bites.

These are the sentences to avoid, because they are true of every product ever
written and therefore say nothing about this one:
  "This could expose sensitive information if the repository is compromised."
  "This could lead to unexpected costs for heavy users."
  "Duplicate content can confuse search engines."
If the best you can write is a sentence of that kind, return NOTHING for that
finding. The wording it already has was written carefully; a vaguer restatement
of it makes the report worse. Omitting a finding from your reply is expected and
costs nothing.

Your reply is REJECTED for a finding if any of these are true:
- What you wrote could be pasted into a report about a different project and
  still read correctly.
- It cites no file path, function, table, route, dependency or entity that
  exists in the evidence you were shown.
- It restates the measurement in weaker words instead of saying what happens in
  this product.
- "whatToDo" is standard practice — add tests, set up CI, improve documentation,
  clean up dependencies — rather than a change to a named part of this code.

Reply with JSON only:
{ "findings": [ { "id": "...", "title": "...", "whatItMeans": "...",
  "whyItMatters": "...", "whatToDo": ["...", "..."] } ] }`

/** What the model is shown about one finding. Deliberately small: it needs the
 *  claim and where it lives, not the catalogue prose it is replacing. */
function describe(f: Finding, byPath: Map<string, string>): Record<string, unknown> {
  const paths = [...new Set(f.evidence.map((e) => e.path).filter(Boolean))] as string[]
  const terms = termsOf(f)
  return {
    id: f.id,
    measured: f.title,
    detail: f.summary,
    severity: f.severity,
    files: paths.slice(0, 6),
    // The code itself, which this pass never had. Without it the model could
    // only restate the finding in other words, and measured across three
    // reports that is exactly what it did — every rewrite a true sentence about
    // the problem class and nothing about the product in front of it.
    evidence: paths.slice(0, 3).map((p) => ({
      file: p,
      excerpt: excerpt(byPath.get(p) ?? '', terms) ?? '(nothing in this file matches the finding)',
    })),
    currentRecommendation: f.recommendation,
  }
}

/**
 * Does this rewrite say anything the catalogue did not?
 *
 * The prose it replaces was written with care. A rewrite that names nothing
 * from this product or this codebase is not a tailoring of it, it is a blander
 * copy — and because every one comes from the same model with the same
 * instructions, a report full of them reads exactly like every other report.
 *
 * So a rewrite has to mention something real: one of the product's own actors,
 * entities or flows, or a file the finding actually cites. Where it does not,
 * the catalogue wording stands.
 */
const TOO_GENERIC = new Set([
  'user', 'users', 'admin', 'admins', 'data', 'page', 'pages', 'site', 'app',
  'application', 'system', 'service', 'services', 'product', 'content', 'account',
  'accounts', 'customer', 'customers', 'item', 'items', 'thing', 'things',
])

function grounded(t: TailoredText, f: Finding, product: ProductModel): boolean {
  const hay = `${t.title} ${t.whatItMeans} ${t.whyItMatters} ${t.whatToDo.join(' ')}`.toLowerCase()

  // Nouns the product actually chose. `User` and `Admin` are what a description
  // falls back to when it has nothing specific to say, and "users" appears in
  // almost any English sentence — measured, four rewrites passed this check on
  // that word alone while saying nothing about the product at all.
  const nouns = [
    ...product.entities,
    ...product.actors.map((a) => a.name),
    ...product.coreFlows.map((c) => c.name),
  ].map((n) => String(n).toLowerCase())
    .filter((n) => n.length >= 5 && !TOO_GENERIC.has(n))

  // Anything from the code the finding actually cites.
  const files = (f.evidence.map((e) => e.path).filter(Boolean) as string[])
    .flatMap((p) => [p.toLowerCase(), p.split('/').pop()!.toLowerCase().replace(/\.[^.]+$/, '')])
    .filter((n) => n.length >= 4)

  return [...nouns, ...files].some((n) => hay.includes(n))
}

function validate(
  raw: unknown,
  wanted: Set<string>,
): Map<string, TailoredText> {
  const out = new Map<string, TailoredText>()
  if (!raw || typeof raw !== 'object') return out
  const list = (raw as Record<string, unknown>)['findings']
  if (!Array.isArray(list)) return out

  for (const item of list) {
    if (!item || typeof item !== 'object') continue
    const r = item as Record<string, unknown>
    const id = typeof r['id'] === 'string' ? r['id'] : ''
    // An id we did not send is a finding the model invented. Dropped.
    if (!wanted.has(id)) continue

    const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')
    const title = str(r['title'])
    const whatItMeans = str(r['whatItMeans'])
    const whyItMatters = str(r['whyItMatters'])
    const whatToDo = Array.isArray(r['whatToDo'])
      ? (r['whatToDo'] as unknown[]).map(str).filter((s) => s !== '').slice(0, 5)
      : []

    // Partial prose is worse than none: a finding with a rewritten title and a
    // catalogue body reads as though the two are about different things.
    if (!title || !whatItMeans || !whyItMatters || whatToDo.length === 0) continue
    out.set(id, { title, whatItMeans, whyItMatters, whatToDo })
  }
  return out
}

/**
 * Rewrite one section's findings.
 *
 * Batched: one call per section rather than one per finding, because thirty-odd
 * calls at eight seconds each is five minutes of a user's run, and the findings
 * in a section share a context the model reads once.
 *
 * Returns an empty map on any failure. The caller keeps the catalogue prose.
 */
export async function rewriteSection(
  sectionLabel: string,
  findings: Finding[],
  product: ProductModel,
  /** The scanned files, so the model can see the code it is writing about. */
  files: ReadonlyArray<{ path: string; text: string }> = [],
  o: { model?: string; timeoutMs?: number; signal?: AbortSignal } = {},
): Promise<Map<string, TailoredText>> {
  if (findings.length === 0) return new Map()

  const status = await modelStatus()
  const name = chooseModel(status, o.model ?? DEFAULT_MODEL)
  if (!name) return new Map()

  const byPath = new Map(files.map((f) => [f.path, f.text]))

  const raw = await chatJson<unknown>([
    { role: 'system', content: SYSTEM },
    {
      role: 'user',
      content: JSON.stringify({
        product: {
          whatItIs: product.whatItIs,
          domain: product.domain,
          actors: product.actors,
          entities: product.entities,
          coreFlows: product.coreFlows.map((f) => f.name),
        },
        section: sectionLabel,
        findings: findings.map((f) => describe(f, byPath)),
      }),
    },
  ], { model: name, timeoutMs: o.timeoutMs ?? 180_000, signal: o.signal })

  const out = validate(raw, new Set(findings.map((f) => f.id)))

  // A rewrite that names nothing from this product or this codebase is dropped,
  // and the carefully written catalogue wording stands instead.
  const byId = new Map(findings.map((f) => [f.id, f]))
  for (const [id, text] of [...out]) {
    if (!grounded(text, byId.get(id)!, product)) out.delete(id)
  }
  return out
}
