import { describe, it, expect } from 'vitest'
import { parseIntents, withIntents, formatIntents, INTENTS_STAGE, DISCOVERY_STAGES } from '../intentDiscovery.js'
import { menuGroups } from '../copilot/guide.js'

const SECTION = `## Intents

### Business Problem
Members cannot find their OTC benefits, so allowances go unspent.

### Target Users
- **Members on a plan with OTC:** they shop for health items monthly.
- Caregivers ordering for a parent.

### Intent 1: Find my allowance
- **Intent statement:** Know what I can still spend this month.
- **What the system should do:** Show the balance on the home screen.
- **Expected outcome:** More of the allowance is used.

### Intent 2 — Order quickly
- **Intent statement:** Order the items I buy every month.
- **What the system should do:** Offer a repeat order.
- **Expected outcome:** Fewer abandoned orders.
`

describe('intents', () => {
  it('is the last discovery step', () => {
    expect(DISCOVERY_STAGES.at(-1)).toBe(INTENTS_STAGE)
    const { message } = INTENTS_STAGE.payload({ title: 'X', problemStatement: 'Y' }, '## Discovery Verdict\nBuild.')
    expect(message).toMatch(/### Business Problem/)
    expect(message).toMatch(/\*\*Expected outcome:\*\*/)
  })

  it('reads the problem, the users and each intent', () => {
    const r = parseIntents(`# Doc\n\n## Discovery Verdict\nBuild it.\n\n${SECTION}`)
    expect(r.problem).toMatch(/^Members cannot find/)
    expect(r.users).toEqual([
      { name: 'Members on a plan with OTC', text: 'they shop for health items monthly.' },
      { name: '', text: 'Caregivers ordering for a parent.' },
    ])
    expect(r.intents).toHaveLength(2)
    expect(r.intents[0]).toEqual({ n: 1, name: 'Find my allowance', statement: 'Know what I can still spend this month.', context: '', who: '', does: 'Show the balance on the home screen.', outcome: 'More of the allowance is used.', guardrail: '' })
    expect(r.intents[1].name).toBe('Order quickly')
  })

  it('is null when there is no intents section', () => {
    expect(parseIntents('## Discovery Verdict\nBuild it.')).toBeNull()
    expect(parseIntents('')).toBeNull()
  })

  it('adds the section, or replaces it and keeps what follows', () => {
    const base = '# Doc\n\n## Discovery Verdict\nBuild it.'
    const once = withIntents(base, SECTION)
    expect(once.startsWith(base)).toBe(true)
    expect(parseIntents(once).intents).toHaveLength(2)
    const later = `${once}\n\n## Open Questions\n1. Who pays?`
    const again = withIntents(later, '## Intents\n\n### Business Problem\nNew problem.')
    expect(parseIntents(again).problem).toBe('New problem.')
    expect(again).toMatch(/## Open Questions\n1\. Who pays\?/)
    expect(again.match(/## Intents/g)).toHaveLength(1)
  })
})

describe('editing intents on the page', () => {
  it('writes the parsed shape back so it reads the same', () => {
    const r = parseIntents(SECTION)
    const next = { ...r, users: [...r.users, { name: 'Pharmacists', text: 'They answer\nOTC questions.' }] }
    next.intents = [...next.intents, { name: 'Added', statement: 'S', context: 'C', who: 'W', does: 'a; b', outcome: 'O', guardrail: 'G' }]
    const back = parseIntents(formatIntents(next))
    expect(back.problem).toBe(r.problem)
    expect(back.users.at(-1)).toEqual({ name: 'Pharmacists', text: 'They answer OTC questions.' })
    expect(back.intents).toHaveLength(3)
    expect(back.intents[2]).toEqual({ n: 3, name: 'Added', statement: 'S', context: 'C', who: 'W', does: 'a; b', outcome: 'O', guardrail: 'G' })
    expect(back.intents[0].statement).toBe(r.intents[0].statement)
  })
})

describe('quick copy in the right-click menu', () => {
  const manifest = { components: [], tours: [] }
  it('offers the text and its card on plain content', () => {
    const g = menuGroups({ manifest, copy: { text: true, card: true } })
    expect(g[0]).toEqual({ group: 'Copy', items: [{ id: 'copy-block', label: 'Copy this text' }, { id: 'copy-card', label: 'Copy this whole card' }] })
  })
  it('copies the selection plainly when there is one', () => {
    const g = menuGroups({ manifest, selection: 'abc', copy: { text: true, card: false } })
    expect(g[0].group).toBe('Selected text')
    expect(g[0].items[0].id).toBe('copy-plain')
  })
})
