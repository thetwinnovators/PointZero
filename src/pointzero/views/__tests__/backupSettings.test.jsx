// Settings → Backups (roadmap 0c): the last backup and where backups are
// kept, Back up now, and a restore that checks first, asks before replacing,
// refuses a backup that fails its check, and ends in a reload.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'

const api = vi.hoisted(() => ({
  listBackups: vi.fn(),
  createBackup: vi.fn(),
  checkBackup: vi.fn(),
  restoreBackup: vi.fn(),
}))
vi.mock('../../core/api.js', () => api)
vi.mock('../../ui/toastStore.js', () => ({ showToast: vi.fn() }))

import BackupSettings from '../settings/BackupSettings.jsx'
import { size } from '../settings/backupFormat.js'

const daily = { id: '20261203-090000-000-daily', kind: 'daily', createdAt: '2026-12-03T09:00:00.000Z', projects: 4, files: 2, bytes: 3 * 1024 * 1024, schemaVersion: 17 }
const manual = { id: '20261204-100000-000-manual', kind: 'manual', createdAt: '2026-12-04T10:00:00.000Z', projects: 5, files: 1, bytes: 2048, schemaVersion: 17 }
const listed = (backups) => ({ folder: 'C:/Users/me/.pointzero/backups', keep: 7, daily: true, lastBackupAt: backups[0]?.createdAt ?? null, backups })

beforeEach(() => {
  vi.clearAllMocks()
  api.listBackups.mockResolvedValue(listed([daily]))
})

describe('Settings → Backups', () => {
  it('shows the last backup, where backups are kept, and the list', async () => {
    render(<BackupSettings />)
    expect(await screen.findByText('C:/Users/me/.pointzero/backups')).toBeTruthy()
    expect(screen.getByRole('status').textContent).toMatch(/Last backup:/)
    const list = screen.getByRole('list', { name: 'Backups' })
    expect(within(list).getByText(/Daily · 4 projects · 2 files · 3\.0 MB/)).toBeTruthy()
  })

  it('says when there is no backup yet', async () => {
    api.listBackups.mockResolvedValue(listed([]))
    render(<BackupSettings />)
    expect(await screen.findByText('none yet')).toBeTruthy()
    expect(screen.queryByRole('list', { name: 'Backups' })).toBeNull()
  })

  it('Back up now makes a backup and lists it', async () => {
    api.createBackup.mockResolvedValue(manual)
    render(<BackupSettings />)
    await screen.findByText('C:/Users/me/.pointzero/backups')
    api.listBackups.mockResolvedValue(listed([manual, daily]))
    fireEvent.click(screen.getByRole('button', { name: 'Back up now' }))
    await waitFor(() => expect(within(screen.getByRole('list', { name: 'Backups' })).getAllByRole('listitem')).toHaveLength(2))
    expect(api.createBackup).toHaveBeenCalledTimes(1)
  })

  it('a restore checks the backup, asks, then replaces and asks for a reload', async () => {
    api.checkBackup.mockResolvedValue({ ok: true, problems: [], projects: 4, schemaVersion: 17 })
    api.restoreBackup.mockResolvedValue({ restoredFrom: daily, safetyBackup: { ...manual, kind: 'before-restore' } })
    render(<BackupSettings />)
    fireEvent.click(await screen.findByRole('button', { name: /Restore the backup of/ }))
    const dialog = await screen.findByRole('dialog')
    expect(await within(dialog).findByText(/passes its checks: 4 projects/)).toBeTruthy()
    expect(within(dialog).getByText(/replaces all your current projects/)).toBeTruthy()
    expect(api.restoreBackup).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Replace with this backup' }))
    await waitFor(() => expect(api.restoreBackup).toHaveBeenCalledWith(daily.id))
    expect(await within(screen.getByRole('dialog')).findByRole('button', { name: 'Reload PointZero' })).toBeTruthy()
  })

  it('a backup that fails its check cannot be restored', async () => {
    api.checkBackup.mockResolvedValue({ ok: false, problems: ['The database is damaged (malformed).'], projects: null, schemaVersion: null })
    render(<BackupSettings />)
    fireEvent.click(await screen.findByRole('button', { name: /Restore the backup of/ }))
    const dialog = await screen.findByRole('dialog')
    expect(await within(dialog).findByText('The database is damaged (malformed).')).toBeTruthy()
    expect(within(dialog).queryByRole('button', { name: 'Replace with this backup' })).toBeNull()
    expect(api.restoreBackup).not.toHaveBeenCalled()
    // Never a dead end: back to the list to pick another.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Choose another backup' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('list', { name: 'Backups' })).toBeTruthy()
  })

  it('a list that could not be loaded offers Try again, which loads it', async () => {
    api.listBackups.mockRejectedValueOnce(new Error('Failed to fetch'))
    render(<BackupSettings />)
    expect((await screen.findByRole('alert')).textContent).toMatch(/Is the PointZero server running/)
    expect(screen.getByRole('button', { name: 'Back up now' }).disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('C:/Users/me/.pointzero/backups')).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
    expect(api.listBackups).toHaveBeenCalledTimes(2)
  })

  it('says how to turn the daily backup on when it is off', async () => {
    api.listBackups.mockResolvedValue({ ...listed([daily]), daily: false })
    render(<BackupSettings />)
    expect((await screen.findByRole('status')).textContent).toMatch(/POINTZERO_BACKUP=off/)
  })

  it('Cancel changes nothing', async () => {
    api.checkBackup.mockResolvedValue({ ok: true, problems: [], projects: 4, schemaVersion: 17 })
    render(<BackupSettings />)
    fireEvent.click(await screen.findByRole('button', { name: /Restore the backup of/ }))
    const dialog = await screen.findByRole('dialog')
    await within(dialog).findByText(/passes its checks/)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(api.restoreBackup).not.toHaveBeenCalled()
  })

  it('sizes read as KB or MB', () => {
    expect(size(100)).toBe('1 KB')
    expect(size(5 * 1024 * 1024 + 100)).toBe('5.0 MB')
  })
})
