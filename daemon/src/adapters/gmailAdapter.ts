// Gmail adapter — reuses the google_oauth tokens from googleDriveOAuthAdapter.
// The OAuth grant must include gmail.send + gmail.compose + gmail.readonly scopes.

import { randomBytes } from 'node:crypto'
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
  /**
   * The stored OAuth entry.
   *
   * Named rather than `as any` because this is a credential: every field below
   * is handed to the Google client, and with `any` a renamed key produced
   * `undefined` there instead of failing here. Every field is optional on
   * purpose — the file is written by a connect flow that may have been
   * interrupted, so a half-written entry is a real shape and the guard below is
   * what rejects it.
   */
  const g = raw?.google_oauth as {
    accessToken?: string
    refreshToken?: string
    clientId?: string
    clientSecret?: string
    expiresAt?: number
    status?: string
  } | undefined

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

export interface MailAttachment {
  filename: string
  contentType: string
  bytes: Buffer
}

/** Base64 wrapped at 76 characters. Gmail tolerates long lines; RFC 2045 does
 *  not, and relays in between sometimes enforce it. */
function base64Lines(bytes: Buffer): string {
  return (bytes.toString('base64').match(/.{1,76}/g) ?? []).join('\r\n')
}

/**
 * A filename safe to put in a MIME header.
 *
 * The name reaches a header, so a newline in it would end the header block and
 * let whatever follows be read as headers of its own. Quotes and backslashes go
 * for the same reason the quoting exists, non-printables become underscores,
 * and the length is capped.
 */
export function safeFilename(name: string): string {
  const cleaned = String(name ?? '')
    .replace(/[\r\n"\\]/g, '')
    .replace(/[^\x20-\x7e]/g, '_')
    .slice(0, 200)
    .trim()
  return cleaned || 'attachment'
}

/** Encode an email as RFC 2822 base64url — multipart when it carries files. */
export function buildRawMessage(params: {
  to: string
  subject: string
  body: string
  cc?: string
  bcc?: string
  isHtml?: boolean
  attachments?: MailAttachment[]
}): string {
  const mimeType = params.isHtml ? 'text/html' : 'text/plain'
  const headers = [
    `To: ${params.to}`,
    `Subject: ${params.subject}`,
    `MIME-Version: 1.0`,
  ]
  if (params.cc) headers.push(`Cc: ${params.cc}`)
  if (params.bcc) headers.push(`Bcc: ${params.bcc}`)

  const attachments = params.attachments ?? []
  if (attachments.length === 0) {
    const raw = [...headers, `Content-Type: ${mimeType}; charset="UTF-8"`, '', params.body].join('\r\n')
    return Buffer.from(raw).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  }

  // Random, so nothing inside the body or an attachment can close the boundary
  // early and have the remainder read as headers.
  const boundary = `flowagent_${randomBytes(16).toString('hex')}`
  const parts: string[] = [
    ...headers,
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    `Content-Type: ${mimeType}; charset="UTF-8"`,
    `Content-Transfer-Encoding: 7bit`,
    '',
    params.body,
  ]
  for (const a of attachments) {
    const filename = safeFilename(a.filename)
    parts.push(
      `--${boundary}`,
      `Content-Type: ${a.contentType}; name="${filename}"`,
      `Content-Transfer-Encoding: base64`,
      `Content-Disposition: attachment; filename="${filename}"`,
      '',
      base64Lines(a.bytes),
    )
  }
  parts.push(`--${boundary}--`, '')

  const raw = parts.join('\r\n')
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
      attachments?: MailAttachment[]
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

    /**
     * The readable text of one thread's first message.
     *
     * Separate from `searchThreads` on purpose, and not folded into it: listing
     * what matched is a far smaller intrusion than opening what it says, and
     * keeping them apart means a caller that only needs the list cannot open
     * bodies by accident. `text/plain` is preferred and HTML is stripped as a
     * fallback, because a summariser fed markup summarises the markup.
     *
     * Attachments are never fetched — only the message part tree is walked.
     */
    async readThreadText(params: { threadId: string; maxChars?: number }) {
      const gmail = await ensureGmailClient(configDir)
      const detail = await gmail.users.threads.get({
        userId: 'me', id: params.threadId, format: 'full',
      })
      const msg = detail.data.messages?.[0]
      const parts: Array<{ mimeType?: string | null; body?: { data?: string | null } | null; parts?: any[] }> = []
      const walk = (p: any) => {
        if (!p) return
        parts.push(p)
        for (const child of p.parts ?? []) walk(child)
      }
      walk(msg?.payload)

      const decode = (d?: string | null) =>
        d ? Buffer.from(d.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8') : ''

      const plain = parts.find((p) => p.mimeType === 'text/plain' && p.body?.data)
      const html = parts.find((p) => p.mimeType === 'text/html' && p.body?.data)

      let text = decode(plain?.body?.data)
      if (!text && html) {
        text = decode(html.body?.data)
          .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
          .replace(/<[^>]+>/g, ' ')
          .replace(/&nbsp;/g, ' ')
          .replace(/&amp;/g, '&')
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
      }
      text = text.replace(/\s+/g, ' ').trim()
      const max = params.maxChars ?? 8000
      return { threadId: params.threadId, text: text.slice(0, max), truncated: text.length > max }
    },
  }
}
