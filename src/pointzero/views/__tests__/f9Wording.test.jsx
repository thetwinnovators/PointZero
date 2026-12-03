// F9 (usability test, 2026-12-03): wording, repeats and small layout slips.

import { describe, it, expect, beforeEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { WhatsNewBanner } from '../help/WhatsNew.jsx'
import notes from '../../manifest/whatsnew.json'
import { outsideEvidence } from '../../core/coverage.js'
import { STAGE_LABELS } from '../../core/stageMeta.js'
import { CATALOG } from '../../core/outputs.js'

describe("What's new", () => {
  beforeEach(() => { cleanup(); localStorage.clear() })

  it('a first visit shows no banner, and counts this release as seen', () => {
    const { container } = render(<MemoryRouter><WhatsNewBanner /></MemoryRouter>)
    expect(container.textContent).toBe('')
    expect(localStorage.getItem('pz_whatsnew_seen')).toBe(notes.version)
  })

  it('after an update, someone who used an older release sees it', () => {
    if (!notes.added.length) return
    localStorage.setItem('pz_whatsnew_seen', 'an-older-release')
    const { container } = render(<MemoryRouter><WhatsNewBanner /></MemoryRouter>)
    expect(container.textContent).not.toBe('')
  })
})

describe('evidence coverage, said one way', () => {
  it('none, some and all', () => {
    expect(outsideEvidence(0, 5)).toBe('No outside evidence yet for any of the 5 pillars')
    expect(outsideEvidence(2, 5)).toBe('Outside evidence for 2 of 5 pillars')
    expect(outsideEvidence(5, 5)).toBe('Outside evidence for all 5 pillars')
  })
})

describe('the analysis uses the names the path uses', () => {
  it('every stage is named as the output that makes it', () => {
    for (const o of CATALOG.filter((x) => x.makes.kind === 'stage')) expect(STAGE_LABELS[o.makes.ref], o.key).toBe(o.name)
  })
})

describe('a draft card', () => {
  it('carries one chip; the label and origin are in its tooltip and for screen readers', async () => {
    const { default: EntryCard } = await import('../client/EntryCard.jsx')
    const e = { id: 'e1', block: 'revenue', text: 'Most revenue comes from NHS fees.', origin: 'model', model: 'qwen2.5:7b', review: 'pending', basis: { kind: 'model' } }
    render(<EntryCard item={{ hypotheses: [] }} section="canvas" e={e} compact onAccept={() => {}} onReject={() => {}} />)
    const card = screen.getByRole('article', { name: /^Draft:/ })
    const chips = card.firstElementChild
    expect(chips.textContent).toMatch(/^Pending review/)
    expect(chips.querySelector('[title]').title).toMatch(/Drafted by qwen2\.5:7b\. Once you accept it, it is labelled/)
    expect(chips.querySelector('.sr-only').textContent).toMatch(/AI draft, labelled .* once accepted/)
  })

  it('an accepted entry keeps its label and origin chips', async () => {
    const { default: EntryCard } = await import('../client/EntryCard.jsx')
    const e = { id: 'e2', block: 'revenue', text: 'Most revenue comes from NHS fees.', origin: 'model', model: 'qwen2.5:7b', basis: { kind: 'model' } }
    render(<EntryCard item={{ hypotheses: [] }} section="canvas" e={e} compact />)
    expect(screen.getByRole('article', { name: /^Entry:/ }).firstElementChild.textContent).not.toMatch(/Pending review/)
  })
})

describe('radio marks', () => {
  it('a chosen answer shows a dot, not a check mark', async () => {
    const { ChoiceGroup } = await import('../home/StartQuestions.jsx')
    render(<ChoiceGroup pzId="t" legend="Pick one" options={[{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }]} value="a" onChange={() => {}} />)
    const chosen = screen.getByRole('radio', { name: /A/ }).closest('label')
    expect(chosen.querySelector('svg')).toBeNull()
    expect(chosen.textContent).toMatch(/Selected/)
  })
})
