// The practice sprint (Copilot update §6.7): built from real model output by
// the live parsers, complete, scored by code, labelled as practice.
import { describe, it, expect } from 'vitest'
import { practiceSprint, isPractice } from '../practice.js'
import { itemVerdict } from '../sprintFlow.js'
import { originOf } from '../provenance.js'

describe('the practice project', () => {
  it('is complete, scored and given a verdict by code, and marked as practice', () => {
    const p = practiceSprint()
    expect(isPractice(p)).toBe(true)
    expect(p.status).toBe('complete')
    for (const k of ['stage1', 'stage2', 'stage3', 'stage4', 'stage5', 'stage6']) expect(p[k], k).toBeTruthy()
    expect(Object.keys(p.stage5.pillars).length).toBeGreaterThanOrEqual(5)
    expect(p.compositeScore).toBeGreaterThan(0)
    expect(p.verdict).toBe(itemVerdict(p).verdict)
    expect(originOf(p, 'stage3')).toMatchObject({ by: 'ai', model: 'qwen2.5:7b' })
    expect(originOf(p, 'problemStatement').by).toBe('you')
  })
  it('a new one each time, with its own id', () => {
    expect(practiceSprint().id).not.toBe(practiceSprint().id)
  })
})
