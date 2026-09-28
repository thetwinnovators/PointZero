// The shared HTML export has no gate, in either viewer mode.
//
// ── What this file used to say, and why it changed ───────────────────────────
//
// Guided mode used to be a lock the sharer put on the recipient: lesson two
// stayed shut, with a padlock on the row, until the quiz on lesson one was
// passed. This file pinned that, carefully — including the rewrite that moved
// the gate from a lesson's `status` to its recorded score, after the app stopped
// writing `status: 'locked'` at all.
//
// The app stopping was the signal. A syllabus you cannot read past the first
// page is not much of a plan; skimming lesson five before committing an evening,
// or going back to lesson two because the quiz on three showed what was missing,
// are both ordinary things to want, and `flow-academy/__tests__/
// lessonsAlwaysAvailable.test.js` holds all three in-app doors open for exactly
// that reason. The exported page was the fourth door and the worst one to leave
// shut: the reader cannot ask you to unlock it, and the file is not going to
// change its mind.
//
// So guided mode keeps the half of itself that was useful — it marks the quiz,
// records the score, and points at where you left off — and gives up the half
// that decided what somebody else was allowed to read.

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
    // `lk` was the locked class. Read rather than assumed gone, so a viewer that
    // started drawing shut rows again would fail here rather than ship.
    locked: row.classList.contains('lk'),
    passed: row.classList.contains('ps'),
    clickable: typeof row.onclick === 'function' || row.getAttribute('disabled') === null,
  }))
}

describe.each(['read_only', 'guided'])('the %s export', (viewerMode) => {
  it('opens every lesson', () => {
    const rows = open({ course: course(), viewerMode })
    expect(rows).toHaveLength(5)
    expect(rows.every((r) => !r.locked)).toBe(true)
    expect(rows.every((r) => r.clickable)).toBe(true)
  })

  it('opens every lesson when the sender had passed nothing', () => {
    const rows = open({ course: course(), viewerMode, includeProgress: true })
    expect(rows.every((r) => !r.locked)).toBe(true)
  })

  // The case the old gate was built for: one pass, four to go. All five open.
  it('opens every lesson after a single pass', () => {
    const rows = open({ course: course({ 1: 90 }), viewerMode, includeProgress: true })
    expect(rows.map((r) => r.locked)).toEqual([false, false, false, false, false])
  })

  // A failed attempt used to be the thing that held the course shut.
  it('opens every lesson after a failed attempt', () => {
    const rows = open({ course: course({ 1: 40 }), viewerMode, includeProgress: true })
    expect(rows.every((r) => !r.locked)).toBe(true)
  })
})

describe('what guided mode still does', () => {
  it('marks a passed lesson, so progress is visible without being a gate', () => {
    const rows = open({ course: course({ 1: 90 }), viewerMode: 'guided', includeProgress: true })
    expect(rows[0].passed).toBe(true)
    expect(rows[1].passed).toBe(false)
  })

  // The score is the sender's, and stripping their progress must strip it —
  // while still leaving every lesson open.
  it('drops the marks when the sender progress is stripped', () => {
    const rows = open({ course: course({ 1: 90, 2: 90 }), viewerMode: 'guided', includeProgress: false })
    expect(rows.every((r) => !r.passed)).toBe(true)
    expect(rows.every((r) => !r.locked)).toBe(true)
  })
})
