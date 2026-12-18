// The problem discovery question bank (user, 2026-12-18): 60 questions,
// curated for each request, never all at once.

import { describe, it, expect } from 'vitest'
import { DISCOVERY_BANK, DISCOVERY_SECTIONS, curateDiscovery, readRequest, bankBlock } from '../discoveryBank.js'
import { bankProbes, tailorMessages, withBank } from '../copilot/tailorQuestions.js'
import { buildFollowUpQuestionsPayload } from '../sprintDocs.js'

const VAGUE = 'gym churn'
const PLANNERS = 'Planners at a mid-size manufacturer patch the production schedule by hand in Excel every morning when machines go down, so deliveries are late and customers complain.'
const SHOPS = 'Independent bike repair shops lose bookings because customers cannot see free slots online and have to phone during opening hours.'

describe('the discovery question bank', () => {
  it('holds the 60 questions in 8 sections, numbered in order', () => {
    expect(DISCOVERY_BANK).toHaveLength(60)
    expect(DISCOVERY_BANK.map((q) => q.n)).toEqual(Array.from({ length: 60 }, (_, i) => i + 1))
    expect(new Set(DISCOVERY_BANK.map((q) => q.section))).toEqual(new Set(DISCOVERY_SECTIONS.map((s) => s.key)))
    expect(DISCOVERY_BANK.every((q) => q.text.endsWith('?'))).toBe(true)
  })

  it('never hands over all 60: a handful, at most two per section and two per subject', () => {
    for (const req of [VAGUE, PLANNERS, SHOPS]) {
      const picked = curateDiscovery(req)
      expect(picked.length).toBeGreaterThanOrEqual(5)
      expect(picked.length).toBeLessThanOrEqual(8)
      const per = {}
      for (const q of picked) per[q.section] = (per[q.section] ?? 0) + 1
      expect(Math.max(...Object.values(per))).toBeLessThanOrEqual(2)
      const gaps = {}
      for (const q of picked) gaps[q.gap] = (gaps[q.gap] ?? 0) + 1
      expect(Math.max(...Object.values(gaps))).toBeLessThanOrEqual(2)
      expect(picked.map((q) => q.n)).toEqual([...picked.map((q) => q.n)].sort((a, b) => a - b))
    }
  })

  it('curates by the request: a vague one gets the problem-area questions, a clear one does not', () => {
    expect(readRequest(VAGUE).vague).toBe(true)
    expect(curateDiscovery(VAGUE).some((q) => q.section === 'area' && q.gap === 'area')).toBe(true)
    expect(curateDiscovery(PLANNERS).some((q) => q.gap === 'area')).toBe(false)
    expect(curateDiscovery(VAGUE).map((q) => q.id)).not.toEqual(curateDiscovery(SHOPS).map((q) => q.id))
  })

  it('does not ask what the request already says', () => {
    // It names who (planners, customers): the basic "who is experiencing it" questions are left out.
    const ids = curateDiscovery(PLANNERS).map((q) => q.id)
    expect(ids).not.toContain('D16')
    expect(ids).not.toContain('D17')
    // It says nothing about who: they are asked.
    expect(curateDiscovery(VAGUE).map((q) => q.id)).toContain('D16')
  })

  it('never offers the problem statement itself as a question, and leaves out what was asked', () => {
    for (const req of [VAGUE, PLANNERS, SHOPS]) expect(curateDiscovery(req, { max: 60, perSection: 60, perGap: 60 }).map((q) => q.id)).not.toContain('D60')
    const first = curateDiscovery(SHOPS)[0]
    expect(curateDiscovery(SHOPS, { exclude: [first.id] }).map((q) => q.id)).not.toContain(first.id)
    expect(curateDiscovery(SHOPS, { exclude: [first.text] }).map((q) => q.id)).not.toContain(first.id)
  })

  it('reads the framing as part of what is known', () => {
    const withWho = curateDiscovery('Bookings are lost every week', { framing: { who: { primary: 'Owners of small bike repair shops' } } })
    expect(withWho.map((q) => q.id)).not.toContain('D16')
  })

  it('groups the picks by section for a prompt', () => {
    const block = bankBlock(curateDiscovery(SHOPS))
    expect(block).toMatch(/^[A-Z][^\n]+:\n- /)
    expect(block.split('\n').filter((l) => l.startsWith('- '))).toHaveLength(curateDiscovery(SHOPS).length)
  })
})

describe('where the bank is used', () => {
  it('the discovery questions .0 writes draw on the curated bank, not all 60', () => {
    const p = buildFollowUpQuestionsPayload({ problemStatement: SHOPS, stage1: null })
    expect(p.systemOverride).toMatch(/QUESTION BANK/)
    expect(p.message).toMatch(/QUESTION BANK:\n/)
    const listed = p.message.split('QUESTION BANK:\n')[1].split('\n').filter((l) => l.startsWith('- '))
    expect(listed.length).toBeGreaterThan(0)
    expect(listed.length).toBeLessThanOrEqual(10)
  })

  it(".0's probing questions are one bank question each for what, who, when, where, why or how (user, 2026-12-18)", () => {
    const declared = [{ id: 'targetUser', question: 'Who?', why: 'w' }, { id: 'goal', question: 'Goal?', why: 'w' }]
    const msgs = tailorMessages(SHOPS, declared)
    expect(msgs[1].content).toMatch(/BANK:\n- \(what\) /)
    const probes = bankProbes(SHOPS, declared)
    expect(probes.map((p) => p.group)).toEqual(['what', 'who', 'when', 'where', 'why-how'])
    expect(probes.map((p) => DISCOVERY_BANK.find((q) => q.id === p.bank).section)).toEqual(['what', 'who', 'when', 'where', expect.stringMatching(/^(why|how)$/)])
    // "Who is the primary user?" is asked already, so the who question is a different one.
    expect(probes[1].bank).not.toMatch(/^D1[67]$/)
    // The model's wording is used only when it wrote one for each group.
    expect(withBank([{ question: 'Only one?' }], probes)).toEqual(probes)
    expect(withBank(probes.map((p) => ({ ...p, question: `${p.group}?` })), probes).map((p) => p.question)).toEqual(['what?', 'who?', 'when?', 'where?', 'why-how?'])
    expect(probes.every((p) => p.probe && p.freeText && p.options.length === 0 && /^D\d+$/.test(p.bank))).toBe(true)
    expect(probes.map((p) => p.question)).toEqual(probes.map((p) => DISCOVERY_BANK.find((q) => q.id === p.bank).text))
    expect(bankProbes('', declared)).toEqual([])
  })
})
