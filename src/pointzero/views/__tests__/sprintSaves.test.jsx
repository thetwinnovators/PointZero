// How the project page saves (useSprint): a waiting text save never lands
// after a newer save, leaving or closing the page does not lose it, a refused
// save is shown, and a project past the list's first 100 still opens.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act, waitFor } from '@testing-library/react'

const store = vi.hoisted(() => ({ items: [], saved: [], stashed: [], byId: null, fail: null }))
vi.mock('../../core/storage.js', () => ({
  loadItems: vi.fn(async () => store.items.map((i) => structuredClone(i))),
  loadItem: vi.fn(async (id) => (store.byId?.id === id ? structuredClone(store.byId) : null)),
  saveItem: vi.fn(async (it) => { if (store.fail) throw store.fail; store.saved.push(structuredClone(it)) }),
  stashItem: vi.fn((it) => { store.stashed.push(structuredClone(it)) }),
}))
vi.mock('../../core/runner.js', () => ({ runSprint: vi.fn(async () => {}) }))
vi.mock('../../lib/llm/ollama.js', () => ({ streamChat: vi.fn(async function* () { yield 'text' }) }))
vi.mock('../../core/api.js', () => ({ researchSearch: vi.fn() }))

import { useSprint } from '../sprint/useSprint.js'
import { subscribeToasts, _reset as resetToasts } from '../../ui/toastStore.js'

const project = (extra = {}) => ({ id: 's1', title: 'Gym churn', problemStatement: 'Owners lose members.', status: 'draft', prdNotes: '', ...extra })
const toastTitles = () => { let list = []; subscribeToasts((l) => { list = l })(); return list.map((t) => t.title) }
const pause = (ms) => new Promise((r) => setTimeout(r, ms))

async function openHook(id = 's1') {
  const hook = renderHook(() => useSprint(id))
  await waitFor(() => expect(hook.result.current.item ?? hook.result.current.missing).toBeTruthy())
  return hook
}

beforeEach(() => { Object.assign(store, { items: [project()], saved: [], stashed: [], byId: null, fail: null }); resetToasts() })
afterEach(() => { vi.restoreAllMocks() })

describe('saving on the project page', () => {
  it('a save made at once replaces the waiting text save, which never lands after it', async () => {
    const { result } = await openHook()
    act(() => result.current.editField('prdNotes', 'typed'))
    await act(async () => { await result.current.save({ ...result.current.latest.current, status: 'complete' }) })
    await pause(700)
    expect(store.saved).toHaveLength(1)
    expect(store.saved[0]).toMatchObject({ prdNotes: 'typed', status: 'complete' })
  })

  it('a text edit on its own saves after typing stops', async () => {
    const { result } = await openHook()
    act(() => result.current.editField('prdNotes', 'typed'))
    expect(store.saved).toHaveLength(0)
    await waitFor(() => expect(store.saved).toHaveLength(1), { timeout: 1500 })
    expect(store.saved[0].prdNotes).toBe('typed')
  })

  it('leaving the page sends the waiting text save at once', async () => {
    const { result, unmount } = await openHook()
    act(() => result.current.editField('prdNotes', 'typed just before leaving'))
    unmount()
    // At once, not when the 600 ms timer would have fired.
    await waitFor(() => expect(store.saved.map((x) => x.prdNotes)).toEqual(['typed just before leaving']), { timeout: 200 })
  })

  it('closing the tab keeps the waiting text in the browser first, then sends it', async () => {
    const { result } = await openHook()
    act(() => result.current.editField('prdNotes', 'typed just before closing'))
    act(() => { window.dispatchEvent(new Event('pagehide')) })
    expect(store.stashed.map((x) => x.prdNotes)).toEqual(['typed just before closing'])
    await waitFor(() => expect(store.saved.map((x) => x.prdNotes)).toEqual(['typed just before closing']))
  })

  it('closing the tab with nothing waiting stores nothing extra', async () => {
    await openHook()
    act(() => { window.dispatchEvent(new Event('pagehide')) })
    expect(store.stashed).toEqual([])
    expect(store.saved).toEqual([])
  })

  it('a save the server refuses is shown to the person', async () => {
    const { result } = await openHook()
    store.fail = Object.assign(new Error('title required'), { status: 400 })
    await act(async () => { await result.current.save({ ...result.current.latest.current, title: '' }) })
    expect(toastTitles()).toContain('Could not save')
  })

  it('a refused text save is shown too', async () => {
    const { result } = await openHook()
    store.fail = Object.assign(new Error('title required'), { status: 400 })
    act(() => result.current.editField('prdNotes', 'typed'))
    await waitFor(() => expect(toastTitles()).toContain('Could not save'), { timeout: 1500 })
  })
})

describe('opening a project', () => {
  it('a project not in the first 100 of the list is read by its id', async () => {
    store.items = []
    store.byId = project({ id: 'old', title: 'An old project' })
    const { result } = await openHook('old')
    expect(result.current.missing).toBe(false)
    expect(result.current.item.title).toBe('An old project')
  })

  it('a project that exists nowhere is missing', async () => {
    store.items = []
    const { result } = await openHook('nope')
    expect(result.current.missing).toBe(true)
  })
})
