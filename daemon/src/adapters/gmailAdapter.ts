// Gmail adapter — reuses the google_oauth tokens from googleDriveOAuthAdapter.
// The OAuth grant must include gmail.send + gmail.compose + gmail.readonly scopes.

import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { google } from 'googleapis'

function connPath(configDir: string): string {
  return join(configDir, 'connections.json')
}

async function ensureGmailClient(configDir: string) {
  const p = connPath(configDir)
  if (!existsSync(p)) {
    throw new Error('adapter_failure: Google not connected. Open Connections → Gmail to authenticate.')
  }
  let raw: Record<string, unknown>
  try {
    raw = JSON.parse(readFileSync(p, 'utf8'))
  } catch {
    throw new Error('adapter_failure: Could not read connections.json')
  }
  const g = raw?.google_oauth as any
  if (!g?.accessToken || g?.status !== 'connected') {
    throw new Error(
      'adapter_failure: Gmail not connected. Open Connections → Gmail and click Connect.',
    )
  }
  const client = new google.auth.OAuth2(g.clientId, g.clientSecret)
  client.setCredentials({
    access_token: g.accessToken,
    refresh_token: g.refreshToken,
    expiry_date: g.expiresAt,
  })
  return google.gmail({ version: 'v1', auth: client })
}

/** Encode a plain-text or HTML email as RFC 2822 base64url. */
function buildRawMessage(params: {
  to: string
  subject: string
  body: string
  cc?: string
  bcc?: string
  isHtml?: boolean
}): string {
  const mimeType = params.isHtml ? 'text/html' : 'text/plain'
  const lines = [
    `To: ${params.to}`,
    `Subject: ${params.subject}`,
    `Content-Type: ${mimeType}; charset="UTF-8"`,
    `MIME-Version: 1.0`,
  ]
  if (params.cc) lines.push(`Cc: ${params.cc}`)
  if (params.bcc) lines.push(`Bcc: ${params.bcc}`)
  lines.push('', params.body)
  const raw = lines.join('\r\n')
  return Buffer.from(raw).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function createGmailAdapter(configDir: string) {
  return {
    async sendEmail(params: {
      to: string
      subject: string
      body: string
      cc?: string
      bcc?: string
    }) {
      const gmail = await ensureGmailClient(configDir)
      const isHtml = /<[a-z][\s\S]*>/i.test(params.body)
      const raw = buildRawMessage({ ...params, isHtml })
      const res = await gmail.users.messages.send({
        userId: 'me',
        requestBody: { raw },
      })
      return { messageId: res.data.id, threadId: res.data.threadId }
    },

    async draftEmail(params: {
      to: string
      subject: string
      body: string
      cc?: string
      bcc?: string
    }) {
      const gmail = await ensureGmailClient(configDir)
      const isHtml = /<[a-z][\s\S]*>/i.test(params.body)
      const raw = buildRawMessage({ ...params, isHtml })
      const res = await gmail.users.drafts.create({
        userId: 'me',
        requestBody: { message: { raw } },
      })
      return { draftId: res.data.id, messageId: res.data.message?.id }
    },

    async searchThreads(params: { query: string; maxResults?: number }) {
      const gmail = await ensureGmailClient(configDir)
      const res = await gmail.users.threads.list({
        userId: 'me',
        q: params.query,
        maxResults: params.maxResults ?? 10,
      })
      const threads = res.data.threads ?? []
      // Return summary — subject + snippet from first message
      const summaries = await Promise.all(
        threads.slice(0, 10).map(async (t) => {
          try {
            const detail = await gmail.users.threads.get({
              userId: 'me',
              id: t.id!,
              format: 'metadata',
              metadataHeaders: ['Subject', 'From', 'Date'],
            })
            const headers = detail.data.messages?.[0]?.payload?.headers ?? []
            const get = (name: string) => headers.find((h) => h.name === name)?.value ?? ''
            return {
              threadId: t.id,
              subject: get('Subject'),
              from: get('From'),
              date: get('Date'),
              snippet: detail.data.messages?.[0]?.snippet ?? '',
            }
          } catch {
            return { threadId: t.id, subject: '', from: '', date: '', snippet: '' }
          }
        }),
      )
      return { threads: summaries }
    },
  }
}
