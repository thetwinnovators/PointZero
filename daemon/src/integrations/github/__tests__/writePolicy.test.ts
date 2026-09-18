// Where FlowAgent may push.
//
// The rule is written before any write path exists, so these tests are the
// thing that keeps it true once one does. A guard somebody can walk around by
// spelling the branch differently is not a guard, which is most of what is
// checked here.

import { describe, it, expect } from 'vitest'
import {
  checkPushTarget, agentBranchFor, PROTECTED_BRANCHES, AGENT_BRANCH_PREFIX,
} from '../writePolicy.js'

describe('branches nothing may push to', () => {
  it.each([...PROTECTED_BRANCHES])('refuses %s', (branch) => {
    const d = checkPushTarget(branch)
    expect(d.allowed).toBe(false)
    if (d.allowed) return
    expect(d.code).toBe('protected')
  })

  // `refs/heads/main` and `main` are the same branch, and a guard that only
  // knows one spelling protects nothing.
  it('refuses the fully qualified ref as well as the short name', () => {
    expect(checkPushTarget('refs/heads/main').allowed).toBe(false)
  })

  it('refuses it whatever the case', () => {
    expect(checkPushTarget('Main').allowed).toBe(false)
    expect(checkPushTarget('MASTER').allowed).toBe(false)
  })

  it('says what to do instead rather than only refusing', () => {
    const d = checkPushTarget('main')
    expect(d.allowed).toBe(false)
    if (d.allowed) return
    expect(d.reason).toContain(AGENT_BRANCH_PREFIX)
    expect(d.reason).toMatch(/person merge/)
  })
})

describe('branches FlowAgent did not create', () => {
  // The same mistake as pushing to main, just quieter: somebody else may have
  // work in progress on it.
  it('refuses a branch without the prefix', () => {
    const d = checkPushTarget('feature/new-booking-flow')
    expect(d.allowed).toBe(false)
    if (d.allowed) return
    expect(d.code).toBe('not_ours')
  })

  it('allows its own', () => {
    expect(checkPushTarget('flowagent/2026-09-17-null-guard').allowed).toBe(true)
  })

  // Refusing is the default. Anything this cannot positively identify is
  // refused rather than waved through.
  it.each(['', '   ', 'has a space'])('refuses %p rather than guessing', (ref) => {
    const d = checkPushTarget(ref)
    expect(d.allowed).toBe(false)
    if (d.allowed) return
    expect(d.code).toBe('malformed')
  })
})

describe('naming a branch', () => {
  it('carries the date and the subject', () => {
    expect(agentBranchFor('Guard the null in ProviderMarketing', new Date('2026-09-17T00:00:00Z')))
      .toBe('flowagent/2026-09-17-guard-the-null-in-providermarketing')
  })

  // A branch name is visible to everyone who can list branches and outlives the
  // record it came from, so nothing is passed through raw.
  it('slugs anything that could carry personal data', () => {
    const b = agentBranchFor('failed for sam@example.com on /users/9f3a2b')
    expect(b).not.toContain('@')
    expect(b).not.toContain('sam@example.com')
    expect(b.startsWith(AGENT_BRANCH_PREFIX)).toBe(true)
  })

  it('still produces a usable branch when the subject is empty', () => {
    expect(checkPushTarget(agentBranchFor('')).allowed).toBe(true)
  })

  it('produces a name its own guard accepts', () => {
    expect(checkPushTarget(agentBranchFor('anything at all')).allowed).toBe(true)
  })
})
