import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest'

// Must mock BEFORE importing the module under test
vi.mock('nodemailer', () => ({
  createTransport: vi.fn(() => ({
    sendMail: vi.fn().mockResolvedValue({ messageId: 'mock-msg-id' }),
  })),
}))

import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { NotificationService } from '../notificationService.js'
import type { EmailChannelConfig } from '../types.js'

function makeSvc() {
  const dir = mkdtempSync(join(tmpdir(), 'notif-email-test-'))
  const svc = new NotificationService(join(dir, 'test.db'))
  return { svc, cleanup: () => { svc.close(); rmSync(dir, { recursive: true }) } }
}

const EMAIL_CFG: EmailChannelConfig = {
  smtpHost: 'smtp.example.com', smtpPort: 587,
  smtpUser: 'user@example.com', smtpPass: 'secret',
  fromAddress: 'alerts@example.com', toAddress: 'me@example.com',
}

describe('email channel', () => {
  afterEach(() => vi.clearAllMocks())

  it('testChannel email: returns error when not configured', async () => {
    const { svc, cleanup } = makeSvc()
    const result = await svc.testChannel('email')
    expect(result.ok).toBe(false)
    expect(result.error).toMatch(/not configured/)
    cleanup()
  })

  it('updateChannel email: saves config and marks connected', () => {
    const { svc, cleanup } = makeSvc()
    svc.updateChannel('email', { enabled: true, config: EMAIL_CFG })
    const ch = svc.getChannels().find((c) => c.channelType === 'email')
    expect(ch?.connectionState).toBe('connected')
    expect(ch?.enabled).toBe(true)
    expect((ch?.config as EmailChannelConfig).smtpHost).toBe('smtp.example.com')
    cleanup()
  })

  it('updateChannel email: throws when smtpHost is missing', () => {
    const { svc, cleanup } = makeSvc()
    expect(() =>
      svc.updateChannel('email', { enabled: true, config: { ...EMAIL_CFG, smtpHost: '' } })
    ).toThrow('smtpHost')
    cleanup()
  })

  it('testChannel email: sends via nodemailer and returns ok', async () => {
    const { svc, cleanup } = makeSvc()
    svc.updateChannel('email', { enabled: true, config: EMAIL_CFG })
    const result = await svc.testChannel('email')
    expect(result.ok).toBe(true)
    expect(result.providerMessageId).toBe('mock-msg-id')
    cleanup()
  })

  it('emit: logs email delivery when email pref enabled and channel connected', async () => {
    const { svc, cleanup } = makeSvc()
    svc.updateChannel('email', { enabled: true, config: EMAIL_CFG })
    svc.updatePolicy({ emailEnabled: true })
    svc.upsertEventPreference({ eventType: 'task_completed', emailEnabled: true })

    const result = await svc.emit({
      eventType: 'task_completed', severity: 'success', title: 'Job done',
    })

    const emailDelivery = result.deliveries.find((d) => d.channelType === 'email')
    expect(emailDelivery?.status).toBe('delivered')
    cleanup()
  })
})
