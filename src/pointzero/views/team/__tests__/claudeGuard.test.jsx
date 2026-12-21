import { it, beforeEach, expect, vi } from 'vitest'
import { StrictMode } from 'react'
import { renderHook } from '@testing-library/react'
vi.mock('../../../ui/toastStore.js', () => ({ showToast: vi.fn() }))
import { showToast } from '../../../ui/toastStore.js'
import { useClaudeGuard } from '../claudeHooks.js'
import { loadTeamActivity } from '../../../core/teamActivity.js'
import { setProtectClients } from '../../../core/claudeProtect.js'

const team = [{ id: 'a', name: 'Kel A.', role: 'edit', claude: true }, { id: 'b', name: 'Nazli U.', role: 'view', claude: true }]
const item = (on) => ({ id: 'g1', projectMode: 'client_discovery', clientProfile: { clientName: 'X Co' }, anonymize: { enabled: on, alias: 'Alias' } })

beforeEach(() => { localStorage.clear(); vi.clearAllMocks() })

it('disconnects every Claude account when Anonymize goes off', () => {
  const save = vi.fn()
  const { rerender } = renderHook(({ p }) => useClaudeGuard(p, team, save), { initialProps: { p: item(true) } })
  expect(save).not.toHaveBeenCalled()
  rerender({ p: item(false) })
  expect(save).toHaveBeenCalledTimes(1)
  expect(save.mock.calls[0][0].some((m) => m.claude)).toBe(false)
  expect(loadTeamActivity('g1').filter((e) => e.title === 'Claude disconnected')).toHaveLength(2)
  expect(showToast).toHaveBeenCalledWith(expect.objectContaining({ title: "Claude disconnected from Kel A.'s account" }))
})

it('does nothing when protection is off', () => {
  setProtectClients(false)
  const save = vi.fn()
  renderHook(() => useClaudeGuard(item(false), team, save))
  expect(save).not.toHaveBeenCalled()
})

it('handles a drop once under StrictMode', () => {
  const save = vi.fn()
  renderHook(() => useClaudeGuard({ ...item(false), id: 'g2' }, team, save), { wrapper: StrictMode })
  expect(save).toHaveBeenCalledTimes(1)
  expect(loadTeamActivity('g2').filter((e) => e.title === 'Claude disconnected')).toHaveLength(2)
  expect(showToast).toHaveBeenCalledTimes(2)
})
