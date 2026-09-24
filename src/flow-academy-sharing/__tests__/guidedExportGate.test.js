// The shared HTML export still has a Guided mode, and it still has to work.
//
// Guided mode is a choice the sharer makes for a recipient ("lessons unlock
// sequentially; quiz must pass to advance"), which is a different thing from
// the syllabus in FlowAgent — that one is never gated. The two used to be the
// same mechanism: the exported page read `status === 'unlocked'` off each
// lesson, and the app wrote that status. Now the app never writes it, so the
// viewer works the gate out from recorded scores instead.
//
// That rewrite is the part worth pinning. A viewer that reads a field nobody
// writes any more does not fail loudly — it silently unlocks the whole course
// and the sharer's choice quietly stops meaning anything.

import { describe, it, expect } from 'vitest'
import { renderFlowAcademyExportHTML } from '../renderFlowAcademyExportHTML.js'

const TITLES = ['Introduction', 'Designing Loops', 'Verifiers', 'Stop Rules', 'Practice']

// Every lesson open and unpassed, as a course now looks in the app.
function course(progress = {}) {
  return {
    id: 'c1',
    title: 'Loop Engineering',
    summary: 'How agent loops are built.',
    objectives: [],
    keyVocabulary: [],
    lessons: TITLES.map((title, i) => ({
      id: `l${i + 1}`,
      title,
      order: i,
      summary: `${title} summary`,
      objectives: [],
      quiz: { passingScore: 70, questions: [] },
      status:        progress[i + 1] != null ? 'passed' : 'unlocked',
      bestScore:     progress[i + 1] ?? null,
      lastAttemptAt: progress[i + 1] != null ? '2026-09-01T00:00:00.000Z' : null,
    })),
  }
}

// Render the export into jsdom and run its viewer by hand — assigning innerHTML
// deliberately does not execute <script>, so the script is pulled out and
// evaluated. The two data blocks are `<script type="application/json">`; the
// viewer is the only bare `<script>`.
//
// The innerHTML and new Function() here are the test harness, not the product:
// both sides of them are this file's own literals run through the renderer, and
// the page under test is by design a single file that has to be executed to be
// checked at all. No caller input reaches either one.
function open(opts) {
  const html   = renderFlowAcademyExportHTML(opts.course, opts)
  const body   = html.slice(html.indexOf('<body>') + '<body>'.length, html.lastIndexOf('</body>'))
  document.body.innerHTML = body
  const viewer = body.slice(body.lastIndexOf('<script>') + '<script>'.length, body.lastIndexOf('</script>'))
  new Function(viewer)()
  return [...document.querySelectorAll('.l-row')].map((row) => ({
    locked: row.classList.contains('lk'),
    passed: row.classList.contains('ps'),
  }))
}

describe('read-only export', () => {
  it('opens the whole course', () => {
    const rows = open({ course: course(), viewerMode: 'read_only' })
    expect(rows).toHaveLength(5)
    expect(rows.every((r) => !r.locked)).toBe(true)
  })

  it('opens the whole course even when the sender had passed nothing', () => {
    const rows = open({ course: course(), viewerMode: 'read_only', includeProgress: true })
    expect(rows.every((r) => !r.locked)).toBe(true)
  })
})

describe('guided export', () => {
  it('starts the recipient on lesson 1 and holds the rest back', () => {
    const rows = open({ course: course(), viewerMode: 'guided' })
    expect(rows.map((r) => r.locked)).toEqual([false, true, true, true, true])
  })

  // The regression this file exists for: every lesson in the package now says
  // 'unlocked', so a viewer that trusted that field would open all five.
  it('gates on recorded scores, not on the lesson status in the package', () => {
    const rows = open({ course: course({ 1: 90 }), viewerMode: 'guided', includeProgress: true })
    expect(rows.map((r) => r.locked)).toEqual([false, false, true, true, true])
    expect(rows[0].passed).toBe(true)
  })

  it('opens each lesson that follows a pass, and no further', () => {
    const rows = open({ course: course({ 1: 90, 2: 75 }), viewerMode: 'guided', includeProgress: true })
    expect(rows.map((r) => r.locked)).toEqual([false, false, false, true, true])
  })

  // A score below the passing mark is progress, not permission.
  it('does not open the next lesson on a failed attempt', () => {
    const rows = open({ course: course({ 1: 40 }), viewerMode: 'guided', includeProgress: true })
    expect(rows.map((r) => r.locked)).toEqual([false, true, true, true, true])
  })

  it('holds everything but lesson 1 when the sender progress is stripped', () => {
    const rows = open({ course: course({ 1: 90, 2: 90 }), viewerMode: 'guided', includeProgress: false })
    expect(rows.map((r) => r.locked)).toEqual([false, true, true, true, true])
  })
})
