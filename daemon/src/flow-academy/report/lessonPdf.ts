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
// ── The figures are about the subject, and still derived ─────────────────────
//
// They live in `topicFigures.ts`. The first set described this document — which
// lessons existed, which words shared a paragraph — and taught nobody anything;
// a reader studying cessions needs a picture of a cession. What replaced them
// is built from the lesson's own terms, in the lesson's own order, with the
// lesson's own definitions, illustrated with Lucide artwork matched by keyword.
// Nothing asks a model for a drawing: a picture a reader cannot check is worse
// than none in a document somebody studies from, because it gets believed.
//
// Every caption still says what its figure was built from, so the claim travels
// with the picture when the page is photocopied.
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
import {
  conceptFlow, courseTrack, iconFor, iconSvg, FIGURE_CSS,
  procedureFigure, pitfallFigure, checklistFigure, PRACTICAL_FIGURE_CSS,
} from './topicFigures.js'
import {
  illustrationFor, illustrationForSection, illustrationSvg, ILLUSTRATION_CSS,
} from './illustrations.js'
import { oneLine } from './oneLine.js'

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
  // The practical half, generated in its own request. Absent on lessons written
  // before it existed, which is why every figure below returns '' for nothing.
  steps?: unknown
  pitfalls?: unknown
  checklist?: unknown
  takeaways?: unknown
  // The study material, generated alongside the practical half.
  termDetails?: unknown
  questions?: unknown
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
 * The first mention of each key term, marked — and reported.
 *
 * On screen a term carries a dashed underline and gives up its definition on
 * hover. Paper has no hover, and the first version of this document printed the
 * underline anyway: a reader met an underlined word, learned that it mattered,
 * and was told nothing else. A mark that raises a question it does not answer
 * is worse than no mark.
 *
 * So it returns which terms it marked, and the caller sets each definition in
 * the margin beside the paragraph that introduced it. `pending` is shared
 * across the whole body so a term is marked at its first appearance and left
 * alone afterwards — the note belongs where the reader first meets the word,
 * not on every page that repeats it.
 *
 * It walks tags rather than running a replace over the whole string, so a term
 * that also appears in a class name or inside a code span is left alone.
 */
function markTerms(html: string, pending: Set<string>): { html: string; marked: string[] } {
  if (pending.size === 0) return { html, marked: [] }
  const marked: string[] = []
  let inCode = 0

  const out = html.split(/(<[^>]+>)/).map((part) => {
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
      marked.push(term)
    }
    return text
  }).join('')

  return { html: out, marked }
}

const dateOf = (v: unknown): string => {
  const d = v ? new Date(String(v)) : null
  return d && !Number.isNaN(d.getTime()) ? d.toISOString().slice(0, 10) : '—'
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


// ── Figures ──────────────────────────────────────────────────────────────────
//
// They live in `topicFigures.ts` and they are about the subject rather than
// about this document. The set that used to be here — a ring of which words
// shared a paragraph, a grid of which words a quiz named — was checkable and
// taught nobody anything: a reader studying cessions needs a picture of a
// cession, not a fact about paragraph two.

export { courseTrack, conceptFlow, courseMap, iconFor, iconSvg } from './topicFigures.js'


// ── Sections ─────────────────────────────────────────────────────────────────

/**
 * `slug` is the stable name a person aims artwork at.
 *
 * Titles are prose and will be reworded — "Recap, and check yourself" could
 * become something else tomorrow and every filename chosen for it would quietly
 * stop matching. A slug is part of the contract instead: `section-recap.svg`
 * keeps working whatever the heading above it says.
 */
interface Section { slug: string; title: string; lede: string; body: string }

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
      <div><div class="k">Topic</div><div class="v">${esc(oneLine(course.topic, 150) || '—')}</div></div>
      <div><div class="k">Course started</div><div class="v">${esc(dateOf(course.createdAt))}</div></div>
      <div><div class="k">Last attempt</div><div class="v">${esc(dateOf(lesson.lastAttemptAt))}</div></div>
      <div><div class="k">Exported</div><div class="v">${esc(generatedAt)}</div></div>
    </div>
  </div>`
}

/** What the lesson set out to teach, and where it sits. */
// ── Blocks ───────────────────────────────────────────────────────────────────
//
// Each returns the content of one part of a lesson and nothing around it — no
// heading, no page break. A single-lesson export gives each block a page of its
// own; a whole-course export runs them together under one heading per lesson.
// Keeping the content here and the chrome at the call site is what stops the
// two documents drifting into saying different things about the same lesson.

/** What the lesson set out to teach. */
export function objectivesBlock(lesson: Lesson): string {
  const objectives = arr<string>(lesson.objectives).map(str).filter(Boolean)
  if (objectives.length === 0) {
    return '<p class="absent">This lesson records no objectives of its own.</p>'
  }
  return `<div class="callout">${iconSvg('target', 4.6, ACCENT_ON_LIGHT)}
    <div><span class="callout-k">By the end of this lesson</span>
    <ul class="objectives">${objectives.map((o) => `<li>${rich(o)}</li>`).join('')}</ul></div></div>`
}

/**
 * The lesson body, as written, with its code set as code and its vocabulary
 * defined in the margin.
 *
 * The prose keeps to a readable measure and the definitions take the space
 * beside it — which is why the body is set narrow on a landscape page in the
 * first place. A term is defined once, next to the paragraph that introduces
 * it, so a reader never has to hold an unexplained word until a later page.
 *
 * Only terms the lesson actually defined are marked. Underlining a word this
 * document cannot explain would put the reader back where they started.
 */
export function bodyBlock(course: Course, lesson: Lesson): string {
  const body = str(lesson.explanation)
  if (!body) return absent('This lesson has no explanation yet.')

  const defined = termsOf(course, lesson).filter((t) => t.definition)
  const byKey = new Map(defined.map((t) => [t.term.toLowerCase(), t]))
  const pending = new Set(byKey.keys())

  const rows = segments(body).map((s) => {
    if (s.type === 'code') return `<div class="para code"><pre>${esc(s.content)}</pre></div>`

    const { html, marked } = markTerms(rich(s.content), pending)
    // Down the margin in the order the sentence uses them. `markTerms` works
    // longest-first so a short term is not matched inside a longer one, which
    // left a paragraph reading "a trigger … a verifier" beside notes that read
    // verifier, trigger.
    const here = s.content.toLowerCase()
    const notes = [...marked].sort((a, b) => here.indexOf(a) - here.indexOf(b)).map((key) => {
      const t = byKey.get(key)!
      return `<div class="sidenote">
        <div class="sidenote-t">${iconSvg(iconFor(t.term, t.definition), 3.6, BOLT_VIOLET)}
          <span>${esc(t.term)}</span></div>
        <div class="sidenote-d">${esc(t.definition)}</div>
      </div>`
    }).join('')

    return `<div class="para"><p>${html}</p><aside>${notes}</aside></div>`
  }).join('')

  return `<div class="prose">${rows}</div>`
}

/** The vocabulary, and the map of which terms travel together. */
export function ideasBlock(course: Course, lesson: Lesson): string {
  const terms = termsOf(course, lesson)
  if (terms.length === 0) return ''

  const flow = conceptFlow(terms, str(lesson.explanation))
  const defined = terms.filter((t) => t.definition)

  // The flow already carries each term with its definition. Printing the table
  // underneath as well said everything twice on one page — so the table is the
  // fallback for when the figure could not be drawn, not its companion.
  if (flow) {
    const rest = defined.filter((t) => !flow.includes(`>${esc(t.term)}<`))
    return flow + (rest.length
      ? `<table class="kv">${rest.map((t) =>
        `<tr><th>${esc(t.term)}</th><td>${rich(t.definition)}</td></tr>`).join('')}</table>`
      : '')
  }

  return defined.length
    ? `<table class="kv">${defined.map((t) =>
      `<tr><th>${esc(t.term)}</th><td>${rich(t.definition)}</td></tr>`).join('')}</table>`
    : `<div class="addresses">${terms.map((t) =>
      `<span class="pill">${esc(t.term)}</span>`).join('')}</div>
       <p class="absent">These are the course's key words that appear in this lesson. The lesson
       itself did not define them, so no definitions are printed here.</p>`
}

/**
 * The practical half: how to do it, what goes wrong, and what to check.
 *
 * Each figure is drawn only when the lesson has that kind of content, so a
 * lesson that is purely conceptual prints no empty procedure — and one written
 * before these sections existed prints exactly what it printed before.
 */
export function practiceBlock(lesson: Lesson): string {
  const parts = [
    { heading: 'How to do it', body: procedureFigure(lesson.steps) },
    { heading: 'What usually goes wrong', body: pitfallFigure(lesson.pitfalls) },
    { heading: 'Before you call it done', body: checklistFigure(lesson.checklist) },
  ].filter((p) => p.body)

  if (parts.length === 0) return ''

  return parts.map((p) =>
    `<h3 class="sub">${esc(p.heading)}</h3>${p.body}`).join('')
}

/** What to carry away, in the lesson's own words. */
export function takeawayBlock(lesson: Lesson): string {
  const items = Array.isArray(lesson.takeaways)
    ? lesson.takeaways.map(str).filter(Boolean).slice(0, 3)
    : []
  if (items.length === 0) return ''
  return `<div class="note"><span class="note-k">Worth remembering</span>
    <ul class="take">${items.map((t) => `<li>${rich(t)}</li>`).join('')}</ul></div>`
}

/** The recap, on its own. */
export function recapBlock(lesson: Lesson): string {
  const recap = str(lesson.recap)
  return recap ? `<div class="note"><span class="note-k">Quick recap</span>${rich(recap)}</div>` : ''
}

// ── Sections of the single-lesson document ───────────────────────────────────

function teaches(doc: LessonDoc): Section {
  const { course, lesson } = doc
  const goal = str(course.goal)
  return {
    slug: 'teaches',
    title: 'What this lesson teaches',
    lede: str(lesson.summary),
    body: `${objectivesBlock(lesson)}
    ${goal ? `<p class="goal"><span class="callout-k">The goal you gave the course</span>${rich(goal)}</p>` : ''}
    ${courseTrack(course, lesson)}`,
  }
}

function theLesson(doc: LessonDoc): Section {
  return { slug: 'lesson', title: 'The lesson', lede: '', body: bodyBlock(doc.course, doc.lesson) }
}

function ideas(doc: LessonDoc): Section | null {
  const terms = termsOf(doc.course, doc.lesson)
  if (terms.length === 0) return null
  return {
    slug: 'ideas',
    title: 'How the ideas connect',
    lede: `${terms.length} term${terms.length === 1 ? '' : 's'} this lesson treats as vocabulary.`,
    body: ideasBlock(doc.course, doc.lesson) + termDetailBlock(doc.course, doc.lesson),
  }
}

/** The worked examples, each with its code where there is any. */
export function examplesBlock(lesson: Lesson): string {
  const raw = arr<unknown>(lesson.examples)
  if (raw.length === 0) return ''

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

  return cards
}

/**
 * Each term explained for somebody who has not met the subject.
 *
 * The glossary line stays — it is the quick pin-down, and a reader scanning for
 * a word wants it. Underneath it goes the paragraph that actually teaches:
 * what the thing is, why it matters, what goes wrong without it. A definition
 * tells you which word to use; this tells you why anybody needed the word.
 *
 * Only terms the lesson defined get one. A deep dive on a term the lesson never
 * explained would be this document teaching something the lesson did not.
 */
export function termDetailBlock(course: Course, lesson: Lesson): string {
  const details = arr<{ term?: unknown; detail?: unknown }>(lesson.termDetails)
    .map((d) => ({ term: str(d?.term), detail: str(d?.detail) }))
    .filter((d) => d.term && d.detail)
  if (details.length === 0) return ''

  const known = new Map(termsOf(course, lesson).map((t) => [t.term.toLowerCase(), t]))

  const cards = details.map((d) => {
    const match = known.get(d.term.toLowerCase())
    const name = iconFor(d.term, match?.definition ?? '')
    return `<div class="deep">
      <div class="deep-h">
        <span class="deep-ico">${iconSvg(name, 5, BOLT_VIOLET)}</span>
        <span class="deep-t">${esc(match?.term ?? d.term)}</span>
      </div>
      ${match?.definition ? `<p class="deep-def">${rich(match.definition)}</p>` : ''}
      <p class="deep-d">${rich(d.detail)}</p>
    </div>`
  }).join('')

  return `<h3 class="sub">Each of these, in more detail</h3><div class="deeps">${cards}</div>`
}

/**
 * Questions worth sitting with, each with its answer.
 *
 * Not the quiz: the quiz checks recall and has one right option. These start
 * with why or what happens if, and they carry their answers because a question
 * with no answer, in a document nobody can ask, is a dead end rather than an
 * exercise.
 */
export function questionsBlock(lesson: Lesson): string {
  const questions = arr<{ question?: unknown; answer?: unknown }>(lesson.questions)
    .map((q) => ({ question: str(q?.question), answer: str(q?.answer) }))
    .filter((q) => q.question && q.answer)
  if (questions.length === 0) return ''

  const rows = questions.map((q, i) => `<div class="consider">
    <div class="consider-q"><span class="consider-n">${i + 1}</span>${rich(q.question)}</div>
    <div class="consider-a">${rich(q.answer)}</div>
  </div>`).join('')

  return `<h3 class="sub">Questions to consider</h3><div class="considers">${rows}</div>`
}

/**
 * Putting it to work: the procedure, the mistakes and the checks.
 *
 * Placed after the worked examples and before the recap, which is where it
 * belongs in the reading: you have seen the idea and seen it done, and now you
 * are the one doing it.
 */
function practiceSection(doc: LessonDoc): Section | null {
  const body = practiceBlock(doc.lesson)
  const takeaways = takeawayBlock(doc.lesson)
  const questions = questionsBlock(doc.lesson)
  if (!body && !takeaways && !questions) return null
  return {
    slug: 'practice',
    title: 'Putting it to work',
    lede: 'The steps, the mistakes and the checks this lesson names.',
    body: body + questions + takeaways,
  }
}

function examplesSection(doc: LessonDoc): Section | null {
  const cards = examplesBlock(doc.lesson)
  if (!cards) return null
  return {
    slug: 'examples',
    title: 'Worked examples',
    lede: 'The scenarios the lesson uses to show the idea at work.',
    body: cards,
  }
}

/** The recap, then the questions — without their answers. */
function recapAndQuiz(doc: LessonDoc): Section | null {
  const { course, lesson } = doc
  const recap = recapBlock(lesson)
  const questions = arr<QuizQuestion>(lesson.quiz?.questions)
  if (!recap && questions.length === 0) return null

  const pass = lesson.quiz?.passingScore ?? 70
  const qs = questions.map((q, i) => `<div class="q">
    <div class="q-h"><span class="q-n">${i + 1}</span>${rich(str(q.question))}</div>
    <ol class="q-o">${arr<string>(q.options).map((o) =>
    `<li>${rich(str(o))}</li>`).join('')}</ol>
  </div>`).join('')

  return {
    slug: 'recap',
    title: 'Recap, and check yourself',
    lede: questions.length
      ? `${questions.length} question${questions.length === 1 ? '' : 's'}. ${pass}% to pass — `
        + 'and the rest of the course stays open either way.'
      : '',
    body: `${recap}
    ${questions.length ? qs : absent('This lesson has no quiz yet.')}`,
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
      <div class="a-v">${iconSvg('circle-check', 4.2, TEAL_ON_LIGHT)}
        <span>${answer ? rich(answer) : '<span class="dim">This question records no answer.</span>'}</span></div>
      ${str(q.explanation) ? `<p class="a-w">${rich(str(q.explanation))}</p>` : ''}
    </div>`
  }).join('')

  return {
    slug: 'answers',
    title: 'Answer key',
    lede: 'Last, on purpose — the questions are worth attempting before these are read.',
    body: rows,
  }
}

// ── The document ─────────────────────────────────────────────────────────────

/**
 * The stylesheet both documents are set in.
 *
 * Shared rather than copied. A lesson exported on its own and the same lesson
 * inside its course have to look like one thing, and the surest way to make
 * them stop is to keep the rules in two files.
 */
export function documentCss(): string {
  return `${flowAgentFontFace().css}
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
/* Clamped as well as shortened. oneLine bounds what is written here, but the
   meta strip is positioned from the bottom of the page, so anything that
   outgrows its cell grows upward through the title — which is exactly what an
   entire pasted workshop plan did. Three lines and then it stops, whatever
   arrives. (No backticks in this comment: it lives inside a template literal,
   and one would end the string.) */
.cover .meta .v { font-size: 9.5pt; margin-top: 1.5mm; color: ${TEXT_PRIMARY};
  word-break: break-word; display: -webkit-box; -webkit-line-clamp: 3;
  -webkit-box-orient: vertical; overflow: hidden; }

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
   reads comfortably — and the space that buys is where the definitions go.
   Each paragraph is a row: prose on the left, the terms it introduces on the
   right, level with the sentence that used them. */
.para { display: grid; grid-template-columns: 168mm 1fr; gap: 7mm;
  align-items: start; break-inside: avoid; }
.para.code { break-inside: auto; }
.prose p { margin: 0 0 4mm; font-size: 10.5pt; line-height: 1.72; }
.term { border-bottom: 0.4mm dotted ${BOLT_VIOLET}; }
.sidenote { border-left: 0.5mm solid ${BOLT_VIOLET}; padding-left: 3mm;
  margin: 0 0 3.5mm; break-inside: avoid; }
.sidenote-t { display: flex; align-items: center; gap: 1.5mm;
  font-family: ${HEADING_STACK}; font-weight: 600; font-size: 9.2pt; color: ${INK}; }
.sidenote-d { font-size: 8.5pt; line-height: 1.5; color: ${INK_SECONDARY}; margin-top: 1mm; }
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

/* A whole-course export runs the parts of a lesson together under one heading
   rather than giving each a page, so the parts are marked by a rule instead of
   a break. Four lessons at six pages each is a document nobody carries. */
h2.block { font-family: ${HEADING_STACK}; font-weight: 600; font-size: 12pt; color: ${INK};
  margin: 8mm 0 3mm; padding-bottom: 1.5mm; border-bottom: 1px solid ${BORDER_LIGHT};
  max-width: 205mm; break-after: avoid; }
.lesson-state { font-size: 8.4pt; letter-spacing: .14em; text-transform: uppercase;
  color: ${INK_TERTIARY}; font-weight: 600; margin: 0 0 5mm; }
.lesson-state .passed { color: ${TEAL_ON_LIGHT}; }
  border-bottom: 1px solid ${BORDER_LIGHT}; break-inside: avoid; align-items: baseline; }
.toc-n { font-family: ${HEADING_STACK}; font-weight: 600; color: ${INK_TERTIARY}; }
.toc-t { font-size: 10.4pt; }
.toc-s { font-size: 9.2pt; color: ${INK_SECONDARY}; margin-top: 0.8mm; }
.toc-v { font-size: 8.6pt; color: ${INK_TERTIARY}; text-align: right; }
.toc-v.passed { color: ${TEAL_ON_LIGHT}; }
${FIGURE_CSS}
${PRACTICAL_FIGURE_CSS}
${ILLUSTRATION_CSS}
h3.sub { font-family: ${HEADING_STACK}; font-weight: 600; font-size: 10.5pt; color: ${INK};
  margin: 0 0 3mm; letter-spacing: -0.005em; }
h3.sub + .diagram { margin-top: 0; }
.diagram + h3.sub { margin-top: 7mm; }
ul.take { margin: 2mm 0 0; padding-left: 4.5mm; }
ul.take li { margin-bottom: 1.5mm; }

.deeps { display: flex; flex-direction: column; gap: 3mm; max-width: 175mm; }
.deep { border-left: 2px solid ${BORDER_LIGHT}; padding-left: 4mm; break-inside: avoid; }
.deep-h { display: flex; align-items: center; gap: 2mm; }
.deep-ico { line-height: 0; }
.deep-t { font-family: ${HEADING_STACK}; font-weight: 600; font-size: 10.5pt; color: ${INK}; }
.deep-def { font-size: 9pt; color: ${INK_TERTIARY}; margin: 1mm 0 0; font-style: italic; }
.deep-d { font-size: 9.6pt; color: ${INK_SECONDARY}; margin: 1.5mm 0 0; line-height: 1.55; }

.considers { display: flex; flex-direction: column; gap: 3mm; max-width: 175mm; }
.consider { break-inside: avoid; }
.consider-q { display: flex; gap: 2.5mm; font-family: ${HEADING_STACK}; font-weight: 600;
  font-size: 10pt; color: ${INK}; line-height: 1.4; }
.consider-n { flex: 0 0 auto; width: 5mm; height: 5mm; border-radius: 50%;
  border: 1px solid ${BOLT_VIOLET}; color: ${BOLT_VIOLET}; font-size: 8pt;
  display: flex; align-items: center; justify-content: center; }
.consider-a { font-size: 9.6pt; color: ${INK_SECONDARY}; margin: 1.5mm 0 0 7.5mm;
  line-height: 1.55; }`
}

/** A section heading and its lede, which travel together across a page break. */
export const sectionHead = (n: string, title: string, lede: string): string =>
  `<div class="sec-head"><div class="sec-n">${esc(n)}</div>`
  + `<h1 class="page-title">${esc(title)}</h1></div>`
  + (lede ? `<p class="page-lede">${rich(lede)}</p>` : '')

export function renderLessonHtml(
  doc: LessonDoc,
  generatedAt = new Date().toISOString().slice(0, 10),
): string {
  const sections = [
    teaches(doc), theLesson(doc), ideas(doc), examplesSection(doc),
    practiceSection(doc), recapAndQuiz(doc), answerKey(doc),
  ].filter((s): s is Section => s !== null)

  // ── Section artwork ──
  //
  // Decoration, and placed as decoration: under the heading, above the content,
  // never beside a term or a number. An empty folder means nothing drawn, which
  // is the ordinary case.
  //
  // ── Three ways a file can be aimed, in the order they are tried ──
  //
  // 1. `section-ideas.svg` — the section's slug. Exact, and immune to the
  //    heading being reworded later. This is how you art-direct every section:
  //    one file per slug and nothing is left to matching.
  // 2. `data-validation.svg` — words that appear in this section's own title or
  //    lede.
  // 3. The same, against the lesson and course titles — but only for the
  //    opening section, because those titles appear in every section's text and
  //    a file matching them would otherwise claim all seven.
  //
  // The order is what makes them work together. Without it a subject-named file
  // takes the first section and a section-named one never appears at all, which
  // is backwards: the more specific aim should win.
  //
  // There is no cap. Artwork on every section is a deliberate look, and whether
  // seven pictures read as landmarks or as wallpaper is a judgement about a
  // particular set of pictures — so it belongs to whoever chose them, expressed
  // by how many files they put in the folder.
  const used = new Set<string>()

  const opener = (s: Section, isFirst: boolean): string => {
    const found = illustrationForSection(s.slug)
      ?? illustrationFor(s.title, s.lede)
      ?? (isFirst ? illustrationFor(doc.lesson.title, doc.course.title) : null)

    // Each file once per document: the same picture twice reads as a mistake.
    if (!found || used.has(found.file)) return ''

    const html = illustrationSvg(found, 24)
    if (html) used.add(found.file)
    return html
  }

  return `<!doctype html><html><head><meta charset="utf-8"><style>
${documentCss()}
</style></head><body>
${coverPage(doc, generatedAt)}
${sections.map((s, i) => `<section>${
  sectionHead(String(i + 1).padStart(2, '0'), s.title, s.lede)}${opener(s, i === 0)}${s.body}</section>`)
  .join('\n')}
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
