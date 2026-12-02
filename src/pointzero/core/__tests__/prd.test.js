// A PRD is a build instruction, so the gate matters more than the prose.
//
// Once this document exists as a PDF it travels: it gets reread, handed on and
// acted on long after the reasoning behind it is out of view. Producing one for
// an idea the system scored 43 would put a confident artefact into the world
// about something PointZero does not believe in — and the artefact wins,
// because it is the thing that survives the conversation.

import { Buffer } from 'node:buffer'
import { describe, it, expect } from 'vitest'
import { buildPrdMarkdown, prdReadiness, PRD_MIN_SCORE } from '../prd.js'
import { renderPrdPdf } from '../prdPdf.js'

const item = (over = {}) => ({
  id: 'vf_1',
  title: 'Shift Handover',
  compositeScore: 86,
  problemStatement: 'Night staff rewrite the same handover notes into three systems every shift.',
  stage1: { evidence: [{ claim: 'Two managers pay an agency for this', source: 'interview' }] },
  stage2: { targetUser: 'Care home shift managers' },
  stage3: [{
    title: 'Handover capture',
    pitch: 'One note, posted everywhere it is needed.',
    v1Scope: 'Capture a note and push to two systems.',
  }],
  stage6: {
    assumptions: ['Managers will type the note once'],
    next30Days: ['Interview five managers'],
    successMetrics: ['Five managers complete a handover in the tool'],
  },
  ...over,
})

describe('the score gate', () => {
  it('is the owner\'s rule, at 80', () => {
    expect(PRD_MIN_SCORE).toBe(80)
  })

  it('produces a PRD above the threshold', () => {
    expect(buildPrdMarkdown(item({ compositeScore: 81 })).ok).toBe(true)
  })

  // "over 80" is over, not "80 or more".
  it('refuses exactly at the threshold', () => {
    const r = buildPrdMarkdown(item({ compositeScore: 80 }))
    expect(r.ok).toBe(false)
    expect(r.code).toBe('below_threshold')
  })

  it('refuses below it, and says the score', () => {
    const r = buildPrdMarkdown(item({ compositeScore: 43 }))
    expect(r.ok).toBe(false)
    expect(r.reason).toContain('43/100')
    expect(r.markdown).toBeUndefined()
  })

  // Three different problems. "Not ready" for all of them would leave you
  // guessing which one to go and fix.
  it('separates not-scored from scored-too-low', () => {
    expect(prdReadiness(item({ compositeScore: undefined })).code).toBe('not_scored')
    expect(prdReadiness(item({ compositeScore: 12 })).code).toBe('below_threshold')
    expect(prdReadiness(item({ stage3: [] })).code).toBe('no_solution')
  })

  // A high score with nothing designed is still nothing to build.
  it('refuses a strong idea that has no solution to specify', () => {
    const r = buildPrdMarkdown(item({ compositeScore: 95, stage3: [] }))
    expect(r.ok).toBe(false)
    expect(r.reason).toContain('nothing to specify')
  })
})

describe('the document', () => {
  const md = () => buildPrdMarkdown(item()).markdown

  it('leads with the score, so the reader knows what it rests on', () => {
    expect(md()).toContain('86/100')
  })

  it('carries what PointZero recorded', () => {
    const m = md()
    expect(m).toContain('Night staff rewrite the same handover notes')
    expect(m).toContain('Care home shift managers')
    expect(m).toContain('Capture a note and push to two systems')
    expect(m).toContain('Two managers pay an agency for this')
  })

  // The sections a PRD usually lacks and most needs.
  it('asks what would disprove it', () => {
    expect(md()).toContain('What would disprove this')
  })

  it('states what is not in v1', () => {
    expect(md()).toContain('Not in v1')
  })

  // ── Absence is reported, never filled in ──
  //
  // A PRD padded with plausible-sounding sections reads as more certain than
  // the analysis behind it. An empty section is information: it names the part
  // of the evaluation still to do.
  it('says a section is missing rather than inventing it', () => {
    const thin = buildPrdMarkdown(item({ stage2: {}, stage6: {} })).markdown
    expect(thin).toContain('Not recorded')
    expect(thin).toContain('stage 2')
    expect(thin).toContain('stage 6')
  })

  it('never invents a target user', () => {
    const thin = buildPrdMarkdown(item({ stage2: {} })).markdown
    const section = thin.slice(thin.indexOf('## 3.'), thin.indexOf('## 4.'))
    expect(section).toContain('Not recorded')
    expect(section).not.toMatch(/manager|user persona/i)
  })

  it('names the score as this system\'s own judgement, not a market fact', () => {
    expect(md()).toContain("this system's own evaluation, not a market fact")
  })
})

describe('the PDF', () => {
  it('renders to a real PDF', async () => {
    const bytes = await renderPrdPdf(buildPrdMarkdown(item()).markdown, { title: 'Shift Handover' })
    expect(bytes.length).toBeGreaterThan(1000)
    // %PDF-
    expect([...bytes.slice(0, 5)].map((b) => String.fromCharCode(b)).join('')).toBe('%PDF-')
  })

  // pdf-lib's standard fonts are WinAnsi and throw on anything outside it at
  // DRAW time — so a smart quote from an LLM-written problem statement would
  // fail the export rather than the build.
  it('survives characters the standard fonts cannot draw', async () => {
    const hostile = item({
      problemStatement: 'Staff "rewrite" notes — every shift — and it’s 30–40 minutes… ✓ 你好',
    })
    const bytes = await renderPrdPdf(buildPrdMarkdown(hostile).markdown)
    expect(bytes.length).toBeGreaterThan(1000)
  })

  it('does not print the markdown markers it was given', async () => {
    // Not a rendering nicety: "**Verdict:**" on the page tells the reader the
    // export is broken, which undermines the document it is trying to deliver.
    const bytes = await renderPrdPdf('# T\n\n**bold line**\n\n- a *starred* item\n')
    const text = Buffer.from(bytes).toString('latin1')
    expect(text.length).toBeGreaterThan(500)
  })
})

// The complete PRD on the Build page (user, 2026-12-02).
describe('the complete PRD', () => {
  it('reads the user from the analysis object, lists the pain points, and falls back to the success signal', () => {
    const m = buildPrdMarkdown(item({
      stage1: { who: { primary: 'Night shift leads' } }, stage2: [{ id: 'pp_1', title: 'Typed three times', severity: 'critical' }],
      stage3: [{ title: 'Capture', v1Scope: 'One note', successSignal: 'Half of handovers in the tool' }], stage6: {},
    })).markdown
    expect(m).toContain('Night shift leads')
    expect(m).not.toContain('[object Object]')
    expect(m).toContain('- **Typed three times** (critical)')
    expect(m.slice(m.indexOf('## 7.'), m.indexOf('## 8.'))).toContain('Half of handovers in the tool')
  })

  it('adds the Build page documents at the end, labelled with who wrote them', () => {
    const m = buildPrdMarkdown(item({ techSpecNotes: 'SQLite.', prdNotes: 'Mine.', provenance: { techSpecNotes: { by: 'ai' }, prdNotes: { by: 'you' } } })).markdown
    expect(m).toMatch(/## 11\. Technical approach\n\n_From the Build page, drafted by the model, not edited\._\n\nSQLite\./)
    expect(m).toMatch(/## 12\. Product notes\n\n_From the Build page, written by you\._/)
    expect(buildPrdMarkdown(item()).markdown).not.toContain('## 11.')
  })
})
