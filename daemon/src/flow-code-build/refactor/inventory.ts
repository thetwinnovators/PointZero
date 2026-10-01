/**
 * R1 — what the original page contains, before anything touches it.
 *
 * Spec §5.1 requires a real HTML parser, not regex, and it is right to: the
 * whole value of a refactor inventory is that it is exhaustive, and a regex
 * that misses one `<a>` inside a comment or one input with an unquoted
 * attribute produces a parity check that passes while content is gone.
 *
 * The parser here is Chromium's, through Playwright. That is a deliberate
 * choice over adding parse5 (ADR 0008): the browser is already a dependency for
 * screenshots, it parses exactly the way the page will actually be parsed
 * including error recovery, and it can measure the baseline at the same time.
 *
 * Nothing is interpreted. This records what is there — every text block, every
 * link target, every form field name — so that after the rebuild, a diff can
 * prove nothing was lost. Judgement about what *should* change happens later,
 * against this record.
 */

import { readFileSync, mkdirSync, copyFileSync, existsSync } from 'node:fs'
import { join, basename } from 'node:path'
import type { Workspace } from '../execution/workspace.js'
import { preparePage } from '../browser.js'

export interface ContentBlock {
  /** The element it came from, so a heading moving into a <p> is visible. */
  tag: string
  text: string
}

export interface LinkRecord {
  href: string
  text: string
}

export interface FieldRecord {
  name: string
  type: string
  /** Whether it had an accessible name at all — the usual thing to lose. */
  labelled: boolean
}

export interface FormRecord {
  action: string
  method: string
  fields: FieldRecord[]
}

export interface Inventory {
  source: string
  blocks: ContentBlock[]
  links: LinkRecord[]
  forms: FormRecord[]
  images: Array<{ src: string; alt: string | null }>
  scripts: Array<{ src: string | null; inlineChars: number }>
  /** Hardcoded values worth becoming tokens (§5.1 step 1). */
  tokenCandidates: { colors: string[]; sizes: string[]; fonts: string[] }
  /** Counts a person can sanity-check the refactor against. */
  counts: { blocks: number; links: number; fields: number; images: number }
}

const TEXT_TAGS = 'h1,h2,h3,h4,h5,h6,p,li,dt,dd,blockquote,figcaption,td,th,label,button,summary,a,span'

/** Whitespace-insensitive, so reflowed markup is not read as changed content. */
export const normaliseText = (s: string): string =>
  s.replace(/\s+/g, ' ').trim()

function extractTokenCandidates(html: string): Inventory['tokenCandidates'] {
  const colors = new Set<string>()
  const sizes = new Set<string>()
  const fonts = new Set<string>()
  for (const m of html.matchAll(/#[0-9a-f]{3,8}\b|rgba?\([^)]*\)|hsla?\([^)]*\)/gi)) colors.add(m[0].toLowerCase())
  for (const m of html.matchAll(/\b\d+(?:\.\d+)?(?:px|rem|em)\b/gi)) sizes.add(m[0].toLowerCase())
  for (const m of html.matchAll(/font-family\s*:\s*([^;"']+)/gi)) fonts.add((m[1] ?? '').trim())
  return { colors: [...colors].slice(0, 60), sizes: [...sizes].slice(0, 60), fonts: [...fonts].slice(0, 20) }
}

/** Point Playwright at the daemon's own browser cache, as the renderer does. */
async function browser() {
  const { chromium } = await import('playwright')
  return chromium.launch()
}

export async function takeInventory(workspace: Workspace, htmlFiles: string[]): Promise<Inventory[]> {
  if (htmlFiles.length === 0) return []

  // Snapshot first. Everything after this compares against these bytes, and a
  // refactor that overwrote its own baseline would have nothing to diff.
  const originalDir = workspace.resolve('.flow/build/original')
  mkdirSync(originalDir, { recursive: true })

  const b = await browser()
  const out: Inventory[] = []

  try {
    for (const rel of htmlFiles) {
      const abs = workspace.resolve(rel)
      if (!existsSync(abs)) continue
      copyFileSync(abs, join(originalDir, basename(abs)))

      const html = readFileSync(abs, 'utf8')
      const page = await b.newPage()
      await preparePage(page)
      // `setContent` runs the real parser, including its error recovery, so
      // malformed markup is inventoried the way a browser would see it.
      await page.setContent(html, { waitUntil: 'domcontentloaded' })

      const data = await page.evaluate((textTags: string) => {
        const norm = (s: string | null | undefined): string => (s ?? '').replace(/\s+/g, ' ').trim()

        const blocks: Array<{ tag: string; text: string }> = []
        for (const el of Array.from(document.querySelectorAll(textTags))) {
          // Only the element's own text, or every ancestor repeats its children.
          const own = norm(Array.from(el.childNodes)
            .filter((n) => n.nodeType === 3)
            .map((n) => n.textContent)
            .join(' '))
          if (own) blocks.push({ tag: el.tagName.toLowerCase(), text: own })
        }

        const links = Array.from(document.querySelectorAll('a[href]')).map((a) => ({
          href: a.getAttribute('href') ?? '',
          text: norm(a.textContent),
        }))

        const forms = Array.from(document.querySelectorAll('form')).map((f) => ({
          action: f.getAttribute('action') ?? '',
          method: (f.getAttribute('method') ?? 'get').toLowerCase(),
          fields: Array.from(f.querySelectorAll('input,select,textarea')).map((el) => {
            const id = el.getAttribute('id')
            const labelled = Boolean(
              (id && document.querySelector(`label[for="${id}"]`))
              || el.closest('label')
              || el.getAttribute('aria-label')
              || el.getAttribute('aria-labelledby'),
            )
            return {
              name: el.getAttribute('name') ?? el.getAttribute('id') ?? '',
              type: el.getAttribute('type') ?? el.tagName.toLowerCase(),
              labelled,
            }
          }),
        }))

        const images = Array.from(document.querySelectorAll('img')).map((i) => ({
          src: i.getAttribute('src') ?? '',
          alt: i.hasAttribute('alt') ? (i.getAttribute('alt') ?? '') : null,
        }))

        const scripts = Array.from(document.querySelectorAll('script')).map((s) => ({
          src: s.getAttribute('src'),
          inlineChars: (s.textContent ?? '').length,
        }))

        return { blocks, links, forms, images, scripts }
      }, TEXT_TAGS)

      await page.close()

      out.push({
        source: rel,
        ...data,
        tokenCandidates: extractTokenCandidates(html),
        counts: {
          blocks: data.blocks.length,
          links: data.links.length,
          fields: data.forms.reduce((n, f) => n + f.fields.length, 0),
          images: data.images.length,
        },
      })
    }
  } finally {
    await b.close()
  }

  return out
}

export function renderInventory(inventories: Inventory[]): string {
  return `# Refactor inventory

Taken before anything was changed. The originals are in \`.flow/build/original/\`.
Every difference between this and the rebuilt page must appear in
\`refactor-log.md\` with a reason.

${inventories.map((inv) => `## ${inv.source}

${inv.counts.blocks} text blocks · ${inv.counts.links} links · ${inv.counts.fields} form fields · ${inv.counts.images} images

### Links

${inv.links.length ? inv.links.map((l) => `- \`${l.href}\` — ${l.text || '(no text)'}`).join('\n') : '_None._'}

### Forms

${inv.forms.length
    ? inv.forms.map((f) => `- \`${f.method.toUpperCase()} ${f.action || '(no action)'}\`\n`
      + f.fields.map((x) => `  - \`${x.name}\` (${x.type})${x.labelled ? '' : ' — **unlabelled**'}`).join('\n')).join('\n')
    : '_None._'}

### Images

${inv.images.length ? inv.images.map((i) => `- \`${i.src}\` — ${i.alt === null ? '**no alt attribute**' : i.alt === '' ? 'decorative (alt="")' : i.alt}`).join('\n') : '_None._'}

### Scripts

${inv.scripts.length ? inv.scripts.map((s) => `- ${s.src ? `\`${s.src}\`` : `inline, ${s.inlineChars} chars`}`).join('\n') : '_None._'}

### Token candidates

Hardcoded values found in the original, to be folded into the token system
rather than carried across as literals.

- colours: ${inv.tokenCandidates.colors.join(', ') || '—'}
- sizes: ${inv.tokenCandidates.sizes.join(', ') || '—'}
- fonts: ${inv.tokenCandidates.fonts.join(', ') || '—'}
`).join('\n')}`
}
