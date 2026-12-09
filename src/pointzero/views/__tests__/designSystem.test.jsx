// The component library page (/design-system), phase 6 QA (2026-12-09):
// every entry is complete, search narrows the page, and an axe scan of the
// rendered page finds no accessibility violations. Colour contrast is checked
// by check-design.mjs and in the browser; jsdom has no layout to measure it.
import { describe, it, expect } from 'vitest'
import { render, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import axe from 'axe-core'
import DesignSystemView from '../design-system/DesignSystemView.jsx'
import { ALL_ENTRIES, GROUPS } from '../design-system/catalog/index.js'

const page = () => render(<MemoryRouter initialEntries={['/design-system']}><DesignSystemView /></MemoryRouter>)

describe('the component library catalog', () => {
  it('has every group filled, with unique ids', () => {
    for (const g of GROUPS) expect(g.entries.length, g.id).toBeGreaterThan(0)
    const ids = ALL_ENTRIES.map((e) => e.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('gives every entry the parts the library promises', () => {
    for (const e of ALL_ENTRIES) {
      const where = `${e.group}/${e.id}`
      expect(e.name, where).toBeTruthy()
      expect(['R', 'C'], where).toContain(e.relevance)
      expect(['Reuse', 'Merge', 'New', 'Page only'], where).toContain(e.status)
      expect(e.purpose, where).toBeTruthy()
      expect(e.use?.length, where).toBeGreaterThan(0)
      expect(e.keyboard, where).toBeTruthy()
      expect(e.screenReader, where).toBeTruthy()
      expect(e.responsive, where).toBeTruthy()
      expect(e.notFor, where).toBeTruthy()
      expect(Array.isArray(e.builtFrom), where).toBe(true)
      expect(Array.isArray(e.usedBy), where).toBe(true)
      expect(typeof e.Demo, where).toBe('function')
    }
  })

  it('keeps visible wording to the house rules', () => {
    const text = JSON.stringify(ALL_ENTRIES.map(({ Demo, do: d, dont, ...rest }) => ({ ...rest, d: d?.text, n: dont?.text }))) // eslint-disable-line no-unused-vars
    expect(text).not.toMatch(/—/)          // no em dashes
    expect(text).not.toMatch(/\bCopilot\b/)     // Agent .0, never Copilot
  })
})

describe('the library page', () => {
  it('shows the foundations, every component, the inventory and the example screens', () => {
    page()
    expect(document.getElementById('ds-title')?.textContent).toBe('Component library')
    for (const id of ['f-colour', 'f-type', 'inventory', 'examples', 'c-button', 'c-table', 'c-matrix']) expect(document.getElementById(id), id).toBeTruthy()
    for (const e of ALL_ENTRIES) expect(document.getElementById(`c-${e.id}`), e.id).toBeTruthy()
  }, 60000)

  it('search narrows the page and says when nothing matches', () => {
    // The page has about 15,000 elements; label queries over all of it take a
    // minute in jsdom, so the search box is found by its anchor instead.
    const { container } = page()
    const search = container.querySelector('input[data-pz-id="ds.search"]')
    fireEvent.change(search, { target: { value: 'matrix' } })
    expect(document.getElementById('c-matrix')).toBeTruthy()
    expect(document.getElementById('c-button')).toBeNull()
    fireEvent.change(search, { target: { value: 'zzqx' } })
    expect(container.textContent).toContain('No components match "zzqx"')
    fireEvent.click(container.querySelector('[data-pz-id="ds.search"][data-pz-entity-id="clear-empty"]'))
    expect(document.getElementById('c-button')).toBeTruthy()
  }, 60000)

  it('has no accessibility violations axe can find without layout', async () => {
    const { container } = page()
    const result = await axe.run(container, {
      rules: { 'color-contrast': { enabled: false }, region: { enabled: false } },
    })
    const found = result.violations.map((v) => `${v.id}: ${v.nodes.length} (${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')})`)
    expect(found).toEqual([])
  }, 60000)
})
