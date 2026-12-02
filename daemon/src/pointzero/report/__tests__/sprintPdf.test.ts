// An innovation sprint, as a document.
//
// The layout will change. What must not is that the export carries everything
// the sprint produced — the first version looked complete and silently dropped
// twenty-two thousand characters of it — and that a stage which produced
// nothing prints as absent rather than being filled in.

import { describe, it, expect } from 'vitest'
import {
  renderSprintHtml, solutionDiagram, parseDiscovery, aiTag, type SprintItem,
} from '../sprintPdf.js'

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
    expect(svg).toMatch(/claim the project made, not a result it measured/)
  })
})

// ── The discovery interview ──────────────────────────────────────────────────
//
// It was in the export before this, as one entry among seven in the appendix,
// printed as an undifferentiated wall of markdown six sections behind the
// claims built on it. Two things have to hold now: the exchange is readable as
// an exchange, and the page says where the answers came from. Everything in the
// report above it — the pains, the score, the verdict — is derived from these
// answers, so a reader who takes them for field research will over-trust the
// whole chain.

const TRANSCRIPT = `### Q1:
**WHO: What specific pain points do batch developers and DBAs experience?**

- **Batch Developers:**
  - Frequent delays from manual error handling.
- **DBAs:**
  - Data inconsistencies that require updates in the batch processes.

### Q2:
**CURRENT STATE: How do current batch flows impact audit accuracy?**

Files move by FTP, which is unreliable and slow.

### Q3:
**What would good look like a year from now?**

One place to see every run.`

describe('reading the interview back', () => {
  const qas = parseDiscovery(TRANSCRIPT)

  it('splits it into the exchanges it was written as', () => {
    expect(qas.map((q) => q.n)).toEqual(['1', '2', '3'])
  })

  it('keeps the lens the question asks through, apart from the question', () => {
    expect(qas[0]!.label).toBe('WHO')
    expect(qas[0]!.question).toBe(
      'What specific pain points do batch developers and DBAs experience?')
    expect(qas[1]!.label).toBe('CURRENT STATE')
  })

  it('reads a question that carries no lens', () => {
    expect(qas[2]!.label).toBe('')
    expect(qas[2]!.question).toBe('What would good look like a year from now?')
  })

  it('keeps the whole answer, including its markdown', () => {
    expect(qas[0]!.answer).toContain('- **Batch Developers:**')
    expect(qas[0]!.answer).toContain('Frequent delays from manual error handling.')
    expect(qas[0]!.answer, 'the question is not repeated inside its own answer')
      .not.toContain('What specific pain points')
  })

  // Somebody typing straight into the box writes no headings. Losing the
  // structure is fine; losing the content is not.
  it('gives back nothing for free-form text, so the caller prints it whole', () => {
    expect(parseDiscovery('We spoke to three teams. They all said the same thing.')).toEqual([])
    expect(parseDiscovery('')).toEqual([])
    expect(parseDiscovery(null)).toEqual([])
  })
})

describe('the discovery section', () => {
  const html = renderSprintHtml({ ...full, problemDiscovery: TRANSCRIPT }, '2026-09-23')

  // Anchored on the heading markup, not the words: the stylesheet above the
  // body talks about questions and answers too, and matching prose found a CSS
  // comment and read the section as coming first.
  const titleAt = (t: string) => html.indexOf(`class="page-title">${t}<`)

  it('has a section of its own, behind the problem it framed', () => {
    expect(titleAt('The problem')).toBeGreaterThan(-1)
    expect(titleAt('The problem')).toBeLessThan(titleAt('The discovery interview'))
    expect(titleAt('The discovery interview')).toBeLessThan(titleAt('What people hit'))
  })

  it('prints every question and every answer', () => {
    expect(html).toContain('What specific pain points do batch developers and DBAs experience?')
    expect(html).toContain('Frequent delays from manual error handling.')
    expect(html).toContain('How do current batch flows impact audit accuracy?')
    expect(html).toContain('Files move by FTP')
    expect(html).toContain('One place to see every run.')
  })

  // The answers group complaints under the persona that has them, indented one
  // level. The markdown renderer only matched a list item at the start of a
  // line, so those indented lines fell through to the paragraph branch and a
  // real answer — three personas, three complaints each — printed as one run-on
  // line with its hyphens still attached.
  it('keeps a complaint under the persona it belongs to', () => {
    expect(html).toContain('<li><strong>Batch Developers:</strong><ul>'
      + '<li>Frequent delays from manual error handling.</li></ul></li>')
    expect(html, 'a sub-item still carrying its marker never became a list item')
      .not.toMatch(/<p>[^<]*- Frequent delays/)
  })

  // The single most important sentence on the page.
  it('says the answers are written in the user\'s voice, not gathered from one', () => {
    expect(html).toMatch(/Answered in the target user(?:'|&#39;)s voice/)
    expect(html).toMatch(/stated experience, not observed behaviour/)
  })

  it('does not also print it in the appendix', () => {
    expect(html.match(/Frequent delays from manual error handling\./g) ?? []).toHaveLength(1)
    expect(html).not.toContain('>Problem discovery<')
  })

  it('prints free-form answers whole when there are no questions to split on', () => {
    const typed = renderSprintHtml(
      { ...full, problemDiscovery: 'We spoke to three teams; all said the same.' }, '2026-09-23')
    expect(typed).toContain('We spoke to three teams')
  })

  it('says so when the sprint never ran the interview', () => {
    const none = renderSprintHtml({ ...full, problemDiscovery: '' }, '2026-09-23')
    expect(none).toContain('The discovery interview')
    expect(none).toContain('The discovery stage writes this interview.')
  })
})

describe('Phase 4c: PRD weights, coverage, launch kit, brand', () => {
  const base = {
    id: 's', title: 'Gym churn', problemStatement: 'p', verdict: 'VALIDATE', compositeScore: 80,
    pillarCoverage: { scored: 4, total: 5, unmapped: ['Impact'] },
    stage5: { pillars: { Desirability: { score: 8, weight: 99 }, Feasibility: { score: 8 }, Viability: { score: 8 }, Defensibility: { score: 8 }, Impact: { score: 2, weight: 20 } } },
  }

  it('shows the PRD weights, never the model\'s, and marks unknown pillars as left out', () => {
    const html = renderSprintHtml(base as any, '2026-12-01')
    expect(html).toContain('25% weight')
    expect(html).not.toContain('99% weight')
    expect(html).toMatch(/Impact<span class="bar-w">not one of the five pillars; left out of the score/)
    expect(html).toContain('4/5 pillars, not comparable with other projects')
  })

  it('includes the launch kit text, escapes it, and names the HTML artifacts without embedding them (FR-23)', () => {
    const html = renderSprintHtml({ ...base, buildKit: { artifacts: {
      onePager: { markdown: '# Gym churn\nA one-pager <script>x</script>' },
      experimentPlan: { markdown: '1. Smoke test' },
      landingPage: { html: '<html><script>alert(1)</script></html>' },
    } } } as any, '2026-12-01')
    expect(html).toContain('Launch kit')
    expect(html).toContain('Smoke test')
    expect(html).not.toContain('<script>')
    expect(html).toContain('Also generated: a landing page')
  })

  it('leaves the launch kit section out when there is none', () => {
    expect(renderSprintHtml(base as any, '2026-12-01')).not.toContain('Launch kit')
  })

  it('the mark is square, and the cover has no circles', () => {
    const html = renderSprintHtml(base as any, '2026-12-01')
    expect(html).not.toMatch(/<circle|border-radius:\s*50%/)
  })
})

// Copilot update UA-4: a verdict that rests on unreviewed assumptions is never
// printed as final.
describe('a provisional verdict', () => {
  const open = { id: 'as_discovery', text: 't', origin: 'copilot-draft', affects: 'analysis', reviewedAt: null }
  it('is labelled provisional on the cover and in the recommendation while assumptions are unreviewed', () => {
    const html = renderSprintHtml({ ...full, copilotAssumptions: [open] }, '2026-09-23')
    expect(html).toContain('Provisional: 1 assumption Copilot made has not been reviewed, so this verdict is not final.')
    expect(html).toContain('<div class="s">Provisional</div>')
  })
  it('is final once they are reviewed, or when there are none', () => {
    expect(renderSprintHtml({ ...full, copilotAssumptions: [{ ...open, reviewedAt: '2026-12-01' }] }, '2026-09-23')).not.toContain('Provisional')
    expect(renderSprintHtml(full, '2026-09-23')).not.toContain('Provisional')
  })
})

// Phase 5e: who wrote what, in the PDF.
describe('AI and you in the report', () => {
  it('marks sections the AI wrote and explains the marks; stages of older sprints count as AI', () => {
    const html = renderSprintHtml({ ...full, provenance: { problemDiscovery: { by: 'ai-edited' } } }, '2026-09-23')
    expect(html).toContain('Sections marked (AI) were written by the AI')
    expect(aiTag({ ...full, provenance: {} }, ['stage2'])).toBe(' (AI)')
    expect(aiTag({ ...full, provenance: { stage2: { by: 'you' } } }, ['stage2'])).toBe('')
    expect(aiTag({ ...full, problemDiscovery: 'x', provenance: { problemDiscovery: { by: 'ai-edited' } } }, ['problemDiscovery'])).toBe(' (AI, edited by you)')
  })
})

// RV-8: a report with items waiting in the review queue says so on the cover.
describe('unreviewed content', () => {
  const queued = { id: 'rv_1', group: 'content', target: 'stage5', state: 'pending' }
  it('is labelled on the cover, and the verdict is provisional, until nothing is pending', () => {
    const html = renderSprintHtml({ ...full, reviewItems: [queued] }, '2026-09-23')
    expect(html).toContain('Contains unreviewed content (1 item to review)')
    expect(html).toContain('Provisional: 1 item waits in the review queue, so this verdict is not final.')
    const reviewed = renderSprintHtml({ ...full, reviewItems: [{ ...queued, state: 'approved' }] }, '2026-09-23')
    expect(reviewed).not.toContain('unreviewed content')
    expect(reviewed).not.toContain('Provisional')
  })
})
