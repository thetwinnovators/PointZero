// daemon/src/pointzero/proposalSettings.ts — who a client proposal is from and
// what it charges (user, 2026-12-07: "Your company, set in Settings" and "a
// rates form in the modal"). Kept by this server in <home>/proposal-settings.json
// so it follows the person to every browser and paired device. Nothing here
// leaves this computer.
//
//   GET /proposal/settings   { company, rates }
//   PUT /proposal/settings   { company?, rates? }, each field checked and capped
//
// Preferences (preferences.ts) take no free text on purpose; a company profile
// is free text, so it has its own file and its own checks.

import type { FastifyInstance } from 'fastify'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

type Guard = (req: any, reply: any) => boolean

export interface Company { name: string; website: string; positioning: string; contact: string; accent: string; logo: string }
export interface Rates { currency: string; dayRate: number | null }
export interface ProposalSettings { company: Company; rates: Rates }

// Proposals are priced in dollars only (user, 2026-12-07).
export const CURRENCIES = ['USD'] as const
/** A logo is a small PNG, JPEG or WebP data URL; SVG is refused (it can carry script). */
const LOGO = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/
const LOGO_MAX = 400_000
const HEX = /^#[0-9a-fA-F]{6}$/

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, max) : '')

export function cleanCompany(raw: unknown): Company {
  const c = (raw ?? {}) as Record<string, unknown>
  const site = text(c['website'], 200)
  const logo = typeof c['logo'] === 'string' && c['logo'].length <= LOGO_MAX && LOGO.test(c['logo']) ? c['logo'] : ''
  return {
    name: text(c['name'], 120),
    website: site && /^(https?:\/\/)?[\w.-]+\.[a-z]{2,}(\/\S*)?$/i.test(site) ? site : '',
    positioning: text(c['positioning'], 200),
    contact: text(c['contact'], 200),
    accent: typeof c['accent'] === 'string' && HEX.test(c['accent']) ? c['accent'].toLowerCase() : '',
    logo,
  }
}

export function cleanRates(raw: unknown): Rates {
  const r = (raw ?? {}) as Record<string, unknown>
  const day = Number(r['dayRate'])
  return {
    currency: CURRENCIES[0],
    dayRate: r['dayRate'] != null && r['dayRate'] !== '' && Number.isFinite(day) && day > 0 && day < 1_000_000 ? Math.round(day * 100) / 100 : null,
  }
}

export function readProposalSettings(home: string): ProposalSettings {
  const file = join(home, 'proposal-settings.json')
  let raw: Record<string, unknown> = {}
  if (existsSync(file)) { try { raw = JSON.parse(readFileSync(file, 'utf8')) } catch { raw = {} } }
  return { company: cleanCompany(raw['company']), rates: cleanRates(raw['rates']) }
}

export function registerProposalSettingsRoutes(app: FastifyInstance, d: { home: string }, requireAuth: Guard): void {
  const file = join(d.home, 'proposal-settings.json')
  app.get('/proposal/settings', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    return readProposalSettings(d.home)
  })
  app.put('/proposal/settings', { bodyLimit: 1024 * 1024 }, async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const b = (req.body ?? {}) as Record<string, unknown>
    const cur = readProposalSettings(d.home)
    const next: ProposalSettings = {
      company: b['company'] !== undefined ? cleanCompany({ ...cur.company, ...(b['company'] as object) }) : cur.company,
      rates: b['rates'] !== undefined ? cleanRates({ ...cur.rates, ...(b['rates'] as object) }) : cur.rates,
    }
    writeFileSync(file, JSON.stringify(next, null, 2), 'utf8')
    return next
  })
}
