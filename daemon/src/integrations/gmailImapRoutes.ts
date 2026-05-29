// daemon/src/integrations/gmailImapRoutes.ts

import type { FastifyInstance } from 'fastify'
import { readGmailCreds, listUnread, createDraft, sendMail, testConnection } from './gmailImapService.js'

export function registerGmailImapRoutes(
  app: FastifyInstance,
  configDir: string,
  requireAuth: (req: any, reply: any) => boolean
): void {

  // Test connection
  app.post('/gmail-imap/test', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const creds = readGmailCreds(configDir)
    if (!creds) return reply.code(400).send({ error: 'Gmail not configured. Add user + app password in Settings → Connections.' })
    try {
      const result = await testConnection(creds)
      return result
    } catch (err: any) {
      return reply.code(500).send({ error: err?.message ?? 'unknown error' })
    }
  })

  // List unread
  app.post('/gmail-imap/list-unread', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const creds = readGmailCreds(configDir)
    if (!creds) return reply.code(400).send({ error: 'Gmail not configured.' })
    const { limit, sinceHours } = (req.body as any) ?? {}
    try {
      const emails = await listUnread(creds, { limit, sinceHours })
      return { emails }
    } catch (err: any) {
      return reply.code(500).send({ error: err?.message ?? 'IMAP error' })
    }
  })

  // Create draft
  app.post('/gmail-imap/create-draft', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const creds = readGmailCreds(configDir)
    if (!creds) return reply.code(400).send({ error: 'Gmail not configured.' })
    const { to, subject, body } = (req.body as any) ?? {}
    if (!to || !subject) return reply.code(400).send({ error: 'to and subject are required' })
    try {
      return await createDraft(creds, { to, subject, body: body ?? '' })
    } catch (err: any) {
      return reply.code(500).send({ error: err?.message ?? 'draft creation failed' })
    }
  })

  // Send email
  app.post('/gmail-imap/send', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const creds = readGmailCreds(configDir)
    if (!creds) return reply.code(400).send({ error: 'Gmail not configured.' })
    const { to, subject, body } = (req.body as any) ?? {}
    if (!to || !subject) return reply.code(400).send({ error: 'to and subject are required' })
    try {
      return await sendMail(creds, { to, subject, body: body ?? '' })
    } catch (err: any) {
      return reply.code(500).send({ error: err?.message ?? 'send failed' })
    }
  })
}
