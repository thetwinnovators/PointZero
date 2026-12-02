// daemon/src/pointzero/images/settings.ts — which image provider and model,
// and the credentials, kept by this server in <home>/images.json (readable
// only by this user), as the Unsplash key is.
//
// Credentials can also come from the environment, server-side only:
//   CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN, COMFYUI_URL
// A value saved in Settings wins over the environment. The browser never
// receives a token: it gets whether one is set, where it came from, and the
// account ID with its middle hidden.

import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { lockdown } from '../config.js'
import { CLOUDFLARE_DEFAULT_MODEL, CLOUDFLARE_MODELS } from './cloudflare.js'
import { COMFYUI_DEFAULT_MODEL } from './comfyui.js'
import { POLLINATIONS_DEFAULT_MODEL, POLLINATIONS_MODELS } from './pollinations.js'

export type ProviderId = 'cloudflare' | 'comfyui' | 'pollinations'

export interface ProviderInfo { id: ProviderId; label: string; local: boolean; experimental: boolean; defaultModel: string; models: string[] }

export const PROVIDERS: ProviderInfo[] = [
  { id: 'cloudflare', label: 'Cloudflare Workers AI', local: false, experimental: false, defaultModel: CLOUDFLARE_DEFAULT_MODEL, models: CLOUDFLARE_MODELS },
  { id: 'comfyui', label: 'ComfyUI', local: true, experimental: false, defaultModel: COMFYUI_DEFAULT_MODEL, models: [COMFYUI_DEFAULT_MODEL] },
  { id: 'pollinations', label: 'Pollinations (experimental)', local: false, experimental: true, defaultModel: POLLINATIONS_DEFAULT_MODEL, models: POLLINATIONS_MODELS },
]

export const DAILY_CAP_DEFAULT = 20
export const DAILY_CAP_MAX = 200

interface Stored {
  provider?: ProviderId
  models?: Partial<Record<ProviderId, string>>
  cloudflare?: { accountId?: string; apiToken?: string }
  comfyuiUrl?: string
  pollinationsToken?: string
  dailyCap?: number
}

export interface ResolvedSettings {
  provider: ProviderId
  model: string
  cloudflare: { accountId: string; apiToken: string }
  comfyuiUrl: string
  pollinationsToken: string
  dailyCap: number
}

export interface SettingsUpdate {
  provider?: string
  model?: string
  cloudflare?: { accountId?: string; apiToken?: string }
  comfyuiUrl?: string
  pollinationsToken?: string
  dailyCap?: number
}

const bad = (message: string) => Object.assign(new Error(message), { statusCode: 400 })

/** "abcd…wxyz": enough to recognise an account ID, not to copy it. */
export const maskId = (s: string): string => (s.length > 8 ? `${s.slice(0, 4)}…${s.slice(-4)}` : s ? '…' : '')

/** A ComfyUI address: http(s), a host, no credentials or query. '' when empty. */
export function cleanUrl(raw: string): string {
  const s = String(raw ?? '').trim().replace(/\/+$/, '')
  if (!s) return ''
  let u: URL
  try { u = new URL(s) } catch { throw bad('The ComfyUI address should look like http://127.0.0.1:8188.') }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw bad('The ComfyUI address has to start with http:// or https://.')
  if (u.username || u.password || u.search || u.hash) throw bad('The ComfyUI address cannot hold a user name, password or query.')
  return `${u.origin}${u.pathname.replace(/\/+$/, '')}`
}

/** Loopback addresses: prompts sent there stay on this computer. */
export function isLoopback(url: string): boolean {
  try { return ['127.0.0.1', 'localhost', '::1', '[::1]'].includes(new URL(url).hostname) } catch { return false }
}

export class ImageSettings {
  private readonly file: string

  constructor(home: string, private readonly env: Record<string, string | undefined> = process.env) {
    this.file = join(home, 'images.json')
  }

  private read(): Stored {
    if (!existsSync(this.file)) return {}
    try { return JSON.parse(readFileSync(this.file, 'utf8')) as Stored } catch { return {} }
  }

  resolve(): ResolvedSettings {
    const s = this.read()
    const provider: ProviderId = PROVIDERS.some((p) => p.id === s.provider) ? s.provider! : 'cloudflare'
    const info = PROVIDERS.find((p) => p.id === provider)!
    return {
      provider,
      model: s.models?.[provider]?.trim() || info.defaultModel,
      cloudflare: {
        accountId: s.cloudflare?.accountId || this.env['CLOUDFLARE_ACCOUNT_ID'] || '',
        apiToken: s.cloudflare?.apiToken || this.env['CLOUDFLARE_API_TOKEN'] || '',
      },
      comfyuiUrl: s.comfyuiUrl || this.env['COMFYUI_URL'] || 'http://127.0.0.1:8188',
      pollinationsToken: s.pollinationsToken || '',
      dailyCap: Number.isInteger(s.dailyCap) && s.dailyCap! >= 1 ? Math.min(DAILY_CAP_MAX, s.dailyCap!) : DAILY_CAP_DEFAULT,
    }
  }

  /** What the browser may see: no token, the account ID masked. */
  view() {
    const s = this.read()
    const r = this.resolve()
    const info = PROVIDERS.find((p) => p.id === r.provider)!
    const configured = r.provider === 'cloudflare' ? !!(r.cloudflare.accountId && r.cloudflare.apiToken) : true
    return {
      provider: r.provider,
      model: r.model,
      models: Object.fromEntries(PROVIDERS.map((p) => [p.id, s.models?.[p.id]?.trim() || p.defaultModel])),
      providers: PROVIDERS,
      local: r.provider === 'comfyui' ? isLoopback(r.comfyuiUrl) : info.local,
      configured,
      cloudflare: {
        accountId: maskId(r.cloudflare.accountId),
        hasAccountId: !!r.cloudflare.accountId,
        hasToken: !!r.cloudflare.apiToken,
        fromEnv: {
          accountId: !s.cloudflare?.accountId && !!this.env['CLOUDFLARE_ACCOUNT_ID'],
          apiToken: !s.cloudflare?.apiToken && !!this.env['CLOUDFLARE_API_TOKEN'],
        },
      },
      comfyuiUrl: r.comfyuiUrl,
      comfyuiFromEnv: !s.comfyuiUrl && !!this.env['COMFYUI_URL'],
      pollinations: { hasToken: !!r.pollinationsToken },
      dailyCap: r.dailyCap,
    }
  }

  /**
   * Save what was sent. A field left out is kept; an empty string removes a
   * saved credential (the environment's value, if any, applies again).
   */
  save(u: SettingsUpdate): void {
    const s = this.read()
    if (u.provider !== undefined) {
      if (!PROVIDERS.some((p) => p.id === u.provider)) throw bad('Choose Cloudflare Workers AI, ComfyUI or Pollinations.')
      s.provider = u.provider as ProviderId
    }
    if (u.model !== undefined) {
      const m = String(u.model).trim()
      if (m.length > 200 || /[\s"'<>\\]/.test(m)) throw bad('A model name is one word of letters, digits and @ / . _ : -, at most 200 characters.')
      const p = s.provider ?? 'cloudflare'
      s.models = { ...(s.models ?? {}), [p]: m }
    }
    if (u.cloudflare) {
      const cf = { ...(s.cloudflare ?? {}) }
      if (u.cloudflare.accountId !== undefined) {
        const id = String(u.cloudflare.accountId).trim()
        if (id && !/^[a-f0-9]{32}$/i.test(id)) throw bad('The Cloudflare account ID is 32 letters and digits. Find it in the dashboard under Workers AI.')
        if (id) cf.accountId = id; else delete cf.accountId
      }
      if (u.cloudflare.apiToken !== undefined) {
        const t = String(u.cloudflare.apiToken).trim()
        if (t && !/^[A-Za-z0-9_-]{20,200}$/.test(t)) throw bad('That does not look like a Cloudflare API token.')
        if (t) cf.apiToken = t; else delete cf.apiToken
      }
      s.cloudflare = cf
    }
    if (u.comfyuiUrl !== undefined) {
      const url = cleanUrl(u.comfyuiUrl)
      if (url) s.comfyuiUrl = url; else delete s.comfyuiUrl
    }
    if (u.pollinationsToken !== undefined) {
      const t = String(u.pollinationsToken).trim()
      if (t && !/^[A-Za-z0-9_.-]{8,200}$/.test(t)) throw bad('That does not look like a Pollinations token.')
      if (t) s.pollinationsToken = t; else delete s.pollinationsToken
    }
    if (u.dailyCap !== undefined) {
      const n = Number(u.dailyCap)
      if (!Number.isInteger(n) || n < 1 || n > DAILY_CAP_MAX) throw bad(`The daily limit is a whole number from 1 to ${DAILY_CAP_MAX}.`)
      s.dailyCap = n
    }
    writeFileSync(this.file, JSON.stringify(s, null, 2), 'utf8')
    lockdown(this.file)
  }
}
