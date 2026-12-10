// The client proposal as a PowerPoint (user, 2026-12-10): the approved proposal
// only, with the cover and every slide shown, in order. Fixture data is made up.
import { describe, it, expect } from 'vitest'
import JSZip from 'jszip'
import { draftProposal, setHidden } from '../proposal.js'
import { buildProposalPptx, proposalMarkdown, proposalCover, deckAccent, pptxName } from '../proposalPptx.js'
import { ITEM, NOW } from './proposal.test.js'

const SETTINGS = { company: { name: 'Fieldwork Studio', positioning: 'Research-led service design.', accent: '#0a7b83' }, rates: { currency: 'GBP', dayRate: 900 } }
const draft = () => draftProposal(ITEM, { settings: SETTINGS, team: [{ name: 'Kel A.', role: 'edit' }], now: NOW, who: 'Chech A.' })
const approved = (p = draft()) => ({ ...p, status: 'approved', version: 2 })

describe('proposal PowerPoint', () => {
  it('refuses a draft, as the PDF does', async () => {
    await expect(buildProposalPptx(draft(), { fonts: [] })).rejects.toThrow(/Approve the proposal/)
  })

  it('has a section for every slide shown after the cover, in order; hidden slides are left out', () => {
    const p = setHidden(approved(), 'appendix', true, NOW)
    const md = proposalMarkdown(p)
    const titles = [...md.matchAll(/^## (.+)$/gm)].map((m) => m[1])
    expect(titles).toEqual(p.order.filter((id) => id !== 'cover' && !p.slides[id].hidden).map((id) => p.slides[id].title.replace(/\s+/g, ' ').trim()))
    expect(md).toContain('| Option | What it includes | Days | Price |')
    expect(md).toContain('Fieldwork Studio')
  })

  it('builds a deck with the cover first and one slide or more per section', async () => {
    const p = approved()
    const zip = await JSZip.loadAsync(await (await buildProposalPptx(p, { fonts: [] })).arrayBuffer())
    const slides = Object.keys(zip.files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f))
    const sections = (proposalMarkdown(p).match(/^## /gm) ?? []).length
    expect(slides.length).toBeGreaterThanOrEqual(sections + 1)
    const cover = await zip.file('ppt/slides/slide1.xml').async('string')
    expect(cover).toContain(proposalCover(p).kicker.toUpperCase().replace(/&/g, '&amp;'))
    expect(pptxName(p)).toMatch(/^Northwind-Pharmacies-Proposal-.+-v2\.pptx$/)
  })

  it('keeps a dark company colour and falls back to teal for a light one, so the cover text reads', () => {
    expect(deckAccent('#0a7b83')).toBe('#0A7B83')
    expect(deckAccent('#f5e6a0')).toBe('#006E74')
    expect(deckAccent('not a colour')).toBe('#006E74')
  })
})
