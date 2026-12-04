// The simulated team's activity in the Project audit (user, 2026-12-04).
import { describe, it, expect } from 'vitest'
import { recordTeam, loadTeamActivity, onTeamActivity, clipText } from '../teamActivity.js'
import { filterAudit, AUDIT_FILTERS, ACTORS } from '../projectAudit.js'

describe('team activity', () => {
  it('records newest first, per project, and tells listeners', () => {
    const seen = []
    const off = onTeamActivity((pid) => seen.push(pid))
    recordTeam('pa', { who: 'Kel A.', colour: 1, title: 'Opened the project' })
    recordTeam('pa', { who: 'Kel A.', colour: 1, title: 'Highlighted text', body: '“member intent”', where: 'Define' })
    recordTeam('pb', { actor: 'you', title: 'Invited Mat K.' })
    off()
    const a = loadTeamActivity('pa')
    expect(a.map((e) => e.title)).toEqual(['Highlighted text', 'Opened the project'])
    expect(a[0]).toMatchObject({ actor: 'team', who: 'Kel A.', kind: 'event', where: 'Define' })
    expect(loadTeamActivity('pb')[0].actor).toBe('you')
    expect(seen).toEqual(['pa', 'pa', 'pb'])
  })

  it('has a Teammates filter that keeps only teammates', () => {
    expect(AUDIT_FILTERS.map((f) => f.id)).toContain('team')
    expect(ACTORS.team).toBe('Teammate')
    const events = [{ actor: 'team', kind: 'event' }, { actor: 'you', kind: 'event' }, { actor: 'agent', kind: 'event' }]
    expect(filterAudit(events, 'team')).toEqual([events[0]])
  })

  it('clips long text', () => {
    expect(clipText('a  b\n c')).toBe('a b c')
    expect(clipText('x'.repeat(200), 10)).toHaveLength(10)
  })
})
