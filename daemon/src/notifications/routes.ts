// daemon/src/notifications/routes.ts
import type { FastifyInstance } from 'fastify'
import type { NotificationService } from './notificationService.js'

export function registerNotificationRoutes(
  app: FastifyInstance,
  svc: NotificationService,
  requireAuth: (req: any, reply: any) => boolean,
): void {

  // ── Emit ────────────────────────────────────────────────────────────────────
  app.post('/notifications/emit', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const p = req.body as any
    if (!p?.eventType || !p?.severity || !p?.title) {
      return reply.code(400).send({ error: 'eventType, severity, and title are required' })
    }
    const result = await svc.emit({
      eventType: p.eventType, severity: p.severity, title: p.title,
      body: p.body, sourceType: p.sourceType, sourceId: p.sourceId,
      occurredAt: p.occurredAt, metadata: p.metadata,
    })
    return result
  })

  // ── Alerts ──────────────────────────────────────────────────────────────────
  app.get('/notifications/alerts', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const q = req.query as any
    return svc.listAlerts({
      limit:      q.limit     ? Number(q.limit)      : undefined,
      before:     q.before    ?? undefined,
      eventType:  q.eventType ?? undefined,
      severity:   q.severity  ?? undefined,
      unreadOnly: q.unreadOnly === 'true',
      sourceType: q.sourceType ?? undefined,
      sourceId:   q.sourceId  ?? undefined,
    })
  })

  app.get('/notifications/alerts/unread-count', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    return { count: svc.getUnreadCount() }
  })

  app.get('/notifications/alerts/:id', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const alert = svc.getAlert((req.params as any).id)
    if (!alert) return reply.code(404).send({ error: 'not found' })
    return alert
  })

  app.post('/notifications/alerts/read-all', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    svc.markAllRead()
    return { ok: true }
  })

  app.patch('/notifications/alerts/:id/read', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    svc.markRead((req.params as any).id)
    return { ok: true }
  })

  app.delete('/notifications/alerts', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    svc.deleteAllAlerts()
    return reply.code(204).send()
  })

  app.delete('/notifications/alerts/:id', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    svc.deleteAlert((req.params as any).id)
    return { ok: true }
  })

  // ── Preferences ─────────────────────────────────────────────────────────────
  app.get('/notifications/preferences', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    return { policy: svc.getPolicy(), eventPreferences: svc.getEventPreferences() }
  })

  app.put('/notifications/preferences/policy', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const b = req.body as any
    svc.updatePolicy({
      inAppEnabled:    b.inAppEnabled,
      telegramEnabled: b.telegramEnabled,
      emailEnabled:    b.emailEnabled,
      ...(b.quietHoursStart    !== undefined && { quietHoursStart:    b.quietHoursStart }),
      ...(b.quietHoursEnd      !== undefined && { quietHoursEnd:      b.quietHoursEnd }),
      ...(b.quietHoursTimezone !== undefined && { quietHoursTimezone: b.quietHoursTimezone }),
      ...(b.allowCriticalDuringQuietHours !== undefined && {
        allowCriticalDuringQuietHours: b.allowCriticalDuringQuietHours,
      }),
    })
    return { ok: true }
  })

  app.put('/notifications/preferences/events/:eventType', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const b = req.body as any
    const { eventType } = req.params as any
    svc.upsertEventPreference({
      eventType,
      inAppEnabled:    b.inAppEnabled,
      telegramEnabled: b.telegramEnabled,
      emailEnabled:    b.emailEnabled,
      severityMin:     b.severityMin,
    })
    return { ok: true }
  })

  // ── Channels ─────────────────────────────────────────────────────────────────
  app.get('/notifications/channels', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    return { channels: svc.getChannels() }
  })

  app.put('/notifications/channels/:type', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const { type } = req.params as any
    try {
      svc.updateChannel(type, req.body as any)
      return { ok: true }
    } catch (err: any) {
      return reply.code(400).send({ error: err.message })
    }
  })

  app.post('/notifications/channels/:type/test', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    return svc.testChannel((req.params as any).type)
  })

  app.post('/notifications/channels/:type/test-ephemeral', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const { type } = req.params as any
    if (!req.body || typeof req.body !== 'object') {
      return reply.code(400).send({ error: 'request body must be a config object' })
    }
    return svc.testChannelEphemeral(type, req.body as any)
  })

  // ── Delivery log ─────────────────────────────────────────────────────────────
  app.get('/notifications/deliveries', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const q = req.query as any
    return svc.listDeliveries({
      limit:       q.limit       ? Number(q.limit) : undefined,
      before:      q.before      ?? undefined,
      alertId:     q.alertId     ?? undefined,
      channelType: q.channelType ?? undefined,
      status:      q.status      ?? undefined,
    })
  })
}
