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

/** The lesson as PDF bytes. Throws with the daemon's own message on failure. */
export async function exportLessonPdf(course, lesson) {
  const body = JSON.stringify(lessonPayload(course, lesson))

  async function attempt() {
    const token = await getToken()
    const headers = { 'content-type': 'application/json' }
    if (token) headers['authorization'] = `Bearer ${token}`
    return fetch(`${BASE}/lesson/export-pdf`, { method: 'POST', headers, body })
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

/** Save the returned bytes under a name that says which lesson it is. */
export async function downloadLessonPdf(course, lesson) {
  const blob = await exportLessonPdf(course, lesson)
  const slug = (s) => String(s ?? '').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase()
  const name = [slug(course.title), slug(lesson.title)].filter(Boolean).join('-').slice(0, 80) || 'lesson'
  const url = URL.createObjectURL(blob)
  const a = Object.assign(document.createElement('a'), { href: url, download: `${name}.pdf` })
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}
