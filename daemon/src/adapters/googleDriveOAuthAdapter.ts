// Google Drive OAuth adapter.
// Token storage: ~/.flowagent/connections.json → google_oauth key
// OAuth flow: caller requests start-url, opens browser, daemon handles callback.

import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { Readable } from 'node:stream'
import { join } from 'node:path'
import { google } from 'googleapis'
import { checkGoogleConnection, type GoogleHealth } from './googleConnectionHealth.js'
import type { OAuth2Client } from 'google-auth-library'

export interface GoogleOAuthTokens {
  clientId: string
  clientSecret: string
  accessToken?: string
  refreshToken?: string
  expiresAt?: number
  status: 'not_configured' | 'pending' | 'connected'
}

function connPath(configDir: string): string {
  return join(configDir, 'connections.json')
}

function readOAuth(configDir: string): GoogleOAuthTokens {
  const p = connPath(configDir)
  if (!existsSync(p)) return { clientId: '', clientSecret: '', status: 'not_configured' }
  try {
    const raw = JSON.parse(readFileSync(p, 'utf8'))
    const g = raw?.google_oauth
    if (!g?.clientId || !g?.clientSecret) {
      return { clientId: '', clientSecret: '', status: 'not_configured' }
    }
    return {
      clientId: g.clientId,
      clientSecret: g.clientSecret,
      accessToken: g.accessToken,
      refreshToken: g.refreshToken,
      expiresAt: g.expiresAt,
      status: g.status ?? 'pending',
    }
  } catch {
    return { clientId: '', clientSecret: '', status: 'not_configured' }
  }
}

function writeOAuth(configDir: string, tokens: Partial<GoogleOAuthTokens>): void {
  const p = connPath(configDir)
  let raw: Record<string, unknown> = {}
  if (existsSync(p)) {
    try { raw = JSON.parse(readFileSync(p, 'utf8')) } catch {}
  }
  raw.google_oauth = { ...(raw.google_oauth as object ?? {}), ...tokens }
  writeFileSync(p, JSON.stringify(raw, null, 2), 'utf8')
}

function makeClient(cfg: GoogleOAuthTokens, redirectUri?: string): OAuth2Client {
  const client = new google.auth.OAuth2(cfg.clientId, cfg.clientSecret, redirectUri)
  if (cfg.accessToken) {
    client.setCredentials({
      access_token: cfg.accessToken,
      refresh_token: cfg.refreshToken,
      expiry_date: cfg.expiresAt,
    })
  }
  return client
}

export function createGoogleDriveAdapter(configDir: string) {
  function callbackUri(port: number): string {
    return `http://127.0.0.1:${port}/oauth/google/callback`
  }

  async function ensureAuth(dir: string): Promise<ReturnType<typeof google.drive>> {
    const cfg = readOAuth(dir)
    if (cfg.status !== 'connected' || !cfg.accessToken) {
      throw new Error(
        'adapter_failure: Google Drive not connected. ' +
        'Open Connections → Google Drive, enter your Client ID and Client Secret, then click Connect.',
      )
    }
    const client = makeClient(cfg)
    // Auto-persist refreshed tokens
    client.on('tokens', (t) => {
      writeOAuth(dir, {
        accessToken: t.access_token ?? cfg.accessToken,
        refreshToken: t.refresh_token ?? cfg.refreshToken,
        expiresAt: t.expiry_date ?? cfg.expiresAt,
      })
    })
    return google.drive({ version: 'v3', auth: client })
  }

  return {
    // ── OAuth flow helpers (called by HTTP routes) ──────────────────────────

    setCredentials(clientId: string, clientSecret: string): void {
      const current = readOAuth(configDir)
      writeOAuth(configDir, {
        ...current,
        clientId: clientId.trim(),
        clientSecret: clientSecret.trim(),
        status: current.accessToken ? 'connected' : 'pending',
      })
    },

    getStartUrl(daemonPort: number): string {
      const cfg = readOAuth(configDir)
      if (!cfg.clientId || !cfg.clientSecret) {
        throw new Error('adapter_failure: Google client credentials not configured.')
      }
      const client = makeClient(cfg, callbackUri(daemonPort))
      return client.generateAuthUrl({
        access_type: 'offline',
        // Exactly three, and the list is the security boundary rather than a
        // convenience. `gmail.compose` was here and is gone: it grants creating
        // and altering drafts in the mailbox, and nothing in the Poschi
        // workflow composes a draft — reports are sent directly, from a body
        // that was fingerprinted at approval. A scope nothing uses is authority
        // that only exists to be misused.
        //
        // `drive.file` is per-file rather than whole-drive: it can only see
        // files this app created, so an upload path cannot read the rest of the
        // Drive even if something downstream asked it to.
        scope: [
          'https://www.googleapis.com/auth/gmail.readonly',
          'https://www.googleapis.com/auth/gmail.send',
          'https://www.googleapis.com/auth/drive.file',
        ],
        prompt: 'consent',
      })
    },

    async handleCallback(code: string, daemonPort: number): Promise<void> {
      const cfg = readOAuth(configDir)
      if (!cfg.clientId || !cfg.clientSecret) {
        throw new Error('adapter_failure: credentials not configured')
      }
      const client = makeClient(cfg, callbackUri(daemonPort))
      const { tokens } = await client.getToken(code)
      writeOAuth(configDir, {
        ...cfg,
        status: 'connected',
        accessToken: tokens.access_token ?? undefined,
        refreshToken: tokens.refresh_token ?? cfg.refreshToken,
        expiresAt: tokens.expiry_date ?? undefined,
      })
    },

    /**
     * What the stored file SAYS.
     *
     * Kept because a cheap synchronous answer is genuinely useful — but it is a
     * claim, not a verdict. `status: 'connected'` here means consent completed
     * once, at some point, and nothing has revisited it since. Use `verify()`
     * before believing it.
     */
    getStatus(): { status: string; hasCredentials: boolean } {
      const cfg = readOAuth(configDir)
      return {
        status: cfg.status,
        hasCredentials: !!(cfg.clientId && cfg.clientSecret),
      }
    },

    /**
     * Whether the connection actually works.
     *
     * Uses the grant. A live grant for the wrong account, a grant missing a
     * scope, and a grant Google has revoked all look identical to `getStatus`,
     * and need different things done about them.
     */
    async verify(): Promise<GoogleHealth> {
      return checkGoogleConnection(readOAuth(configDir))
    },

    disconnect(): void {
      const cfg = readOAuth(configDir)
      writeOAuth(configDir, {
        ...cfg,
        status: 'not_configured',
        accessToken: undefined,
        refreshToken: undefined,
        expiresAt: undefined,
      })
    },

    // ── Drive operations ────────────────────────────────────────────────────

    async upload(params: {
      name: string
      mimeType: string
      content: string
      folderId?: string
    }) {
      const drive = await ensureAuth(configDir)
      const isBase64 = /^[A-Za-z0-9+/]+=*$/.test(params.content.replace(/\s/g, ''))
      const bodyBuffer = isBase64
        ? Buffer.from(params.content, 'base64')
        : Buffer.from(params.content, 'utf8')
      const res = await drive.files.create({
        requestBody: {
          name: params.name,
          mimeType: params.mimeType,
          parents: params.folderId ? [params.folderId] : undefined,
        },
        // A Readable, not the Buffer itself. googleapis pipes whatever it is
        // given, so a Buffer fails with "part.body.pipe is not a function" —
        // at the API call, after the file has been built and approved. Found by
        // the first real upload; every prior use of this adapter must have been
        // a text body, where the same mistake happens to work.
        media: { mimeType: params.mimeType, body: Readable.from(bodyBuffer) },
        fields: 'id,name,webViewLink,mimeType',
      })
      return {
        fileId: res.data.id,
        name: res.data.name,
        webViewLink: res.data.webViewLink,
        mimeType: res.data.mimeType,
      }
    },

    async list(params: { folderId?: string; query?: string; limit?: number }) {
      const drive = await ensureAuth(configDir)
      const parts: string[] = []
      if (params.query) parts.push(params.query)
      if (params.folderId) parts.push(`'${params.folderId}' in parents`)
      const res = await drive.files.list({
        q: parts.length ? parts.join(' and ') : undefined,
        pageSize: params.limit ?? 20,
        fields: 'files(id,name,mimeType,webViewLink,modifiedTime,size)',
      })
      return { files: res.data.files ?? [] }
    },

    async createFolder(params: { name: string; parentId?: string }) {
      const drive = await ensureAuth(configDir)
      const res = await drive.files.create({
        requestBody: {
          name: params.name,
          mimeType: 'application/vnd.google-apps.folder',
          parents: params.parentId ? [params.parentId] : undefined,
        },
        fields: 'id,name,webViewLink',
      })
      return { fileId: res.data.id, name: res.data.name, webViewLink: res.data.webViewLink }
    },

    async download(params: { fileId: string }) {
      const drive = await ensureAuth(configDir)
      const meta = await drive.files.get({ fileId: params.fileId, fields: 'mimeType,name' })
      const mimeType = meta.data.mimeType ?? 'application/octet-stream'
      // Export Google native docs as PDF
      if (mimeType.startsWith('application/vnd.google-apps.')) {
        const exportMime = 'application/pdf'
        const res = await drive.files.export(
          { fileId: params.fileId, mimeType: exportMime },
          { responseType: 'arraybuffer' },
        )
        return {
          content: Buffer.from(res.data as ArrayBuffer).toString('base64'),
          mimeType: exportMime,
          encoding: 'base64',
          name: meta.data.name,
        }
      }
      const res = await drive.files.get(
        { fileId: params.fileId, alt: 'media' },
        { responseType: 'arraybuffer' },
      )
      return {
        content: Buffer.from(res.data as ArrayBuffer).toString('base64'),
        mimeType,
        encoding: 'base64',
        name: meta.data.name,
      }
    },

    async share(params: {
      fileId: string
      email: string
      role: 'reader' | 'commenter' | 'writer'
    }) {
      const drive = await ensureAuth(configDir)
      await drive.permissions.create({
        fileId: params.fileId,
        requestBody: { role: params.role, type: 'user', emailAddress: params.email },
        sendNotificationEmail: true,
      })
      const meta = await drive.files.get({ fileId: params.fileId, fields: 'id,name,webViewLink' })
      return { fileId: meta.data.id, name: meta.data.name, webViewLink: meta.data.webViewLink }
    },
  }
}
