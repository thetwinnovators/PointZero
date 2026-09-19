// What may be saved as a GitHub token, and what must be refused.
//
// The case that produced this file: a paste arrived as `git_pat_11B…` at 90
// characters — the three letters of "hub" lost from the front. Nothing
// recognised it, so it saved over a working credential and GitHub answered 401.
// The message then read as "the token you just created was revoked", which
// sends somebody to create another one, which will also be pasted the same way.
//
// Two properties follow, and both are tested here: a nearly-right prefix is
// named precisely, and an unusable value never reaches the store.

import { describe, it, expect } from 'vitest'
import { shapeWarning, isUnusable } from '../GithubTokenInput.jsx'

const FINE = `github_pat_${'A'.repeat(22)}_${'B'.repeat(59)}`
const CLASSIC = `ghp_${'C'.repeat(36)}`

describe('tokens that are fine', () => {
  it('accepts a well-formed fine-grained token', () => {
    expect(FINE).toHaveLength(93)
    expect(shapeWarning(FINE)).toBeNull()
    expect(isUnusable(FINE)).toBe(false)
  })

  it('accepts a well-formed classic token', () => {
    expect(shapeWarning(CLASSIC)).toBeNull()
    expect(isUnusable(CLASSIC)).toBe(false)
  })

  it('says nothing about an empty box — that means keep the current one', () => {
    expect(shapeWarning('')).toBeNull()
    expect(isUnusable('')).toBe(false)
  })
})

describe('the paste that actually happened', () => {
  const MANGLED = FINE.replace('github_pat_', 'git_pat_')

  it('names the missing characters rather than passing it through', () => {
    expect(MANGLED).toHaveLength(90)
    const w = shapeWarning(MANGLED)
    expect(w).toMatch(/begins "git_pat_"/)
    expect(w).toMatch(/"hub" are missing/)
    expect(w).toMatch(/paste it again/i)
  })

  it('is unusable, so it can never replace a working token', () => {
    expect(isUnusable(MANGLED)).toBe(true)
  })
})

describe('the other ways a paste goes wrong', () => {
  it('catches a fine-grained token short at the end', () => {
    const short = FINE.slice(0, -1)
    expect(shapeWarning(short)).toMatch(/93 characters and this is 92/)
    expect(isUnusable(short)).toBe(true)
  })

  it('catches whitespace before it is trimmed away silently', () => {
    expect(shapeWarning(`${FINE}\n`)).toMatch(/whitespace/)
  })

  it('catches a classic token of the wrong length', () => {
    expect(shapeWarning('ghp_tooshort')).toMatch(/40 characters/)
    expect(isUnusable('ghp_tooshort')).toBe(true)
  })

  it('names a GitHub token of a kind this connection does not use', () => {
    expect(shapeWarning(`ghs_${'D'.repeat(36)}`)).toMatch(/kind this connection does not use/)
  })

  // The old behaviour: anything unrecognised returned null and saved happily.
  it('refuses something that is not a GitHub token at all, rather than shrugging', () => {
    const w = shapeWarning('not-a-token-at-all')
    expect(w).toMatch(/does not look like a GitHub token/)
    expect(w).toMatch(/replace whatever is stored now/)
    expect(isUnusable('not-a-token-at-all')).toBe(true)
  })
})
