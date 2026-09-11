// What these tests guard.
//
// The whole value of this surface is that its answers are true. Two ways it
// can stop being true, and one of them already happened:
//
//   1. It advertises a question it cannot actually answer. Four of the six
//      "answerable" questions fell through to "I cannot answer that" because
//      the intent stems were wrapped in a trailing \b — "approval", "tools",
//      "agents" and "goals" matched nothing. One of them was a button.
//
//   2. It reports something the records do not say. Every assertion below
//      about an empty system checks that it says so plainly rather than
//      summarising what it might have found.

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createFlowOs, type FlowOs } from '../bootstrap.js'
import { answerQuestion, classify, ANSWERABLE } from '../ask.js'

describe('ask', () => {
  let dir: string
  let os: FlowOs

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'ask-'))
    os = createFlowOs(dir)
  })
  afterEach(() => {
    try { os.store.close() } catch { /* closed */ }
    try { rmSync(dir, { recursive: true, force: true }) } catch { /* lock */ }
  })

  // The regression. Anything this file offers, it has to be able to answer.
  it('answers every question it advertises', () => {
    for (const q of ANSWERABLE) {
      expect(classify(q), q).not.toBe('unknown')
      expect(answerQuestion(os, q).intent, q).not.toBe('unknown')
    }
  })

  it('matches plurals and suffixes, not just the bare stem', () => {
    const cases: Array<[string, string]> = [
      ['What needs my approval?', 'approvals'],
      ['Do you need my approvals?', 'approvals'],
      ['Which agents are running?', 'agents'],
      ['What tools are connected?', 'tools'],
      ['What are my goals?', 'goals'],
      ['What lessons have you recorded?', 'learned'],
      ['Any new trading strategies?', 'trading'],
      ['What are the drop-off points?', 'poschi'],
      ['Which providers are churning?', 'poschi'],
      ['What outcomes came of it?', 'outcomes'],
    ]
    for (const [q, expected] of cases) expect(classify(q), q).toBe(expected)
  })

  it('says it cannot answer rather than guessing', () => {
    const a = answerQuestion(os, 'What is the airspeed velocity of an unladen swallow?')
    expect(a.intent).toBe('unknown')
    expect(a.answer).toMatch(/cannot answer/i)
    // And it offers what it can do, so the dead end is navigable.
    expect(a.suggestions.length).toBeGreaterThan(0)
    expect(a.sources).toEqual([])
  })

  // An empty system is the state most likely to be papered over, because a
  // reassuring summary is always available to write.
  describe('on a system where nothing has happened', () => {
    it('says nothing is running rather than implying work', () => {
      const a = answerQuestion(os, 'What are you working on now?')
      expect(a.answer).toMatch(/nothing is running/i)
      expect(a.sources).toEqual([])
    })

    it('says nothing has been learned, and why none could be', () => {
      const a = answerQuestion(os, 'What have you learned?')
      expect(a.answer).toMatch(/nothing has been learned/i)
      // The mechanism, so "nothing learned" is not read as "nothing to learn".
      expect(a.answer).toMatch(/outcome is recorded/i)
    })

    it('does not report a blocker that does not exist', () => {
      expect(answerQuestion(os, 'What is blocked?').answer).toMatch(/nothing is blocked/i)
    })

    it('does not invent an approval', () => {
      expect(answerQuestion(os, 'What needs my approval?').answer).toMatch(/nothing is waiting/i)
    })
  })

  it('reports real work once there is some, and cites it', () => {
    const t = os.store.createTask({
      title: 'Find out why providers stop', type: 'research',
      objective: 'find out why providers stop before a first booking', requestedBy: 'user',
    })
    const a = answerQuestion(os, 'What are you working on now?')
    expect(a.answer).toContain('Find out why providers stop')
    expect(a.sources.map((s) => s.id)).toContain(t.id)
  })

  it('groups blocked tasks by reason, so one cause does not read as four', () => {
    for (const n of [1, 2, 3]) {
      const t = os.store.createTask({
        title: `T${n}`, type: 'research', objective: 'o', requestedBy: 'user',
      })
      os.store.updateTaskStatus(t.id, 'queued')
      os.store.updateTaskStatus(t.id, 'running')
      os.store.updateTaskStatus(t.id, 'blocked', { statusMessage: 'Search is not working' })
    }
    const a = answerQuestion(os, 'What is blocked?')
    expect(a.answer).toMatch(/3 tasks blocked/i)
    // One reason, said once.
    expect(a.answer).toMatch(/all for the same reason/i)
    expect(a.answer.match(/Search is not working/g)).toHaveLength(1)
  })

  // Poschi is the question most likely to get a confident invented answer,
  // because the question itself supplies plausible vocabulary.
  it('refuses to answer about Poschi while it is not connected', () => {
    const a = answerQuestion(os, 'Where can we improve poschi.app?')
    expect(a.intent).toBe('poschi')
    expect(a.answer).toMatch(/not connected/i)
    expect(a.answer).toMatch(/would be invented/i)
    expect(a.sources).toEqual([])
  })

  it('does not claim to know the trading scorecard it cannot read', () => {
    const a = answerQuestion(os, 'Have you found new day trading strategies?')
    expect(a.intent).toBe('trading')
    expect(a.answer).toMatch(/cannot tell you/i)
  })

  // A retired lesson is not something the system has learned. Reporting it
  // alongside the sound ones is the exact failure supersession exists to stop.
  it('does not report a retired lesson as something it learned', () => {
    const outcome = os.store.createOutcome({
      summary: 'x', actual: 'y', verdict: 'inconclusive', measurements: [], goalIds: [],
    })
    const mk = (statement: string) => os.store.createLesson({
      statement, outcomeIds: [outcome.id], evidenceRefs: [], confidence: 0.4,
      supportingOutcomeCount: 1, goalIds: [], relatedEntityIds: [], status: 'candidate',
    })
    const sound = mk('Providers do not rebook without a prompt')
    const junk = mk('There is an addressable problem here: Suggested Searches Climate Change Artemis')
    os.store.setLessonStatus(junk.id, 'superseded')

    const a = answerQuestion(os, 'What have you learned?')
    expect(a.answer).toContain('Providers do not rebook')
    expect(a.answer).not.toContain('Suggested Searches')
    // But the retirement is stated, not quietly omitted.
    expect(a.answer).toMatch(/1 earlier lesson retired/i)
    expect(a.sources.map((s) => s.id)).toContain(sound.id)
    expect(a.sources.map((s) => s.id)).not.toContain(junk.id)
  })
})