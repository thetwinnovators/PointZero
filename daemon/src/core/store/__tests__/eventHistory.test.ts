// What the history calendar reads, and the two ways it can lie.
//
// Both failures this file guards against produce a page that looks fine. The
// numbers are real, the layout is right, and the claim is false:
//
//   1. A day with no rows and a day before the record began are the same
//      absence. The first says the system was quiet; the second says nobody was
//      watching. Only the coverage window separates them, which is why it
//      travels with the counts rather than being left to the caller to infer.
//
//   2. A day's audit fetched with a lower bound and no upper one spends its
//      limit on the newest events in the whole record. Every day but the last
//      few then comes back empty — and a page built to distinguish quiet from
//      unrecorded confidently reports the quiet one.
//
// The second was live. 920 events sat under 11 September and the audit for that
// day said the system had genuinely done nothing.

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { FlowOsStore } from '../flowOsStore.js'

describe('event history by day', () => {
  let dir: string
  let store: FlowOsStore

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'flowhist-'))
    store = new FlowOsStore(join(dir, 'flow-os.db'))
  })
  afterEach(() => {
    try { store.close() } catch { /* already closed */ }
    try { rmSync(dir, { recursive: true, force: true }) } catch { /* windows lock */ }
  })

  /**
   * The store stamps `created_at` itself — deliberately, so an emitter cannot
   * backdate an event. Tests that need a past day have to reach past that, and
   * doing it in one place keeps the intent visible: this is the test bending a
   * guarantee it agrees with, not a hole in the guarantee.
   */
  const on = (day: string, count: number, actor = 'orchestrator', hour = 12) => {
    for (let i = 0; i < count; i++) {
      const e = store.appendEvent({
        type: 'task_created', actorType: 'system', actorId: actor, title: `${day} #${i}`,
      })
      const at = `${day}T${String(hour).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}:00.000Z`
      store.raw().prepare('UPDATE flow_events SET created_at = ? WHERE id = ?').run(at, e.id)
    }
  }

  // ── eventDayCounts ─────────────────────────────────────────────────────────

  describe('eventDayCounts', () => {
    it('counts each UTC day once', () => {
      on('2026-09-11', 3)
      on('2026-09-12', 2)
      expect(store.eventDayCounts().days).toEqual([
        { date: '2026-09-11', count: 3, actors: ['orchestrator'] },
        { date: '2026-09-12', count: 2, actors: ['orchestrator'] },
      ])
    })

    // The distinction the whole calendar is built around. A day inside the
    // window with nothing on it is absent from `days` exactly as a day before
    // the record is — so the counts alone cannot tell them apart, and the
    // coverage window is the only thing that can.
    it('reports the coverage window, so an unwatched day is not read as a quiet one', () => {
      on('2026-09-11', 1)
      on('2026-09-13', 1)
      const counts = store.eventDayCounts()
      expect(counts.days.map((d) => d.date)).toEqual(['2026-09-11', '2026-09-13'])
      expect(counts.firstRecordedAt!.slice(0, 10)).toBe('2026-09-11')
      expect(counts.lastRecordedAt!.slice(0, 10)).toBe('2026-09-13')
      // 12 September is missing from `days` and inside the window: genuinely
      // quiet. 10 September is missing and outside it: never watched.
    })

    it('says nothing has been recorded rather than implying an empty day', () => {
      const counts = store.eventDayCounts()
      expect(counts.days).toEqual([])
      expect(counts.firstRecordedAt).toBeNull()
      expect(counts.lastRecordedAt).toBeNull()
    })

    // A caller asking about one month still has to know the record began later,
    // or it will draw every earlier day of that month as quiet.
    it('keeps the coverage window over the whole record when the counts are filtered', () => {
      on('2026-08-30', 1)
      on('2026-09-12', 1)
      const counts = store.eventDayCounts({ from: '2026-09-01', to: '2026-09-30' })
      expect(counts.days.map((d) => d.date)).toEqual(['2026-09-12'])
      expect(counts.firstRecordedAt!.slice(0, 10)).toBe('2026-08-30')
    })

    it('lists each day\'s actors, busiest first', () => {
      on('2026-09-11', 1, 'flow-research')
      on('2026-09-11', 3, 'orchestrator', 13)
      expect(store.eventDayCounts().days[0]!.actors).toEqual(['orchestrator', 'flow-research'])
    })

    it('groups on UTC, so a late-evening event elsewhere files under the UTC day', () => {
      on('2026-09-11', 1, 'orchestrator', 23)
      const days = store.eventDayCounts().days
      expect(days).toHaveLength(1)
      expect(days[0]!.date).toBe('2026-09-11')
    })
  })

  // ── eventsOnDay ────────────────────────────────────────────────────────────

  describe('eventsOnDay', () => {
    it('returns only that day', () => {
      on('2026-09-11', 2)
      on('2026-09-12', 3)
      const day = store.eventsOnDay('2026-09-11')
      expect(day.total).toBe(2)
      expect(day.events.every((e) => e.createdAt.startsWith('2026-09-11'))).toBe(true)
    })

    // The regression. An earlier version asked for everything `since` the start
    // of the day with a limit and filtered afterwards; with no upper bound the
    // limit was spent on the newest events in the record, and an early busy day
    // came back empty under a calendar square reading 920.
    it('finds an early day\'s events however much came after it', () => {
      on('2026-09-11', 30)
      on('2026-09-12', 40)
      on('2026-09-13', 40)
      const day = store.eventsOnDay('2026-09-11', 10)
      expect(day.total).toBe(30)
      expect(day.events).toHaveLength(10)
      expect(day.events.every((e) => e.createdAt.startsWith('2026-09-11'))).toBe(true)
    })

    // A list of 10 drawn under a square reading 30 is the same untruth as an
    // empty one, told more quietly. The caller can only say "capped" if it is
    // told the real number.
    it('reports the day\'s true total, not the size of the slice it returned', () => {
      on('2026-09-11', 25)
      const day = store.eventsOnDay('2026-09-11', 5)
      expect(day.events).toHaveLength(5)
      expect(day.total).toBe(25)
    })

    it('agrees with the calendar about which day an event belongs to', () => {
      on('2026-09-11', 4, 'orchestrator', 0)
      on('2026-09-11', 4, 'orchestrator', 23)
      const square = store.eventDayCounts().days.find((d) => d.date === '2026-09-11')!
      expect(store.eventsOnDay('2026-09-11').total).toBe(square.count)
    })

    it('returns nothing for a day with nothing on it', () => {
      on('2026-09-11', 2)
      expect(store.eventsOnDay('2026-09-12')).toEqual({ events: [], total: 0 })
    })

    it('returns the day newest first', () => {
      on('2026-09-11', 3, 'orchestrator', 9)
      const titles = store.eventsOnDay('2026-09-11').events.map((e) => e.title)
      expect(titles).toEqual(['2026-09-11 #2', '2026-09-11 #1', '2026-09-11 #0'])
    })

    it('carries the actor through, since the audit names who did it', () => {
      on('2026-09-11', 1, 'flow-research')
      expect(store.eventsOnDay('2026-09-11').events[0]!.actorId).toBe('flow-research')
    })

    // Why this method exists at all, stated as a test rather than as a comment
    // somebody has to read. `since` is a lower bound and nothing else — it is
    // built for a feed asking "what is new", where taking the newest N is the
    // whole point. Reaching for it to mean "this day" borrows a cursor as a
    // window and silently gets the wrong end of the record.
    it('is not the same as filtering listEvents by a day\'s start', () => {
      on('2026-09-11', 30)
      on('2026-09-12', 40)
      const viaSince = store.listEvents({ since: '2026-09-11T00:00:00.000Z', limit: 20 })
        .filter((e) => e.createdAt.startsWith('2026-09-11'))
      expect(viaSince).toHaveLength(0)
      expect(store.eventsOnDay('2026-09-11', 20).events).toHaveLength(20)
    })
  })
})
