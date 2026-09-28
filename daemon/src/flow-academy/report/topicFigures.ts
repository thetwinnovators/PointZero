// daemon/src/flow-academy/report/topicFigures.ts
//
// Figures about the subject, not about the document.
//
// ── What was here before, and why it went ────────────────────────────────────
//
// The first set of figures described the export: which lessons existed, which
// of a lesson's words shared a paragraph, which terms a quiz question named.
// Every one was honest and checkable, and not one of them taught anybody
// anything about reinsurance. A grid of dots showing that "cession" appears in
// paragraph two is a fact about the prose. A reader studying cessions needs a
// picture of a cession.
//
// ── How a figure gets to be about the subject without inventing it ───────────
//
// Nothing here asks a model for a drawing. Instead the lesson's own key terms —
// the ones it chose to define — are matched against a keyword table to a real
// icon, and laid out in the order the lesson introduces them, carrying the
// definitions the lesson wrote.
//
// So the subject shows up three ways, and all three are checkable: the terms
// are the lesson's, the order is the lesson's, the definitions are the
// lesson's. The only thing chosen here is which of ninety-nine icons sits
// beside each one, and where no keyword matches there is no icon rather than a
// decorative one.
//
// ── The artwork is Lucide ────────────────────────────────────────────────────
//
// ISC-licensed, the same set the application draws with, vendored into
// `icons.ts` by `daemon/scripts/build-lucide-subset.mjs`. It is copied in
// rather than fetched because these pages render with no network: an icon font
// from a CDN prints as an empty box.

import { LUCIDE } from './icons.js'
import {
  BOLT_VIOLET, TEAL_ON_LIGHT, INK, INK_SECONDARY, INK_TERTIARY,
  BORDER_LIGHT, HEADING_STACK,
} from '../../flow-reports/brand.js'

const esc = (s: unknown): string =>
  String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')
const arr = <T>(v: unknown): T[] => (Array.isArray(v) ? v as T[] : [])

/**
 * What each icon is for.
 *
 * Read as: this icon is right when the text talks about any of these. The
 * keywords are matched as substrings of the lowercased text, so stems are
 * deliberate — "regulat" catches regulation, regulator and regulatory — and a
 * longer keyword outranks a shorter one, so "settlement" beats "set".
 *
 * A subject nobody anticipated simply gets no icon. That is the correct
 * outcome: an unrelated picture beside a term is worse than none, because a
 * reader will try to read meaning into it.
 */
const MEANS: Record<string, string[]> = {
  coins: ['premium', 'money', 'cash', 'fund', 'capital', 'price', 'cost', 'fee', 'payment'],
  banknote: ['settlement', 'settle', 'payout', 'invoice', 'billing', 'remittance'],
  'credit-card': ['card', 'transaction', 'charge', 'debit', 'purchase'],
  'piggy-bank': ['saving', 'reserve', 'deposit'],
  percent: ['percent', 'rate', 'ratio', 'interest', 'yield', 'discount', 'proportion'],
  calculator: ['calculation', 'calculate', 'comput', 'formula', 'arithmetic', 'quantif'],
  'trending-up': ['growth', 'increase', 'rise', 'gain', 'appreciat'],
  'trending-down': ['loss', 'decrease', 'decline', 'depreciat', 'drawdown'],
  'chart-column': ['report', 'statistic', 'metric', 'benchmark', 'indicator', 'kpi'],
  'chart-pie': ['allocation', 'portfolio', 'distribution'],
  scale: ['balance', 'fairness', 'equity', 'trade-off', 'tradeoff', 'regulat', 'weigh'],
  gavel: ['law', 'legal', 'court', 'ruling', 'statute', 'complian', 'arbitrat'],
  handshake: ['agreement', 'contract', 'treaty', 'negotiat', 'counterparty', 'broker', 'cedent'],
  shield: ['protect', 'cover', 'indemnit', 'insur', 'reinsur', 'safeguard'],
  'shield-alert': ['risk', 'hazard', 'exposure', 'peril', 'vulnerab', 'threat'],
  'shield-check': ['assurance', 'guarantee', 'warrant', 'underwrit', 'solvency'],
  'file-text': ['document', 'policy', 'clause', 'certificate', 'statement', 'form'],
  'clipboard-list': ['onboard', 'intake', 'submission', 'application', 'procedure'],
  'list-checks': ['requirement', 'criteria', 'condition', 'checklist'],
  folder: ['portfolio of', 'collection', 'dossier'],
  archive: ['retention', 'historical', 'archive'],
  'book-open': ['definition', 'terminolog', 'glossary', 'principle', 'theory', 'concept'],
  users: ['customer', 'client', 'member', 'team', 'stakeholder', 'population', 'cohort'],
  user: ['applicant', 'claimant', 'actuary', 'individual', 'operator', 'author'],
  'building-2': ['company', 'organisation', 'organization', 'firm', 'institution', 'bank'],
  factory: ['production', 'manufactur', 'industrial', 'plant'],
  truck: ['delivery', 'shipping', 'transport', 'logistic', 'freight', 'supply chain'],
  package: ['product', 'parcel', 'bundle', 'inventory', 'shipment'],
  globe: ['global', 'international', 'worldwide', 'market', 'cross-border'],
  'map-pin': ['location', 'region', 'territor', 'geograph', 'site'],
  route: ['pathway', 'journey', 'pipeline', 'itinerar'],
  compass: ['strategy', 'direction', 'navigat', 'orientation'],
  anchor: ['anchor', 'baseline'],
  milestone: ['milestone', 'phase', 'checkpoint'],
  calendar: ['schedule', 'annual', 'monthly', 'calendar'],
  'calendar-clock': ['deadline', 'due date', 'renewal', 'expiry', 'maturity', 'reinstat'],
  clock: ['duration', 'delay', 'latency', 'period', 'timing'],
  timer: ['timeout', 'countdown', 'interval', 'frequency'],
  repeat: ['loop', 'iterat', 'cycle', 'recurr', 'repeat'],
  'refresh-cw': ['reset', 'refresh', 'restore', 'retry', 'rollover'],
  workflow: ['workflow', 'process', 'orchestrat', 'sequence'],
  'git-branch': ['branch', 'variant', 'conditional', 'fork'],
  'arrow-right-left': ['cession', 'cede', 'transfer', 'exchange', 'swap', 'reciproc', 'hand-off'],
  split: ['split', 'divide', 'partition', 'segment', 'apportion', 'retention'],
  'share-2': ['syndicat', 'retrocession', 'share of', 'spread'],
  network: ['network', 'topology', 'relationship', 'graph'],
  layers: ['layer', 'tier', 'hierarch', 'stack', 'excess of'],
  boxes: ['category', 'bucket', 'grouping'],
  link: ['dependency', 'coupling', 'linkage'],
  settings: ['configuration', 'parameter', 'setting', 'control'],
  wrench: ['maintenance', 'repair', 'tuning', 'adjust'],
  // No 'implement': a title like "Implementing Verifiers" is about verifiers,
  // and the verb is longer than the noun, so it won every time.
  hammer: ['construct', 'assemble', 'carpentry'],
  database: ['database', 'dataset', 'record store', 'ledger'],
  server: ['server', 'backend', 'infrastructure', 'deployment'],
  cpu: ['processor', 'hardware', 'engine'],
  code: ['code', 'function', 'method', 'syntax', 'variable', 'script', 'programming'],
  terminal: ['command', 'shell', 'terminal', 'console'],
  bug: ['bug', 'error', 'defect', 'failure', 'fault', 'exception'],
  cloud: ['cloud', 'hosted', 'saas'],
  wifi: ['signal', 'wireless', 'transmission'],
  plug: ['integration', 'connector', 'plugin', 'adapter', 'interface'],
  battery: ['capacity', 'energy', 'power'],
  zap: ['trigger', 'event', 'activation', 'impulse', 'spike'],
  play: ['start', 'begin', 'launch', 'initiat', 'execution'],
  'circle-stop': ['stop rule', 'stop', 'halt', 'terminat', 'cease', 'cancellation'],
  'octagon-x': ['reject', 'deny', 'prohibit', 'breach', 'exclusion'],
  'circle-check': ['verif', 'validat', 'confirm', 'approv', 'accept'],
  'triangle-alert': ['warning', 'caution', 'alert', 'danger', 'critical', 'pitfall'],
  flag: ['objective', 'marker'],
  target: ['goal', 'aim', 'purpose', 'outcome', 'intention'],
  lock: ['security', 'encrypt', 'confidential', 'restricted'],
  key: ['credential', 'token', 'password', 'access', 'permission'],
  eye: ['monitor', 'observ', 'oversight', 'surveillance', 'visibility'],
  search: ['search', 'query', 'investigat', 'discovery', 'audit', 'lookup'],
  filter: ['filter', 'screening', 'selection', 'threshold'],
  beaker: ['experiment', 'trial', 'sample'],
  'flask-conical': ['chemistr', 'reaction', 'compound', 'mixture', 'solution of'],
  atom: ['atom', 'particle', 'physics', 'nuclear', 'molecul'],
  dna: ['gene', 'dna', 'biolog', 'cell', 'hereditar', 'organism'],
  microscope: ['analysis', 'examin', 'specimen', 'inspection'],
  leaf: ['plant', 'environment', 'sustainab', 'ecolog', 'organic'],
  droplet: ['water', 'liquid', 'fluid', 'moisture'],
  flame: ['heat', 'fire', 'combustion', 'thermal', 'burn'],
  wind: ['wind', 'airflow', 'atmospher', 'ventilation'],
  sun: ['solar', 'sunlight', 'daylight', 'radiation'],
  waves: ['wave', 'oscillat', 'vibration', 'tide', 'sound'],
  thermometer: ['temperature', 'celsius', 'fahrenheit', 'degrees'],
  ruler: ['measure', 'dimension', 'length', 'unit of'],
  'heart-pulse': ['heart', 'cardiac', 'pulse', 'vital'],
  stethoscope: ['diagnos', 'clinical', 'patient', 'medical'],
  lightbulb: ['idea', 'insight', 'innovation', 'invention', 'creativ'],
  'graduation-cap': ['learn', 'education', 'study', 'training', 'curriculum'],
  pencil: ['draft', 'writing', 'notation', 'sketch'],
  palette: ['colour', 'color', 'design', 'aesthetic'],
  music: ['music', 'rhythm', 'melody', 'harmony', 'pitch'],
  camera: ['photograph', 'image', 'lens', 'capture'],
  mail: ['email', 'correspondence', 'letter'],
  'message-square': ['message', 'communicat', 'conversation', 'feedback', 'dialogue'],
  bell: ['notification', 'reminder', 'alarm'],
}

/**
 * The icon that fits a piece of text, or nothing.
 *
 * Arguments are given in order of authority — the term first, then whatever
 * describes it — and a match in an earlier one always beats a match in a later
 * one. That matters more than it sounds: ranked on keyword length alone, "stop
 * rule" took a checklist icon, because its definition said "a condition that
 * ends the run" and "condition" is the longer word. The name of the thing wins
 * over the sentence about it.
 *
 * Within one argument the longest keyword wins, so "settlement" is not beaten
 * by "set" sitting inside some other word.
 *
 * Text that matches nothing gets `null` rather than a default. A generic shape
 * on every card would let a reader believe the icons carry meaning when half of
 * them do not.
 */
export function iconFor(...text: unknown[]): string | null {
  const pieces = text.map((t) => str(t).toLowerCase())
  if (!pieces.some(Boolean)) return null

  for (const hay of pieces) {
    if (!hay) continue
    let best: string | null = null
    let bestLen = 0
    for (const [name, keywords] of Object.entries(MEANS)) {
      for (const k of keywords) {
        if (k.length > bestLen && startsAWord(hay, k)) { best = name; bestLen = k.length }
      }
    }
    if (best && LUCIDE[best]) return best
  }
  return null
}

/**
 * Whether the keyword begins a word in the text.
 *
 * A plain substring test put a document icon on "key performance indicators",
 * because "per-FORM-ance" contains `form`. Anchoring only the start keeps the
 * stems working — `regulat` still catches regulatory, `verif` still catches
 * verifier — while refusing a match buried inside a longer word.
 */
function startsAWord(hay: string, keyword: string): boolean {
  for (let i = hay.indexOf(keyword); i !== -1; i = hay.indexOf(keyword, i + 1)) {
    if (i === 0 || !/[a-z0-9]/.test(hay[i - 1]!)) return true
  }
  return false
}

/** One icon, at a size in millimetres, in a given colour. */
/**
 * How heavy an icon's line should be, for an icon this size, on paper.
 *
 * Lucide draws at 2 on a 24-unit grid, which is tuned for a 24-pixel icon on a
 * screen. Printed at 6mm the same ratio is about half a millimetre of ink and
 * the glyph fills in — the strokes crowd each other and a magnifying glass
 * reads as a blob. Paper resolves far finer detail than a screen, so it wants a
 * lighter line, not the same one.
 *
 * ── Why this is not just a smaller number ────────────────────────────────────
 *
 * `stroke-width` is measured in the viewBox's own units, so it is scaled by
 * whatever the icon is drawn at. The same "1" is a different amount of ink at
 * 6mm than at 12mm, and every earlier attempt at tuning it was really tuning a
 * ratio. `vector-effect: non-scaling-stroke` takes the stroke out of that
 * scaling entirely: the line is drawn at its stated width in the final
 * coordinate space, so 1 means one pixel at any icon size, on any figure, with
 * no per-size correction to get wrong.
 */
const HAIRLINE = 'stroke-width="1" vector-effect="non-scaling-stroke"'

export function iconSvg(name: string | null, sizeMm: number, colour: string): string {
  if (!name) return ''
  const inner = LUCIDE[name]
  if (!inner) return ''
  return `<svg viewBox="0 0 24 24" width="${sizeMm}mm" height="${sizeMm}mm" fill="none"
    stroke="${colour}" ${HAIRLINE}
    stroke-linecap="round" stroke-linejoin="round"
    aria-hidden="true">${inner}</svg>`
}

/** The same icon, placed inside an SVG at a point on a 24-unit grid. */
function iconAt(name: string | null, x: number, y: number, size: number, colour: string): string {
  if (!name) return ''
  const inner = LUCIDE[name]
  if (!inner) return ''
  const s = size / 24
  // No division by the scale here, unlike every other stroke in this file: a
  // non-scaling stroke is already immune to the transform above it.
  return `<g transform="translate(${(x - size / 2).toFixed(2)} ${(y - size / 2).toFixed(2)}) scale(${s.toFixed(4)})"
    fill="none" stroke="${colour}" ${HAIRLINE}
    stroke-linecap="round" stroke-linejoin="round">${inner}</g>`
}

// ── Shapes the figures read ──────────────────────────────────────────────────

interface TermLike { term: string; definition: string }
interface LessonLike {
  id?: string
  title?: string
  order?: number
  summary?: string
  objectives?: string[]
  explanation?: string | null
  status?: string
  bestScore?: number | null
}
interface CourseLike { title?: string; topic?: string; lessons?: LessonLike[] }

/**
 * The lesson's terms, in the order the lesson introduces them.
 *
 * Not the order the glossary happens to list them: a reader following a process
 * wants it in the order they will meet it, and the explanation is where that
 * order actually lives. A term the explanation never uses sorts last rather
 * than being dropped — the lesson still chose to define it.
 */
export function inLessonOrder(terms: TermLike[], explanation: string): TermLike[] {
  const body = explanation.toLowerCase()
  return terms
    .map((t) => {
      const at = body.indexOf(t.term.toLowerCase())
      return { t, at: at === -1 ? Number.MAX_SAFE_INTEGER : at }
    })
    .sort((a, b) => a.at - b.at)
    .map((x) => x.t)
}

/**
 * The lesson's ideas, in order, each with an icon and its own definition.
 *
 * This is the figure that carries the subject. For a lesson on cessions it
 * draws a cession, a calculation and a settlement, because those are the words
 * the lesson defined and that is the order it defined them in.
 *
 * The arrows are reading order and the caption says so. Claiming they were
 * causation would be inventing a mechanism the lesson never stated — which is
 * the thing a study document must not do, since the reader has nothing else to
 * check it against.
 */
export function conceptFlow(terms: TermLike[], explanation: string): string {
  const ordered = inLessonOrder(terms, explanation).slice(0, 6)
  if (ordered.length < 2) return ''

  const cards = ordered.map((t, i) => {
    const name = iconFor(t.term, t.definition)
    return `${i > 0 ? '<div class="flow-arrow" aria-hidden="true">&rarr;</div>' : ''}
    <div class="flow-card">
      <div class="flow-ico">${iconSvg(name, 6, BOLT_VIOLET)}</div>
      <div class="flow-t">${esc(t.term)}</div>
      ${t.definition ? `<div class="flow-d">${esc(t.definition)}</div>` : ''}
    </div>`
  }).join('')

  const drawn = ordered.filter((t) => iconFor(t.term, t.definition)).length

  return `<figure class="diagram">
  <div class="flow">${cards}</div>
  <figcaption>The ideas this lesson defines, in the order it introduces them, with the
    definitions it gave. The arrows are reading order — the lesson presents these one after
    another; it does not claim one causes the next.${
  drawn < ordered.length
    ? ` ${ordered.length - drawn} of them carry no icon, because nothing in the set matched
      what they mean.`
    : ''}</figcaption>
</figure>`
}

/**
 * Where this lesson sits in the course, with each lesson shown as what it is
 * about rather than as a numbered dot.
 */
export function courseTrack(course: CourseLike, current: LessonLike | null): string {
  const lessons = [...arr<LessonLike>(course.lessons)].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
  if (lessons.length < 2) return ''

  const W = 250
  const pad = 18
  const step = (W - pad * 2) / Math.max(1, lessons.length - 1)
  const y = 17
  const per = Math.min(30, Math.max(10, Math.floor(step / 2.05)))
  const bleed = Math.ceil(per * 1.0)

  const nodes = lessons.map((l, i) => {
    const x = pad + i * step
    const here = current != null && l.id === current.id
    const passed = l.status === 'passed'
    const tint = here ? BOLT_VIOLET : passed ? TEAL_ON_LIGHT : INK_TERTIARY
    const name = iconFor(l.title, l.summary, arr<string>(l.objectives).join(' '), course.topic)
    const [a, b] = wrap2(str(l.title), per)

    return `<g>
      <circle cx="${x.toFixed(1)}" cy="${y}" r="7" fill="#fff" stroke="${tint}"
        stroke-width="${here ? 1 : 0.6}"/>
      ${name
    ? iconAt(name, x, y, 8, tint)
    : `<text x="${x.toFixed(1)}" y="${y + 2}" font-size="5.5" text-anchor="middle"
        font-family="${HEADING_STACK}" font-weight="600" fill="${tint}">${(l.order ?? i) + 1}</text>`}
      <text x="${x.toFixed(1)}" y="${y + 13}" font-size="3.8" text-anchor="middle"
        font-family="${HEADING_STACK}" font-weight="600"
        fill="${tint}">${(l.order ?? i) + 1}</text>
      <text x="${x.toFixed(1)}" y="${y + 18}" font-size="3.6" text-anchor="middle"
        font-family="${BODY_FAMILY}" fill="${here ? INK : INK_TERTIARY}">${esc(a)}</text>
      ${b ? `<text x="${x.toFixed(1)}" y="${y + 22.4}" font-size="3.6" text-anchor="middle"
        font-family="${BODY_FAMILY}" fill="${here ? INK : INK_TERTIARY}">${esc(b)}</text>` : ''}
    </g>`
  }).join('')

  const passedCount = lessons.filter((l) => l.status === 'passed').length

  return `<figure class="diagram">
  <svg viewBox="${-bleed} 0 ${W + bleed * 2} 42" width="100%" role="img"
    aria-label="The ${lessons.length} lessons of ${esc(str(course.title))}">
    <line x1="${pad}" y1="${y}" x2="${W - pad}" y2="${y}"
      stroke="${BORDER_LIGHT}" stroke-width="0.6"/>
    ${nodes}
  </svg>
  <figcaption>The syllabus in the order it was written, each lesson marked with what it is
    about.${current ? ' The heavier ring is this lesson.' : ''} Teal is a quiz already passed
    (${passedCount} of ${lessons.length}). Nothing here is closed — the order is the course's
    suggestion, not a sequence you have to earn.</figcaption>
</figure>`
}

/**
 * The course as a board of lessons, each shown as what it covers.
 *
 * This is the contents page. It carries each lesson's state as well as its
 * subject, because a list that shows four lesson titles without saying three of
 * them have not been written yet is a list that misleads at a glance.
 */
export function courseMap(course: CourseLike): string {
  const lessons = [...arr<LessonLike>(course.lessons)].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
  if (lessons.length === 0) return ''

  const cards = lessons.map((l, i) => {
    const name = iconFor(l.title, l.summary, arr<string>(l.objectives).join(' '), course.topic)
    const written = str(l.explanation).length > 0
    const passed = l.status === 'passed'
    const tint = !written ? INK_TERTIARY : passed ? TEAL_ON_LIGHT : BOLT_VIOLET
    const state = !written ? 'not written yet'
      : passed ? `passed${typeof l.bestScore === 'number' ? ` · ${l.bestScore}%` : ''}`
        : 'ready to read'
    return `<div class="map-card${passed ? ' passed' : ''}${written ? '' : ' empty'}">
      <div class="map-ico">${iconSvg(name, 7, tint)}</div>
      <div class="map-n">Lesson ${(l.order ?? i) + 1}</div>
      <div class="map-t">${esc(str(l.title))}</div>
      ${str(l.summary) ? `<div class="map-s">${esc(str(l.summary))}</div>` : ''}
      <div class="map-v">${esc(state)}</div>
    </div>`
  }).join('')

  return `<figure class="diagram">
  <div class="map">${cards}</div>
  <figcaption>Every lesson in the course, each carrying the icon its own title and objectives
    matched. Teal is a quiz already passed; a grey card is a lesson Flow AI has not written
    yet, and it prints below as empty rather than being filled in.</figcaption>
</figure>`
}

// Kept local so this file does not reach back into the lesson renderer for one
// string, which would make the two import each other.
const BODY_FAMILY = `'Inter', system-ui, sans-serif`

/** Two lines of at most `per` characters, for a label under a diagram node. */
function wrap2(s: string, per: number): [string, string] {
  if (s.length <= per) return [s, '']
  const cut = s.lastIndexOf(' ', per)
  const at = cut > per * 0.5 ? cut : per
  const rest = s.slice(at).trim()
  return [s.slice(0, at).trim(), rest.length > per ? `${rest.slice(0, per - 1)}…` : rest]
}

export const FIGURE_CSS = `
.flow { display: flex; align-items: stretch; gap: 2mm; max-width: 245mm; }
.flow-card { flex: 1; min-width: 0; border: 1px solid ${BORDER_LIGHT}; border-top: 2px solid ${BOLT_VIOLET};
  padding: 3.5mm 3mm; break-inside: avoid; }
.flow-ico { height: 7mm; }
.flow-t { font-family: ${HEADING_STACK}; font-weight: 600; font-size: 10.5pt; color: ${INK};
  margin-top: 1mm; overflow-wrap: anywhere; }
.flow-d { font-size: 8.6pt; color: ${INK_SECONDARY}; margin-top: 1.5mm; line-height: 1.45; }
.flow-arrow { align-self: center; color: ${INK_TERTIARY}; font-size: 12pt; flex: 0 0 auto; }

.map { display: grid; grid-template-columns: repeat(4, 1fr); gap: 3mm; max-width: 245mm; }
.map-card { border: 1px solid ${BORDER_LIGHT}; border-left: 2px solid ${BOLT_VIOLET};
  padding: 4mm; break-inside: avoid; }
.map-card.passed { border-left-color: ${TEAL_ON_LIGHT}; }
.map-card.empty { border-left-color: ${BORDER_LIGHT}; }
.map-ico { height: 8mm; }
.map-n { font-size: 7.2pt; letter-spacing: .18em; text-transform: uppercase;
  color: ${INK_TERTIARY}; font-weight: 600; }
.map-t { font-family: ${HEADING_STACK}; font-weight: 600; font-size: 10.5pt; color: ${INK};
  margin-top: 1mm; line-height: 1.25; }
.map-s { font-size: 8.6pt; color: ${INK_SECONDARY}; margin-top: 1.5mm; line-height: 1.45; }
.map-v { font-size: 7.4pt; letter-spacing: .12em; text-transform: uppercase;
  color: ${INK_TERTIARY}; margin-top: 2.5mm; font-weight: 600; }
.map-card.passed .map-v { color: ${TEAL_ON_LIGHT}; }
`

// ── Figures drawn from the lesson's practical half ───────────────────────────
//
// `generateLessonContent` asks for steps, pitfalls and a checklist in a request
// of their own, and asks for them as structure rather than prose. That is what
// makes these drawable: an ordered procedure has a shape, and so does a mistake
// paired with its correction. Nothing here invents a relationship — the order
// is the order the lesson gave, and both halves of a pitfall are its words.
//
// Each returns '' when the lesson has nothing of that kind, because a heading
// over an empty figure is worse than no figure.

interface StepLike { title?: unknown; detail?: unknown }
interface PitfallLike { mistake?: unknown; instead?: unknown }

/**
 * The procedure, as numbered stages.
 *
 * A flow rather than a list because the numbers carry meaning here: the lesson
 * was asked for these in the order somebody would actually do them, so the
 * sequence is a claim it made and not a layout choice.
 */
export function procedureFigure(steps: unknown): string {
  const list = arr<StepLike>(steps)
    .map((s) => ({ title: str(s?.title), detail: str(s?.detail) }))
    .filter((s) => s.title || s.detail)
    .slice(0, 6)
  if (list.length < 2) return ''

  const cards = list.map((s, i) => `
    <div class="step-card">
      <div class="step-n">${i + 1}</div>
      <div class="step-body">
        <div class="step-t">${esc(s.title || `Step ${i + 1}`)}</div>
        ${s.detail ? `<div class="step-d">${esc(s.detail)}</div>` : ''}
      </div>
    </div>`).join('')

  return `<figure class="diagram">
  <div class="steps">${cards}</div>
  <figcaption>The steps this lesson describes, in the order it gives them. The numbering is
    the lesson's own sequence — it is what to do first, not a ranking of importance.</figcaption>
</figure>`
}

/**
 * Mistakes beside their corrections.
 *
 * Two columns rather than a list, because the pairing is the content: a mistake
 * on its own tells somebody to worry, and the correction is what they can act
 * on. Keeping them side by side is the figure.
 */
export function pitfallFigure(pitfalls: unknown): string {
  const list = arr<PitfallLike>(pitfalls)
    .map((p) => ({ mistake: str(p?.mistake), instead: str(p?.instead) }))
    .filter((p) => p.mistake)
    .slice(0, 4)
  if (list.length === 0) return ''

  const rows = list.map((p) => `
    <div class="pit-row">
      <div class="pit-bad">
        <div class="pit-lbl">Commonly</div>
        <div class="pit-tx">${esc(p.mistake)}</div>
      </div>
      <div class="pit-good">
        <div class="pit-lbl">Instead</div>
        <div class="pit-tx">${p.instead ? esc(p.instead) : '—'}</div>
      </div>
    </div>`).join('')

  const unpaired = list.filter((p) => !p.instead).length

  return `<figure class="diagram">
  <div class="pits">${rows}</div>
  <figcaption>What this lesson says people get wrong, each beside the correction it gives.${
  unpaired > 0
    ? ` ${unpaired} of them came without a correction, and are left blank rather than filled in.`
    : ''}</figcaption>
</figure>`
}

/**
 * The checklist, as boxes somebody can actually tick.
 *
 * Printed empty on purpose: this is a page people take into a meeting, and an
 * unticked box is an invitation where a bullet is only a statement.
 */
export function checklistFigure(items: unknown): string {
  const list = arr<unknown>(items).map(str).filter(Boolean).slice(0, 6)
  if (list.length < 2) return ''

  const rows = list.map((t) => `
    <div class="chk-row">
      <div class="chk-box" aria-hidden="true"></div>
      <div class="chk-tx">${esc(t)}</div>
    </div>`).join('')

  return `<figure class="diagram">
  <div class="chks">${rows}</div>
  <figcaption>The checks this lesson names. The boxes are empty because this page is meant to
    be used — nothing here has been ticked for you.</figcaption>
</figure>`
}

export const PRACTICAL_FIGURE_CSS = `
.steps { display: flex; flex-direction: column; gap: 2mm; max-width: 245mm; }
.step-card { display: flex; gap: 3mm; border: 1px solid ${BORDER_LIGHT};
  border-left: 2px solid ${BOLT_VIOLET}; padding: 3mm 3.5mm; break-inside: avoid; }
.step-n { flex: 0 0 auto; width: 6mm; height: 6mm; border-radius: 50%;
  background: ${BOLT_VIOLET}; color: #fff; font-family: ${HEADING_STACK}; font-weight: 700;
  font-size: 9pt; display: flex; align-items: center; justify-content: center; }
.step-body { min-width: 0; }
.step-t { font-family: ${HEADING_STACK}; font-weight: 600; font-size: 10.5pt; color: ${INK}; }
.step-d { font-size: 8.8pt; color: ${INK_SECONDARY}; margin-top: 1mm; line-height: 1.45; }

.pits { display: flex; flex-direction: column; gap: 2mm; max-width: 245mm; }
.pit-row { display: grid; grid-template-columns: 1fr 1fr; gap: 2mm; break-inside: avoid; }
.pit-bad, .pit-good { border: 1px solid ${BORDER_LIGHT}; padding: 3mm 3.5mm; }
.pit-bad { border-left: 2px solid ${INK_TERTIARY}; }
.pit-good { border-left: 2px solid ${TEAL_ON_LIGHT}; }
.pit-lbl { font-size: 7.2pt; letter-spacing: .18em; text-transform: uppercase;
  color: ${INK_TERTIARY}; font-weight: 600; }
.pit-good .pit-lbl { color: ${TEAL_ON_LIGHT}; }
.pit-tx { font-size: 9pt; color: ${INK_SECONDARY}; margin-top: 1.5mm; line-height: 1.45; }

.chks { display: flex; flex-direction: column; gap: 1.5mm; max-width: 245mm; }
.chk-row { display: flex; align-items: flex-start; gap: 2.5mm; break-inside: avoid; }
.chk-box { flex: 0 0 auto; width: 3.6mm; height: 3.6mm; margin-top: 0.8mm;
  border: 1px solid ${INK_TERTIARY}; }
.chk-tx { font-size: 9.4pt; color: ${INK_SECONDARY}; line-height: 1.5; }
`
