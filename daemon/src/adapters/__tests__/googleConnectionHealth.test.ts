// Whether the Google connection works, as opposed to claiming to.
//
// This was written after finding a live connection whose stored status said
// "connected" while its refresh token had been dead for three months. Nothing
// anywhere knew, because the status was a string written once at consent and
// never revisited.
//
// Each code below is a distinct thing Google actually does, and they need
// different first steps from the person reading them — so the tests check the
// classification, not just that something failed.

import { describe, it, expect } from 'vitest'
import {
  checkGoogleConnection, REQUIRED_SCOPES,
  type GoogleProbe, type StoredGoogleTokens,
} from '../googleConnectionHealth.js'

const TOKENS = (over: Partial<StoredGoogleTokens> = {}): StoredGoogleTokens => ({
  clientId: 'client-id',
  clientSecret: 'client-secret',
  accessToken: 'access-token',
  refreshToken: 'refresh-token',
  expiresAt: Date.parse('2026-05-31T04:12:39.924Z'),
  status: 'connected',
  ...over,
})

const probe = (over: Partial<GoogleProbe> = {}): (() => GoogleProbe) => () => ({
  refresh: async () => 'fresh-access-token',
  scopes: async () => [...REQUIRED_SCOPES],
  profile: async () => 'twindirectorsuk@gmail.com',
  ...over,
})

const googleError = (message: string) => Object.assign(new Error(message), {
  response: { data: { error: message } },
})

describe('a working connection', () => {
  it('is verified against the account it actually belongs to', async () => {
    const h = await checkGoogleConnection(TOKENS(), new Date(), probe())
    expect(h.code).toBe('connected')
    expect(h.ok).toBe(true)
    // A grant for the wrong account works perfectly and reads the wrong inbox.
    expect(h.account).toBe('twindirectorsuk@gmail.com')
    expect(h.missingScopes).toEqual([])
  })

  it('records when the check ran, because a verdict without a time is a claim', async () => {
    const h = await checkGoogleConnection(TOKENS(), new Date('2026-09-13T12:00:00.000Z'), probe())
    expect(h.checkedAt).toBe('2026-09-13T12:00:00.000Z')
  })
})

// The bug that prompted all of this.
describe('a stored status that is no longer true', () => {
  it('reports grant_expired even though the file says connected', async () => {
    const h = await checkGoogleConnection(
      TOKENS({ status: 'connected' }),
      new Date(),
      probe({ refresh: async () => { throw googleError('invalid_grant') } }),
    )
    expect(h.code).toBe('grant_expired')
    expect(h.ok).toBe(false)
  })

  // The cause arrives months after the decision that produced it, so the
  // detail says it rather than leaving it to be rediscovered.
  it('names the Testing-status 7-day expiry, which is the usual cause', async () => {
    const h = await checkGoogleConnection(
      TOKENS(),
      new Date(),
      probe({ refresh: async () => { throw googleError('invalid_grant') } }),
    )
    expect(h.detail).toMatch(/7 days/)
    expect(h.detail).toMatch(/Testing/)
  })

  it('treats a refresh that returns no token as a dead grant', async () => {
    const h = await checkGoogleConnection(TOKENS(), new Date(), probe({ refresh: async () => null }))
    expect(h.code).toBe('grant_expired')
  })

  it('catches a grant refused later in the sequence too', async () => {
    const h = await checkGoogleConnection(
      TOKENS(),
      new Date(),
      probe({ profile: async () => { throw googleError('invalid_grant') } }),
    )
    expect(h.code).toBe('grant_expired')
  })
})

// "Reconnect Google" is useless advice for most of these.
describe('failures that need different first steps', () => {
  it('says not_configured when there are no client credentials', async () => {
    const h = await checkGoogleConnection(TOKENS({ clientId: undefined }), new Date(), probe())
    expect(h.code).toBe('not_configured')
    expect(h.detail).toMatch(/client id and secret/i)
  })

  it('says never_authorised when nobody has consented', async () => {
    const h = await checkGoogleConnection(
      TOKENS({ refreshToken: undefined, accessToken: undefined }), new Date(), probe(),
    )
    expect(h.code).toBe('never_authorised')
    expect(h.detail).toMatch(/click Connect/i)
  })

  // A grant that cannot be renewed dies within the hour, which is not a
  // working connection however fresh it looks right now.
  it('says never_authorised for an access token with no refresh token', async () => {
    const h = await checkGoogleConnection(TOKENS({ refreshToken: undefined }), new Date(), probe())
    expect(h.code).toBe('never_authorised')
    expect(h.detail).toMatch(/offline access/i)
  })

  it('separates an unreachable network from a dead grant', async () => {
    const h = await checkGoogleConnection(
      TOKENS(), new Date(), probe({ refresh: async () => { throw new Error('ENOTFOUND oauth2.googleapis.com') } }),
    )
    expect(h.code).toBe('unreachable')
    // Nothing to reconnect; this one needs patience.
    expect(h.detail).not.toMatch(/reconnect/i)
  })
})

// A token issued before a scope was added keeps the old list, and nothing
// about it looks different until the call needing the new scope fails.
describe('scopes the grant does not actually carry', () => {
  it('names exactly what is missing', async () => {
    const h = await checkGoogleConnection(TOKENS(), new Date(), probe({
      scopes: async () => ['https://www.googleapis.com/auth/gmail.readonly'],
    }))
    expect(h.code).toBe('insufficient_scope')
    expect(h.missingScopes).toContain('https://www.googleapis.com/auth/gmail.send')
    expect(h.missingScopes).toContain('https://www.googleapis.com/auth/drive.file')
    expect(h.missingScopes).not.toContain('https://www.googleapis.com/auth/gmail.readonly')
  })

  it('explains that an existing grant keeps its old scope list', async () => {
    const h = await checkGoogleConnection(TOKENS(), new Date(), probe({
      scopes: async () => ['https://www.googleapis.com/auth/drive.file'],
    }))
    expect(h.code).toBe('insufficient_scope')
    // Without this, the fix looks like "reconnect" and the same grant comes
    // back with the same scopes, forever.
    expect(h.detail).toMatch(/scope list it was issued with/i)
  })

  // An empty list means the lookup could not tell us, which is not the same as
  // a grant carrying no scopes — and the live call already proved it works.
  it('treats an empty scope list as unknown, not as none', async () => {
    const h = await checkGoogleConnection(TOKENS(), new Date(), probe({ scopes: async () => [] }))
    expect(h.code).toBe('connected')
  })

  it('tolerates a grant carrying more than is needed', async () => {
    const h = await checkGoogleConnection(TOKENS(), new Date(), probe({
      scopes: async () => [...REQUIRED_SCOPES, 'https://www.googleapis.com/auth/gmail.compose'],
    }))
    expect(h.code).toBe('connected')
  })

  // The live call is the real test; a tokeninfo endpoint that will not answer
  // must not by itself fail a working connection.
  it('does not fail the check when the scope lookup itself errors', async () => {
    const h = await checkGoogleConnection(TOKENS(), new Date(), probe({
      scopes: async () => { throw new Error('tokeninfo unavailable') },
    }))
    expect(h.code).toBe('connected')
  })

  it('reports a permission error from the live call as insufficient_scope', async () => {
    const h = await checkGoogleConnection(TOKENS(), new Date(), probe({
      profile: async () => { throw new Error('Request had insufficient authentication scopes') },
    }))
    expect(h.code).toBe('insufficient_scope')
  })
})

describe('the required scope list', () => {
  it('is exactly the three the workflow needs, and no more', () => {
    // gmail.compose was requested once and is deliberately gone: nothing here
    // composes a draft, and a scope nothing uses is authority that only exists
    // to be misused.
    expect([...REQUIRED_SCOPES]).toEqual([
      'https://www.googleapis.com/auth/gmail.readonly',
      'https://www.googleapis.com/auth/gmail.send',
      'https://www.googleapis.com/auth/drive.file',
    ])
  })
})
