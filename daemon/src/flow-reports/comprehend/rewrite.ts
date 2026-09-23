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
  /**
   * What the finding means here, in ordinary words.
   *
   * ── The title is not in here, and was ─────────────────────────────────────
   *
   * The model used to rewrite the heading too, and it made it worse every time.
   * Measured: "Every link previews the same, because the tags are static"
   * became "Static Link Previews for Design System Tooling" — a label where
   * there had been a sentence that says what is wrong. The measured title is
   * the finding's claim and it now always stands as the heading.
   */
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

You are given ONE finding and the code it was measured in. Do not restate its
title; that is fixed and stays as written.

Reply with JSON only:
{ "whatItMeans": "...", "whyItMatters": "...", "whatToDo": ["...", "..."] }
Reply {} if you cannot say anything specific about this code. That is expected
and costs nothing.`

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

/**
 * Does this rewrite say anything the catalogue did not?
 *
 * ── It has to name the CODE, not the description ─────────────────────────────
 *
 * An earlier version accepted a match against the product's own nouns, and the
 * loophole was immediate: "users share links to specific screens in their
 * design system" cleared it on the phrase "design system", while saying nothing
 * that could not be said of any website. The description is what the model was
 * just told; repeating it is not evidence of having read anything.
 *
 * So the test is a file this finding cites, or the identifier the location pass
 * verified in that file. Both are things that exist in the repository and
 * nowhere else.
 *
 * ── And a finding that cites nothing is not thereby ungrounded ───────────────
 *
 * That rule had no answer for an absence. "No in-product way to report a
 * problem was found" cites no file because there is no file — that is the
 * finding — so its anchor list came out empty, `anchors.some` was false by
 * construction, and every rewrite of it was discarded however good it was.
 *
 * Measured on a real report: 14 of 40 findings had no citable anchor, and all
 * 14 lost their prose. Whole sections went with them — compliance, role
 * journeys and security QA each came back with none — and the page showed
 * catalogue wording with nothing to say a rewrite had been attempted and
 * thrown away. Absences are a large share of what these reports find, so this
 * was not an edge.
 *
 * Where there is nothing to cite, the test falls back to the finding's OWN
 * distinctive terms — `termsOf`, which already drops words under five letters
 * and the stop list. Deliberately not the product description: that is the
 * loophole the note above describes, and it stays shut. This asks something
 * narrower — that the prose engage with what THIS finding measured rather than
 * with the subject in general.
 */
function grounded(t: TailoredText, f: Finding): boolean {
  const hay = `${t.whatItMeans} ${t.whyItMatters} ${t.whatToDo.join(' ')}`.toLowerCase()

  const anchors = [
    ...(f.evidence.map((e) => e.path).filter(Boolean) as string[])
      .flatMap((p) => [p.toLowerCase(), p.split('/').pop()!.toLowerCase().replace(/\.[^.]+$/, '')]),
    ...(f.located ? [f.located.identifier.toLowerCase()] : []),
  ].filter((n) => n.length >= 4)

  // Something to cite: cite it. This is the strong test and it is unchanged.
  if (anchors.length > 0) return anchors.some((n) => hay.includes(n))

  // Nothing to cite. Two of the finding's own terms, so a single word shared by
  // coincidence does not clear it — but scaled, because a short finding does
  // not have two to give. "No licence was found" yields one distinctive term,
  // and a fixed threshold of two made it unpassable for the same reason the
  // file rule was: the bar was set above what the finding could ever supply.
  //
  // A finding with no distinctive terms at all still fails, and should: there
  // is nothing there to have written about.
  const own = termsOf(f).filter((w) => !TOO_GENERIC.has(w))
  if (own.length === 0) return false
  return own.filter((w) => hay.includes(w)).length >= Math.min(2, own.length)
}

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')

/** One reply, for one finding. Nothing is keyed by id because nothing else was
 *  sent — which removes the whole class of a reply attached to the wrong one. */
function validate(raw: unknown): TailoredText | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>

  const whatItMeans = str(r['whatItMeans'])
  const whyItMatters = str(r['whyItMatters'])
  const whatToDo = Array.isArray(r['whatToDo'])
    ? (r['whatToDo'] as unknown[]).map(str).filter((x) => x !== '').slice(0, 5)
    : []

  // Partial prose is worse than none: half a rewrite beside half the catalogue
  // reads as two documents spliced together.
  if (!whatItMeans || !whyItMatters || whatToDo.length === 0) return null
  return { whatItMeans, whyItMatters, whatToDo }
}

/**
 * Rewrite ONE finding.
 *
 * ── Why not a section at a time ──────────────────────────────────────────────
 *
 * It was, and the batch was the problem. The SEO section handed the model nine
 * findings in one call and asked for three fields each — twenty-seven pieces of
 * prose in a single generation — and three of the nine came back usable. The
 * location pass, which asks one question about one file, works. The difference
 * is the size of the job, not the prompt.
 *
 * Returns null on any failure, and the caller keeps the analyser's wording —
 * which measured better than the rewrite in every side-by-side comparison so
 * far. Producing nothing here is a good outcome, not a degraded one.
 */
export async function rewriteFinding(
  finding: Finding,
  product: ProductModel,
  /** The scanned files, so the model can see the code it is writing about. */
  files: ReadonlyArray<{ path: string; text: string }> = [],
  o: { model?: string; timeoutMs?: number; signal?: AbortSignal } = {},
): Promise<TailoredText | null> {
  const status = await modelStatus()
  const name = chooseModel(status, o.model ?? DEFAULT_MODEL)
  if (!name) return null

  const byPath = new Map(files.map((f) => [f.path, f.text]))

  const raw = await chatJson<unknown>([
    { role: 'system', content: SYSTEM },
    {
      role: 'user',
      content: JSON.stringify({
        product: {
          whatItIs: product.whatItIs,
          domain: product.domain,
          entities: product.entities,
        },
        finding: describe(finding, byPath),
      }),
    },
  ], { model: name, timeoutMs: o.timeoutMs ?? 90_000, signal: o.signal })

  const text = validate(raw)
  if (!text) return null
  return grounded(text, finding) ? text : null
}
