/**
 * Screenshots of the running application (spec §4.6, step 1).
 *
 * The critique loop is the only part of this system that judges the thing that
 * was actually built rather than the description of it, so the renderer has one
 * job: produce images that are worth judging. That means waiting for the page
 * to be still, capturing the breakpoints where layout decisions live, and
 * saying clearly when a route did not render instead of returning a blank PNG
 * that a critic would score as "minimal".
 *
 * Browsers are located explicitly. The daemon has its own Playwright cache at
 * `daemon/.playwright` because the one in AppData is not visible to it, and a
 * renderer that relied on the default would work in a terminal and fail under
 * the scheduled task — the worst kind of difference.
 */

import { existsSync, mkdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { preparePage } from '../browser.js'

export interface Shot {
  route: string
  width: number
  theme: 'light' | 'dark'
  path: string
  /** Set when the page did not render; the image is not worth judging. */
  problem?: string
  consoleErrors: string[]
}

export interface RenderOptions {
  baseUrl: string
  routes: string[]
  outDir: string
  widths?: number[]
  themes?: Array<'light' | 'dark'>
  timeoutMs?: number
}

const DEFAULT_WIDTHS = [375, 768, 1440]

/** Point Playwright at the daemon's own browser cache when there is one. */
function ensureBrowsersPath(): void {
  if (process.env.PLAYWRIGHT_BROWSERS_PATH) return
  // daemon/src/flow-code-build/design-engine → daemon
  const daemonRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
  const local = join(daemonRoot, '.playwright')
  if (existsSync(local)) process.env.PLAYWRIGHT_BROWSERS_PATH = local
}

export async function renderRoutes(opts: RenderOptions): Promise<Shot[]> {
  ensureBrowsersPath()
  const { chromium } = await import('playwright')

  const widths = opts.widths ?? DEFAULT_WIDTHS
  const themes = opts.themes ?? ['light']
  const timeout = opts.timeoutMs ?? 20_000
  mkdirSync(opts.outDir, { recursive: true })

  const browser = await chromium.launch({ args: ['--font-render-hinting=none'] })
  const shots: Shot[] = []

  try {
    for (const theme of themes) {
      for (const width of widths) {
        const context = await browser.newContext({
          viewport: { width, height: Math.round(width * 1.6) },
          colorScheme: theme,
          deviceScaleFactor: 1,
        })
        const page = await context.newPage()
        await preparePage(page)
        const consoleErrors: string[] = []
        page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 300)) })
        page.on('pageerror', (e) => consoleErrors.push(`uncaught: ${e.message.slice(0, 300)}`))

        for (const route of opts.routes) {
          const name = `${route.replace(/[^\w]+/g, '_') || 'root'}-${width}-${theme}.png`
          const file = join(opts.outDir, name)
          const shot: Shot = { route, width, theme, path: file, consoleErrors: [] }

          try {
            const res = await page.goto(`${opts.baseUrl.replace(/\/$/, '')}${route}`, {
              waitUntil: 'domcontentloaded', timeout,
            })
            if (res && res.status() >= 400) shot.problem = `HTTP ${res.status()}`

            // Let fonts land and entrance animations finish before judging
            // composition — a screenshot taken mid-fade reads as low contrast.
            await page.waitForLoadState('networkidle', { timeout: 8_000 }).catch(() => { /* a live socket never idles */ })
            await page.evaluate(() => document.fonts?.ready).catch(() => { /* no font API */ })
            await page.waitForTimeout(450)

            const text = await page.evaluate(() => document.body?.innerText?.trim().length ?? 0)
            if (text === 0) shot.problem ??= 'the page rendered no text at all'

            await page.screenshot({ path: file, fullPage: true })
          } catch (e) {
            shot.problem = e instanceof Error ? e.message.slice(0, 200) : String(e)
            try { await page.screenshot({ path: file }) } catch { /* nothing to capture */ }
          }

          shot.consoleErrors = [...consoleErrors]
          consoleErrors.length = 0
          shots.push(shot)
        }

        await context.close()
      }
    }
  } finally {
    await browser.close()
  }

  return shots
}

/** Base64 for a vision model, at a size that will not blow a context window. */
export async function shotAsBase64(path: string, maxBytes = 1_400_000): Promise<string | null> {
  const { readFileSync, statSync } = await import('node:fs')
  try {
    if (statSync(path).size > maxBytes) return null
    return readFileSync(path).toString('base64')
  } catch {
    return null
  }
}
