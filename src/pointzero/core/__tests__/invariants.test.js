// The invariants PointZero must not break (handoff §10, PRD §16), pinned as
// tests before the subsystem is extracted. shared.test.js already
// covers the four verdict bands and the evidence cap; this file adds the cases
// it does not: invented and missing pillar names, a rationale on every verdict,
// and the runner's behaviour when stages fail.

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { computeCompositeScore, computeVerdict } from '../shared.js'

const P = (scores, extra = {}) => Object.fromEntries(
  Object.entries(scores).map(([name, score]) => [name, { score, ...extra }]),
)

describe('composite score: pillar names the rubric does not define', () => {
  // PRD FR-11 (Phase 4c): names are mapped onto the five; unknown names are
  // unmapped and excluded, and the PRD's weights apply whatever the model
  // writes. This replaces the old "weighted 20" fallback on purpose.
  it('an invented pillar name is left out of the score', () => {
    const five = { Desirability: 7, Feasibility: 7, Viability: 7, Defensibility: 7, Responsibility: 7 }
    expect(computeCompositeScore(P({ ...five, WillingnessToPay: 1 }))).toBe(70)
    expect(computeCompositeScore(P(five))).toBe(70)
    // An invented pillar at 1 cannot trip the "pillar at 2 or below" DROP rule.
    expect(computeVerdict({ stage5: { pillars: P({ ...five, Impact: 1 }) } }).verdict).not.toBe('DROP')
  })

  it('spelling variants and named compounds map onto the five; related concepts do not', () => {
    const p = P({ desirability: 8, 'Technical Feasibility': 6, BUSINESS_VIABILITY: 7, Defensibility: 5, 'ethical-responsibility': 9, ProblemSeverity: 1 })
    expect(computeCompositeScore(p)).toBe(Math.round((8 * 25 + 6 * 25 + 7 * 20 + 5 * 15 + 9 * 15) / 100 * 10))
  })

  it('a weight the model writes is ignored; the PRD weights apply', () => {
    const p = P({ Desirability: 10, Feasibility: 0, Viability: 0, Defensibility: 0, Responsibility: 0 }, { weight: 1 })
    p.Desirability.weight = 99
    expect(computeCompositeScore(p)).toBe(25)
  })

  it('a second name for the same pillar is ignored; the exact name wins', () => {
    const p = P({ 'Customer Desirability': 2, Desirability: 8, Feasibility: 8, Viability: 8, Defensibility: 8, Responsibility: 8 })
    expect(computeCompositeScore(p)).toBe(80)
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
    { label: 'VALIDATE (partial evidence)', pillars: { ...P({ Desirability: 8, Feasibility: 8, Viability: 8, Defensibility: 8 }), Responsibility: { score: 8, evidence: [{ claim: 'x', source: 'web', confirmedAt: '2026-11-20T00:00:00Z', publishedDate: new Date(Date.now() - 30 * 864e5).toISOString() }] } }, verdict: 'VALIDATE', mentions: ['80', '20%', '60%'] },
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
vi.mock('../storage.js', () => ({ saveItem: vi.fn(async () => {}) }))

describe('runSprint', async () => {
  const { readFileSync } = await import('node:fs')
  const { fileURLToPath } = await import('node:url')
  const { dirname, join } = await import('node:path')
  const here = dirname(fileURLToPath(import.meta.url))
  const raw = (n) => readFileSync(join(here, 'fixtures', 'stage-raw', `stage${n}.txt`), 'utf8')

  const { streamChat } = await import('../../lib/llm/ollama.js')
  const { saveItem } = await import('../storage.js')
  const { runSprint } = await import('../runner.js')

  const item = { id: 'vf_t', title: 'T', problemStatement: 'A problem worth testing.' }

  // streamChat is an async generator; reply with one chunk per call. A repair
  // call (lib/llm/callModel.js: the problem sent back) gets the same answer
  // again, as a model that cannot do better would give: stage 2's recorded
  // answer has 5 pain points where 6–10 are asked, so it is repaired once.
  const isRepair = (messages) => /could not be used/.test(String(messages?.at(-1)?.content ?? ''))
  function replies(texts) {
    let i = 0
    streamChat.mockImplementation(async function* (messages) { yield isRepair(messages) ? texts[i - 1] ?? '' : texts[i++] ?? '' })
  }

  beforeEach(() => { streamChat.mockReset(); saveItem.mockClear() })

  it('one empty stage → partial, the error is recorded, the other five survive', async () => {
    replies([raw(1), raw(2), '', raw(4), raw(5), raw(6)])
    await runSprint(item)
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
    await runSprint(item)
    expect(saveItem).toHaveBeenCalledTimes(1 + 6 + 1)
    const afterStage2 = saveItem.mock.calls[2][0]
    expect(afterStage2).toHaveProperty('stage2')
    expect(afterStage2).not.toHaveProperty('stage3')
  })

  it('keeps the complete raw output of every stage on the item (FR-19)', async () => {
    replies([raw(1), raw(2), raw(3), raw(4), raw(5), raw(6)])
    await runSprint(item)
    const final = saveItem.mock.calls.at(-1)[0]
    for (let n = 1; n <= 6; n++) expect(final.stageRaw[`stage${n}`]).toBe(raw(n).trim())
  })

  it('the composite and verdict on the item come from code, not the model', async () => {
    replies([raw(1), raw(2), raw(3), raw(4), raw(5), raw(6)])
    await runSprint(item)
    const final = saveItem.mock.calls.at(-1)[0]
    expect(final.compositeScore).toBe(computeCompositeScore(final.stage5.pillars))
    expect(final.verdict).toBe(computeVerdict({ stage5: final.stage5, compositeScore: final.compositeScore }).verdict)
  })

  it('all six stages empty → the run fails with a message, and the item is marked failed', async () => {
    replies(['', '', '', '', '', ''])
    await expect(runSprint(item)).rejects.toThrow(/No output received/)
    expect(saveItem.mock.calls.at(-1)[0].status).toBe('failed')
  })

  it('a thinking model that answers with only thinking is reported as such (FR-17)', async () => {
    let i = 0
    streamChat.mockImplementation(async function* (m, opts) {
      if (isRepair(m)) { yield raw(i); return }
      i++; if (i === 3 && opts?.meta) opts.meta.thinking = true; yield i === 3 ? '' : raw(i)
    })
    await runSprint(item)
    expect(saveItem.mock.calls.at(-1)[0].stageErrors.stage3).toBe('thinking-empty')
  })

  it('a stage whose prompt nearly fills the context window is recorded (FR-18)', async () => {
    replies([raw(1), raw(2), raw(3), raw(4), raw(5), raw(6)])
    await runSprint({ ...item, problemStatement: 'x'.repeat(12000) })
    const final = saveItem.mock.calls.at(-1)[0]
    expect(final.contextWarnings.stage1).toMatchObject({ numCtx: 4096 })
    expect(final.contextWarnings.stage1.estimatedTokens).toBeGreaterThan(2596)
  })

  it('cancelling returns the item to draft', async () => {
    const ctl = new AbortController()
    streamChat.mockImplementation(async function* () { ctl.abort(); yield raw(1) })
    await expect(runSprint(item, undefined, ctl.signal)).rejects.toThrow()
    expect(saveItem.mock.calls.at(-1)[0].status).toBe('draft')
  })

  // ── Per-stage retry (FR-4) ──
  async function fullRun(texts = [raw(1), raw(2), '', raw(4), raw(5), raw(6)]) {
    replies(texts)
    await runSprint(item)
    const done = saveItem.mock.calls.at(-1)[0]
    streamChat.mockReset(); saveItem.mockClear()
    return done
  }

  it('retrying one stage calls the model once, fills that stage, and keeps the other five as they were', async () => {
    const partial = await fullRun()
    expect(partial.status).toBe('partial')
    replies([raw(3)])
    await runSprint(partial, undefined, undefined, { only: ['stage3'] })
    expect(streamChat).toHaveBeenCalledTimes(1)
    const final = saveItem.mock.calls.at(-1)[0]
    // Still partial: stage 2's recorded answer is incomplete (5 pain points,
    // 6 to 10 asked), and an incomplete stage is not done (agent-quality F3).
    expect(final.status).toBe('partial')
    expect(final.stageErrors.stage2).toBe('model-incomplete')
    expect(final.stage3).toBeTruthy()
    expect(final.stageErrors.stage3).toBeNull()
    for (const k of ['stage1', 'stage2', 'stage4', 'stage5', 'stage6']) expect(final[k]).toEqual(partial[k])
    expect(final.stageRaw.stage1).toBe(partial.stageRaw.stage1)
  })

  it('a retry that gets nothing back keeps the project partial, never failed', async () => {
    const partial = await fullRun()
    replies([''])
    await expect(runSprint(partial, undefined, undefined, { only: ['stage3'] })).rejects.toThrow(/No output received/)
    const final = saveItem.mock.calls.at(-1)[0]
    expect(final.status).toBe('partial')
    expect(final.stage5).toEqual(partial.stage5)
  })

  it('re-running the scorecard keeps the evidence on the pillars, and the verdict counts it', async () => {
    const done = await fullRun([raw(1), raw(2), raw(3), raw(4), raw(5), raw(6)])
    const names = Object.keys(done.stage5.pillars)
    const mine = { id: 'ev1', source: 'user_discovery', claim: '12 interviews' }
    const withEvidence = { ...done, stage5: { ...done.stage5, pillars: Object.fromEntries(names.map((n) => [n, { ...done.stage5.pillars[n], evidence: [mine] }])) } }
    replies([raw(5)])
    await runSprint(withEvidence, undefined, undefined, { only: ['stage5'] })
    const final = saveItem.mock.calls.at(-1)[0]
    for (const n of names) expect(final.stage5.pillars[n].evidence).toEqual([mine])
    expect(final.verdict).toBe(computeVerdict(final).verdict)
  })
})

describe('model context ceiling', () => {
  it('the context window can never be set above 4096', async () => {
    const { clampNumCtx, setOllamaNumCtx, OLLAMA_CONFIG } = await import('../../lib/llm/ollamaConfig.js')
    expect(clampNumCtx(8192)).toBe(4096)
    expect(clampNumCtx(2048)).toBe(2048)
    expect(clampNumCtx('junk')).toBe(4096)
    setOllamaNumCtx(16384)
    expect(OLLAMA_CONFIG.numCtx).toBe(4096)
    localStorage.setItem('pz_ollama_num_ctx', '8192')
    vi.resetModules()
    expect((await import('../../lib/llm/ollamaConfig.js')).OLLAMA_CONFIG.numCtx).toBe(4096)
    localStorage.removeItem('pz_ollama_num_ctx')
  })

  it('the default num_ctx is 4096 (raising it hangs local requests)', async () => {
    localStorage.removeItem('pz_ollama_num_ctx')
    vi.resetModules()
    const { OLLAMA_CONFIG } = await import('../../lib/llm/ollamaConfig.js')
    expect(OLLAMA_CONFIG.numCtx).toBe(4096)
  })
})
