// The client report's story (report redesign, user 2026-12-07): findings come
// from the project only, gaps are named rather than filled, charts fall back to
// text under three points, and the plan matches the app's own calculation.

import { describe, it, expect } from 'vitest'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { findings, confidence, summary, recommendations, risks, planRows, headline } from '../clientStory.js'
import { renderFigure, conflictChart, journeyCharts } from '../charts.js'
import { renderClientHtml } from '../clientPdf.js'
import { renderClientMarkdown } from '../clientMarkdown.js'

const h = (id: string, statement: string, extra: Record<string, unknown> = {}) => ({ id, statement, type: 'user', status: 'assumed', basis: { kind: 'you', note: '' }, ...extra })
const base = (extra: Record<string, unknown> = {}) => ({
  id: 'vf_c1', title: 'Churn', projectMode: 'client_discovery', problemStatement: 'Early churn is high.',
  clientProfile: { clientName: 'Acme Fibre', problemYours: 'Acme Fibre loses 11% of new customers in 90 days. More detail follows.', deadlines: 'Final report in 4 weeks' },
  knownUnknown: { clientName: { state: 'known-client' } },
  hypotheses: [
    h('h1', 'We believe that first bills confuse people', { status: 'validated', risk: 'high' }),
    h('h2', 'We believe that installs are missed', { status: 'client-reported', risk: 'medium', method: 'Ask the install team.' }),
    h('h3', 'We believe that installs are missed.', { status: 'assumed', risk: 'medium' }),
    h('h4', 'We believe that the app is fine', { status: 'invalidated', risk: 'low', outcome: 'Five of five users failed sign-in.' }),
    h('h5', 'A draft', { review: 'pending', status: 'validated', risk: 'high' }),
  ],
  ...extra,
})

describe('the client report story', () => {
  it('maps status to confidence', () => {
    expect(['validated', 'client-reported', 'sourced', 'assumed', 'invalidated'].map((s) => confidence({ status: s }))).toEqual(['Verified', 'Likely', 'Likely', 'Unverified', 'Ruled out'])
  })

  it('picks accepted hypotheses, most certain and costly first, without duplicates or drafts', () => {
    const fs = findings(base())
    expect(fs.map((f) => f.id)).toEqual(['h1', 'h2', 'h4'])
    expect(fs[0]!.headline).toBe('First bills confuse people')
  })

  it('names a missing outcome as a gap and never writes one', () => {
    const [f1] = findings(base())
    expect(f1!.gaps.join(' ')).toMatch(/no outcome is recorded/)
    expect(f1!.evidence.join(' ')).not.toMatch(/What you found/)
    const ruled = findings(base()).find((f) => f.id === 'h4')!
    expect(ruled.evidence.join(' ')).toMatch(/Five of five users failed sign-in/)
  })

  it('uses reviewed Agent .0 wording only once reviewed', () => {
    const story = { summary: 'Our own words.', findings: { h1: { why: 'Bills drive calls.' } } }
    expect(summary(base({ reportStory: story }), []).fromStory).toBe(false)
    const it2 = base({ reportStory: { ...story, reviewedAt: '2026-12-07' } })
    expect(summary(it2, []).paragraphs).toEqual(['Our own words.'])
    expect(findings(it2)[0]!.why).toEqual(['Bills drive calls.'])
  })

  it('summarises from the record, first sentence whole', () => {
    const s = summary(base(), findings(base()))
    expect(s.paragraphs[0]).toBe('Acme Fibre loses 11% of new customers in 90 days.')
    expect(s.paragraphs[1]).toMatch(/4 hypotheses: 1 verified, 1 likely, 1 unverified, 1 ruled out/)
  })

  it('recommends a check for open findings and leaves ruled-out ones out', () => {
    const r = recommendations(base(), findings(base()))
    expect(r).toHaveLength(2)
    expect(r[1]!.text).toMatch(/Check finding 2 through user interviews/)
  })

  it('flags a plan longer than the client timing', () => {
    const qs = ['Ask their team about installs', 'Ask the ceo', 'Ask staff', 'What do customers feel?'].map((text, i) => ({ id: `q${i}`, text }))
    const it2 = base({ researchPlan: qs })
    expect(risks(it2).some((x) => /client's timing/.test(x.text))).toBe(false)
    const tight = { ...it2, clientProfile: { ...it2.clientProfile, deadlines: 'Interim in 1 week, final in 2 weeks' } }
    expect(risks(tight).some((x) => /runs about 4 weeks; the client's timing allows 2/.test(x.text))).toBe(true)
  })

  it('plans the same rows as the app', async () => {
    const app = await import(pathToFileURL(resolve(__dirname, '../../../../../src/pointzero/core/researchPlan.js')).href)
    const item = base({ researchPlan: [
      { id: 'q1', text: 'What does the industry average look like?' }, { id: 'q2', text: 'Ask the CEO about goals' },
      { id: 'q3', text: 'What do customers feel?', hypothesisIds: ['h1'] }, { id: 'q4', text: 'Check CRM records the client captured' },
      { id: 'q5', text: 'Something', method: 'survey' }, { id: 'q6', text: 'Nothing in particular', hypothesisIds: ['h1'] },
    ] })
    const mine = planRows(item).map((r) => [r.method, r.questions.length, r.effortDays, r.startWeek, r.endWeek])
    const theirs = app.researchPlan(item).rows.map((r: any) => [r.method, r.questions.length, r.effortDays, r.startWeek, r.endWeek])
    expect(mine).toEqual(theirs)
  })

  it('turns a chart under three points into text', () => {
    const it2 = base({ intents: [{ id: 'a', kind: 'business', text: 'Cut cost' }, { id: 'b', kind: 'user', text: 'Talk to a person' }, { id: 'c', kind: 'conflict', a: 'a', b: 'b', note: 'n' }] })
    const html = renderFigure(conflictChart(it2))
    expect(html).toMatch(/fig-text/)
    expect(html).not.toMatch(/<svg/)
  })

  it('reads journey emotions per persona through each cell\'s stage', () => {
    const journeys = ['S1', 'S2', 'S3'].flatMap((s, i) => [
      { id: s, kind: 'stage', text: `Stage ${i}`, personaId: 'p1' },
      { id: `c${i}`, kind: 'cell', stageId: s, lane: 'emotions', emotion: String(i + 2), text: 'x' },
    ])
    const [f] = journeyCharts(base({ personas: [{ id: 'p1', text: 'Agent' }], journeys }))
    expect(f!.points).toBe(3)
    expect(f!.takeaway).toMatch(/low point for Agent is Stage 0 \(2 of 5\)/)
  })

  it('renders the same HTML every time, masked, story before appendix', () => {
    const it2 = base({ anonymize: { enabled: true, alias: 'the ISP' } })
    const a = renderClientHtml(it2 as never, '2026-12-07'), b = renderClientHtml(it2 as never, '2026-12-07')
    expect(a).toBe(b)
    expect(a).not.toMatch(/Acme Fibre/)
    expect(a.indexOf('What we found')).toBeLessThan(a.indexOf('Appendix: Client brief'))
    expect(a).not.toMatch(/<script|https?:\/\/(?!www\.w3\.org)/)
    const md = renderClientMarkdown(it2, '2026-12-07')
    expect(md).toMatch(/## What we found/)
    expect(md).not.toMatch(/Acme Fibre/)
  })

  it('strips "We believe that" from headlines', () => {
    expect(headline('We believe that bills confuse')).toBe('Bills confuse')
  })
})
