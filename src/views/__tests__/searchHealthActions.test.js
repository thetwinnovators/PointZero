// What the panel tells you to do, and when.
//
// The conditional here is invisible from the page itself: the restart command
// only appears in a state the machine is not in while an engine is challenging
// us, which on this network is most of the time. So it is pinned rather than
// looked at.

import { describe, it, expect } from 'vitest'
import { GROUPS } from '../SearchHealthPanel.jsx'

const group = (title) => GROUPS.find((g) => g.title === title)

describe('every group says what to do', () => {
  it.each(GROUPS.map((g) => g.title))('%s carries an action', (title) => {
    const advice = group(title).action({ challengedCount: 0, suspendedCount: 1 })
    expect(advice.text.length).toBeGreaterThan(20)
  })
})

describe('the restart command', () => {
  const rateLimited = () => group('Rate limited')

  it('is offered when nothing is being challenged', () => {
    const a = rateLimited().action({ challengedCount: 0, suspendedCount: 3 })
    expect(a.command).toBe('docker restart searxng')
  })

  // Restarting sends FlowAgent straight back at the challenged engines, which
  // is how the suspension is earned back. Offering it here would be offering a
  // way to make things worse.
  it('is withheld while an engine is challenging us, and says why', () => {
    const a = rateLimited().action({ challengedCount: 2, suspendedCount: 3 })
    expect(a.command).toBeUndefined()
    expect(a.text).toMatch(/earned back/)
  })
})

describe('a group whose right answer is "nothing"', () => {
  // The invented fix for "search is broken" is to retry, and retrying is the
  // one thing that lengthens a challenge. Saying so is the whole point of
  // writing an action for a group that has none.
  it('says nothing, and says why retrying is worse', () => {
    expect(group('Challenging us').action({}).text).toMatch(/retrying/i)
  })

  it('never offers a command', () => {
    for (const t of ['Challenging us', 'Not responding', 'Will not serve this client']) {
      expect(group(t).action({ challengedCount: 0 }).command).toBeUndefined()
    }
  })
})
