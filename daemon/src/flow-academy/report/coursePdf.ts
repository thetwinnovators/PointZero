// daemon/src/flow-academy/report/coursePdf.ts
//
// A whole course, as the lesson plan somebody prints once and works through.
//
// ── What it is not ───────────────────────────────────────────────────────────
//
// It carries no quizzes and no answer keys. That is the point of it: a lesson
// plan is the material, and a reader going through four lessons on paper is
// reading, not being examined. The quizzes stay in the app, where they can be
// marked and where a score means something — printed, they are an answer sheet
// sitting two pages from the questions.
//
// ── Why it is not six pages a lesson ─────────────────────────────────────────
//
// The single-lesson export gives each part its own page, which suits a document
// about one lesson. Doing that here would turn a four-lesson course into
// twenty-odd landscape pages, and a lesson plan nobody prints is not a lesson
// plan. So a lesson is one section that flows: objectives, body, vocabulary,
// examples, recap, under headings rather than page breaks.
//
// ── A course that has not been written yet still exports ─────────────────────
//
// Lesson bodies are generated the first time a lesson is opened, so a new
// course has a syllabus and nothing under it. That exports as a syllabus with
// nothing under it, said plainly on the contents page and again at each empty
// lesson. The alternative — quietly printing the four titles as though they
// were the course — is the one outcome worth ruling out.

import { htmlToPdf } from '../../integrations/poschi/reports/htmlPdf.js'
import { boltMark, TEXT_TERTIARY } from '../../flow-reports/brand.js'
import {
  documentCss, sectionHead,
  objectivesBlock, bodyBlock, ideasBlock, examplesBlock, recapBlock,
  type Course, type Lesson,
} from './lessonPdf.js'
import { courseMap } from './topicFigures.js'
import { oneLine } from './oneLine.js'

const esc = (s: unknown): string =>
  String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')
const arr = <T>(v: unknown): T[] => (Array.isArray(v) ? v as T[] : [])
const rich = (s: unknown): string => esc(s)
  .replace(/`([^`]+)`/g, '<code>$1</code>')
  .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  .replace(/\*([^*]+)\*/g, '<em>$1</em>')

const dateOf = (v: unknown): string => {
  const d = v ? new Date(String(v)) : null
  return d && !Number.isNaN(d.getTime()) ? d.toISOString().slice(0, 10) : '—'
}

/** The lessons in syllabus order, which is not the order the array happens to be in. */
const orderedLessons = (course: Course): Lesson[] =>
  [...arr<Lesson>(course.lessons)].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))

const isWritten = (l: Lesson): boolean => str(l.explanation).length > 0

// ── The figure ───────────────────────────────────────────────────────────────
//
// The course's own board of lessons, each shown as what it covers, lives in
// `topicFigures.ts` alongside the rest. What used to be here was a grid of
// which lesson used which word — true, checkable, and about the prose rather
// than the subject.

// ── The document ─────────────────────────────────────────────────────────────

function coverPage(course: Course, generatedAt: string): string {
  const lessons = orderedLessons(course)
  const passed = lessons.filter((l) => l.status === 'passed').length
  const written = lessons.filter(isWritten).length
  const mins = Number(course.estimatedDurationMinutes)

  return `<div class="cover">
    <div class="brandline">${boltMark(26)}<span class="name">FlowAgent</span>
      <span class="sub">Flow Academy</span></div>
    <div class="hr-dark"></div>
    <div class="kicker">Lesson plan · ${lessons.length} lesson${lessons.length === 1 ? '' : 's'}</div>
    <h1>${esc(str(course.title) || 'Course')}</h1>
    ${str(course.summary) ? `<p class="standfirst">${esc(str(course.summary))}</p>` : ''}
    <div class="score-box">
      <div class="k">Lessons written</div>
      <div class="v">${written}<span style="font-size:11pt;color:${TEXT_TERTIARY}"> / ${lessons.length}</span></div>
      <div class="k" style="margin-top:4mm">Quizzes passed</div>
      <div class="v">${passed}<span style="font-size:11pt;color:${TEXT_TERTIARY}"> / ${lessons.length}</span></div>
    </div>
    <div class="meta">
      <div><div class="k">Topic</div><div class="v">${esc(oneLine(course.topic, 150) || '—')}</div></div>
      <div><div class="k">Reading time</div><div class="v">${
  Number.isFinite(mins) && mins > 0 ? `about ${mins} min` : '—'}</div></div>
      <div><div class="k">Course started</div><div class="v">${esc(dateOf(course.createdAt))}</div></div>
      <div><div class="k">Exported</div><div class="v">${esc(generatedAt)}</div></div>
    </div>
  </div>`
}

/** Objectives, vocabulary, the contents, and what is missing from them. */
function overview(course: Course): string {
  const lessons = orderedLessons(course)
  const written = lessons.filter(isWritten).length
  const objectives = arr<string>(course.objectives).map(str).filter(Boolean)
  const vocabulary = arr<string>(course.keyVocabulary).map(str).filter(Boolean)

  // Said on the contents page rather than discovered at lesson three.
  const gap = written === lessons.length
    ? ''
    : `<p class="absent">${written} of ${lessons.length} lessons have been written. Flow AI
       writes a lesson the first time it is opened; the rest appear below as empty rather than
       being filled in here.</p>`

  return `${sectionHead('00', 'What this course covers',
    'The quizzes are not in this document. They are marked in the app, where a score counts '
    + 'for something — printed, they would be an answer sheet two pages from the questions.')}
  ${objectives.length
    ? `<div class="callout">
        <div><span class="callout-k">By the end of this course</span>
        <ul class="objectives">${objectives.map((o) => `<li>${rich(o)}</li>`).join('')}</ul></div></div>`
    : ''}
  ${vocabulary.length
    ? `<h2 class="block">Key vocabulary</h2>
       <div class="addresses">${vocabulary.map((w) =>
    `<span class="pill">${esc(w)}</span>`).join('')}</div>`
    : ''}
  <h2 class="block">Contents</h2>
  ${gap}
  ${courseMap(course)}`
}

/**
 * One lesson, flowing under one heading.
 *
 * Every part is the same block the single-lesson export uses, so the two
 * documents cannot start describing the same lesson differently.
 */
function lessonSection(course: Course, lesson: Lesson, index: number): string {
  const n = (lesson.order ?? index) + 1
  const ideas = ideasBlock(course, lesson)
  const examples = examplesBlock(lesson)
  const recap = recapBlock(lesson)

  return `${sectionHead(String(n).padStart(2, '0'), str(lesson.title) || `Lesson ${n}`,
    str(lesson.summary))}
  ${objectivesBlock(lesson)}
  ${bodyBlock(course, lesson)}
  ${ideas ? `<h2 class="block">How the ideas connect</h2>${ideas}` : ''}
  ${examples ? `<h2 class="block">Worked examples</h2>${examples}` : ''}
  ${recap ? `<h2 class="block">Quick recap</h2>${recap}` : ''}`
}

export function renderCourseHtml(
  course: Course,
  generatedAt = new Date().toISOString().slice(0, 10),
): string {
  const lessons = orderedLessons(course)

  return `<!doctype html><html><head><meta charset="utf-8"><style>
${documentCss()}
</style></head><body>
${coverPage(course, generatedAt)}
<section>${overview(course)}</section>
${lessons.map((l, i) => `<section>${lessonSection(course, l, i)}</section>`).join('\n')}
</body></html>`
}

function runningChrome(course: Course, generatedAt: string): { header: string; footer: string } {
  const bar = 'font-family:-apple-system,Segoe UI,Roboto,sans-serif;width:100%;'
    + 'padding:0 20mm;box-sizing:border-box;display:flex;justify-content:space-between;'
  const caps = 'font-size:6.2pt;letter-spacing:.16em;text-transform:uppercase;color:#8b90a0;'

  return {
    header: `<div style="${bar}align-items:flex-end;height:11mm;">
      <span style="${caps}">${esc(str(course.title))} · lesson plan</span>
      <span style="${caps}">Flow Academy · written by Flow AI, not reviewed by a teacher</span>
    </div>`,
    footer: `<div style="${bar}align-items:flex-start;height:9mm;font-size:6.6pt;color:#8b90a0;">
      <span>Prepared by FlowAgent · ${esc(generatedAt)}</span>
      <span>page <span class="pageNumber"></span> of <span class="totalPages"></span></span>
    </div>`,
  }
}

/**
 * The course, as a PDF.
 *
 * `stamp` rather than the clock, so exporting an unchanged course twice gives
 * the same bytes. The newest lesson attempt is the stamp because that is the
 * last thing that changed the material.
 */
export async function renderCoursePdf(
  course: Course,
  o: { stamp?: Date } = {},
): Promise<Buffer> {
  const times = orderedLessons(course)
    .map((l) => Date.parse(str(l.lastAttemptAt)))
    .filter((t) => Number.isFinite(t))
  const fallback = Date.parse(str(course.createdAt))
  const stamp = o.stamp
    ?? new Date(times.length ? Math.max(...times) : Number.isFinite(fallback) ? fallback : 0)
  const generatedAt = dateOf(stamp.toISOString())

  return htmlToPdf(renderCourseHtml(course, generatedAt), {
    stamp,
    title: `${str(course.title) || 'Course'} — Flow Academy lesson plan`,
    subject: 'Flow Academy lesson plan — generated by Flow AI, quizzes not included',
    running: {
      ...runningChrome(course, generatedAt),
      margin: { top: '20mm', right: '20mm', bottom: '17mm', left: '20mm' },
    },
  })
}
