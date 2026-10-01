/**
 * Making a page safe for functions this daemon hands to it.
 *
 * ── The fault ────────────────────────────────────────────────────────────
 *
 * A refactor run died in Research with
 *
 *     the supplied HTML could not be inventoried, so a refactor could not be
 *     verified: page.evaluate: ReferenceError: __name is not defined
 *
 * `__name` is not ours and it is not Playwright's. The daemon runs under tsx,
 * which transpiles with esbuild, and esbuild's `keepNames` wraps every *named*
 * function so that `fn.name` survives minification:
 *
 *     const norm = (s) => ...        becomes        const norm = __name((s) => ..., "norm")
 *
 * The helper is defined once at the top of the emitted module, in Node. But
 * `page.evaluate` does not run the function in Node — it serialises it to
 * source and evaluates it inside the browser, where nothing has ever heard of
 * `__name`. The function arrives referring to a helper that was left behind.
 *
 * ── Why it looked intermittent ───────────────────────────────────────────
 *
 * Only named functions get wrapped. `page.evaluate(() => document.fonts.ready)`
 * has nothing to name, so screenshots and the font wait worked perfectly while
 * the inventory — which declares `const norm = ...` inside its callback —
 * failed every time. The difference is invisible at the call site, which is
 * why this is fixed for every page rather than for the one that broke.
 *
 * ── The fix ──────────────────────────────────────────────────────────────
 *
 * Define the helpers in the page before anything is evaluated in it. The
 * script is a *string*: a function here would be transpiled on its way out and
 * could carry the very reference it is meant to supply.
 */

import type { Page } from 'playwright'

/**
 * esbuild's injected helpers, in their harmless identity forms.
 *
 * `__name` exists to set a function's `.name`, which nothing evaluated in a
 * page depends on — returning the function unchanged is exactly right rather
 * than merely adequate.
 */
const ESBUILD_HELPERS = `
  globalThis.__name = globalThis.__name || function (target) { return target };
  globalThis.__defProp = globalThis.__defProp || Object.defineProperty;
  globalThis.__publicField = globalThis.__publicField || function (obj, key, value) {
    obj[key] = value;
    return value;
  };
`

/**
 * Call once per page, before navigating or setting content.
 *
 * `addInitScript` runs on every document the page loads, including the one
 * `setContent` creates, so a single call covers the page's whole life.
 */
export async function preparePage(page: Page): Promise<void> {
  await page.addInitScript({ content: ESBUILD_HELPERS })
  /*
   * And once directly, for a page that already has a document open.
   * Harmless when the init script has already run — both forms are
   * idempotent — and the only cover for a caller that prepares a page late.
   */
  await page.evaluate(ESBUILD_HELPERS).catch(() => { /* nothing loaded yet */ })
}

export const __testing = { ESBUILD_HELPERS }
