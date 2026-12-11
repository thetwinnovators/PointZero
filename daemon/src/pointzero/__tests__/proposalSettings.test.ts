// Who a proposal is from and its rates (user, 2026-12-07): each field is
// checked, so the file never holds script, a remote logo or a nonsense rate.
import { describe, it, expect } from 'vitest'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { cleanCompany, cleanRates, readProposalSettings } from '../proposalSettings.js'

describe('proposal settings', () => {
  it('keeps a clean company profile', () => {
    const c = cleanCompany({ name: '  Fieldwork Studio ', website: 'fieldwork.example', positioning: 'Research-led product design.', accent: '#0193A9', logo: 'data:image/png;base64,iVBORw0KGgo=' })
    expect(c).toEqual({ name: 'Fieldwork Studio', website: 'fieldwork.example', positioning: 'Research-led product design.', contact: '', accent: '#0193a9', logo: 'data:image/png;base64,iVBORw0KGgo=' })
  })

  it('refuses an SVG or remote logo, a bad colour and a bad website', () => {
    const c = cleanCompany({ logo: 'data:image/svg+xml;base64,PHN2Zz4=', accent: 'red', website: 'javascript:alert(1)' })
    expect(c.logo).toBe('')
    expect(cleanCompany({ logo: 'https://example.com/logo.png' }).logo).toBe('')
    expect(c.accent).toBe('')
    expect(c.website).toBe('')
  })

  it('caps text and strips control characters', () => {
    expect(cleanCompany({ name: `A\u0000B${'x'.repeat(500)}` }).name).toHaveLength(120)
    expect(cleanCompany({ name: 'A\u0007B' }).name).toBe('AB')
  })

  it('keeps a sensible rate, always in dollars', () => {
    expect(cleanRates({ currency: 'eur', dayRate: '950' })).toEqual({ currency: 'USD', dayRate: 950 })
    expect(cleanRates({ currency: 'XYZ', dayRate: -3 })).toEqual({ currency: 'USD', dayRate: null })
    expect(cleanRates({ dayRate: '' })).toEqual({ currency: 'USD', dayRate: null })
  })

  it('reads empty settings when there is no file', () => {
    const home = mkdtempSync(join(tmpdir(), 'pz-prop-'))
    expect(readProposalSettings(home)).toEqual({ company: cleanCompany({}), rates: { currency: 'USD', dayRate: null } })
  })
})
