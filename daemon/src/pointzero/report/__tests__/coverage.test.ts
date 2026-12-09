// UX review G3 (§6.2): every stored object appears in the report or is
// explicitly excluded. Two checks: the matrix accounts for every field in
// sprints/fields.ts, and a project with a recognisable marker in each mapped
// field prints every marker, in the idea report and in the client report.

import { describe, it, expect } from 'vitest'
import { FIELDS } from '../../sprints/fields.js'
import { COVERAGE, unmapped } from '../coverage.js'
import { renderSprintHtml, type SprintItem } from '../sprintPdf.js'
import { renderClientHtml, clientFileName } from '../clientPdf.js'

const AT = '2026-11-01T10:00:00Z'
const m = (k: string): string => `MK${k}MK`

/** One value per field, and what the report must show for it (default: the marker). */
const IDEA: Record<string, [unknown, string?]> = {
  id: ['pz_cov', 'pz_cov'],
  title: [m('title'), m('title')],
  conceptTitle: [m('conceptTitle')],
  shortSummary: [m('shortSummary')],
  status: ['partial', 'partial'],
  createdAt: ['2026-10-02T00:00:00Z', '2026-10-02'],
  updatedAt: ['2026-10-30T00:00:00Z', '2026-10-30'],
  projectMode: ['idea', 'Evaluate an idea'],
  provenance: [{ stage1: { by: 'ai', model: m('model'), via: 'ollama' } }, m('model')],
  problemStatement: [m('problemStatement')],
  problemDiscovery: [`1. **Who?** ${m('problemDiscovery')}`, m('problemDiscovery')],
  wedge: [m('wedge')],
  ideaScore: [41, '41'],
  stage1: [{ who: m('stage1'), what: 'x' }, m('stage1')],
  stage2: [[{ id: 'p1', title: m('stage2'), description: 'd', severity: 'high' }], m('stage2')],
  stage3: [[{ id: 's1', title: m('stage3'), pitch: 'p', addressesPainIds: ['p1'] }], m('stage3')],
  stage4: [[{ name: m('stage4'), weightPct: 15, modelScore: 7, rationale: 'r' }], m('stage4')],
  stage5: [{ pillars: { Desirability: { score: 7, evidence: [{ id: 'e1', source: 'web', claim: m('stage5'), url: 'https://example.org/a', publishedDate: '2026-01-01', confirmedAt: AT }] } } }, m('stage5')],
  stage6: [{ next30Days: [m('stage6')], assumptions: ['Stage assumption'] }, m('stage6')],
  assumptions: [[m('assumptions')]],
  compositeScore: [57, '57'],
  pillarCoverage: [{ scored: 1, total: 5, unmapped: [] }, '1/5 pillars'],
  verdict: ['VALIDATE', 'VALIDATE'],
  verdictRationale: [m('verdictRationale')],
  verdictHistory: [[{ at: AT, from: 'PARK', to: 'VALIDATE', note: m('verdictHistory'), cause: 'evidence' }], m('verdictHistory')],
  disposition: [{ value: 'parked', reason: m('disposition'), decidedAt: AT }, m('disposition')],
  evidenceSummary: [[m('evidenceSummary')]],
  intentDiscovery: [m('intentDiscovery')],
  competitiveResearch: [m('competitiveResearch')],
  aiConcept: [m('aiConcept')],
  userTestingNotes: [m('userTestingNotes')],
  prdNotes: [m('prdNotes')],
  techSpecNotes: [m('techSpecNotes')],
  followUpQuestions: [`1. ${m('followUpQuestions')}?`, m('followUpQuestions')],
  interviewAnswers: [[{ question: 'Q', answer: m('interviewAnswers') }], m('interviewAnswers')],
  buildKit: [{ artifacts: { onePager: { markdown: m('buildKit') } } }, m('buildKit')],
  copilotAssumptions: [[{ id: 'a1', text: m('copilotAssumptions'), affects: 'verdict' }], m('copilotAssumptions')],
  projectContext: [{ targetUser: m('projectContext') }, m('projectContext')],
  reviewItems: [[{ id: 'r1', title: m('reviewItems'), state: 'pending', group: 'content', kind: 'verify' }], m('reviewItems')],
  reviewSignoff: [{ by: m('reviewSignoff'), at: AT }, m('reviewSignoff')],
  runLogs: [[m('runLogs')]],
  stageErrors: [{ stage3: m('stageErrors') }, m('stageErrors')],
  error: [m('error')],
  contextWarnings: [{ stage2: { estimatedTokens: 7999, numCtx: 8192 } }, '7999'],
  researchRuns: [[{ id: 'rr1', startedAt: AT, status: 'complete', timeRange: 'year', queries: [], warnings: [], message: m('researchRuns') }], m('researchRuns')],
  researchSettings: [{ enabled: true, timeRange: m('researchSettings') }, m('researchSettings')],
  toolsUsed: [[m('toolsUsed')]],
  deepResearchEnabled: [true, 'Deep research</th><td>On'],
  source: [m('source')],
  projectType: ['mixed', 'Idea and users'],
  intakeAnswers: [{ audience: { value: 'team', label: m('intakeAnswers'), question: 'Who will see the result?', by: 'copilot' } }, `${m('intakeAnswers')} (assumed by Copilot)`],
  desiredOutputs: [[{ key: 'personas', name: m('desiredOutputs') }], m('desiredOutputs')],
  pathPlan: [{ version: 2, approvedAt: AT, steps: [{ key: 'personas', name: m('pathPlan'), depth: 'deep', skip: false, autoAdded: true }] }, `${m('pathPlan')} (Deep, added for another output)`],
}

const CLIENT: Record<string, [unknown, string?]> = {
  id: ['pz_client', 'pz_client'],
  title: [`Northwind: ${m('title')}`, m('title')],
  status: ['draft', 'draft'],
  createdAt: ['2026-10-02T00:00:00Z', '2026-10-02'],
  updatedAt: ['2026-10-30T00:00:00Z', '2026-10-30'],
  projectMode: ['client_discovery', 'Understand a client'],
  provenance: [{ hypotheses: { by: 'ai', model: m('model') } }, m('model')],
  problemStatement: [m('problemStatement')],
  clientProfile: [{ clientName: 'Northwind', industry: m('clientProfile') }, m('clientProfile')],
  knownUnknown: [{ industry: { state: 'known-public', source: m('knownUnknown') } }, m('knownUnknown')],
  anonymize: [{ enabled: true, alias: 'the pharmacy' }, 'the pharmacy'],
  businessModel: [[{ id: 'b1', block: 'revenue', text: m('businessModel'), basis: { kind: 'client' } }], m('businessModel')],
  operationsMap: [[{ id: 'o1', text: m('operationsMap'), who: 'Pharmacist' }], m('operationsMap')],
  stakeholders: [[{ id: 'k1', text: m('stakeholders'), group: 'internal' }], m('stakeholders')],
  intents: [[{ id: 'i1', kind: 'user', text: m('intents') }, { id: 'i2', kind: 'business', text: 'Cut calls' }, { id: 'c1', kind: 'conflict', a: 'i1', b: 'i2', note: 'Tension' }], m('intents')],
  valueProposition: [[{ id: 'v1', block: 'gains', text: m('valueProposition') }], m('valueProposition')],
  personas: [[{ id: 'pe1', text: m('personas'), review: 'pending', origin: 'model' }], m('personas')],
  journeys: [[{ id: 'j1', kind: 'stage', personaId: 'pe1', text: 'Asks' }, { id: 'j2', kind: 'cell', personaId: 'pe1', lane: 'actions', text: m('journeys') }], m('journeys')],
  uxFindings: [[{ id: 'u1', heuristic: 'visibility', text: m('uxFindings') }], m('uxFindings')],
  uxSource: [{ text: m('uxSource') }, m('uxSource')],
  researchPlan: [[{ id: 'q1', text: m('researchPlan'), method: 'interview' }], m('researchPlan')],
  hypotheses: [[{ id: 'h1', statement: m('hypotheses'), type: 'user', status: 'sourced', risk: 'high', method: 'Ask five', basis: { kind: 'public' } }], m('hypotheses')],
  questionsToAsk: [[{ id: 'qa1', text: m('questionsToAsk'), status: 'open', audience: 'business', type: 'clarification', review: null }], `To ask: ${m('questionsToAsk')}`],
  copilotAssumptions: IDEA['copilotAssumptions']!,
  projectContext: IDEA['projectContext']!,
  reviewItems: IDEA['reviewItems']!,
  reviewSignoff: IDEA['reviewSignoff']!,
  runLogs: IDEA['runLogs']!,
  stageErrors: IDEA['stageErrors']!,
  error: IDEA['error']!,
  contextWarnings: IDEA['contextWarnings']!,
  researchRuns: IDEA['researchRuns']!,
  researchSettings: IDEA['researchSettings']!,
  toolsUsed: IDEA['toolsUsed']!,
  deepResearchEnabled: IDEA['deepResearchEnabled']!,
  source: IDEA['source']!,
  projectType: ['client', 'Client discovery'],
  intakeAnswers: [{ ...(IDEA['intakeAnswers']![0] as object), clientName: { value: 'Northwind', label: 'Northwind', question: "What is the client's name?", by: 'you' } }, IDEA['intakeAnswers']![1]],
  desiredOutputs: IDEA['desiredOutputs']!,
  pathPlan: IDEA['pathPlan']!,
}

const build = (samples: Record<string, [unknown, string?]>): SprintItem =>
  Object.fromEntries(Object.entries(samples).map(([k, [v]]) => [k, v])) as SprintItem

describe('the report coverage matrix', () => {
  it('accounts for every stored field', () => {
    expect(unmapped()).toEqual([])
    for (const k of Object.keys(COVERAGE)) expect(FIELDS.some((f) => f.key === k), `${k} is not a stored field`).toBe(true)
  })

  it('gives every left-out field a reason, and every other field a section', () => {
    for (const [k, c] of Object.entries(COVERAGE)) {
      if (c.excluded) expect(c.idea ?? c.client, k).toBeNull()
      else expect(c.idea ?? c.client, k).toBeTruthy()
    }
  })

  it('has a test sample for every field each report prints', () => {
    for (const [k, c] of Object.entries(COVERAGE)) {
      if (c.idea) expect(IDEA[k], `idea sample for ${k}`).toBeDefined()
      if (c.client) expect(CLIENT[k], `client sample for ${k}`).toBeDefined()
    }
  })
})

describe('what the reports print', () => {
  const ideaHtml = renderSprintHtml(build(IDEA), '2026-11-01', { attachments: [{ name: 'interviews.pdf', ext: 'pdf', size: 2048, pages: 3, permission: 'read', status: 'indexed', uploadedAt: AT }] })
  const clientHtml = renderClientHtml(build(CLIENT), '2026-11-01', { attachments: [] })

  for (const [k, c] of Object.entries(COVERAGE)) {
    if (c.idea) it(`the idea report prints ${k} (${c.idea})`, () => expect(ideaHtml).toContain(IDEA[k]![1] ?? m(k)))
    if (c.client) it(`the client report prints ${k} (${c.client})`, () => expect(clientHtml).toContain(CLIENT[k]![1] ?? m(k)))
  }

  it('leaves the review status out of both PDFs, but keeps the unreviewed label on the cover (user, 2026-12-09)', () => {
    for (const html of [ideaHtml, clientHtml]) {
      expect(html).not.toContain('Review status')
      expect(html).not.toContain(m('reviewItems'))
    }
  })

  it('prints the attachment list, and says when there is none', () => {
    expect(ideaHtml).toContain('interviews.pdf')
    expect(clientHtml).toContain('No files are attached.')
  })

  it('has a contents page and numbers the sections in order', () => {
    for (const html of [ideaHtml, clientHtml]) {
      expect(html).toContain('<h1 class="page-title">Contents</h1>')
      const ns = [...html.matchAll(/<div class="sec-n">(\d+)<\/div>/g)].map((x) => Number(x[1]))
      expect(ns).toEqual(ns.map((_, i) => i + 1))
      expect(html).toContain('Appendix A')
    }
  })

  it('labels an unreviewed report on the cover, whatever else is chosen', () => {
    expect(ideaHtml).toMatch(/Contains unreviewed content \(\d+ items? to review\)/)
    expect(clientHtml).toMatch(/Contains unreviewed content/)
  })

  it('marks what a partial project has not reached as Not completed', () => {
    const html = renderSprintHtml({ id: 'pz_partial', title: 'Partial', problemStatement: 'p' } as SprintItem, '2026-11-01')
    expect(html).toContain('<strong>Not completed.</strong>')
  })

  it('masks the client name everywhere, the file name included, when Anonymize is on', () => {
    expect(clientHtml).not.toMatch(/Northwind/)
    expect(clientFileName(build(CLIENT))).not.toMatch(/northwind/)
    expect(clientFileName(build(CLIENT))).toMatch(/^the-pharmacy-.*-discovery\.pdf$/)
  })
})
