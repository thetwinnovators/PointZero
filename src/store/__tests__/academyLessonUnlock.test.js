// Flow Academy lessons are never gated — and the courses already on disk have
// to obey that too.
//
// This is the half of the change that is easy to forget. Stopping the generator
// from writing `status: 'locked'` fixes courses made from now on; the syllabus
// the user is actually looking at was saved by an older build and still carries
// the lock. Without the migration the fix appears to do nothing.

import { describe, it, expect } from 'vitest'
import { migrate } from '../useStore.js'

const course = (lessons) => ({
  courses: { c1: { id: 'c1', title: 'Loop Engineering', lessons } },
})

describe('migrate — Flow Academy lesson locks', () => {
  it('opens every lesson a previous build locked', () => {
    const out = migrate(course([
      { id: 'l1', order: 0, status: 'unlocked' },
      { id: 'l2', order: 1, status: 'locked' },
      { id: 'l3', order: 2, status: 'locked' },
    ]))
    expect(out.courses.c1.lessons.map((l) => l.status)).toEqual(['unlocked', 'unlocked', 'unlocked'])
  })

  // Progress is a different question from access. Unlocking must not hand
  // anybody a pass they did not earn, nor take one away.
  it('leaves passed lessons and their scores alone', () => {
    const out = migrate(course([
      { id: 'l1', order: 0, status: 'passed', bestScore: 90 },
      { id: 'l2', order: 1, status: 'locked', bestScore: null },
    ]))
    expect(out.courses.c1.lessons[0]).toEqual({ id: 'l1', order: 0, status: 'passed', bestScore: 90 })
    expect(out.courses.c1.lessons[1].bestScore).toBeNull()
  })

  it('is idempotent — a second pass changes nothing', () => {
    const once  = migrate(course([{ id: 'l1', order: 0, status: 'locked' }]))
    const twice = migrate(once)
    expect(twice.courses).toEqual(once.courses)
  })

  // migrate() runs on every load, every cross-tab broadcast and every daemon
  // snapshot, and it already replaces the courses map wholesale. Cloning the
  // individual courses inside it as well would churn identity — and re-render
  // the Academy list — for courses that needed nothing.
  it('hands back the same course object when nothing is locked', () => {
    const input = course([{ id: 'l1', order: 0, status: 'unlocked' }])
    const out   = migrate(input)
    expect(out.courses.c1).toBe(input.courses.c1)
  })

  it('replaces only the course that had a lock', () => {
    const input = {
      courses: {
        untouched: { id: 'untouched', lessons: [{ id: 'a', status: 'passed' }] },
        gated:     { id: 'gated',     lessons: [{ id: 'b', status: 'locked' }] },
      },
    }
    const out = migrate(input)
    expect(out.courses.untouched).toBe(input.courses.untouched)
    expect(out.courses.gated).not.toBe(input.courses.gated)
    expect(out.courses.gated.lessons[0].status).toBe('unlocked')
  })

  it('survives a malformed course without throwing', () => {
    expect(() => migrate({ courses: { c1: null, c2: { lessons: 'not an array' } } })).not.toThrow()
    expect(() => migrate({ courses: { c1: { lessons: [null, { status: 'locked' }] } } })).not.toThrow()
  })
})
