// The report follows the path (One Start, Curated Path update CP-16; §7 test 10).
import { describe, it, expect } from 'vitest'
import { pathOrder, SECTIONS_OF_OUTPUT } from '../pathOrder.js'
import { renderSprintHtml, type SprintItem } from '../sprintPdf.js'
import { renderClientHtml } from '../clientPdf.js'

const IDEA = ['recommendation', 'problem', 'discovery', 'pains', 'preparation', 'execution', 'scoring', 'evidence', 'decision', 'documents', 'interview', 'solution', 'launch']
const plan = (keys: string[]) => ({ pathPlan: { steps: keys.map((key) => ({ key })) } })

/** Section titles in the order the report prints them. */
const titles = (html: string) => [...html.matchAll(/<h1 class="page-title">([^<]*)<\/h1>/g)].map((m) => m[1])

describe('pathOrder', () => {
  it('keeps the usual order for a project without a saved path', () => {
    expect(pathOrder({}, IDEA)).toEqual(IDEA)
  })

  it('puts the path\'s sections first, in path order, and keeps every other section after', () => {
    const order = pathOrder(plan(['interviewGuide', 'framing', 'painMap', 'concepts']), IDEA)
    expect(order.slice(0, 5)).toEqual(['interview', 'discovery', 'problem', 'pains', 'solution'])
    expect([...order].sort()).toEqual([...IDEA].sort())          // nothing left out
  })

  it('keeps the Recommendation first when the path ends in a verdict', () => {
    const order = pathOrder(plan(['framing', 'painMap', 'concepts', 'feasibility', 'scorecard']), IDEA)
    expect(order.slice(0, 5)).toEqual(['recommendation', 'problem', 'pains', 'solution', 'scoring'])
  })

  it('agrees with the table the app shows (src/pointzero/core/reportOutline.js)', async () => {
    // @ts-expect-error a JavaScript module from the app
    const app = await import('../../../../../src/pointzero/core/reportOutline.js')
    expect(app.SECTIONS_OF_OUTPUT).toEqual(SECTIONS_OF_OUTPUT)
  })
})

describe('the PDF follows the path', () => {
  const base = { id: 'p', title: 'Refills', problemStatement: 'Patients do not know when a refill is ready.', status: 'complete', createdAt: '2026-12-01' } as unknown as SprintItem

  it('an idea report prints the path\'s sections first', () => {
    const usual = titles(renderSprintHtml(base, '2026-12-03'))
    const pathed = titles(renderSprintHtml({ ...base, ...plan(['interviewGuide', 'framing']) } as unknown as SprintItem, '2026-12-03'))
    expect(new Set(pathed)).toEqual(new Set(usual))
    const at = (t: string) => pathed.indexOf(t)
    expect(at('Interview guide and answers')).toBeLessThan(at('The problem'))
    expect(at('The problem')).toBeLessThan(at('Recommendation'))
    expect(usual.indexOf('Recommendation')).toBeLessThan(usual.indexOf('The problem'))
  })

  it('a client report prints the path\'s sections first (in its appendix, after the story)', () => {
    const client = { ...base, projectMode: 'client_discovery', ...plan(['personas', 'tracker']) } as unknown as SprintItem
    const t = titles(renderClientHtml(client, '2026-12-03'))
    expect(t.indexOf('Appendix: Personas')).toBeGreaterThan(t.indexOf('Summary'))
    expect(t.indexOf('Appendix: Personas')).toBeLessThan(t.indexOf('Appendix: Client brief and known facts'))
  })
})
