// An innovation sprint, as a document.
//
// The layout will change. What must not is that the export carries everything
// the sprint produced — the first version looked complete and silently dropped
// twenty-two thousand characters of it — and that a stage which produced
// nothing prints as absent rather than being filled in.

import { describe, it, expect } from 'vitest'
import { renderSprintHtml, solutionDiagram, type SprintItem } from '../sprintPdf.js'

const full: SprintItem = {
  id: 'vf_test',
  conceptTitle: 'BatchFlowPro',
  shortSummary: 'Streamlines preparation for remote workshops.',
  problemStatement: 'Workshop preparation takes weeks of chasing people.',
  verdict: 'VALIDATE',
  verdictRationale: 'Composite 69 is promising; the weakest pillar is Feasibility.',
  compositeScore: 69,
  wedge: 'B2B_SAAS',
  status: 'complete',
  stage1: {
    who: { primary: 'Batch developers', adjacent: ['DBAs', 'CloudOps'] },
    what: 'Preparing for remote workshops.',
    whyHow: { rootCause: 'Knowledge sits with individuals and is never written down.' },
    evidence: [{ claim: 'Three teams reported the same delay.', source: 'interviews' }],
  },
  stage2: [
    { id: 'pp_1', title: 'Gathering detailed information', description: 'Chasing SMEs.',
      severity: 'critical', category: 'time', affectedPersona: 'Batch developers' },
  ],
  stage3: [
    { id: 'sc_1', title: 'BatchFlowPro', pitch: 'Collects and structures SME knowledge.',
      addressesPainIds: ['pp_1'], mechanism: 'A modular intake.' },
  ],
  stage4: [
    { name: 'Ease of build', weightPct: 15, modelScore: 7, userScore: null, rationale: 'Feasible.' },
  ],
  stage5: {
    pillars: { Desirability: { weight: 25, score: 8, subFactors: [{ name: 'Pain severity', score: 9 }] } },
    // Written as objects on real sprints, and as strings on others.
    drivers: [{ label: 'Streamlined preparation', detail: 'Saves time.' }],
    detractors: ['Complex integration'],
  },
  stage6: {
    next30Days: ['Interview the SMEs — success = a complete list of sources'],
    assumptions: ['All necessary information can be gathered from the participants.'],
  },
  intentDiscovery: '## What they are trying to do\n\nRun a workshop without three weeks of chasing.',
  aiConcept: 'A modular intake that writes the agenda as it collects.',
}

describe('the document carries what the sprint produced', () => {
  const html = renderSprintHtml(full, '2026-09-23')

  it('leads with the recommendation, and ends with the solution', () => {
    expect(html.indexOf('Recommendation')).toBeLessThan(html.indexOf('The solution'))
  })

  it('prints every section', () => {
    for (const s of [
      'Recommendation', 'The problem', 'What people hit', 'Before you build',
      'Execution', 'How it scored', 'Curated information and data', 'The solution',
    ]) expect(html, s).toContain(s)
  })

  // ── The regression this file exists for ──
  //
  // The first version had seven tidy sections and looked finished. BatchFlowPro
  // alone carries 21,775 characters of intent discovery and 1,427 of AI concept,
  // and neither appeared anywhere — a reader comparing it with the old markdown
  // export would have found the PDF shorter with no way to see what was gone.
  it('carries the long-form documents in full, not summarised', () => {
    expect(html).toContain('Intent-driven discovery')
    expect(html).toContain('Run a workshop without three weeks of chasing')
    expect(html).toContain('AI-enhanced concept')
    expect(html).toContain('writes the agenda as it collects')
  })

  it('keeps the root cause, which lives inside an object on some sprints', () => {
    expect(html).toContain('Knowledge sits with individuals')
  })

  // `evidence` is a list of {claim, source}. Read as a string it printed
  // nothing, so a sprint that HAD evidence looked like one that had none.
  it('prints evidence with the source beside the claim', () => {
    expect(html).toContain('Three teams reported the same delay')
    expect(html).toContain('interviews')
  })

  // Drivers come back as objects on some sprints and strings on others. Read
  // one way, the other printed a column of "[object Object]".
  it('reads a list entry whichever way the stage wrote it', () => {
    expect(html).toContain('Streamlined preparation')
    expect(html).toContain('Saves time')
    expect(html).toContain('Complex integration')
    expect(html).not.toContain('[object Object]')
  })

  it('splits a 30-day step from the test that closes it', () => {
    expect(html).toContain('Interview the SMEs')
    expect(html).toContain('Done when')
    expect(html).toContain('a complete list of sources')
  })
})

describe('a stage that produced nothing', () => {
  const bare = renderSprintHtml({ id: 'vf_bare', title: 'Untouched', status: 'draft' }, '2026-09-23')

  // An export that quietly invents a 30-day plan is worse than one that admits
  // the sprint never made one.
  it('says so rather than filling it in', () => {
    expect(bare).toContain('section is empty rather than estimated')
  })

  it('still prints every heading, so nothing looks skipped', () => {
    for (const s of ['Recommendation', 'Execution', 'The solution']) expect(bare).toContain(s)
  })

  it('renders at all, which a partial sprint has to', () => {
    expect(bare).toContain('<!doctype html>')
    expect(bare).toContain('Untouched')
  })
})

describe('the diagram', () => {
  // Drawn rather than fetched: this renders in a headless browser with no
  // network, where an icon font from a CDN prints as an empty box.
  it('names the three columns and the mechanism', () => {
    const svg = solutionDiagram('BatchFlowPro', ['Gathering information'], 'B2B_SAAS')
    expect(svg).toContain('WHAT PEOPLE HIT')
    expect(svg).toContain('THE MECHANISM')
    expect(svg).toContain('WHAT CHANGES')
    expect(svg).toContain('BatchFlowPro')
    expect(svg).toContain('<svg')
  })

  it('draws nothing when the concept addresses no recorded pain', () => {
    expect(solutionDiagram('BatchFlowPro', [], 'B2B_SAAS')).toBe('')
  })

  it('says the arrow is a claim rather than a measurement', () => {
    const svg = solutionDiagram('X', ['a pain'], 'a wedge')
    expect(svg).toMatch(/claim the sprint made, not a result it measured/)
  })
})
