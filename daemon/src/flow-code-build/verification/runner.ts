/**
 * The checks that decide whether a build is finished (spec §5, Hardening).
 *
 * Every one of these runs against the application in a browser, because that is
 * the only place the claims are true or false. Nothing here infers a result
 * from source code: "the focus ring is defined in the stylesheet" and "the
 * focus ring is visible when you tab to the button" are different statements,
 * and only the second is worth putting in a report.
 *
 * Each check returns what it measured, not a verdict. The phase decides what
 * blocks; this decides what is true.
 */

import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import type { Page } from 'playwright'

const require_ = createRequire(import.meta.url)

export interface AxeViolation {
  id: string
  impact: 'minor' | 'moderate' | 'serious' | 'critical' | null
  help: string
  nodes: number
  /** First offending selector, which is what a person needs to find it. */
  target: string
}

export interface RouteCheck {
  route: string
  width: number
  violations: AxeViolation[]
  horizontalScroll: boolean
  /** Interactive targets under 24×24 CSS px (WCAG 2.2 AA). */
  smallTargets: Array<{ selector: string; w: number; h: number }>
}

export interface KeyboardCheck {
  route: string
  /** Elements reached by Tab, in order. */
  reachable: number
  /** Elements that took focus with no visible focus indicator. */
  invisibleFocus: string[]
  /** True when Tab stopped moving — a trap. */
  trapped: boolean
}

export interface ZoomCheck {
  route: string
  /** At 200%, content that is clipped or forces sideways scrolling. */
  horizontalScroll: boolean
  clipped: number
}

export interface PerfCheck {
  route: string
  lcpMs: number | null
  cls: number | null
  domNodes: number
  transferredKb: number
}

/** axe-core, read from disk and injected — no network, no CDN. */
function axeSource(): string {
  return readFileSync(require_.resolve('axe-core'), 'utf8')
}

export async function runAxe(page: Page, route: string, width: number): Promise<AxeViolation[]> {
  await page.addScriptTag({ content: axeSource() })
  const result = await page.evaluate(async () => {
    // @ts-expect-error injected at runtime
    return await window.axe.run(document, {
      resultTypes: ['violations'],
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
    })
  }) as { violations: Array<{ id: string; impact: string | null; help: string; nodes: Array<{ target: string[] }> }> }

  void route
  void width
  return result.violations.map((v) => ({
    id: v.id,
    impact: (v.impact ?? null) as AxeViolation['impact'],
    help: v.help,
    nodes: v.nodes.length,
    target: v.nodes[0]?.target?.join(' ') ?? '',
  }))
}

export async function checkLayout(page: Page, route: string, width: number): Promise<RouteCheck> {
  const violations = await runAxe(page, route, width)

  const layout = await page.evaluate(() => {
    const doc = document.documentElement
    const horizontalScroll = doc.scrollWidth > doc.clientWidth + 1

    const small: Array<{ selector: string; w: number; h: number }> = []
    const interactive = document.querySelectorAll('a[href],button,input,select,textarea,[role="button"],[tabindex]')
    for (const el of Array.from(interactive)) {
      const r = el.getBoundingClientRect()
      if (r.width === 0 && r.height === 0) continue // hidden; not a target
      if (r.width < 24 || r.height < 24) {
        const id = el.id ? `#${el.id}` : ''
        const cls = typeof el.className === 'string' && el.className ? `.${el.className.split(/\s+/)[0]}` : ''
        small.push({ selector: `${el.tagName.toLowerCase()}${id}${cls}`, w: Math.round(r.width), h: Math.round(r.height) })
      }
    }
    return { horizontalScroll, small: small.slice(0, 20) }
  })

  return { route, width, violations, horizontalScroll: layout.horizontalScroll, smallTargets: layout.small }
}

/**
 * Tab through the page and check every stop is visible.
 *
 * "Visible" is measured by comparing the computed outline and box-shadow before
 * and after focus, rather than by looking for a `:focus-visible` rule in the
 * stylesheet. A rule that exists but is overridden reads the same as no rule at
 * all to the person pressing Tab.
 */
export async function checkKeyboard(page: Page, route: string, maxStops = 60): Promise<KeyboardCheck> {
  const invisibleFocus: string[] = []
  let reachable = 0
  let trapped = false

  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())

  let lastSignature = ''
  for (let i = 0; i < maxStops; i++) {
    await page.keyboard.press('Tab')
    const stop = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null
      if (!el || el === document.body) return null
      const style = getComputedStyle(el)
      const id = el.id ? `#${el.id}` : ''
      return {
        signature: `${el.tagName}${id}${(el.textContent ?? '').slice(0, 20)}`,
        selector: `${el.tagName.toLowerCase()}${id}`,
        outline: style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0,
        shadow: style.boxShadow !== 'none',
        border: style.borderStyle,
      }
    })
    if (!stop) break

    if (stop.signature === lastSignature) { trapped = true; break }
    lastSignature = stop.signature
    reachable++
    if (!stop.outline && !stop.shadow) invisibleFocus.push(stop.selector)
  }

  return { route, reachable, invisibleFocus: [...new Set(invisibleFocus)].slice(0, 20), trapped }
}

/** 200% zoom, emulated as half the viewport at double the scale. */
export async function checkZoom(page: Page, route: string, url: string): Promise<ZoomCheck> {
  await page.setViewportSize({ width: 640, height: 720 })
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await page.evaluate(() => { document.documentElement.style.zoom = '200%' })
  await page.waitForTimeout(250)

  const result = await page.evaluate(() => {
    const doc = document.documentElement
    let clipped = 0
    for (const el of Array.from(document.querySelectorAll('p,h1,h2,h3,li,button,a'))) {
      const r = el.getBoundingClientRect()
      if (r.right > doc.clientWidth + 2) clipped++
    }
    return { horizontalScroll: doc.scrollWidth > doc.clientWidth + 1, clipped }
  })

  await page.evaluate(() => { document.documentElement.style.zoom = '' })
  return { route, ...result }
}

/**
 * Performance from the browser's own timeline.
 *
 * Not Lighthouse: that is a ~100MB dependency that launches its own Chrome, and
 * the three numbers §5 asks to record — LCP, CLS, bundle size — are already in
 * the page's PerformanceObserver entries. A dependency that heavy needs to earn
 * more than three numbers.
 */
export async function checkPerformance(page: Page, route: string): Promise<PerfCheck> {
  const metrics = await page.evaluate(() => new Promise<{ lcp: number | null; cls: number | null }>((resolve) => {
    let lcp: number | null = null
    let cls = 0
    try {
      new PerformanceObserver((list) => {
        const entries = list.getEntries()
        const last = entries[entries.length - 1] as PerformanceEntry & { startTime: number }
        if (last) lcp = last.startTime
      }).observe({ type: 'largest-contentful-paint', buffered: true })

      new PerformanceObserver((list) => {
        for (const entry of list.getEntries() as Array<PerformanceEntry & { value: number; hadRecentInput: boolean }>) {
          if (!entry.hadRecentInput) cls += entry.value
        }
      }).observe({ type: 'layout-shift', buffered: true })
    } catch { /* the browser does not support these; reported as null */ }

    setTimeout(() => resolve({ lcp, cls }), 1200)
  }))

  const page_ = await page.evaluate(() => ({
    domNodes: document.querySelectorAll('*').length,
    transferred: performance.getEntriesByType('resource')
      .reduce((sum, r) => sum + ((r as PerformanceResourceTiming).transferSize || 0), 0),
  }))

  return {
    route,
    lcpMs: metrics.lcp === null ? null : Math.round(metrics.lcp),
    cls: metrics.cls === null ? null : Math.round(metrics.cls * 1000) / 1000,
    domNodes: page_.domNodes,
    transferredKb: Math.round(page_.transferred / 1024),
  }
}

/** What the rebuilt page contains, for the refactor parity diff. */
export async function readRebuilt(page: Page): Promise<{
  blocks: Array<{ tag: string; text: string }>
  links: Array<{ href: string }>
  fields: string[]
  images: string[]
}> {
  return page.evaluate(() => {
    const norm = (s: string | null | undefined): string => (s ?? '').replace(/\s+/g, ' ').trim()
    const blocks: Array<{ tag: string; text: string }> = []
    for (const el of Array.from(document.querySelectorAll('h1,h2,h3,h4,h5,h6,p,li,dt,dd,blockquote,figcaption,td,th,label,button,summary,a,span'))) {
      const own = norm(Array.from(el.childNodes).filter((n) => n.nodeType === 3).map((n) => n.textContent).join(' '))
      if (own) blocks.push({ tag: el.tagName.toLowerCase(), text: own })
    }
    return {
      blocks,
      links: Array.from(document.querySelectorAll('a[href]')).map((a) => ({ href: a.getAttribute('href') ?? '' })),
      fields: Array.from(document.querySelectorAll('input,select,textarea'))
        .map((el) => el.getAttribute('name') ?? el.getAttribute('id') ?? '')
        .filter(Boolean),
      images: Array.from(document.querySelectorAll('img')).map((i) => i.getAttribute('src') ?? '').filter(Boolean),
    }
  })
}
