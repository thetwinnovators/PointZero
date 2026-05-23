// daemon/src/notifications/types.ts

export type Severity = 'info' | 'success' | 'warning' | 'critical'
export type ChannelType = 'in_app' | 'telegram' | 'email'
export type ConnectionState = 'connected' | 'unconfigured' | 'error'
export type DeliveryStatus =
  | 'pending'
  | 'delivered'
  | 'failed'
  | 'skipped_unconfigured'
  | 'skipped_disabled'
  | 'deduped'

export interface TelegramChannelConfig {
  token: string
  chatId: string
}

export interface EmailChannelConfig {
  smtpHost: string
  smtpPort: number
  smtpUser: string
  smtpPass: string
  fromAddress: string
  toAddress: string
}

export interface NotificationChannel {
  id: string
  channelType: ChannelType
  enabled: boolean
  connectionState: ConnectionState
  config: TelegramChannelConfig | EmailChannelConfig | null
  lastTestAt: number | null
  lastTestStatus: 'ok' | 'failed' | null
  lastTestError: string | null
  createdAt: number
  updatedAt: number
}

export interface NotificationPolicy {
  id: string
  inAppEnabled: boolean
  telegramEnabled: boolean
  emailEnabled: boolean
  quietHoursStart: string | null   // "HH:MM" 24-hour, e.g. "22:00"
  quietHoursEnd: string | null     // "HH:MM" 24-hour, e.g. "08:00"
  quietHoursTimezone: string | null
  allowCriticalDuringQuietHours: boolean
  createdAt: number
  updatedAt: number
}

export interface NotificationEventPreference {
  id: number  // SQLite AUTOINCREMENT rowid — intentionally numeric, not a UUID
  policyId: string
  eventType: string
  inAppEnabled: boolean
  telegramEnabled: boolean
  emailEnabled: boolean
  severityMin: Severity
}

export interface NotificationAlert {
  id: string
  eventType: string
  severity: Severity
  title: string
  body: string | null
  sourceType: 'scheduler' | 'launcher' | 'operator' | 'user' | null
  sourceId: string | null
  metadata: Record<string, unknown> | null
  readAt: number | null
  occurredAt: number
  createdAt: number
  updatedAt: number
  // Display fields
  entityTitle: string | null
  sourceLabel: string | null
  resultSummary: string | null
  deepLink: string | null
  durationMs: number | null
}

export interface NotificationDelivery {
  id: string
  alertId: string
  channelType: ChannelType
  channelId: string | null
  status: DeliveryStatus
  providerMessageId: string | null
  errorMessage: string | null
  attemptedAt: number | null
  deliveredAt: number | null
  createdAt: number
  updatedAt: number
  dedupeKey: string | null
}

// ── Emit payload ──────────────────────────────────────────────────────────────

export interface NotificationEmitPayload {
  eventType: string
  severity: Severity
  title: string
  body?: string
  sourceType?: 'scheduler' | 'launcher' | 'operator' | 'user'
  sourceId?: string
  occurredAt?: number   // unix ms; defaults to Date.now()
  metadata?: Record<string, unknown>
  // Display identity fields — used by resolveNotificationDisplayTitle()
  taskTitle?: string | null
  workflowName?: string | null
  runTitle?: string | null
  sourceLabel?: string | null
  resultSummary?: string | null
  deepLink?: string | null
  durationMs?: number | null
}

export interface EmitResult {
  alertId: string
  deliveries: Array<{ channelType: ChannelType; status: DeliveryStatus }>
}

// ── Query / page types ────────────────────────────────────────────────────────

export interface AlertQuery {
  limit?: number          // default 50, max 200
  before?: string         // alert ID cursor
  eventType?: string
  severity?: Severity
  unreadOnly?: boolean
  sourceType?: string
  sourceId?: string
}

export interface AlertPage {
  alerts: NotificationAlert[]
  totalUnread: number
  hasMore: boolean
  nextCursor: string | null
}

export interface DeliveryQuery {
  limit?: number
  before?: string         // delivery ID cursor
  alertId?: string
  channelType?: ChannelType
  status?: DeliveryStatus
}

export interface DeliveryPage {
  deliveries: NotificationDelivery[]
  hasMore: boolean
  nextCursor: string | null
}

export interface TestResult {
  ok: boolean
  error?: string
  providerMessageId?: string
}

export interface ChannelPatch {
  enabled?: boolean
  config?: TelegramChannelConfig | EmailChannelConfig
}

export interface EventPreferenceUpsert {
  policyId?: string
  eventType: string
  inAppEnabled?: boolean
  telegramEnabled?: boolean
  emailEnabled?: boolean
  severityMin?: Severity
}
