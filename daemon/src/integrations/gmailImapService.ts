// daemon/src/integrations/gmailImapService.ts
// Gmail IMAP/SMTP integration via App Password — no OAuth required.
// App Passwords work with IMAP (port 993) and SMTP (port 587).
// Credentials: ~/.flowagent/connections.json → gmail_imap: { user, appPassword }

import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ImapFlow } from 'imapflow'
import nodemailer from 'nodemailer'
import { simpleParser } from 'mailparser'

export interface GmailImapCreds {
  user: string
  appPassword: string
}

export interface EmailSummary {
  uid: number
  messageId: string
  from: string
  subject: string
  date: string
  snippet: string
  body?: string
}

export function readGmailCreds(configDir: string): GmailImapCreds | null {
  const p = join(configDir, 'connections.json')
  if (!existsSync(p)) return null
  try {
    const raw = JSON.parse(readFileSync(p, 'utf8'))
    const g = raw?.gmail_imap
    if (g?.user && g?.appPassword) return { user: g.user, appPassword: g.appPassword }
    return null
  } catch {
    return null
  }
}

function makeImapClient(creds: GmailImapCreds): ImapFlow {
  return new ImapFlow({
    host: 'imap.gmail.com',
    port: 993,
    secure: true,
    auth: { user: creds.user, pass: creds.appPassword },
    logger: false,
  })
}

export async function listUnread(
  creds: GmailImapCreds,
  opts: { limit?: number; sinceHours?: number } = {}
): Promise<EmailSummary[]> {
  const { limit = 20, sinceHours = 24 } = opts
  const client = makeImapClient(creds)
  const out: EmailSummary[] = []

  await client.connect()
  try {
    const lock = await client.getMailboxLock('INBOX')
    try {
      const since = new Date(Date.now() - sinceHours * 3_600_000)
      const messages = client.fetch(
        { seen: false, since },
        { envelope: true, source: true },
        { uid: true }
      )
      let count = 0
      for await (const msg of messages) {
        if (!msg.source) continue
        if (count >= limit) break
        count++
        // simpleParser is typed oddly in @types/mailparser — cast to any to unwrap the void&Promise intersection
        const parsed: any = await (simpleParser as any)(msg.source)
        out.push({
          uid: msg.uid,
          messageId: parsed.messageId ?? String(msg.uid),
          from: parsed.from?.text ?? '',
          subject: parsed.subject ?? '(no subject)',
          date: String(parsed.date ?? ''),
          snippet: (parsed.text ?? parsed.html ?? '').slice(0, 200),
          body: parsed.text ?? parsed.html ?? '',
        })
      }
    } finally {
      lock.release()
    }
  } finally {
    await client.logout()
  }
  return out
}

/**
 * A value safe to put on the right of a header colon.
 *
 * ── Why this exists ─────────────────────────────────────────────────────────
 *
 * The draft below is raw MIME: a list of `Name: value` lines joined with CRLF.
 * A value that itself contains a CR or an LF does not become a longer value, it
 * becomes the end of that header and the start of whatever the text says next.
 * A subject of
 *
 *     Hello\r\nBcc: someone@example.com
 *
 * is a draft with a Bcc nobody typed, and a value carrying a blank line ends the
 * headers entirely and writes the rest as the message body.
 *
 * `sendMail` below does not need this: nodemailer encodes its own headers.
 * This one function builds the MIME by hand, so it owns the problem.
 *
 * Stripped rather than rejected, because the caller is the owner drafting their
 * own mail and a newline in a subject is far more likely to be a paste than an
 * attack — losing it silently is better than refusing to write the draft. There
 * is no folding here on purpose: a long header may legally wrap onto a line
 * starting with whitespace, but generating that correctly is more machinery
 * than a personal drafting path needs, and over-long is harmless where injected
 * is not.
 */
const headerValue = (v: unknown): string =>
  String(v ?? '').replace(/[\r\n]+/g, ' ').trim()

export async function createDraft(
  creds: GmailImapCreds,
  params: { to: string; subject: string; body: string }
): Promise<{ ok: boolean }> {
  const client = makeImapClient(creds)
  await client.connect()
  try {
    const rawLines = [
      `From: ${headerValue(creds.user)}`,
      `To: ${headerValue(params.to)}`,
      `Subject: ${headerValue(params.subject)}`,
      `MIME-Version: 1.0`,
      `Content-Type: text/plain; charset=utf-8`,
      `Content-Transfer-Encoding: base64`,
      '',
      Buffer.from(params.body, 'utf8').toString('base64'),
    ].join('\r\n')
    await client.append('[Gmail]/Drafts', rawLines, ['\\Draft'])
    return { ok: true }
  } finally {
    await client.logout()
  }
}

export async function sendMail(
  creds: GmailImapCreds,
  params: { to: string; subject: string; body: string }
): Promise<{ ok: boolean }> {
  const transporter = nodemailer.createTransport({
    host: 'smtp.gmail.com',
    port: 587,
    secure: false,
    auth: { user: creds.user, pass: creds.appPassword },
  })
  await transporter.sendMail({
    from: creds.user,
    to: params.to,
    subject: params.subject,
    text: params.body,
  })
  return { ok: true }
}

export async function testConnection(creds: GmailImapCreds): Promise<{ ok: boolean; error?: string }> {
  const client = makeImapClient(creds)
  try {
    await client.connect()
    await client.logout()
    return { ok: true }
  } catch (err: any) {
    client.close()
    return { ok: false, error: err?.message ?? 'IMAP connection failed' }
  }
}

/** Exposed for the header-injection test. */
export const __testing = { headerValue }
