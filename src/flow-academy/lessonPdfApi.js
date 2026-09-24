// src/flow-academy/lessonPdfApi.js
//
// A lesson, sent to the daemon and returned as a PDF.
//
// ── Why the lesson travels and the renderer does not ─────────────────────────
//
// The obvious build is here, in the page that already holds the lesson. That is
// what Venture Flow's export used to do, and it produced a different document
// on every machine: system fonts, whatever paper size was set, the browser's
// own header across the top, and no way to do a full-bleed cover. The daemon
// renders through Playwright with the typefaces embedded, so the file a reader
// opens is the same file everywhere — and the same design as the repository
// report and the innovation sprint.
//
// The course never leaves the browser as data. This posts one lesson, the
// daemon renders it and keeps nothing, and the bytes come straight back.

const BASE = '/api/daemon-proxy/flow-academy'

let _tokenCache = null
async function getToken() {
  if (_tokenCache) return _tokenCache
  const r = await fetch('/api/daemon/info')
  if (!r.ok) return ''
  const info = await r.json()
  _tokenCache = info.token ?? ''
  return _tokenCache
}

/**
 * Only the fields the document prints.
 *
 * A lesson in the store also carries whatever the app has hung off it since;
 * sending the whole object would quietly widen what leaves the browser every
 * time somebody adds a field. This names what goes, so adding a field is a
 * decision rather than an accident.
 */
function lessonPayload(course, lesson) {
  return {
    course: {
      id: course.id,
      title: course.title,
      topic: course.topic,
      goal: course.goal,
      summary: course.summary,
      keyVocabulary: course.keyVocabulary,
      createdAt: course.createdAt,
      status: course.status,
      // Enough of the syllabus for the "where this sits" figure, and no bodies.
      lessons: (course.lessons ?? []).map((l) => ({
        id: l.id, title: l.title, order: l.order, status: l.status,
      })),
    },
    lesson: {
      id: lesson.id,
      title: lesson.title,
      order: lesson.order,
      summary: lesson.summary,
      objectives: lesson.objectives,
      explanation: lesson.explanation,
      examples: lesson.examples,
      recap: lesson.recap,
      glossary: lesson.glossary,
      quiz: lesson.quiz,
      status: lesson.status,
      bestScore: lesson.bestScore,
      lastAttemptAt: lesson.lastAttemptAt,
    },
  }
}

/**
 * The whole course: every lesson's material, and no quizzes.
 *
 * Same trimming as above, plus each lesson's body — which is the bulk of what
 * travels. The quiz is left out here rather than dropped at the far end: the
 * document does not print it, so there is no reason for it to be sent.
 */
function coursePayload(course) {
  return {
    course: {
      id: course.id,
      title: course.title,
      topic: course.topic,
      goal: course.goal,
      summary: course.summary,
      objectives: course.objectives,
      keyVocabulary: course.keyVocabulary,
      estimatedDurationMinutes: course.estimatedDurationMinutes,
      createdAt: course.createdAt,
      status: course.status,
      lessons: (course.lessons ?? []).map((l) => ({
        id: l.id,
        title: l.title,
        order: l.order,
        summary: l.summary,
        objectives: l.objectives,
        explanation: l.explanation,
        examples: l.examples,
        recap: l.recap,
        glossary: l.glossary,
        status: l.status,
        bestScore: l.bestScore,
        lastAttemptAt: l.lastAttemptAt,
      })),
    },
  }
}

/** POST a payload and return the PDF bytes, with the daemon's own error text. */
async function postForPdf(path, payload) {
  const body = JSON.stringify(payload)

  async function attempt() {
    const token = await getToken()
    const headers = { 'content-type': 'application/json' }
    if (token) headers['authorization'] = `Bearer ${token}`
    return fetch(`${BASE}${path}`, { method: 'POST', headers, body })
  }

  let res = await attempt()
  if (res.status === 401) { _tokenCache = null; res = await attempt() }

  if (!res.ok) {
    // The daemon sends JSON on failure and a PDF on success, so its message is
    // worth reading rather than reporting the status on its own.
    let detail = `HTTP ${res.status}`
    if (res.status === 503) detail = 'The FlowAgent daemon is not running.'
    try {
      const err = await res.json()
      if (err?.error) detail = err.error
    } catch { /* not JSON — the status is all there is */ }
    throw new Error(detail)
  }
  return res.blob()
}

const slug = (s) =>
  String(s ?? '').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase()

function save(blob, filename) {
  const url = URL.createObjectURL(blob)
  const a = Object.assign(document.createElement('a'), { href: url, download: filename })
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

/** The lesson as PDF bytes. Throws with the daemon's own message on failure. */
export const exportLessonPdf = (course, lesson) =>
  postForPdf('/lesson/export-pdf', lessonPayload(course, lesson))

/** The course as PDF bytes — the lesson plan, without the quizzes. */
export const exportCoursePdf = (course) =>
  postForPdf('/course/export-pdf', coursePayload(course))

/** Save the returned bytes under a name that says which lesson it is. */
export async function downloadLessonPdf(course, lesson) {
  const blob = await exportLessonPdf(course, lesson)
  const name = [slug(course.title), slug(lesson.title)].filter(Boolean).join('-').slice(0, 80)
  save(blob, `${name || 'lesson'}.pdf`)
}

/** Save the whole course, named so it is not mistaken for a single lesson. */
export async function downloadCoursePdf(course) {
  const blob = await exportCoursePdf(course)
  save(blob, `${slug(course.title).slice(0, 70) || 'course'}-lesson-plan.pdf`)
}
