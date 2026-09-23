// What the marketing detectors must NOT find.
//
// Every case in the first describe block is a line from a real checkout that
// an earlier version of these patterns matched. They are the whole value of
// this file: a detector that finds real capabilities is easy, and one that
// does not invent them is the hard part. A false "present" is worse than a
// false "missing", because a missing capability invites a question and a
// present one ends the conversation.

import { describe, it, expect } from 'vitest'
import { detectCapabilities, capability, type SourceFile } from '../detect.js'

const file = (path: string, text: string): SourceFile => ({ path, text })

const UNKNOWN = { publicRouteCount: null, hasLinkPreviewMeta: null, hasCanonical: null }

const statusOf = (files: SourceFile[], id: Parameters<typeof capability>[1]) =>
  capability(detectCapabilities(files, UNKNOWN), id).status

const labels = (files: SourceFile[], id: Parameters<typeof capability>[1]) =>
  capability(detectCapabilities(files, UNKNOWN), id).found.map((f) => f.label).join(' | ')

describe('shapes that are not marketing capabilities', () => {
  it('does not read a two-factor recovery-code dialog as sharing', () => {
    const files = [file('src/components/account/RecoveryCodesModal.tsx', `
      const copy = () => navigator.clipboard.writeText(recoveryCode)
      export function RecoveryCodesModal({ backupCode }) { return null }
    `)]
    expect(statusOf(files, 'sharing')).toBe('missing')
  })

  it('does not read an authenticator QR code as sharing', () => {
    const files = [file('src/components/auth/TotpSetup.tsx', `
      import QRCode from 'qrcode'
      const otpauth = buildTotpUri(secret)
      QRCode(otpauth)
    `)]
    expect(statusOf(files, 'sharing')).toBe('missing')
  })

  it('does not read an avatar upload as a public provider profile', () => {
    // Supabase storage returns `publicUrl` for any uploaded file. It reported a
    // public profile from an avatar upload on 20 files.
    const files = [file('src/pages/admin/account/AdminAvatarUpload.tsx', `
      const { data } = await supabase.storage.from('avatars').getPublicUrl(p)
      onChange(data.publicUrl)
    `)]
    expect(statusOf(files, 'provider_self_promotion')).toBe('missing')
  })

  it('does not read account deactivation copy as customer reactivation', () => {
    const files = [file('src/components/AccountDangerZone.tsx', `
      const COPY = 'Deactivating hides your profile. You can reactivate at any time.'
    `)]
    expect(statusOf(files, 'retention_rebooking')).toBe('missing')
  })

  it('does not read a staff invitation as a growth invite', () => {
    const files = [file('src/pages/auth/StaffAcceptInvite.tsx', `
      const inviteCode = searchParams.get('code') || ''
      if (!inviteCode) return <Redirect to="/" />
    `)]
    expect(statusOf(files, 'referral_invite')).toBe('missing')
  })

  it('does not read a path-segment measurement as an analytics vendor', () => {
    // `segment` on its own matched animation code measuring path segments.
    const files = [file('src/components/calendar/morphTiming.ts', `
      export function segmentDuration(segment: Segment) { return segment.length * 2 }
    `)]
    expect(statusOf(files, 'growth_analytics')).toBe('missing')
  })

  it('does not read a booking-source enum as a share event', () => {
    // `bookingSource: 'share-link'` names a KIND OF LINK. Matching it suppressed
    // the P0 saying sharing is unmeasured, on a product where it is unmeasured.
    const files = [file('src/utils/bookings.ts', `
      bookingSource?: 'marketplace' | 'share-link' | 'direct' | 'widget'
    `)]
    expect(labels(files, 'growth_analytics')).not.toMatch(/a share happened/)
  })

  it('does not read a plan on a billing screen as a marketing tool', () => {
    const files = [file('src/pages/admin/Billing.tsx', `
      const tier = 'premium'
      if (plan === 'pro') showInvoiceHistory()
    `)]
    expect(statusOf(files, 'paid_marketing_tools')).toBe('missing')
  })

  it('does not treat a plan in a test file as evidence of anything', () => {
    const files = [file('src/components/share.test.tsx', `
      it('shares', () => { navigator.share({ url }) })
    `)]
    expect(statusOf(files, 'sharing')).toBe('missing')
  })

  it('does not treat a plan written in a comment as a shipped feature', () => {
    const files = [file('src/App.tsx', `
      // TODO: add a referralCode to the invite link and wire up utm_source
      export default function App() { return null }
    `)]
    expect(statusOf(files, 'referral_invite')).toBe('missing')
    expect(statusOf(files, 'attribution')).toBe('missing')
  })
})

describe('shapes that are', () => {
  it('finds the Web Share API', () => {
    const files = [file('src/components/ShareBookingButton.tsx',
      'const onShare = () => navigator.share({ url: bookingUrl })')]
    expect(statusOf(files, 'sharing')).not.toBe('missing')
  })

  it('finds a copy action only when what is copied is a link', () => {
    const link = [file('src/a.tsx', 'navigator.clipboard.writeText(shareLink)')]
    const code = [file('src/b.tsx', 'navigator.clipboard.writeText(oneTimeCode)')]
    expect(statusOf(link, 'sharing')).not.toBe('missing')
    expect(statusOf(code, 'sharing')).toBe('missing')
  })

  it('finds a real share event', () => {
    const files = [file('src/lib/events.ts', "trackEvent('share_completed', { surface })")]
    expect(labels(files, 'growth_analytics')).toMatch(/a share happened/)
  })

  it('finds an ambassador link as a referral capability', () => {
    const files = [file('src/utils/ambassadorLink.ts',
      'export const ambassadorLink = (code: string) => `/join?ref=${code}`')]
    expect(statusOf(files, 'referral_invite')).not.toBe('missing')
  })
})

describe('what the scan could not look at', () => {
  // `unverified` is not a polite `missing`. Collapsing them would tell somebody
  // they have no public pages when nobody parsed their router.
  it('reports public discovery as unverified when no router was read', () => {
    const caps = detectCapabilities([file('src/a.ts', 'export const x = 1')], UNKNOWN)
    const discovery = capability(caps, 'public_discovery')
    expect(discovery.status).toBe('unverified')
    expect(discovery.unverifiedBecause).toMatch(/not zero/)
  })

  it('reports discovery as missing when the router was read and nothing was public', () => {
    const caps = detectCapabilities([file('src/a.ts', 'export const x = 1')],
      { ...UNKNOWN, publicRouteCount: 0 })
    expect(capability(caps, 'public_discovery').status).toBe('missing')
  })

  it('names what it searched for when it finds nothing', () => {
    const caps = detectCapabilities([file('src/a.ts', 'export const x = 1')], UNKNOWN)
    // "No sharing" is only useful if a reader can see what counted as sharing.
    expect(capability(caps, 'sharing').absent).toContain('the Web Share API')
  })
})
