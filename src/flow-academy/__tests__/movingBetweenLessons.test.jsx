// Nothing in Flow Academy waits on a quiz.
//
// The syllabus stopped locking lessons; these are the two places a reader
// actually moves between them, and they used to hold the same gate in a
// different shape. The lesson footer had no way forward at all — the only
// control was the quiz — and the results screen offered the next lesson solely
// on a pass, so a failed attempt had one door and it led backwards.
//
// A quiz records what you scored. It does not decide where you may go.

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import { LessonNav } from '../components/LessonView.jsx'
import QuizResults from '../components/QuizResults.jsx'

const course = {
  id: 'c1',
  title: 'Mastering Loop Engineering',
  lessons: [
    { id: 'l1', title: 'Introduction', order: 0, status: 'passed', bestScore: 90 },
    { id: 'l2', title: 'Designing Loops', order: 1, status: 'unlocked', bestScore: null },
    { id: 'l3', title: 'Verifiers', order: 2, status: 'unlocked', bestScore: null },
  ],
}
const at = (i) => course.lessons[i]

beforeEach(() => { cleanup(); localStorage.clear() })

// ── Moving from inside a lesson ──────────────────────────────────────────────

describe('the lesson footer', () => {
  it('offers both neighbours from the middle of a course', () => {
    const open = vi.fn()
    render(<LessonNav course={course} lesson={at(1)} onOpenLesson={open} />)
    expect(screen.getByText('1. Introduction')).toBeTruthy()
    expect(screen.getByText('3. Verifiers')).toBeTruthy()
  })

  it('opens the lesson it names', () => {
    const open = vi.fn()
    render(<LessonNav course={course} lesson={at(1)} onOpenLesson={open} />)
    fireEvent.click(screen.getByText('3. Verifiers'))
    expect(open).toHaveBeenCalledWith('l3')
  })

  // The neighbour is the next one in the syllabus whatever its state. Reading
  // ahead is the whole point.
  it('offers an unpassed next lesson from an unpassed current one', () => {
    render(<LessonNav course={course} lesson={at(1)} onOpenLesson={vi.fn()} />)
    const next = screen.getByText('3. Verifiers').closest('button')
    expect(next.disabled).toBe(false)
  })

  it('leaves out the end that does not exist', () => {
    render(<LessonNav course={course} lesson={at(0)} onOpenLesson={vi.fn()} />)
    expect(screen.queryByText('Previous')).toBeNull()
    expect(screen.getByText('Next')).toBeTruthy()

    cleanup()
    render(<LessonNav course={course} lesson={at(2)} onOpenLesson={vi.fn()} />)
    expect(screen.getByText('Previous')).toBeTruthy()
    expect(screen.queryByText('Next')).toBeNull()
  })

  it('renders nothing for a course of one lesson', () => {
    const { container } = render(
      <LessonNav course={{ ...course, lessons: [at(0)] }} lesson={at(0)} onOpenLesson={vi.fn()} />)
    expect(container.innerHTML).toBe('')
  })
})

// ── Moving on after a quiz ───────────────────────────────────────────────────

const result = (score) => ({
  score, passed: score >= 70, correct: score >= 70 ? 3 : 1, total: 4, missedIndexes: [],
})

const results = (lesson, score) => render(
  <QuizResults
    course={course}
    lesson={lesson}
    result={result(score)}
    onRetry={vi.fn()}
    onContinue={vi.fn()}
    onBackToSyllabus={vi.fn()}
  />)

describe('after a quiz', () => {
  it('leads with the next lesson on a pass', () => {
    results(at(1), 85)
    expect(screen.getByText(/Continue to next lesson/)).toBeTruthy()
  })

  // The old screen offered retry and nothing else. A reader who missed the mark
  // could go back or go nowhere.
  it('leads with retry on a miss — and still offers the way forward', () => {
    results(at(1), 40)
    expect(screen.getByText(/Review lesson and retry quiz/)).toBeTruthy()
    expect(screen.getByText(/Go on to the next lesson anyway/)).toBeTruthy()
  })

  it('actually moves on when that is taken', () => {
    const onContinue = vi.fn()
    render(
      <QuizResults
        course={course} lesson={at(1)} result={result(40)}
        onRetry={vi.fn()} onContinue={onContinue} onBackToSyllabus={vi.fn()}
      />)
    fireEvent.click(screen.getByText(/Go on to the next lesson anyway/))
    expect(onContinue).toHaveBeenCalled()
  })

  // "Continue to next lesson" on the last lesson used to appear and then land
  // back on the syllabus, because there was nothing after it to continue to.
  it('does not offer a next lesson from the last one', () => {
    results(at(2), 85)
    expect(screen.queryByText(/Continue to next lesson/)).toBeNull()
    expect(screen.getByText(/Pick your next lesson/)).toBeTruthy()
  })

  it('offers nothing forward from a failed last lesson either', () => {
    results(at(2), 30)
    expect(screen.getByText(/Review lesson and retry quiz/)).toBeTruthy()
    expect(screen.queryByText(/next lesson anyway/)).toBeNull()
  })

  it('says the course is done when the last one passing finishes it', () => {
    const nearlyDone = {
      ...course,
      lessons: [
        { ...at(0), status: 'passed' },
        { ...at(1), status: 'passed' },
        { ...at(2), status: 'unlocked' },
      ],
    }
    render(
      <QuizResults
        course={nearlyDone} lesson={nearlyDone.lessons[2]} result={result(90)}
        onRetry={vi.fn()} onContinue={vi.fn()} onBackToSyllabus={vi.fn()}
      />)
    expect(screen.getByText(/View completed course/)).toBeTruthy()
  })
})
