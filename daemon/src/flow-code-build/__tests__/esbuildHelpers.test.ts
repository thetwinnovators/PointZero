/**
 * Functions handed to a browser must not refer to helpers left in Node.
 *
 * ── The failure this is here for ─────────────────────────────────────────
 *
 * A refactor run died in Research with "page.evaluate: ReferenceError:
 * __name is not defined". The daemon runs under tsx, which transpiles with
 * esbuild, and esbuild's `keepNames` rewrites every *named* function so its
 * `.name` survives:
 *
 *     const norm = (s) => ...   ->   const norm = __name((s) => ..., "norm")
 *
 * `__name` is defined once per module, in Node. `page.evaluate` serialises
 * the function to source and runs it in the browser, which has never heard of
 * it — so the function arrives referring to something that was left behind.
 *
 * Only *named* functions are wrapped, which is why this looked intermittent:
 * `page.evaluate(() => document.title)` has nothing to name and always
 * worked, while the inventory's callback declared `const norm = ...` and
 * always failed. The difference is invisible at the call site.
 *
 * ── Why the test runs the real thing ─────────────────────────────────────
 *
 * The bug only exists under a transpiler that injects the helper, so a test
 * that asserted on a string would prove nothing. These evaluate a callback
 * shaped exactly like the one that failed — a named inner function — in a
 * real browser, and skip when no browser is installed rather than passing
 * quietly.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { preparePage } from '../browser.js'

type Browser = import('playwright').Browser

let browser: Browser | null = null
let why = ''

beforeAll(async () => {
  try {
    const { chromium } = await import('playwright')
    browser = await chromium.launch()
  } catch (e) {
    why = e instanceof Error ? e.message : String(e)
  }
}, 60_000)

afterAll(async () => { await browser?.close() })

/** Skipped loudly: a check that quietly passes without a browser is worse. */
const withBrowser = (name: string, fn: (b: Browser) => Promise<void>, timeout = 30_000) =>
  it(name, async () => {
    if (!browser) {
      expect.soft(browser, `no browser available, so this proved nothing: ${why}`).toBeTruthy()
      return
    }
    await fn(browser)
  }, timeout)

describe('a callback with a named function inside it', () => {
  withBrowser('runs, where before it threw __name is not defined', async (b) => {
    const page = await b.newPage()
    try {
      await preparePage(page)
      await page.setContent('<p>one</p><p>two</p>', { waitUntil: 'domcontentloaded' })

      // Shaped like refactor/inventory.ts: a named const arrow declared inside
      // the callback, which is exactly what esbuild wraps.
      const result = await page.evaluate((selector: string) => {
        const norm = (s: string | null | undefined): string => (s ?? '').replace(/\s+/g, ' ').trim()
        return Array.from(document.querySelectorAll(selector)).map((el) => norm(el.textContent))
      }, 'p')

      expect(result).toEqual(['one', 'two'])
    } finally {
      await page.close()
    }
  })

  withBrowser('has the helpers defined in the page', async (b) => {
    const page = await b.newPage()
    try {
      await preparePage(page)
      await page.setContent('<p>x</p>', { waitUntil: 'domcontentloaded' })

      const defined = await page.evaluate(() => ({
        name: typeof (globalThis as Record<string, unknown>).__name,
        defProp: typeof (globalThis as Record<string, unknown>).__defProp,
      }))
      expect(defined.name).toBe('function')
      expect(defined.defProp).toBe('function')
    } finally {
      await page.close()
    }
  })

  withBrowser('keeps __name harmless — it returns what it is given', async (b) => {
    const page = await b.newPage()
    try {
      await preparePage(page)
      await page.setContent('<p>x</p>', { waitUntil: 'domcontentloaded' })

      // The real helper sets .name and returns the target. Identity is right
      // rather than merely adequate: nothing evaluated in a page reads .name.
      const same = await page.evaluate(() => {
        const fn = (): number => 42
        const wrapped = (globalThis as unknown as { __name: (f: unknown, n: string) => unknown })
          .__name(fn, 'fn')
        return wrapped === fn && (wrapped as () => number)() === 42
      })
      expect(same).toBe(true)
    } finally {
      await page.close()
    }
  })

  withBrowser('survives a navigation, because the script runs per document', async (b) => {
    const page = await b.newPage()
    try {
      await preparePage(page)
      await page.setContent('<p>first</p>', { waitUntil: 'domcontentloaded' })
      await page.setContent('<p>second</p>', { waitUntil: 'domcontentloaded' })

      const result = await page.evaluate(() => {
        const read = (el: Element | null): string => el?.textContent ?? ''
        return read(document.querySelector('p'))
      })
      expect(result).toBe('second')
    } finally {
      await page.close()
    }
  })
})
