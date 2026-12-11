// Back to top on every page but Home (user, 2026-12-11).
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, act, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import BackToTop from '../BackToTop.jsx'

const page = (path) => render(
  <MemoryRouter initialEntries={[path]}>
    <main id="main"><h1>Projects</h1><BackToTop /></main>
  </MemoryRouter>,
)

const scrollTo = async (y) => {
  window.scrollY = y
  await act(async () => {
    window.dispatchEvent(new Event('scroll'))
    await new Promise((r) => setTimeout(r, 30))
  })
}

describe('Back to top', () => {
  beforeEach(() => {
    window.scrollY = 0
    window.innerHeight = 800
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => setTimeout(cb, 0))
    window.scrollTo = vi.fn()
  })
  afterEach(() => vi.restoreAllMocks())

  it('appears only after one screen of scrolling', async () => {
    page('/ideas')
    await scrollTo(0)
    expect(screen.queryByRole('button', { name: 'Back to top' })).toBeNull()
    await scrollTo(900)
    expect(screen.getByRole('button', { name: 'Back to top' })).toBeInTheDocument()
  })

  it('scrolls to the top and focuses the page heading', async () => {
    page('/settings')
    await scrollTo(1200)
    fireEvent.click(screen.getByRole('button', { name: 'Back to top' }))
    expect(window.scrollTo).toHaveBeenCalledWith(expect.objectContaining({ top: 0 }))
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Projects' }))
  })

  it('stays off Home and the print views', async () => {
    const { unmount } = page('/')
    await scrollTo(2000)
    expect(screen.queryByRole('button', { name: 'Back to top' })).toBeNull()
    unmount()
    page('/sprints/vf_1/print/prd')
    await scrollTo(2000)
    expect(screen.queryByRole('button', { name: 'Back to top' })).toBeNull()
  })
})
