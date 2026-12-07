import { describe, it, expect } from 'vitest'
import { intentNeeds, intentFixMessages, parseIntentFix, applyIntentFix } from '../intentFix.js'
import { findEntry, entries, intentMap } from '../discovery.js'
import { register } from '../hypotheses.js'

const E = (id, extra) => ({ id, basis: { kind: 'you', note: '', source: null, fields: [] }, hypothesisIds: [], origin: 'you', model: null, review: null, history: [], createdAt: '2026-12-01T00:00:00Z', ...extra })
const item = {
  id: 'c1', projectMode: 'client_discovery', title: 'Refills', problemStatement: 'Patients keep phoning.',
  clientProfile: { clientName: 'Northwind', problemYours: 'Patients keep phoning.' }, anonymize: { enabled: true, alias: '' },
  hypotheses: [], reviewItems: [], discoveryRuns: [],
  intents: [
    E('in_b', { kind: 'business', text: 'Fewer refill calls to stores.', serves: [] }),
    E('in_u', { kind: 'user', text: 'see when my refill is ready', serves: [] }),
  ],
}
const u = findEntry(item, 'intents', 'in_u')

describe('Do it for me on an intent', () => {
  it('knows what the intent is missing', () => {
    expect(intentNeeds(item, u)).toMatchObject({ up: 'business', down: 'ui', test: true })
  })

  it('lists the intents it could link to, masked', () => {
    const user = intentFixMessages(item, u, { facts: 'FACTS' })[1].content
    expect(user).toContain('C1: Fewer refill calls to stores.')
    expect(user).not.toMatch(/Northwind/)
  })

  it('turns the answer into suggestions and applies only those ticked', () => {
    const raw = JSON.stringify({ link: ['C1'], add: [{ kind: 'ui', screen: 'Refill status', mustLet: 'see whether each refill is ready' }], hypothesis: 'We believe that patients would phone less if they could see refill status.' })
    const { suggestions } = parseIntentFix(item, u, raw)
    expect(suggestions.map((x) => x.type)).toEqual(['link', 'add', 'hypothesis'])
    const next = applyIntentFix(item, 'in_u', suggestions.filter((x) => x.type !== 'hypothesis'))
    expect(findEntry(next, 'intents', 'in_u').serves).toEqual(['in_b'])
    const draft = entries(next, 'intents').find((e) => e.kind === 'ui')
    expect(draft.review).toBe('pending')
    expect(draft.serves).toEqual(['in_u'])
    expect(register(next)).toHaveLength(0)
    expect(intentMap(next).gaps.some((g) => g.intentId === 'in_u' && g.text === 'This user intent serves no business intent.')).toBe(false)
  })

  it('adds the hypothesis, linked to the intent, when ticked', () => {
    const { suggestions } = parseIntentFix(item, u, '{"hypothesis":"We believe that patients would phone less if they could see refill status."}')
    const next = applyIntentFix(item, 'in_u', suggestions)
    expect(register(next)).toHaveLength(1)
    expect(findEntry(next, 'intents', 'in_u').hypothesisIds).toEqual([register(next)[0].id])
  })
})
