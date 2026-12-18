// Stage 2 categories: a model that writes a near synonym for one of the six
// categories ("communication", "quality", "reputation") gave a complete answer,
// so the stage is not failed for it. Each is mapped to the category it belongs
// to and the word the model wrote is kept. An unknown word still fails.
import { describe, it, expect } from 'vitest'
import { extractStage2 } from '../stages/stage2PainPoints.js'

const pain = (i, category) => ({ id: `pp_${i}`, title: `Pain ${i}`, description: 'Made-up test pain.', severity: 'significant', category })
const answer = (cats) => JSON.stringify(cats.map((c, i) => pain(i + 1, c)))

describe('stage 2 categories', () => {
  it('maps near synonyms to the six categories and keeps the written word', () => {
    const { status, data } = extractStage2(answer(['communication', 'quality', 'reputation', 'time', 'Financial', 'compliance']))
    expect(status).toBe('success')
    expect(data.map((p) => p.category)).toEqual(['productivity', 'risk', 'social', 'time', 'financial', 'risk'])
    expect(data[0].categoryAsWritten).toBe('communication')
    expect(data[3].categoryAsWritten).toBeUndefined()
  })

  it('places the operational words industry runs write (telecom towers: "diagnostic", "training")', () => {
    const { status, data } = extractStage2(answer(['diagnostic', 'training', 'downtime', 'financial', 'maintenance', 'privacy']))
    expect(status).toBe('success')
    expect(data.map((p) => p.category)).toEqual(['productivity', 'productivity', 'time', 'financial', 'productivity', 'risk'])
  })

  it('still fails a category it cannot place', () => {
    const { status } = extractStage2(answer(['communication', 'banana', 'time', 'time', 'time', 'time']))
    expect(status).toBe('model-incomplete')
  })
})
