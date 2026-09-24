// daemon/src/flow-academy/report/lessonPdf.ts
//
// A Flow Academy lesson, as the document somebody studies from.
//
// ── Why this is here and not in the browser ──────────────────────────────────
//
// The lesson lives in localStorage, so the obvious place to build this file was
// the page already holding it. That is what the Venture Flow export used to do,
// and it produced a different document on every machine — system fonts, the
// reader's paper size, the browser's own header stamped across the top — and it
// could not do a full-bleed cover or an embedded typeface.
//
// So the lesson is posted here instead and rendered the way the repository
// report and the innovation sprint are rendered: same brand tokens, same font
// faces, same Playwright renderer, same page box. A reader with all three on a
// desk should not be able to tell they came from different generators.
//
// ── The diagrams are derived, not invented ───────────────────────────────────
//
// Three figures, and each one is a view of something already in the lesson:
// where it sits in the syllabus, which of its own terms it discusses together,
// and which terms its quiz actually names. None of them asks a model for a
// picture of the topic. That would look better and mean nothing — a diagram a
// reader cannot check is decoration with a caption, and in a document somebody
// is studying from it is worse than decoration, because it will be believed.
//
// Every caption therefore says what the figure was built from, in the figure,
// so the claim travels with the picture when the page is photocopied.
//
// ── It prints the lesson, and only the lesson ────────────────────────────────
//
// Nothing is generated at export time. A lesson whose body has not been written
// yet exports as a lesson whose body has not been written yet.

import { htmlToPdf } from '../../integrations/poschi/reports/htmlPdf.js'
import {
  flowAgentFontFace, boltMark,
  ACCENT_ON_LIGHT, TEAL_ON_LIGHT, BOLT_VIOLET, CANVAS,
  TEXT_PRIMARY, TEXT_SECONDARY, TEXT_TERTIARY,
  INK, INK_SECONDARY, INK_TERTIARY,
  BORDER_DARK, BORDER_LIGHT, WASH,
  HEADING_STACK, BODY_STACK, MONO_STACK,
} from '../../flow-reports/brand.js'
import { icon } from '../../flow-reports/report/figures.js'

// ── Shapes ───────────────────────────────────────────────────────────────────
//
// Everything is optional. A lesson is filled in lazily — the syllabus exists
// before any body does — and a half-written one still has to export.

export interface LessonExample {
  description?: string
  code?: string | null
  language?: string | null
}

export interface QuizQuestion {
  id?: string
  question?: string
  options?: string[]
  correctIndex?: number
  explanation?: string
}

export interface Lesson {
  id?: string
  title?: string
  order?: number
  summary?: string
  objectives?: string[]
  explanation?: string | null
  examples?: unknown[] | null
  recap?: string | null
  glossary?: Record<string, string> | null
  quiz?: { passingScore?: number; questions?: QuizQuestion[] } | null
  status?: string
  bestScore?: number | null
  lastAttemptAt?: string | null
}

export interface Course {
  id?: string
  title?: string
  topic?: string
  goal?: string
  summary?: string
  objectives?: string[]
  keyVocabulary?: string[]
  estimatedDurationMinutes?: number
  lessons?: Lesson[]
  createdAt?: string
  status?: string
}

export interface LessonDoc { course: Course; lesson: Lesson }

// ── Text ─────────────────────────────────────────────────────────────────────

const esc = (s: unknown): string =>
  String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')
const arr = <T>(v: unknown): T[] => (Array.isArray(v) ? v as T[] : [])

/**
 * Lesson prose, with the marks the lesson writer was told to use.
 *
 * The generator's prompt asks for backticks around every code reference — a
 * method call, a variable name, an operator used as code — so those have to
 * survive into print as code rather than as stray punctuation. Emphasis comes
 * along because the model reaches for it whether or not it was asked to.
 */
const rich = (s: unknown): string => esc(s)
  .replace(/`([^`]+)`/g, '<code>$1</code>')
  .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  .replace(/\*([^*]+)\*/g, '<em>$1</em>')

/**
 * Whether a line looks like code.
 *
 * Copied deliberately from `src/flow-academy/components/LessonView.jsx` rather
 * than improved on: a paragraph the screen sets as a code block and the PDF
 * sets as prose is a document that disagrees with the app it came from, and the
 * reader has no way to know which one is wrong.
 */
function isCodeLine(line: string): boolean {
  const t = line.trim()
  if (!t) return false
  if (t.startsWith('#')) return true
  if (/^(def |elif |else:|for |while |try:|except|import |from |return |class |print\(|with |if [a-z_])/.test(t)) return true
  if (/^[a-z_]\w*\s*(\[.*\])?\s*=(?!=)/.test(t)) return true
  if (/^[a-z_]\w*\s*\(/.test(t)) return true
  if (/^(\s{2,}|\t)/.test(line) && t.length > 0) return true
  return false
}

type Segment = { type: 'code' | 'prose'; content: string }

/** Blocks of a body, each one prose or code. Same split the app uses. */
function segments(raw: string): Segment[] {
  const text = raw.replace(/^Example\s+\d+[:.]\s*/i, '').trim()
  // Models that never emit a blank line would otherwise arrive as one block.
  const blocks = text.includes('\n\n') ? text.split(/\n{2,}/) : text.split('\n')
  const out: Segment[] = []
  for (const block of blocks) {
    if (!block.trim()) continue
    const nonEmpty = block.split('\n').filter((l) => l.trim())
    const codeLikes = nonEmpty.filter(isCodeLine)
    const isCode = nonEmpty.length > 0 && codeLikes.length / nonEmpty.length >= 0.5
    out.push({ type: isCode ? 'code' : 'prose', content: block.trim() })
  }
  return out
}

/**
 * The first mention of each key term, marked.
 *
 * On screen a term carries a dashed underline and reveals its definition on
 * hover. Hover does not survive printing, so the mark here points at the key
 * terms table instead: the reader sees which words the lesson treats as
 * vocabulary and knows there is somewhere to look them up.
 *
 * It walks tags rather than running a replace over the whole string, so a term
 * that also appears in a class name or inside a code span is left alone.
 */
function markTerms(html: string, terms: string[]): string {
  if (terms.length === 0) return html
  const pending = new Set(terms.map((t) => t.toLowerCase()))
  let inCode = 0

  return html.split(/(<[^>]+>)/).map((part) => {
    if (part.startsWith('<')) {
      if (/^<code[\s>]/i.test(part)) inCode++
      else if (/^<\/code>/i.test(part)) inCode = Math.max(0, inCode - 1)
      return part
    }
    if (inCode > 0 || pending.size === 0) return part
    let text = part
    for (const term of [...pending].sort((a, b) => b.length - a.length)) {
      const re = new RegExp(`\\b(${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})\\b`, 'i')
      if (!re.test(text)) continue
      text = text.replace(re, '<span class="term">$1</span>')
      pending.delete(term)
    }
    return text
  }).join('')
}

const dateOf = (v: unknown): string => {
  const d = v ? new Date(String(v)) : null
  return d && !Number.isNaN(d.getTime()) ? d.toISOString().slice(0, 10) : '—'
}

/** Two lines of at most `per` characters, for a label under a diagram node. */
function wrap2(s: string, per: number): [string, string] {
  if (s.length <= per) return [s, '']
  const cut = s.lastIndexOf(' ', per)
  const at = cut > per * 0.5 ? cut : per
  const rest = s.slice(at).trim()
  return [s.slice(0, at).trim(), rest.length > per ? `${rest.slice(0, per - 1)}…` : rest]
}

// ── The vocabulary the lesson actually defines ───────────────────────────────

export interface Term { term: string; definition: string }

/**
 * The lesson's key terms.
 *
 * The glossary the lesson generated is the first source, because those are the
 * words it chose to define. Where a lesson predates the glossary field, the
 * course's key vocabulary stands in — but only the entries that appear in this
 * lesson's text, so a lesson is never credited with teaching a word it never
 * used.
 */
export function termsOf(course: Course, lesson: Lesson): Term[] {
  const glossary = lesson.glossary
  if (glossary && typeof glossary === 'object') {
    const out = Object.entries(glossary)
      .map(([term, definition]) => ({ term: str(term), definition: str(definition) }))
      .filter((t) => t.term.length > 0)
    if (out.length > 0) return out.slice(0, 12)
  }
  const body = str(lesson.explanation).toLowerCase()
  if (!body) return []
  return arr<string>(course.keyVocabulary)
    .map((w) => str(w))
    .filter((w) => w.length > 2 && body.includes(w.toLowerCase()))
    .map((term) => ({ term, definition: '' }))
    .slice(0, 12)
}

/** Paragraphs of the body, lowercased, for co-occurrence. */
const prosePartsOf = (lesson: Lesson): string[] =>
  segments(str(lesson.explanation)).filter((s) => s.type === 'prose')
    .map((s) => s.content.toLowerCase())

// ── Figures ──────────────────────────────────────────────────────────────────

/**
 * Where this lesson sits in the course.
 *
 * A locator, not a progress bar. It shows the syllabus order and marks the
 * lessons whose quiz has been passed — and it marks nothing as unavailable,
 * because nothing is.
 */
export function courseTrack(course: Course, lesson: Lesson): string {
  const lessons = [...arr<Lesson>(course.lessons)].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
  if (lessons.length < 2) return ''

  // The track is drawn across 250 units but the box around it is wider on both
  // sides. The first and last labels are centred on nodes at the ends, so they
  // hang past the track — in the box as first drawn, "Introduction to Loop
  // Engineering" lost its "In" and the last lesson lost its closing word.
  // Widening the viewBox gives the overhang somewhere to go without pulling the
  // nodes inwards and squeezing every label in the middle.
  const W = 250
  const pad = 16
  const step = (W - pad * 2) / Math.max(1, lessons.length - 1)
  const y = 15
  const per = Math.min(30, Math.max(10, Math.floor(step / 2.05)))
  const bleed = Math.ceil(per * 1.0)

  const nodes = lessons.map((l, i) => {
    const x = pad + i * step
    const here = l.id === lesson.id
    const passed = l.status === 'passed'
    const stroke = here ? BOLT_VIOLET : passed ? TEAL_ON_LIGHT : BORDER_LIGHT
    const fill = here ? BOLT_VIOLET : passed ? TEAL_ON_LIGHT : '#fff'
    const [a, b] = wrap2(str(l.title), per)
    return `<g>
      <circle cx="${x.toFixed(1)}" cy="${y}" r="${here ? 4 : 3}"
        fill="${fill}" stroke="${stroke}" stroke-width="0.8"/>
      ${passed && !here
    ? `<path d="M${(x - 1.5).toFixed(1)} ${y} l1.2 1.2 l2.2 -2.4" stroke="#fff"
          stroke-width="0.7" fill="none" stroke-linecap="round"/>` : ''}
      <text x="${x.toFixed(1)}" y="${y - 6}" font-size="4" text-anchor="middle"
        font-family="${HEADING_STACK}" font-weight="600"
        fill="${here ? BOLT_VIOLET : INK_TERTIARY}">${(l.order ?? i) + 1}</text>
      <text x="${x.toFixed(1)}" y="${y + 8}" font-size="3.6" text-anchor="middle"
        font-family="${BODY_STACK}" fill="${here ? INK : INK_TERTIARY}">${esc(a)}</text>
      ${b ? `<text x="${x.toFixed(1)}" y="${y + 12.4}" font-size="3.6" text-anchor="middle"
        font-family="${BODY_STACK}" fill="${here ? INK : INK_TERTIARY}">${esc(b)}</text>` : ''}
    </g>`
  }).join('')

  const passedCount = lessons.filter((l) => l.status === 'passed').length

  return `<figure class="diagram">
  <svg viewBox="${-bleed} 0 ${W + bleed * 2} 32" width="100%" role="img"
    aria-label="Lesson ${(lesson.order ?? 0) + 1} of ${lessons.length} in ${esc(str(course.title))}">
    <line x1="${pad}" y1="${y}" x2="${W - pad}" y2="${y}"
      stroke="${BORDER_LIGHT}" stroke-width="0.6"/>
    ${nodes}
  </svg>
  <figcaption>The syllabus in the order it was written. The filled marker is this lesson; a tick
    is a quiz already passed (${passedCount} of ${lessons.length}). Nothing on this track is
    closed — the order is the course's suggestion, not a sequence you have to earn.</figcaption>
</figure>`
}

/**
 * The lesson's own terms, and which of them it discusses together.
 *
 * A line is drawn between two terms that appear in the same paragraph of the
 * explanation. That is all it claims, and the caption says so: co-occurrence is
 * not causation, not hierarchy and not dependency. A map that implied any of
 * those would be inventing a structure the lesson never stated — and a learner
 * revising from it would learn the invention.
 */
export function conceptMap(course: Course, lesson: Lesson): string {
  const terms = termsOf(course, lesson)
  if (terms.length < 3) return ''

  const paras = prosePartsOf(lesson)
  const shown = terms.slice(0, 9)
  const hit = shown.map((t) => paras.map((p) => p.includes(t.term.toLowerCase())))

  const links: Array<[number, number]> = []
  for (let i = 0; i < shown.length; i++) {
    for (let j = i + 1; j < shown.length; j++) {
      if (paras.some((_, p) => hit[i]![p] && hit[j]![p])) links.push([i, j])
    }
  }

  const W = 250, H = 104, cx = 125, cy = 52, r = 31
  const pos = shown.map((_, i) => {
    const a = (i / shown.length) * Math.PI * 2 - Math.PI / 2
    return { x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r, a }
  })

  const edges = links.map(([i, j]) =>
    `<line x1="${pos[i]!.x.toFixed(1)}" y1="${pos[i]!.y.toFixed(1)}"
       x2="${pos[j]!.x.toFixed(1)}" y2="${pos[j]!.y.toFixed(1)}"
       stroke="${BOLT_VIOLET}" stroke-width="0.35" stroke-opacity="0.45"/>`).join('')

  const nodes = shown.map((t, i) => {
    const p = pos[i]!
    const c = Math.cos(p.a)
    const anchor = c > 0.25 ? 'start' : c < -0.25 ? 'end' : 'middle'
    const lx = p.x + c * 5.5
    const ly = p.y + Math.sin(p.a) * 5.5 + (Math.abs(c) > 0.25 ? 1.2 : Math.sin(p.a) > 0 ? 3.4 : -1.4)
    const label = t.term.length > 22 ? `${t.term.slice(0, 21)}…` : t.term
    return `<g>
      <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="2.2"
        fill="#fff" stroke="${BOLT_VIOLET}" stroke-width="0.7"/>
      <text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" font-size="4.1" text-anchor="${anchor}"
        font-family="${BODY_STACK}" fill="${INK_SECONDARY}">${esc(label)}</text>
    </g>`
  }).join('')

  const caption = links.length > 0
    ? `Each circle is a term this lesson defines. A line means the two appear in the same
       paragraph of the explanation — they were introduced together. It does not mean one
       causes, contains or comes before the other; the lesson did not say that, so neither
       does this.`
    : `Each circle is a term this lesson defines. There are no lines because no two of them
       share a paragraph — this lesson introduces its vocabulary one idea at a time.`

  return `<figure class="diagram">
  <svg viewBox="0 0 ${W} ${H}" width="100%" role="img"
    aria-label="Key terms of ${esc(str(lesson.title))} and the paragraphs they share">
    ${edges}${nodes}
  </svg>
  <figcaption>${caption}</figcaption>
</figure>`
}

/**
 * Which terms the quiz names.
 *
 * Deterministic to the letter: a dot is a term whose text occurs in the
 * question or one of its options. It is a map of the quiz's surface, not of
 * what the quiz understands — the caption has to say that, because a learner
 * who reads an empty column as "not examined" will skip the term.
 */
export function quizCoverage(course: Course, lesson: Lesson): string {
  const questions = arr<QuizQuestion>(lesson.quiz?.questions)
  const terms = termsOf(course, lesson).slice(0, 8)
  if (questions.length === 0 || terms.length < 2) return ''

  const rows = questions.length
  const labelH = 34
  const rowH = 8
  const H = labelH + rows * rowH + 4
  const left = 16
  // Spread across the width rather than bunching at the left margin: a lesson
  // with four terms was drawing a grid in the first third of the page with two
  // thirds of white beside it, which reads as a cropped figure.
  const colW = Math.min(40, (250 - left - 6) / terms.length)

  const cols = terms.map((t, i) => {
    const x = left + colW * (i + 0.5)
    const label = t.term.length > 17 ? `${t.term.slice(0, 16)}…` : t.term
    return `<text x="${x.toFixed(1)}" y="${labelH - 4}" font-size="3.9" text-anchor="start"
      font-family="${BODY_STACK}" fill="${INK_SECONDARY}"
      transform="rotate(-52 ${x.toFixed(1)} ${labelH - 4})">${esc(label)}</text>`
  }).join('')

  const cells = questions.map((q, r) => {
    const y = labelH + r * rowH + rowH / 2
    const hay = `${str(q.question)} ${arr<string>(q.options).join(' ')}`.toLowerCase()
    const dots = terms.map((t, i) => {
      const x = left + colW * (i + 0.5)
      return hay.includes(t.term.toLowerCase())
        ? `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="1.7" fill="${BOLT_VIOLET}"/>`
        : `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="1.7" fill="none"
             stroke="${BORDER_LIGHT}" stroke-width="0.4"/>`
    }).join('')
    return `<g>
      <line x1="${left - 3}" y1="${(y + rowH / 2).toFixed(1)}" x2="${(left + colW * terms.length).toFixed(1)}"
        y2="${(y + rowH / 2).toFixed(1)}" stroke="${BORDER_LIGHT}" stroke-width="0.3"/>
      <text x="0" y="${(y + 1.4).toFixed(1)}" font-size="4" font-family="${BODY_STACK}"
        fill="${INK_TERTIARY}">Q${r + 1}</text>
      ${dots}
    </g>`
  }).join('')

  return `<figure class="diagram">
  <svg viewBox="0 0 250 ${H}" width="100%" role="img"
    aria-label="Which key terms each quiz question names">
    ${cols}${cells}
  </svg>
  <figcaption>A filled dot means the question or one of its answers uses that term word for
    word. An empty dot means it does not — which is not the same as the idea going untested,
    because a question can examine a concept without naming it.</figcaption>
</figure>`
}

// ── Sections ─────────────────────────────────────────────────────────────────

interface Section { title: string; lede: string; body: string }

const absent = (what: string): string =>
  `<p class="absent">${esc(what)} It is written the first time the lesson is opened, `
  + 'so this section is empty rather than filled in here.</p>'

function coverPage(doc: LessonDoc, generatedAt: string): string {
  const { course, lesson } = doc
  const lessons = arr<Lesson>(course.lessons)
  const n = (lesson.order ?? 0) + 1
  const passed = lessons.filter((l) => l.status === 'passed').length
  const best = typeof lesson.bestScore === 'number' ? lesson.bestScore : null

  return `<div class="cover">
    <div class="brandline">${boltMark(26)}<span class="name">FlowAgent</span>
      <span class="sub">Flow Academy</span></div>
    <div class="hr-dark"></div>
    <div class="kicker">${esc(str(course.title) || 'Course')} · Lesson ${n}${
  lessons.length ? ` of ${lessons.length}` : ''}</div>
    <h1>${esc(str(lesson.title) || 'Lesson')}</h1>
    ${str(lesson.summary) ? `<p class="standfirst">${esc(str(lesson.summary))}</p>` : ''}
    <div class="score-box">
      <div class="k">Your best score</div>
      <div class="v">${best === null ? '—' : `${best}<span style="font-size:11pt;color:${TEXT_TERTIARY}">%</span>`}</div>
      ${lessons.length ? `<div class="k" style="margin-top:4mm">Course progress</div>
        <div class="v">${passed}<span style="font-size:11pt;color:${TEXT_TERTIARY}"> / ${lessons.length} passed</span></div>` : ''}
    </div>
    <div class="meta">
      <div><div class="k">Topic</div><div class="v">${esc(str(course.topic) || '—')}</div></div>
      <div><div class="k">Course started</div><div class="v">${esc(dateOf(course.createdAt))}</div></div>
      <div><div class="k">Last attempt</div><div class="v">${esc(dateOf(lesson.lastAttemptAt))}</div></div>
      <div><div class="k">Exported</div><div class="v">${esc(generatedAt)}</div></div>
    </div>
  </div>`
}

/** What the lesson set out to teach, and where it sits. */
function teaches(doc: LessonDoc): Section {
  const { course, lesson } = doc
  const objectives = arr<string>(lesson.objectives).map(str).filter(Boolean)
  const goal = str(course.goal)

  return {
    title: 'What this lesson teaches',
    lede: str(lesson.summary),
    body: `${objectives.length
      ? `<div class="callout">${icon('target', 4.6, ACCENT_ON_LIGHT)}
        <div><span class="callout-k">By the end of this lesson</span>
        <ul class="objectives">${objectives.map((o) => `<li>${rich(o)}</li>`).join('')}</ul></div></div>`
      : '<p class="absent">This lesson records no objectives of its own.</p>'}
    ${goal ? `<p class="goal"><span class="callout-k">The goal you gave the course</span>${rich(goal)}</p>` : ''}
    ${courseTrack(course, lesson)}`,
  }
}

/** The lesson body, as written, with its code set as code. */
function theLesson(doc: LessonDoc): Section {
  const { course, lesson } = doc
  const body = str(lesson.explanation)
  if (!body) {
    return {
      title: 'The lesson',
      lede: '',
      body: absent('This lesson has no explanation yet.'),
    }
  }
  const terms = termsOf(course, lesson).map((t) => t.term)
  const html = segments(body).map((s) => s.type === 'code'
    ? `<pre>${esc(s.content)}</pre>`
    : `<p>${markTerms(rich(s.content), terms)}</p>`).join('')

  return { title: 'The lesson', lede: '', body: `<div class="prose">${html}</div>` }
}

/** The vocabulary, and the map of which terms travel together. */
function ideas(doc: LessonDoc): Section | null {
  const { course, lesson } = doc
  const terms = termsOf(course, lesson)
  if (terms.length === 0) return null

  const defined = terms.filter((t) => t.definition)
  const table = defined.length
    ? `<table class="kv">${defined.map((t) =>
      `<tr><th>${esc(t.term)}</th><td>${rich(t.definition)}</td></tr>`).join('')}</table>`
    : `<div class="addresses">${terms.map((t) =>
      `<span class="pill">${esc(t.term)}</span>`).join('')}</div>
       <p class="absent">These are the course's key words that appear in this lesson. The lesson
       itself did not define them, so no definitions are printed here.</p>`

  return {
    title: 'How the ideas connect',
    lede: `${terms.length} term${terms.length === 1 ? '' : 's'} this lesson treats as vocabulary.`,
    body: `${conceptMap(course, lesson)}${table}`,
  }
}

/** The worked examples, each with its code where there is any. */
function examples(doc: LessonDoc): Section | null {
  const raw = arr<unknown>(doc.lesson.examples)
  if (raw.length === 0) return null

  const cards = raw.map((ex, i) => {
    let description = ''
    let code = ''
    let language = ''

    if (ex && typeof ex === 'object') {
      const o = ex as LessonExample
      description = str(o.description).replace(/^Example\s+\d+[:.]\s*/i, '')
      code = str(o.code)
      language = str(o.language)
    } else {
      // Older lessons stored an example as one string with the code inside it.
      const segs = segments(String(ex ?? ''))
      description = segs.filter((s) => s.type === 'prose').map((s) => s.content).join(' ')
      code = segs.filter((s) => s.type === 'code').map((s) => s.content).join('\n\n')
    }
    if (!description && !code) return ''

    return `<div class="example">
      <div class="example-h"><span class="example-n">Example ${i + 1}</span>
        ${language ? `<span class="tag">${esc(language)}</span>` : ''}</div>
      ${description ? `<p class="example-d">${rich(description)}</p>` : ''}
      ${code ? `<pre>${esc(code)}</pre>` : ''}
    </div>`
  }).filter(Boolean).join('')

  if (!cards) return null
  return {
    title: 'Worked examples',
    lede: 'The scenarios the lesson uses to show the idea at work.',
    body: cards,
  }
}

/** The recap, then the questions — without their answers. */
function recapAndQuiz(doc: LessonDoc): Section | null {
  const { course, lesson } = doc
  const recap = str(lesson.recap)
  const questions = arr<QuizQuestion>(lesson.quiz?.questions)
  if (!recap && questions.length === 0) return null

  const pass = lesson.quiz?.passingScore ?? 70
  const qs = questions.map((q, i) => `<div class="q">
    <div class="q-h"><span class="q-n">${i + 1}</span>${rich(str(q.question))}</div>
    <ol class="q-o">${arr<string>(q.options).map((o) =>
    `<li>${rich(str(o))}</li>`).join('')}</ol>
  </div>`).join('')

  return {
    title: 'Recap, and check yourself',
    lede: questions.length
      ? `${questions.length} question${questions.length === 1 ? '' : 's'}. ${pass}% to pass — `
        + 'and the rest of the course stays open either way.'
      : '',
    body: `${recap ? `<div class="note"><span class="note-k">Quick recap</span>${rich(recap)}</div>` : ''}
    ${questions.length
      ? `${qs}${quizCoverage(course, lesson)}`
      : absent('This lesson has no quiz yet.')}`,
  }
}

/** The answers, on their own page, so the questions can be attempted first. */
function answerKey(doc: LessonDoc): Section | null {
  const questions = arr<QuizQuestion>(doc.lesson.quiz?.questions)
  if (questions.length === 0) return null

  const rows = questions.map((q, i) => {
    const options = arr<string>(q.options)
    const at = typeof q.correctIndex === 'number' ? q.correctIndex : -1
    const answer = options[at] ?? ''
    return `<div class="a">
      <div class="a-h"><span class="q-n">${i + 1}</span>${rich(str(q.question))}</div>
      <div class="a-v">${icon('check', 4.2, TEAL_ON_LIGHT)}
        <span>${answer ? rich(answer) : '<span class="dim">This question records no answer.</span>'}</span></div>
      ${str(q.explanation) ? `<p class="a-w">${rich(str(q.explanation))}</p>` : ''}
    </div>`
  }).join('')

  return {
    title: 'Answer key',
    lede: 'Last, on purpose — the questions are worth attempting before these are read.',
    body: rows,
  }
}

// ── The document ─────────────────────────────────────────────────────────────

export function renderLessonHtml(
  doc: LessonDoc,
  generatedAt = new Date().toISOString().slice(0, 10),
): string {
  const font = flowAgentFontFace()
  const sections = [
    teaches(doc), theLesson(doc), ideas(doc), examples(doc), recapAndQuiz(doc), answerKey(doc),
  ].filter((s): s is Section => s !== null)

  const head = (n: number, s: Section): string =>
    `<div class="sec-head"><div class="sec-n">${String(n).padStart(2, '0')}</div>`
    + `<h1 class="page-title">${esc(s.title)}</h1></div>`
    + (s.lede ? `<p class="page-lede">${rich(s.lede)}</p>` : '')

  return `<!doctype html><html><head><meta charset="utf-8"><style>
${font.css}
@page { size: 297mm 210mm; margin: 15mm 20mm 14mm; }
@page cover { margin: 0; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
body { font-family: ${BODY_STACK}; color: ${INK}; font-size: 9.9pt; line-height: 1.62;
  background: #fff; }

.cover { page: cover; break-after: page; width: 297mm; height: 210mm;
  background: ${CANVAS}; color: ${TEXT_PRIMARY}; padding: 18mm 22mm;
  position: relative; overflow: hidden; }
.cover::before { content: ''; position: absolute; top: -70mm; right: -50mm;
  width: 190mm; height: 190mm; border-radius: 50%;
  background: radial-gradient(circle, rgba(134,59,255,.30) 0%, rgba(134,59,255,0) 68%); }
.cover > * { position: relative; }
.brandline { display: flex; align-items: center; gap: 3.5mm; }
.brandline .name { font-family: ${HEADING_STACK}; font-weight: 600; font-size: 13pt;
  letter-spacing: -.01em; color: #fff; }
.brandline .sub { font-size: 8pt; color: ${TEXT_TERTIARY}; margin-left: auto;
  letter-spacing: .16em; text-transform: uppercase; }
.hr-dark { height: 1px; background: ${BORDER_DARK}; margin: 5mm 0 0; }
.kicker { font-size: 7.5pt; letter-spacing: .26em; text-transform: uppercase;
  color: ${TEXT_SECONDARY}; font-weight: 600; margin: 24mm 0 5mm; }
.cover h1 { font-family: ${HEADING_STACK}; font-weight: 600; font-size: 38pt;
  line-height: 1.04; letter-spacing: -.025em; margin: 0 0 6mm; color: #fff; max-width: 170mm; }
.standfirst { font-size: 10.5pt; line-height: 1.65; color: ${TEXT_SECONDARY};
  max-width: 155mm; margin: 0; }
.score-box { position: absolute; top: 50mm; right: 22mm; width: 62mm;
  border: 1px solid ${BORDER_DARK}; background: rgba(255,255,255,.04); padding: 6mm; }
.score-box .k { font-size: 7.1pt; letter-spacing: .2em; text-transform: uppercase;
  color: ${TEXT_TERTIARY}; font-weight: 600; }
.score-box .v { font-family: ${HEADING_STACK}; font-weight: 600; font-size: 26pt;
  line-height: 1.1; margin-top: 2mm; color: #fff; letter-spacing: -.02em; }
.cover .meta { position: absolute; left: 22mm; right: 22mm; bottom: 16mm;
  display: grid; grid-template-columns: repeat(4, 1fr); }
.cover .meta > div { border-left: 1px solid ${BORDER_DARK}; padding: 0 4mm; }
.cover .meta > div:first-child { border-left: 0; padding-left: 0; }
.cover .meta .k { font-size: 7.1pt; letter-spacing: .18em; text-transform: uppercase;
  color: ${TEXT_TERTIARY}; font-weight: 600; }
.cover .meta .v { font-size: 9.5pt; margin-top: 1.5mm; color: ${TEXT_PRIMARY};
  word-break: break-word; }

section { break-before: page; }
.sec-head { display: flex; align-items: baseline; gap: 4mm; break-after: avoid; }
.sec-n { font-family: ${HEADING_STACK}; font-weight: 600; font-size: 11pt;
  color: ${INK_TERTIARY}; letter-spacing: .04em; }
h1.page-title { font-family: ${HEADING_STACK}; font-weight: 600; font-size: 26pt;
  letter-spacing: -.025em; margin: 0 0 2mm; break-after: avoid; }
.page-lede { font-size: 10.5pt; color: ${INK_SECONDARY}; max-width: 175mm; margin: 0 0 7mm;
  break-after: avoid; break-inside: avoid; }
.absent { font-size: 10pt; color: ${INK_TERTIARY}; border-left: 2px solid ${BORDER_LIGHT};
  padding-left: 4mm; max-width: 170mm; }
.dim { color: ${INK_TERTIARY}; }

/* The body sets narrower than the page. 175mm of 10pt prose on a landscape
   sheet is about 110 characters a line, which is roughly twice what anyone
   reads comfortably; the figures take the width instead. */
.prose { max-width: 168mm; }
.prose p { margin: 0 0 4mm; font-size: 10.5pt; line-height: 1.72; }
.term { border-bottom: 0.4mm dotted ${BOLT_VIOLET}; }
code { font-family: ${MONO_STACK}; font-size: 9.2pt; background: ${WASH};
  padding: 0.3mm 1mm; border-radius: 0.6mm; }
pre { font-family: ${MONO_STACK}; background: ${WASH}; padding: 3.5mm 4mm; font-size: 8.6pt;
  line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; margin: 0 0 4mm;
  border-left: 2px solid ${BORDER_LIGHT}; max-width: 175mm; break-inside: avoid; }

.callout { display: flex; gap: 3mm; background: ${WASH}; padding: 4mm; border-radius: 1mm;
  max-width: 175mm; break-inside: avoid; margin: 0 0 6mm; }
.callout-k, .note-k { display: block; font-size: 7.1pt; letter-spacing: .18em;
  text-transform: uppercase; color: ${INK_TERTIARY}; font-weight: 600; margin-bottom: 1.5mm; }
.note { background: ${WASH}; padding: 4mm 5mm; margin: 0 0 6mm; break-inside: avoid;
  max-width: 175mm; font-size: 10.2pt; }
ul.objectives { margin: 0; padding-left: 4mm; }
ul.objectives li { margin: 0 0 1.4mm; }
.goal { max-width: 175mm; margin: 0 0 6mm; font-size: 9.8pt; color: ${INK_SECONDARY}; }

table.kv { border-collapse: collapse; width: 100%; max-width: 205mm; font-size: 9.6pt;
  margin: 0 0 6mm; }
table.kv th { text-align: left; width: 42mm; vertical-align: top; padding: 2.4mm 4mm 2.4mm 0;
  color: ${INK}; font-size: 9.6pt; border-bottom: 1px solid ${BORDER_LIGHT}; font-weight: 600; }
table.kv td { padding: 2.4mm 0; border-bottom: 1px solid ${BORDER_LIGHT}; vertical-align: top;
  color: ${INK_SECONDARY}; }
table.kv tr { break-inside: avoid; }
.addresses { display: flex; flex-wrap: wrap; gap: 2mm; margin: 0 0 4mm; }
.pill { font-size: 8.6pt; background: ${WASH}; padding: 1.2mm 2.5mm; border-radius: 1mm;
  color: ${INK_SECONDARY}; }

.diagram { margin: 0 0 8mm; break-inside: avoid; }
.diagram figcaption { font-size: 8.4pt; color: ${INK_TERTIARY}; margin-top: 2.5mm;
  max-width: 190mm; line-height: 1.5; }

.example { border-top: 1px solid ${BORDER_LIGHT}; padding: 4mm 0; break-inside: avoid;
  max-width: 205mm; }
.example-h { display: flex; align-items: baseline; gap: 3mm; margin-bottom: 2mm; }
.example-n { font-family: ${HEADING_STACK}; font-weight: 600; font-size: 10.5pt;
  color: ${INK_TERTIARY}; }
.tag { font-size: 7.4pt; letter-spacing: .14em; text-transform: uppercase;
  color: ${BOLT_VIOLET}; border: 1px solid ${BOLT_VIOLET}; padding: .6mm 2mm; }
.example-d { margin: 0 0 3mm; font-size: 10.2pt; max-width: 168mm; }

.q, .a { break-inside: avoid; max-width: 190mm; padding: 3.5mm 0;
  border-top: 1px solid ${BORDER_LIGHT}; }
.q-h, .a-h { display: flex; gap: 3mm; font-size: 10.4pt; font-weight: 600; }
.q-n { font-family: ${HEADING_STACK}; font-weight: 600; color: ${INK_TERTIARY};
  min-width: 6mm; }
ol.q-o { margin: 2mm 0 0 9mm; padding-left: 4mm; font-size: 9.9pt; color: ${INK_SECONDARY}; }
ol.q-o li { margin: 0 0 1.2mm; }
.a-v { display: flex; gap: 2.5mm; align-items: flex-start; margin: 2.5mm 0 0 9mm;
  font-size: 10.2pt; color: ${TEAL_ON_LIGHT}; font-weight: 600; }
.a-w { margin: 2mm 0 0 9mm; font-size: 9.6pt; color: ${INK_SECONDARY}; max-width: 170mm;
  font-weight: 400; }
</style></head><body>
${coverPage(doc, generatedAt)}
${sections.map((s, i) => `<section>${head(i + 1, s)}${s.body}</section>`).join('\n')}
</body></html>`
}

/**
 * The running header and footer.
 *
 * Same construction as the repository report's and the sprint's. The page
 * number earns its place here: a lesson gets printed, stapled and read on a
 * train, and the answer key is worth being able to find.
 */
function runningChrome(doc: LessonDoc, generatedAt: string): { header: string; footer: string } {
  const bar = 'font-family:-apple-system,Segoe UI,Roboto,sans-serif;width:100%;'
    + 'padding:0 20mm;box-sizing:border-box;display:flex;justify-content:space-between;'
  const caps = 'font-size:6.2pt;letter-spacing:.16em;text-transform:uppercase;color:#8b90a0;'
  const n = (doc.lesson.order ?? 0) + 1

  return {
    header: `<div style="${bar}align-items:flex-end;height:11mm;">
      <span style="${caps}">${esc(str(doc.course.title))} / Lesson ${n} · ${esc(str(doc.lesson.title))}</span>
      <span style="${caps}">Flow Academy · written by Flow AI, not reviewed by a teacher</span>
    </div>`,
    footer: `<div style="${bar}align-items:flex-start;height:9mm;font-size:6.6pt;color:#8b90a0;">
      <span>Prepared by FlowAgent · ${esc(generatedAt)}</span>
      <span>page <span class="pageNumber"></span> of <span class="totalPages"></span></span>
    </div>`,
  }
}

/**
 * The lesson, as a PDF.
 *
 * `stamp` rather than the clock, so exporting an unchanged lesson twice gives
 * the same bytes — the property the repository report's tests pin, and what
 * lets a reader tell a re-export from a re-generated lesson.
 */
export async function renderLessonPdf(
  doc: LessonDoc,
  o: { stamp?: Date } = {},
): Promise<Buffer> {
  const stamp = o.stamp
    ?? new Date(str(doc.lesson.lastAttemptAt) || str(doc.course.createdAt) || 0)
  const generatedAt = dateOf(stamp.toISOString())
  const html = renderLessonHtml(doc, generatedAt)
  const title = `${str(doc.lesson.title) || 'Lesson'} — ${str(doc.course.title) || 'Flow Academy'}`

  return htmlToPdf(html, {
    stamp,
    title,
    subject: 'Flow Academy lesson — generated by Flow AI',
    running: {
      ...runningChrome(doc, generatedAt),
      // Chromium draws these templates inside its own margins and ignores the
      // CSS `@page` margin once `running` is set, so the numbers live here.
      margin: { top: '20mm', right: '20mm', bottom: '17mm', left: '20mm' },
    },
  })
}
