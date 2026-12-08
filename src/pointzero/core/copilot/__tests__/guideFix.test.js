// Every "cannot be shown" reason comes with the control that resolves it
// (never a dead end), and the right-click menu offers it beside the item.
import { describe, it, expect } from 'vitest'
import { unavailableReason, unavailableFix, menuGroups } from '../guide.js'
import { manifest } from '../../../manifest/index.js'

const NAMES = ['Desirability', 'Feasibility', 'Viability', 'Defensibility', 'Responsibility']
const scored = { id: 's', stage5: { pillars: Object.fromEntries(NAMES.map((n) => [n, { score: 8 }])) } }

describe('the way on from an unavailable control', () => {
  it('no project open: Open Projects', () => {
    expect(unavailableReason('decide.verdict', {})).toMatch(/no project is open/)
    expect(unavailableFix('decide.verdict', {})).toEqual({ label: 'Open Projects', route: '/ideas' })
  })
  it('web research off: shows where to turn it on', () => {
    expect(unavailableFix('decide.research.run', { item: scored })).toMatchObject({ showMe: 'decide.research.enable' })
  })
  it('no scorecard yet: shows where to run the analysis', () => {
    expect(unavailableFix('decide.verdict', { item: { id: 's' } })).toMatchObject({ showMe: 'analyse.run.start' })
  })
  it('every control it shows is in the guide', () => {
    const ids = new Set(manifest.components.map((c) => c.id))
    for (const [a, ctx] of [['decide.research.run', { item: scored }], ['decide.verdict', { item: { id: 's' } }], ['shell.health.recheck', {}]]) {
      const f = unavailableFix(a, ctx)
      if (f.showMe) expect(ids.has(f.showMe)).toBe(true)
    }
  })
  it('a menu item that cannot run carries its fix', () => {
    const g = menuGroups({ manifest, anchorId: 'decide.pillar.toggle', entityId: 'Viability', item: scored, inSprint: true })
    const research = g.find((x) => x.group === 'Quick actions').items.find((i) => i.id === 'research-pillar')
    expect(research.fix).toMatchObject({ showMe: 'decide.research.enable' })
    const evidence = g.find((x) => x.group === 'Quick actions').items.find((i) => i.id === 'draft-evidence')
    expect(evidence.fix).toBeNull()
  })
})
