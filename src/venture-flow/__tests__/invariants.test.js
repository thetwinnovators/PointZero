// The invariants PointZero must not break (handoff §10, PRD §16), pinned as
// tests before the subsystem is extracted. ventureFlowShared.test.js already
// covers the four verdict bands and the evidence cap; this file adds the cases
// it does not: invented and missing pillar names, a rationale on every verdict,
// and the runner's behaviour when stages fail.

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { computeCompositeScore, computeVerdict } from '../ventureFlowShared.js'

const P = (scores, extra = {}) => Object.fromEntries(
  Object.entries(scores).map(([name, score]) => [name, { score, ...extra }]),
)

describe('composite score: pillar names the rubric does not define', () => {
  // Current behaviour, recorded on purpose. PRD FR-11 changes this (unknown
  // names become "unmapped" and are excluded); that change must update this
  // test deliberately.
  it('an invented pillar name is weighted 20 by the unknown-name fallback', () => {
    const five = { Desirability: 7, Feasibility: 7, Viability: 7, Defensibility: 7, Responsibility: 7 }
    const withInvented = { ...five, WillingnessToPay: 1 }
    // (7·100 + 1·20) / 120 × 10 = 60
    expect(computeCompositeScore(P(withInvented))).toBe(60)
    expect(computeCompositeScore(P(five))).toBe(70)
  })

  it('a missing pillar shrinks the denominator: four pillars are rescaled to 0–100', () => {
    const four = { Desirability: 8, Feasibility: 8, Viability: 6, Defensibility: 6 }
    // (8·25 + 8·25 + 6·20 + 6·15) / 85 × 10 = 72.35 → 72
    expect(computeCompositeScore(P(four))).toBe(72)
  })

  it('the model-proposed weight on a pillar is honoured when positive', () => {
    expect(computeCompositeScore({ Desirability: { score: 10, weight: 50 }, Feasibility: { score: 0, weight: 50 } })).toBe(50)
  })
})

describe('every verdict carries a rationale naming the number or pillar behind it', () => {
  const cases = [
    { label: 'BUILD',              pillars: P({ Desirability: 8, Feasibility: 8, Viability: 8, Defensibility: 8, Responsibility: 8 }, { evidence: [{ claim: 'x', source: 'user_discovery' }] }), verdict: 'BUILD',    mentions: ['80'] },
    { label: 'VALIDATE (capped)',  pillars: P({ Desirability: 8, Feasibility: 8, Viability: 8, Defensibility: 8, Responsibility: 8 }), verdict: 'VALIDATE', mentions: ['80', 'LLM-only'] },
    { label: 'VALIDATE (partial evidence)', pillars: { ...P({ Desirability: 8, Feasibility: 8, Viability: 8, Defensibility: 8 }), Responsibility: { score: 8, evidence: [{ claim: 'x', source: 'web' }] } }, verdict: 'VALIDATE', mentions: ['80', '20%', '60%'] },
    { label: 'VALIDATE (band)',    pillars: P({ Desirability: 7, Feasibility: 6, Viability: 6, Defensibility: 5, Responsibility: 6 }), verdict: 'VALIDATE', mentions: ['Defensibility', '5/10'] },
    { label: 'PARK',               pillars: P({ Desirability: 5, Feasibility: 5, Viability: 5, Defensibility: 5, Responsibility: 5 }), verdict: 'PARK',     mentions: ['50'] },
    { label: 'DROP (floor)',       pillars: P({ Desirability: 4, Feasibility: 4, Viability: 4, Defensibility: 4, Responsibility: 4 }), verdict: 'DROP',     mentions: ['40', '45'] },
    { label: 'DROP (fatal pillar)', pillars: P({ Desirability: 9, Feasibility: 9, Viability: 9, Defensibility: 2, Responsibility: 9 }), verdict: 'DROP',    mentions: ['Defensibility', '2/10'] },
  ]
  for (const c of cases) {
    it(c.label, () => {
      const r = computeVerdict({ stage5: { pillars: c.pillars } })
      expect(r.verdict).toBe(c.verdict)
      expect(r.rationale.length).toBeGreaterThan(20)
      for (const m of c.mentions) expect(r.rationale).toContain(m)
    })
  }

  it('llm-sourced evidence does not count toward BUILD coverage', () => {
    const pillars = P({ Desirability: 8, Feasibility: 8, Viability: 8, Defensibility: 8, Responsibility: 8 }, { evidence: [{ claim: 'x', source: 'llm' }] })
    expect(computeVerdict({ stage5: { pillars } }).verdict).toBe('VALIDATE')
  })

  it('the model-proposed composite is ignored when the item stores none: the verdict is computed from pillars', () => {
    const pillars = P({ Desirability: 3, Feasibility: 3, Viability: 3, Defensibility: 3, Responsibility: 3 })
    expect(computeVerdict({ stage5: { pillars, compositeScore: 95 } }).verdict).toBe('DROP')
  })
})

// ── Runner: a failed stage does not fail the run; save after every stage ─────

vi.mock('../../lib/llm/ollama.js', () => ({ streamChat: vi.fn() }))
vi.mock('../ventureFlowStorage.js', () => ({ saveItem: vi.fn(async () => {}) }))
vi.mock('../../diagnostics/errorStore.js', () => ({ captureError: vi.fn() }))

describe('runVentureFlow', async () => {
  const { readFileSync } = await import('node:fs')
  const { fileURLToPath } = await import('node:url')
  const { dirname, join } = await import('node:path')
  const here = dirname(fileURLToPath(import.meta.url))
  const raw = (n) => readFileSync(join(here, 'fixtures', 'stage-raw', `stage${n}.txt`), 'utf8')

  const { streamChat } = await import('../../lib/llm/ollama.js')
  const { saveItem } = await import('../ventureFlowStorage.js')
  const { runVentureFlow } = await import('../ventureFlowRunner.js')

  const item = { id: 'vf_t', title: 'T', problemStatement: 'A problem worth testing.' }

  // streamChat is an async generator; reply with one chunk per call.
  function replies(texts) {
    let i = 0
    streamChat.mockImplementation(async function* () { yield texts[i++] ?? '' })
  }

  beforeEach(() => { streamChat.mockReset(); saveItem.mockClear() })

  it('one empty stage → partial, the error is recorded, the other five survive', async () => {
    replies([raw(1), raw(2), '', raw(4), raw(5), raw(6)])
    await runVentureFlow(item)
    const final = saveItem.mock.calls.at(-1)[0]
    expect(final.status).toBe('partial')
    expect(final.stageErrors.stage3).toBe('empty-response')
    expect(final.stage3).toBeNull()
    expect(final.stage5.pillars).toBeTruthy()
    expect(final.verdict).toBeTruthy()
    expect(final.verdictRationale).toBeTruthy()
  })

  it('saves once at start, once after every stage, and once at the end', async () => {
    replies([raw(1), raw(2), raw(3), raw(4), raw(5), raw(6)])
    await runVentureFlow(item)
    expect(saveItem).toHaveBeenCalledTimes(1 + 6 + 1)
    const afterStage2 = saveItem.mock.calls[2][0]
    expect(afterStage2).toHaveProperty('stage2')
    expect(afterStage2).not.toHaveProperty('stage3')
  })

  it('keeps raw stage output on the item (today: the last 600 characters)', async () => {
    replies([raw(1), raw(2), raw(3), raw(4), raw(5), raw(6)])
    await runVentureFlow(item)
    const final = saveItem.mock.calls.at(-1)[0]
    for (let n = 1; n <= 6; n++) expect(final.stageRaw[`stage${n}`]).toBe(raw(n).trim().slice(-600))
  })

  it('the composite and verdict on the item come from code, not the model', async () => {
    replies([raw(1), raw(2), raw(3), raw(4), raw(5), raw(6)])
    await runVentureFlow(item)
    const final = saveItem.mock.calls.at(-1)[0]
    expect(final.compositeScore).toBe(computeCompositeScore(final.stage5.pillars))
    expect(final.verdict).toBe(computeVerdict({ stage5: final.stage5, compositeScore: final.compositeScore }).verdict)
  })

  it('all six stages empty → the run fails with a message, and the item is marked failed', async () => {
    replies(['', '', '', '', '', ''])
    await expect(runVentureFlow(item)).rejects.toThrow(/No output received/)
    expect(saveItem.mock.calls.at(-1)[0].status).toBe('failed')
  })

  it('cancelling returns the item to draft', async () => {
    const ctl = new AbortController()
    streamChat.mockImplementation(async function* () { ctl.abort(); yield raw(1) })
    await expect(runVentureFlow(item, undefined, ctl.signal)).rejects.toThrow()
    expect(saveItem.mock.calls.at(-1)[0].status).toBe('draft')
  })
})

describe('model context ceiling', () => {
  it('the default num_ctx is 4096 (raising it hangs local requests)', async () => {
    localStorage.removeItem('flowagent.ollama.numCtx')
    vi.resetModules()
    const { OLLAMA_CONFIG } = await import('../../lib/llm/ollamaConfig.js')
    expect(OLLAMA_CONFIG.numCtx).toBe(4096)
  })
})
