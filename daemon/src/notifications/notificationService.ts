// daemon/src/notifications/notificationService.ts
import Database from 'better-sqlite3'
import { request as httpsRequest } from 'node:https'
import { createTransport as nodemailerCreateTransport } from 'nodemailer'
import { initNotificationDb } from './db.js'
import type {
  NotificationAlert, NotificationChannel, NotificationDelivery,
  NotificationEmitPayload, NotificationEventPreference, NotificationPolicy,
  EmitResult, AlertQuery, AlertPage, DeliveryQuery, DeliveryPage,
  TestResult, ChannelPatch, EventPreferenceUpsert, TelegramChannelConfig, EmailChannelConfig,
  DeliveryStatus,
} from './types.js'

function genId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`
}

const SEVERITY_EMOJI: Record<string, string> = {
  info: 'ℹ️', success: '✅', warning: '⚠️', critical: '🔴',
}

// ── Display title resolver ────────────────────────────────────────────────────

function resolveNotificationDisplayTitle(payload: NotificationEmitPayload): string {
  if (payload.taskTitle?.trim())    return payload.taskTitle.trim()
  if (payload.workflowName?.trim()) return payload.workflowName.trim()
  if (payload.runTitle?.trim())     return payload.runTitle.trim()
  if (payload.title?.trim())        return payload.title.trim()
  // Synthesized fallback
  const shortId = payload.sourceId ? `#${payload.sourceId.slice(0, 8)}` : ''
  const entityWord = payload.sourceType === 'scheduler' ? 'Scheduled task' : 'Task'
  return `${entityWord} ${shortId} completed`.trim()
}

// ── Row mappers ───────────────────────────────────────────────────────────────

function rowToAlert(row: any): NotificationAlert {
  return {
    id: row.id, eventType: row.event_type, severity: row.severity,
    title: row.title, body: row.body ?? null,
    sourceType: row.source_type ?? null, sourceId: row.source_id ?? null,
    metadata: row.metadata_json ? JSON.parse(row.metadata_json) : null,
    readAt: row.read_at ?? null, occurredAt: row.occurred_at,
    createdAt: row.created_at, updatedAt: row.updated_at,
    entityTitle: row.entity_title ?? null, sourceLabel: row.source_label ?? null,
    resultSummary: row.result_summary ?? null, deepLink: row.deep_link ?? null,
    durationMs: row.duration_ms ?? null,
  }
}

function rowToDelivery(row: any): NotificationDelivery {
  return {
    id: row.id, alertId: row.alert_id, channelType: row.channel_type,
    channelId: row.channel_id ?? null, status: row.status,
    providerMessageId: row.provider_message_id ?? null,
    errorMessage: row.error_message ?? null,
    attemptedAt: row.attempted_at ?? null, deliveredAt: row.delivered_at ?? null,
    createdAt: row.created_at, updatedAt: row.updated_at,
    dedupeKey: row.dedupe_key ?? null,
  }
}

function rowToChannel(row: any): NotificationChannel {
  let config = null
  if (row.config_json) {
    try { config = JSON.parse(row.config_json) } catch {}
  }
  return {
    id: row.id, channelType: row.channel_type,
    enabled: Boolean(row.enabled), connectionState: row.connection_state,
    config, lastTestAt: row.last_test_at ?? null,
    lastTestStatus: row.last_test_status ?? null,
    lastTestError: row.last_test_error ?? null,
    createdAt: row.created_at, updatedAt: row.updated_at,
  }
}

// ── Telegram message formatter ────────────────────────────────────────────────

function formatTelegramMessage(
  alert: { severity: string; eventType: string },
  entityTitle: string,
  payload: {
    sourceLabel?: string | null
    durationMs?: number | null
    resultSummary?: string | null
    deepLink?: string | null
  }
): string {
  const emoji = SEVERITY_EMOJI[alert.severity] ?? 'ℹ️'

  // Human-readable event label
  const eventLabel = alert.eventType.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase())

  const lines: string[] = [
    `${emoji} <b>${eventLabel}</b>`,
    entityTitle,
  ]
  if (payload.sourceLabel)   lines.push(`Source: ${payload.sourceLabel}`)
  if (payload.durationMs != null) {
    const secs = (payload.durationMs / 1000).toFixed(1).replace(/\.0$/, '')
    lines.push(`Duration: ${secs}s`)
  }
  if (payload.resultSummary) lines.push(payload.resultSummary)
  if (payload.deepLink)      lines.push(`<a href="http://localhost:3333${payload.deepLink}">View in Flow Agent</a>`)

  return lines.join('\n')
}

// ── Telegram HTTP helper (Promise-based wrapper over node:https) ──────────────

function sendTelegramMessage(token: string, chatId: string, text: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify({ chat_id: chatId, text, parse_mode: 'HTML' })
    const req = httpsRequest(
      {
        hostname: 'api.telegram.org',
        port: 443,
        path: `/bot${token}/sendMessage`,
        method: 'POST',
        headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) },
      },
      (res) => {
        let data = ''
        res.on('data', (chunk) => { data += chunk })
        res.on('end', () => {
          try {
            const json = JSON.parse(data)
            if (json.ok) resolve(String(json.result?.message_id ?? ''))
            else reject(new Error(json.description ?? 'Telegram error'))
          } catch (e) {
            reject(e)
          }
        })
      },
    )
    req.on('error', reject)
    req.write(body)
    req.end()
  })
}

// ── NotificationService ───────────────────────────────────────────────────────

export class NotificationService {
  private db: Database.Database

  constructor(dbPath: string) {
    this.db = new Database(dbPath)
    this.db.pragma('journal_mode = WAL')
    initNotificationDb(this.db)
  }

  close(): void {
    this.db.close()
  }

  // ── Policy ──────────────────────────────────────────────────────────────────

  getPolicy(): NotificationPolicy {
    const row = this.db.prepare(`SELECT * FROM notification_policies WHERE id = 'default'`).get() as any
    return {
      id: row.id, inAppEnabled: Boolean(row.in_app_enabled),
      telegramEnabled: Boolean(row.telegram_enabled),
      emailEnabled: Boolean(row.email_enabled),
      quietHoursStart: row.quiet_hours_start ?? null,
      quietHoursEnd: row.quiet_hours_end ?? null,
      quietHoursTimezone: row.quiet_hours_timezone ?? null,
      allowCriticalDuringQuietHours: Boolean(row.allow_critical_during_quiet_hours),
      createdAt: row.created_at, updatedAt: row.updated_at,
    }
  }

  updatePolicy(patch: {
    inAppEnabled?: boolean
    telegramEnabled?: boolean
    emailEnabled?: boolean
    quietHoursStart?: string | null
    quietHoursEnd?: string | null
    quietHoursTimezone?: string | null
    allowCriticalDuringQuietHours?: boolean
  }): void {
    const now = Date.now()
    const sets: string[] = []
    const vals: any[] = []

    if (patch.inAppEnabled !== undefined)    { sets.push('in_app_enabled = ?');   vals.push(patch.inAppEnabled ? 1 : 0) }
    if (patch.telegramEnabled !== undefined) { sets.push('telegram_enabled = ?'); vals.push(patch.telegramEnabled ? 1 : 0) }
    if (patch.emailEnabled !== undefined)    { sets.push('email_enabled = ?');    vals.push(patch.emailEnabled ? 1 : 0) }
    if ('quietHoursStart' in patch)          { sets.push('quiet_hours_start = ?');  vals.push(patch.quietHoursStart ?? null) }
    if ('quietHoursEnd' in patch)            { sets.push('quiet_hours_end = ?');    vals.push(patch.quietHoursEnd ?? null) }
    if ('quietHoursTimezone' in patch)       { sets.push('quiet_hours_timezone = ?'); vals.push(patch.quietHoursTimezone ?? null) }
    if (patch.allowCriticalDuringQuietHours !== undefined) {
      sets.push('allow_critical_during_quiet_hours = ?')
      vals.push(patch.allowCriticalDuringQuietHours ? 1 : 0)
    }

    if (!sets.length) return
    sets.push('updated_at = ?')
    vals.push(now)
    this.db.prepare(`UPDATE notification_policies SET ${sets.join(', ')} WHERE id = 'default'`).run(...vals)
  }

  // ── Event preferences ────────────────────────────────────────────────────────

  getEventPreferences(): NotificationEventPreference[] {
    const rows = this.db.prepare(`SELECT * FROM notification_event_preferences WHERE policy_id = 'default'`).all() as any[]
    return rows.map((r) => ({
      id: r.id, policyId: r.policy_id, eventType: r.event_type,
      inAppEnabled: Boolean(r.in_app_enabled),
      telegramEnabled: Boolean(r.telegram_enabled),
      emailEnabled: Boolean(r.email_enabled),
      severityMin: r.severity_min,
    }))
  }

  upsertEventPreference(pref: EventPreferenceUpsert): void {
    const now = Date.now()
    const existing = this.db.prepare(
      `SELECT * FROM notification_event_preferences WHERE policy_id = 'default' AND event_type = ?`
    ).get(pref.eventType) as any
    if (existing) {
      const fields: string[] = []
      const vals: any[] = []
      if (pref.inAppEnabled !== undefined)    { fields.push('in_app_enabled = ?');   vals.push(pref.inAppEnabled ? 1 : 0) }
      if (pref.telegramEnabled !== undefined) { fields.push('telegram_enabled = ?'); vals.push(pref.telegramEnabled ? 1 : 0) }
      if (pref.emailEnabled !== undefined)    { fields.push('email_enabled = ?');    vals.push(pref.emailEnabled ? 1 : 0) }
      if (pref.severityMin !== undefined)     { fields.push('severity_min = ?');     vals.push(pref.severityMin) }
      if (!fields.length) return
      fields.push('updated_at = ?')
      vals.push(now)
      this.db.prepare(`UPDATE notification_event_preferences SET ${fields.join(', ')} WHERE policy_id = 'default' AND event_type = ?`)
        .run(...vals, pref.eventType)
    } else {
      this.db.prepare(`
        INSERT INTO notification_event_preferences (policy_id, event_type, in_app_enabled, telegram_enabled, email_enabled, severity_min)
        VALUES ('default', ?, ?, ?, ?, ?)
      `).run(pref.eventType, pref.inAppEnabled ? 1 : 0, pref.telegramEnabled ? 1 : 0, pref.emailEnabled ? 1 : 0, pref.severityMin ?? 'info')
    }
  }

  // ── Channels ─────────────────────────────────────────────────────────────────

  getChannels(): NotificationChannel[] {
    const rows = this.db.prepare(`SELECT * FROM notification_channels ORDER BY created_at`).all() as any[]
    return rows.map(rowToChannel)
  }

  updateChannel(type: string, patch: ChannelPatch): void {
    const now = Date.now()
    let id = 'chan_inapp'
    if (type === 'telegram') id = 'chan_telegram'
    else if (type === 'email') id = 'chan_email'

    if (patch.enabled !== undefined) {
      this.db.prepare(`UPDATE notification_channels SET enabled = ?, updated_at = ? WHERE id = ?`)
        .run(patch.enabled ? 1 : 0, now, id)
    }
    if (patch.config && type === 'telegram') {
      const { token, chatId } = patch.config as TelegramChannelConfig
      if (!token?.trim() || !chatId?.trim()) throw new Error('token and chatId are required')
      const configJson = JSON.stringify({ token: token.trim(), chatId: chatId.trim() })
      this.db.prepare(
        `UPDATE notification_channels SET config_json = ?, connection_state = 'connected', updated_at = ? WHERE id = ?`
      ).run(configJson, now, id)
    }
    if (patch.config && type === 'email') {
      const { smtpHost, smtpPort, smtpUser, smtpPass, fromAddress, toAddress } = patch.config as EmailChannelConfig
      if (!smtpHost?.trim()) throw new Error('smtpHost is required')
      if (!fromAddress?.trim()) throw new Error('fromAddress is required')
      if (!toAddress?.trim()) throw new Error('toAddress is required')
      const configJson = JSON.stringify({
        smtpHost: smtpHost.trim(),
        smtpPort: smtpPort || 587,
        smtpUser: smtpUser?.trim() ?? '',
        smtpPass: smtpPass?.trim() ?? '',
        fromAddress: fromAddress.trim(),
        toAddress: toAddress.trim(),
      })
      this.db.prepare(
        `UPDATE notification_channels SET config_json = ?, connection_state = 'connected', updated_at = ? WHERE id = ?`
      ).run(configJson, now, id)
    }
  }

  private async sendEmailMessage(cfg: EmailChannelConfig, subject: string, text: string): Promise<string> {
    const transporter = nodemailerCreateTransport({
      host: cfg.smtpHost,
      port: cfg.smtpPort,
      secure: cfg.smtpPort === 465,
      auth: cfg.smtpUser ? { user: cfg.smtpUser, pass: cfg.smtpPass } : undefined,
    })
    const info = await transporter.sendMail({
      from: cfg.fromAddress,
      to: cfg.toAddress,
      subject,
      text,
    })
    return (info as any).messageId ?? ''
  }

  async testChannel(type: string): Promise<TestResult> {
    const now = Date.now()

    if (type === 'in_app') {
      this.db.prepare(
        `UPDATE notification_channels SET last_test_at = ?, last_test_status = 'ok', last_test_error = NULL, updated_at = ? WHERE id = 'chan_inapp'`
      ).run(now, now)
      return { ok: true }
    }

    if (type === 'telegram') {
      const row = this.db.prepare(`SELECT config_json FROM notification_channels WHERE id = 'chan_telegram'`).get() as any
      if (!row?.config_json) {
        this.db.prepare(
          `UPDATE notification_channels SET last_test_at = ?, last_test_status = 'failed', last_test_error = ?, updated_at = ? WHERE id = 'chan_telegram'`
        ).run(now, 'not configured', now)
        return { ok: false, error: 'not configured' }
      }
      const { token, chatId } = JSON.parse(row.config_json) as TelegramChannelConfig
      try {
        const msgId = await sendTelegramMessage(token, chatId, '✅ <b>FlowAgent test notification</b>\n\nAlerts & Messaging is connected.')
        const done = Date.now()
        this.db.prepare(
          `UPDATE notification_channels SET last_test_at = ?, last_test_status = 'ok', last_test_error = NULL, updated_at = ? WHERE id = 'chan_telegram'`
        ).run(done, done)
        return { ok: true, providerMessageId: msgId }
      } catch (err: any) {
        const done = Date.now()
        const msg = err?.message ?? 'unknown error'
        this.db.prepare(
          `UPDATE notification_channels SET last_test_at = ?, last_test_status = 'failed', last_test_error = ?, updated_at = ? WHERE id = 'chan_telegram'`
        ).run(done, msg, done)
        return { ok: false, error: msg }
      }
    }

    if (type === 'email') {
      const row = this.db.prepare(`SELECT config_json FROM notification_channels WHERE id = 'chan_email'`).get() as any
      if (!row?.config_json) {
        this.db.prepare(
          `UPDATE notification_channels SET last_test_at = ?, last_test_status = 'failed', last_test_error = ?, updated_at = ? WHERE id = 'chan_email'`
        ).run(now, 'not configured', now)
        return { ok: false, error: 'not configured' }
      }
      const cfg = JSON.parse(row.config_json) as EmailChannelConfig
      try {
        const msgId = await this.sendEmailMessage(cfg, 'FlowAgent test notification', '✅ Alerts & Messaging email delivery is connected.')
        const done = Date.now()
        this.db.prepare(
          `UPDATE notification_channels SET last_test_at = ?, last_test_status = 'ok', last_test_error = NULL, updated_at = ? WHERE id = 'chan_email'`
        ).run(done, done)
        return { ok: true, providerMessageId: msgId }
      } catch (err: any) {
        const done = Date.now()
        const msg = err?.message ?? 'unknown error'
        this.db.prepare(
          `UPDATE notification_channels SET last_test_at = ?, last_test_status = 'failed', last_test_error = ?, updated_at = ? WHERE id = 'chan_email'`
        ).run(done, msg, done)
        return { ok: false, error: msg }
      }
    }

    return { ok: false, error: `unknown channel type: ${type}` }
  }

  /**
   * Test a channel using caller-supplied config WITHOUT reading or writing the DB.
   * Used by the "Verify & Save" flow so credentials can be validated before persisting.
   */
  async testChannelEphemeral(type: string, config: any): Promise<TestResult> {
    if (type === 'email') {
      const cfg: EmailChannelConfig = {
        smtpHost:    config.smtpHost   ?? '',
        smtpPort:    Number(config.smtpPort) || 587,
        smtpUser:    config.smtpUser   ?? '',
        smtpPass:    config.smtpPass   ?? '',
        fromAddress: config.fromAddress ?? '',
        toAddress:   config.toAddress  ?? '',
      }
      try {
        const msgId = await this.sendEmailMessage(cfg, 'FlowAgent test notification', '✅ Alerts & Messaging email delivery is connected.')
        return { ok: true, providerMessageId: msgId }
      } catch (err: any) {
        return { ok: false, error: err?.message ?? 'unknown error' }
      }
    }

    if (type === 'telegram') {
      const { token, chatId } = config as { token: string; chatId: string }
      if (!token || !chatId) return { ok: false, error: 'token and chatId required' }
      try {
        const msgId = await sendTelegramMessage(token, chatId, '✅ <b>FlowAgent test notification</b>\n\nAlerts & Messaging is connected.')
        return { ok: true, providerMessageId: msgId }
      } catch (err: any) {
        return { ok: false, error: err?.message ?? 'unknown error' }
      }
    }

    return { ok: false, error: `unsupported channel type for ephemeral test: ${type}` }
  }

  // ── Alerts ───────────────────────────────────────────────────────────────────

  listAlerts(opts: AlertQuery = {}): AlertPage {
    const limit = Math.min(opts.limit ?? 50, 200)
    const conditions: string[] = []
    const params: any[] = []

    if (opts.before) {
      const cur = this.db.prepare(`SELECT occurred_at FROM notification_alerts WHERE id = ?`).get(opts.before) as any
      if (cur) { conditions.push('occurred_at < ?'); params.push(cur.occurred_at) }
    }
    if (opts.eventType)  { conditions.push('event_type = ?');   params.push(opts.eventType) }
    if (opts.severity)   { conditions.push('severity = ?');     params.push(opts.severity) }
    if (opts.unreadOnly) { conditions.push('read_at IS NULL') }
    if (opts.sourceType) { conditions.push('source_type = ?');  params.push(opts.sourceType) }
    if (opts.sourceId)   { conditions.push('source_id = ?');    params.push(opts.sourceId) }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''
    const rows = this.db.prepare(
      `SELECT * FROM notification_alerts ${where} ORDER BY occurred_at DESC LIMIT ?`
    ).all(...params, limit + 1) as any[]

    const hasMore = rows.length > limit
    const alerts = rows.slice(0, limit).map(rowToAlert)
    const totalUnread = (this.db.prepare(`SELECT COUNT(*) as c FROM notification_alerts WHERE read_at IS NULL`).get() as any).c

    return {
      alerts,
      totalUnread,
      hasMore,
      nextCursor: hasMore ? alerts[alerts.length - 1]?.id ?? null : null,
    }
  }

  getAlert(id: string): NotificationAlert | null {
    const row = this.db.prepare(`SELECT * FROM notification_alerts WHERE id = ?`).get(id)
    return row ? rowToAlert(row) : null
  }

  getUnreadCount(): number {
    return (this.db.prepare(`SELECT COUNT(*) as c FROM notification_alerts WHERE read_at IS NULL`).get() as any).c
  }

  markRead(alertId: string): void {
    const now = Date.now()
    this.db.prepare(`UPDATE notification_alerts SET read_at = ?, updated_at = ? WHERE id = ? AND read_at IS NULL`)
      .run(now, now, alertId)
  }

  markAllRead(): void {
    const now = Date.now()
    this.db.prepare(`UPDATE notification_alerts SET read_at = ?, updated_at = ? WHERE read_at IS NULL`)
      .run(now, now)
  }

  deleteAlert(alertId: string): void {
    const del = this.db.transaction((id: string) => {
      this.db.prepare(`DELETE FROM notification_deliveries WHERE alert_id = ?`).run(id)
      this.db.prepare(`DELETE FROM notification_alerts WHERE id = ?`).run(id)
    })
    del(alertId)
  }

  deleteAllAlerts(): void {
    const del = this.db.transaction(() => {
      this.db.prepare(`DELETE FROM notification_deliveries`).run()
      this.db.prepare(`DELETE FROM notification_alerts`).run()
    })
    del()
  }

  // ── Deliveries ───────────────────────────────────────────────────────────────

  listDeliveries(opts: DeliveryQuery = {}): DeliveryPage {
    const limit = Math.min(opts.limit ?? 50, 200)
    const conditions: string[] = []
    const params: any[] = []

    if (opts.before) {
      const cur = this.db.prepare(`SELECT created_at FROM notification_deliveries WHERE id = ?`).get(opts.before) as any
      if (cur) { conditions.push('created_at < ?'); params.push(cur.created_at) }
    }
    if (opts.alertId)     { conditions.push('alert_id = ?');     params.push(opts.alertId) }
    if (opts.channelType) { conditions.push('channel_type = ?'); params.push(opts.channelType) }
    if (opts.status)      { conditions.push('status = ?');       params.push(opts.status) }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''
    const rows = this.db.prepare(
      `SELECT * FROM notification_deliveries ${where} ORDER BY created_at DESC LIMIT ?`
    ).all(...params, limit + 1) as any[]

    const hasMore = rows.length > limit
    return {
      deliveries: rows.slice(0, limit).map(rowToDelivery),
      hasMore,
      nextCursor: hasMore ? rows[limit - 1]?.id ?? null : null,
    }
  }

  private isQuietHours(policy: NotificationPolicy): boolean {
    if (!policy.quietHoursStart || !policy.quietHoursEnd) return false
    const tz = policy.quietHoursTimezone ?? 'UTC'
    const now = new Date()
    const formatter = new Intl.DateTimeFormat('en-US', {
      hour12: false, hour: '2-digit', minute: '2-digit', timeZone: tz,
    })
    const parts = formatter.formatToParts(now)
    const h = parseInt(parts.find((p) => p.type === 'hour')!.value, 10)
    const m = parseInt(parts.find((p) => p.type === 'minute')!.value, 10)
    const nowMins   = h * 60 + m
    const startParts = policy.quietHoursStart.split(':').map(Number)
    const endParts   = policy.quietHoursEnd.split(':').map(Number)
    const startMins  = startParts[0]! * 60 + startParts[1]!
    const endMins    = endParts[0]! * 60 + endParts[1]!

    if (startMins <= endMins) {
      return nowMins >= startMins && nowMins < endMins
    }
    return nowMins >= startMins || nowMins < endMins
  }

  // ── Core emit ────────────────────────────────────────────────────────────────

  async emit(payload: NotificationEmitPayload): Promise<EmitResult> {
    const now = Date.now()
    const alertId = genId('alert')
    const occurredAt = payload.occurredAt ?? now

    // Resolve human-readable entity title for this event
    const entityTitle = resolveNotificationDisplayTitle(payload)

    // Compute a stable dedupe key to prevent duplicate Telegram sends
    const dedupeKey = payload.sourceId
      ? `${payload.eventType}:${payload.sourceType ?? 'unknown'}:${payload.sourceId}`
      : `${payload.eventType}:${Math.floor((payload.occurredAt ?? Date.now()) / 60_000)}`

    // Insert alert
    this.db.prepare(`
      INSERT INTO notification_alerts
        (id, event_type, severity, title, body, source_type, source_id,
         entity_title, source_label, result_summary, deep_link, duration_ms,
         metadata_json, occurred_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      alertId, payload.eventType, payload.severity, payload.title,
      payload.body ?? null, payload.sourceType ?? null, payload.sourceId ?? null,
      entityTitle,
      payload.sourceLabel ?? null,
      payload.resultSummary ?? null,
      payload.deepLink ?? null,
      payload.durationMs ?? null,
      payload.metadata ? JSON.stringify(payload.metadata) : null,
      occurredAt, now, now,
    )

    // Resolve channels
    const policy  = this.getPolicy()
    const prefRow = this.db.prepare(
      `SELECT * FROM notification_event_preferences WHERE policy_id = 'default' AND event_type = ?`
    ).get(payload.eventType) as any

    const inAppEnabled    = prefRow ? Boolean(prefRow.in_app_enabled)   : policy.inAppEnabled
    const telegramEnabled = prefRow ? Boolean(prefRow.telegram_enabled) : policy.telegramEnabled
    const emailEnabled    = prefRow ? Boolean(prefRow.email_enabled)    : policy.emailEnabled

    // Quiet hours: suppress external channels for non-critical events
    const quiet           = this.isQuietHours(policy)
    const bypassQuiet     = policy.allowCriticalDuringQuietHours && payload.severity === 'critical'
    const suppressExternal = quiet && !bypassQuiet

    const results: EmitResult['deliveries'] = []

    // ── in_app delivery ──────────────────────────────────────────────────────
    {
      const delivId = genId('deliv')
      let status: DeliveryStatus = 'delivered'
      if (!inAppEnabled) status = 'skipped_disabled'

      this.db.prepare(`
        INSERT INTO notification_deliveries
          (id, alert_id, channel_type, channel_id, status, delivered_at, attempted_at, created_at, updated_at)
        VALUES (?, ?, 'in_app', 'chan_inapp', ?, ?, ?, ?, ?)
      `).run(delivId, alertId, status, status === 'delivered' ? now : null, now, now, now)
      results.push({ channelType: 'in_app', status })
    }

    // ── telegram delivery ────────────────────────────────────────────────────
    if (telegramEnabled && !suppressExternal) {
      const delivId = genId('deliv')
      const chanRow = this.db.prepare(`SELECT * FROM notification_channels WHERE id = 'chan_telegram'`).get() as any

      if (!chanRow?.enabled) {
        this.db.prepare(`
          INSERT INTO notification_deliveries
            (id, alert_id, channel_type, channel_id, status, attempted_at, created_at, updated_at)
          VALUES (?, ?, 'telegram', 'chan_telegram', 'skipped_disabled', ?, ?, ?)
        `).run(delivId, alertId, now, now, now)
        results.push({ channelType: 'telegram', status: 'skipped_disabled' })
      } else if (!chanRow.config_json) {
        this.db.prepare(`
          INSERT INTO notification_deliveries
            (id, alert_id, channel_type, channel_id, status, attempted_at, created_at, updated_at)
          VALUES (?, ?, 'telegram', 'chan_telegram', 'skipped_unconfigured', ?, ?, ?)
        `).run(delivId, alertId, now, now, now)
        results.push({ channelType: 'telegram', status: 'skipped_unconfigured' })
      } else {
        // Dedupe: if this exact event was already delivered (or is pending) on Telegram, skip it
        let telegramDedupedOrSkipped = false
        if (dedupeKey) {
          const existing = this.db.prepare(
            `SELECT id FROM notification_deliveries
             WHERE channel_type = 'telegram' AND dedupe_key = ? AND status IN ('delivered', 'pending')`
          ).get(dedupeKey) as any
          if (existing) {
            this.db.prepare(`
              INSERT INTO notification_deliveries
                (id, alert_id, channel_type, channel_id, status, dedupe_key, attempted_at, created_at, updated_at)
              VALUES (?, ?, 'telegram', 'chan_telegram', 'deduped', ?, ?, ?, ?)
            `).run(delivId, alertId, dedupeKey, now, now, now)
            results.push({ channelType: 'telegram', status: 'deduped' })
            telegramDedupedOrSkipped = true
          }
        }

        if (!telegramDedupedOrSkipped) {
          // Insert pending row first, including dedupe_key
          // Wrap in try/catch to handle concurrent dedup constraint violations
          let insertedPending = false
          try {
            this.db.prepare(`
              INSERT INTO notification_deliveries
                (id, alert_id, channel_type, channel_id, status, dedupe_key, attempted_at, created_at, updated_at)
              VALUES (?, ?, 'telegram', 'chan_telegram', 'pending', ?, ?, ?, ?)
            `).run(delivId, alertId, dedupeKey ?? null, now, now, now)
            insertedPending = true
          } catch (err: any) {
            if (err?.code === 'SQLITE_CONSTRAINT_UNIQUE' || err?.code === 'SQLITE_CONSTRAINT') {
              // Another concurrent emit already won the race — record as deduped
              const dupId = genId('deliv')
              this.db.prepare(`
                INSERT OR IGNORE INTO notification_deliveries
                  (id, alert_id, channel_type, channel_id, status, attempted_at, created_at, updated_at)
                VALUES (?, ?, 'telegram', 'chan_telegram', 'deduped', ?, ?, ?)
              `).run(dupId, alertId, now, now, now)
              results.push({ channelType: 'telegram', status: 'deduped' })
            } else {
              throw err
            }
          }

          // Only proceed with actual send if insert succeeded
          if (insertedPending) {
            const { token, chatId } = JSON.parse(chanRow.config_json) as TelegramChannelConfig
            const text = formatTelegramMessage(
              { severity: payload.severity, eventType: payload.eventType },
              entityTitle,
              {
                sourceLabel:   payload.sourceLabel,
                durationMs:    payload.durationMs,
                resultSummary: payload.resultSummary,
                deepLink:      payload.deepLink,
              }
            )

            try {
              const msgId = await sendTelegramMessage(token, chatId, text)
              const done = Date.now()
              this.db.prepare(`
                UPDATE notification_deliveries
                SET status = 'delivered', provider_message_id = ?, delivered_at = ?, updated_at = ?
                WHERE id = ?
              `).run(msgId, done, done, delivId)
              results.push({ channelType: 'telegram', status: 'delivered' })
            } catch (err: any) {
              const done = Date.now()
              this.db.prepare(`
                UPDATE notification_deliveries
                SET status = 'failed', error_message = ?, updated_at = ?
                WHERE id = ?
              `).run(err?.message ?? 'unknown', done, delivId)
              results.push({ channelType: 'telegram', status: 'failed' })
            }
          }
        }
      }
    }

    // ── email delivery ───────────────────────────────────────────────────────
    if (emailEnabled && !suppressExternal) {
      const delivId = genId('deliv')
      const emailRow = this.db.prepare(`SELECT * FROM notification_channels WHERE id = 'chan_email'`).get() as any

      if (!emailRow?.enabled) {
        this.db.prepare(`
          INSERT INTO notification_deliveries
            (id, alert_id, channel_type, channel_id, status, attempted_at, created_at, updated_at)
          VALUES (?, ?, 'email', 'chan_email', 'skipped_disabled', ?, ?, ?)
        `).run(delivId, alertId, now, now, now)
        results.push({ channelType: 'email', status: 'skipped_disabled' })
      } else if (!emailRow.config_json) {
        this.db.prepare(`
          INSERT INTO notification_deliveries
            (id, alert_id, channel_type, channel_id, status, attempted_at, created_at, updated_at)
          VALUES (?, ?, 'email', 'chan_email', 'skipped_unconfigured', ?, ?, ?)
        `).run(delivId, alertId, now, now, now)
        results.push({ channelType: 'email', status: 'skipped_unconfigured' })
      } else {
        this.db.prepare(`
          INSERT INTO notification_deliveries
            (id, alert_id, channel_type, channel_id, status, attempted_at, created_at, updated_at)
          VALUES (?, ?, 'email', 'chan_email', 'pending', ?, ?, ?)
        `).run(delivId, alertId, now, now, now)

        const cfg = JSON.parse(emailRow.config_json) as EmailChannelConfig
        const emoji = SEVERITY_EMOJI[payload.severity] ?? 'ℹ️'
        const subject = `${emoji} FlowAgent: ${payload.title}`
        const body = [
          payload.title,
          payload.body ?? '',
          payload.sourceType
            ? `Source: ${payload.sourceType}${payload.sourceId ? '/' + payload.sourceId : ''}`
            : '',
        ].filter(Boolean).join('\n\n')

        try {
          const msgId = await this.sendEmailMessage(cfg, subject, body)
          const done = Date.now()
          this.db.prepare(`
            UPDATE notification_deliveries
            SET status = 'delivered', provider_message_id = ?, delivered_at = ?, updated_at = ?
            WHERE id = ?
          `).run(msgId, done, done, delivId)
          results.push({ channelType: 'email', status: 'delivered' })
        } catch (err: any) {
          const done = Date.now()
          this.db.prepare(`
            UPDATE notification_deliveries SET status = 'failed', error_message = ?, updated_at = ? WHERE id = ?
          `).run(err?.message ?? 'unknown', done, delivId)
          results.push({ channelType: 'email', status: 'failed' })
        }
      }
    }

    return { alertId, deliveries: results }
  }
}
