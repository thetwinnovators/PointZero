// The demo single sign-on (user, 2026-12-04): provider from an email, sign in, sign out.
import { describe, it, expect } from 'vitest'
import { DEMO_USER, PROVIDERS, providerForEmail, getSession, signIn, signOut, subscribeSession, isAdmin } from '../session.js'

describe('demo sign-in', () => {
  it('is Chech A. with a reserved example.com address, and four providers', () => {
    expect(DEMO_USER).toMatchObject({ name: 'Chech A.', email: 'chech.a@example.com' })
    expect(PROVIDERS.map((p) => p.id)).toEqual(['okta', 'entra', 'google', 'saml'])
    expect(PROVIDERS.every((p) => /(^|\.)example\./.test(p.host))).toBe(true)
  })

  it('picks a provider from the email domain', () => {
    expect(providerForEmail('chech.a@example.com').id).toBe('okta')
    expect(providerForEmail('a@outlook.com').id).toBe('entra')
    expect(providerForEmail('a@gmail.com').id).toBe('google')
    expect(providerForEmail('chech')).toBeNull()
    expect(providerForEmail('a@b')).toBeNull()
  })

  it('tests start signed in; sign out and sign in again tell listeners', () => {
    expect(getSession()?.name).toBe('Chech A.')
    const seen = []
    const off = subscribeSession(() => seen.push(getSession()?.provider ?? 'out'))
    signOut()
    expect(getSession()).toBeNull()
    signIn('entra')
    expect(getSession()).toMatchObject({ name: 'Chech A.', provider: 'entra' })
    off()
    expect(seen).toEqual(['out', 'entra'])
  })
})

// Sign in as a member or an admin (user, 2026-12-09), to see the admin portal draft. A demo role.
describe('demo role', () => {
  it('is member unless admin is chosen; any other value is a member', () => {
    expect(isAdmin(signIn('okta'))).toBe(false)
    expect(isAdmin(signIn('okta', undefined, 'admin'))).toBe(true)
    expect(signIn('okta', undefined, 'owner').role).toBe('member')
  })
})
