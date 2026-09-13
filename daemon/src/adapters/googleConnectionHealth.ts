// daemon/src/adapters/googleConnectionHealth.ts
//
// Whether the Google connection actually works, as opposed to claiming to.
//
// ── The bug this exists for ──────────────────────────────────────────────────
//
// `getStatus()` reads a string out of connections.json and reports it. That
// string is written once, when consent completes, and never revisited — so a
// grant that died three months ago still reports "connected", and every screen
// in the app repeats it. Found exactly that way: status said connected, the
// refresh token returned `invalid_grant`, and nothing anywhere knew.
//
// This is the rule the Poschi tool was built on, applied to the adapter that
// never got it: connected is granted by a check that RAN, never by a field.
//
// ── Why the failures are separate codes ──────────────────────────────────────
//
// "Reconnect Google" is useless advice for four of these. A dead grant needs
// re-consent; a missing scope needs re-consent WITH a different scope list and
// will otherwise repeat forever; an unreachable network needs nothing but
// patience; and an app that was never authorised has a different first step
// entirely. Collapsing them into one boolean is what makes people re-run a
// consent flow that was never the problem.
//
// ── Refresh tokens die on a schedule nobody is told about ────────────────────
//
// Google issues 7-day refresh tokens to OAuth apps whose consent screen is
// still in "Testing". The symptom arrives months later as `invalid_grant`, long
// after anyone connects the two, so `grant_expired` says so in the detail
// rather than leaving it to be rediscovered.

import { google } from 'googleapis'

export type GoogleHealthCode =
  | 'connected'
  | 'not_configured'
  | 'never_authorised'
  | 'grant_expired'
  | 'insufficient_scope'
  | 'unreachable'

export interface GoogleHealth {
  code: GoogleHealthCode
  ok: boolean
  /** For a person reading it in the UI. Says what to do, not just what broke. */
  detail: string
  /** The mailbox the grant actually belongs to. Worth surfacing: a grant for
   *  the wrong account works perfectly and reads the wrong inbox. */
  account?: string
  /** Scopes the token really carries, which is not necessarily what the code
   *  asks for today — a token issued before a scope was added keeps the old
   *  list until somebody re-consents. */
  grantedScopes?: string[]
  missingScopes?: string[]
  checkedAt: string
}

export interface StoredGoogleTokens {
  clientId?: string
  clientSecret?: string
  accessToken?: string
  refreshToken?: string
  expiresAt?: number
  status?: string
}

/** What the Poschi workflow needs. Checked against what was granted, so a
 *  token missing one is reported before it fails mid-run. */
export const REQUIRED_SCOPES: readonly string[] = [
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/drive.file',
] as const

/** Google says `invalid_grant` for a revoked, expired or superseded refresh
 *  token. The message varies; the error code does not. */
function isDeadGrant(e: unknown): boolean {
  const text = `${(e as any)?.message ?? ''} ${(e as any)?.response?.data?.error ?? ''}`.toLowerCase()
  return text.includes('invalid_grant')
}

/**
 * The three live calls, behind one seam.
 *
 * Injected only so the failure classification can be tested — every one of
 * these codes is a real thing Google does, and a classifier nobody can drive
 * through its branches is a classifier that is wrong in one of them. The
 * default is the real client, because a health check that exercises a different
 * path from the work can pass while the work fails.
 */
export interface GoogleProbe {
  refresh(): Promise<string | null | undefined>
  scopes(accessToken: string): Promise<string[]>
  profile(): Promise<string | undefined>
}

function realProbe(tokens: StoredGoogleTokens): GoogleProbe {
  const client = new google.auth.OAuth2(tokens.clientId, tokens.clientSecret)
  client.setCredentials({
    access_token: tokens.accessToken,
    refresh_token: tokens.refreshToken,
    expiry_date: tokens.expiresAt,
  })
  return {
    async refresh() { return (await client.getAccessToken())?.token },
    async scopes(accessToken: string) { return (await client.getTokenInfo(accessToken)).scopes ?? [] },
    async profile() {
      const gmail = google.gmail({ version: 'v1', auth: client })
      return (await gmail.users.getProfile({ userId: 'me' })).data.emailAddress ?? undefined
    },
  }
}

/**
 * Check the connection by using it.
 */
export async function checkGoogleConnection(
  tokens: StoredGoogleTokens | null | undefined,
  now: Date = new Date(),
  probeFor: (t: StoredGoogleTokens) => GoogleProbe = realProbe,
): Promise<GoogleHealth> {
  const checkedAt = now.toISOString()

  if (!tokens?.clientId || !tokens?.clientSecret) {
    return {
      code: 'not_configured',
      ok: false,
      detail: 'No Google client credentials are stored. Add the OAuth client id and secret first.',
      checkedAt,
    }
  }
  if (!tokens.refreshToken) {
    return {
      code: 'never_authorised',
      ok: false,
      // An access token without a refresh token is a grant that will die within
      // the hour and cannot be renewed, which is not a working connection.
      detail: tokens.accessToken
        ? 'A grant exists but carries no refresh token, so it cannot be renewed. Reconnect, and make sure the '
          + 'consent flow requests offline access.'
        : 'Nobody has completed the Google consent flow yet. Open Connections and click Connect.',
      checkedAt,
    }
  }

  const probe = probeFor(tokens)

  let accessToken: string | null | undefined
  try {
    accessToken = await probe.refresh()
  } catch (e) {
    if (isDeadGrant(e)) {
      return {
        code: 'grant_expired',
        ok: false,
        detail: 'Google refused the refresh token (invalid_grant). The grant has expired or been revoked, and '
          + 'reconnecting is the only fix. If this keeps happening every week, the OAuth consent screen is '
          + 'still in "Testing" — Google expires those refresh tokens after 7 days. Publishing the app stops it.',
        checkedAt,
      }
    }
    return {
      code: 'unreachable',
      ok: false,
      detail: `Could not reach Google to refresh the token: ${String((e as any)?.message ?? e).slice(0, 160)}`,
      checkedAt,
    }
  }
  if (!accessToken) {
    return {
      code: 'grant_expired',
      ok: false,
      detail: 'Google returned no access token for this grant. Reconnect.',
      checkedAt,
    }
  }

  // What the token actually carries. A token issued before a scope was added
  // keeps the old list, and nothing about it looks different until the call
  // that needs the new scope fails.
  let grantedScopes: string[] = []
  try {
    grantedScopes = await probe.scopes(accessToken)
  } catch {
    // Not fatal — the live call below is the real test.
  }

  let account: string | undefined
  try {
    account = await probe.profile()
  } catch (e) {
    if (isDeadGrant(e)) {
      return { code: 'grant_expired', ok: false, detail: 'Google refused the grant. Reconnect.', checkedAt }
    }
    const message = String((e as any)?.message ?? e)
    if (/insufficient|scope|permission|forbidden|403/i.test(message)) {
      return {
        code: 'insufficient_scope',
        ok: false,
        detail: `The grant works but does not permit reading Gmail: ${message.slice(0, 140)}. Reconnect and `
          + 'grant the Gmail read scope.',
        grantedScopes,
        missingScopes: REQUIRED_SCOPES.filter((s) => !grantedScopes.includes(s)),
        checkedAt,
      }
    }
    return { code: 'unreachable', ok: false, detail: `Gmail did not answer: ${message.slice(0, 160)}`, checkedAt }
  }

  const missingScopes = REQUIRED_SCOPES.filter((s) => !grantedScopes.includes(s))
  if (grantedScopes.length > 0 && missingScopes.length > 0) {
    return {
      code: 'insufficient_scope',
      ok: false,
      detail: `The grant is live for ${account}, but is missing ${missingScopes.join(', ')}. Reconnect to add `
        + 'them — the existing grant keeps whatever scope list it was issued with.',
      account,
      grantedScopes,
      missingScopes,
      checkedAt,
    }
  }

  return {
    code: 'connected',
    ok: true,
    detail: `Verified against ${account}.`,
    account,
    grantedScopes,
    missingScopes: [],
    checkedAt,
  }
}
