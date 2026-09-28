// daemon/src/flow-academy/report/illustrations.ts
//
// Section-opener artwork, supplied by a person rather than fetched by FlowAgent.
//
// ── Why FlowAgent does not go and get these ──────────────────────────────────
//
// unDraw's licence excludes "automated and non-automated ways to link, embed,
// scrape, search or download the assets included on the website without our
// consent", and prohibits distributing them "in packs or otherwise". A build
// script that mirrored a curated set into this repository — the obvious design,
// and what `build-lucide-subset.mjs` legitimately does for Lucide, which is ISC
// — would be both the scraping and the redistribution. So there is no fetcher
// here and there never should be.
//
// What the licence plainly does allow is somebody downloading an illustration
// from the site and using it in their own product, commercially, modified, with
// no attribution required. That is the path this file serves: a human puts SVG
// files in `daemon/assets/illustrations/`, and FlowAgent uses whatever is there.
//
// The same applies to any other source. SVGRepo aggregates collections under
// several different licences — CC0, MIT, some requiring attribution — so what
// is true of one file there is not true of the next, and the check belongs with
// whoever chooses the file.
//
// ── An illustration is decoration, and is placed as decoration ───────────────
//
// It opens a section. It never sits beside a term, a number or a claim, because
// `topicFigures.ts` is right that a reader will try to read meaning into a
// picture placed next to something — and a person at a laptop means nothing
// about audit cycles. The figures that carry meaning are derived from the
// lesson; these are the cover of the chapter.
//
// ── Absent is the normal case ────────────────────────────────────────────────
//
// The folder is empty in a fresh checkout and the PDFs render exactly as they
// do today. Nothing here fails, warns, or leaves a gap when there is no file.

import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { BOLT_VIOLET } from '../../flow-reports/brand.js'

const HERE = dirname(fileURLToPath(import.meta.url))

/** Where a person puts the files. Resolved from this module so it works the
 *  same whether the daemon runs from source or from a build. */
export const ILLUSTRATION_DIR = resolve(HERE, '..', '..', '..', 'assets', 'illustrations')

/** The folder actually read. Only a test changes it — see `useIllustrationDir`. */
let activeDir = ILLUSTRATION_DIR

/**
 * Point the reader at a different folder.
 *
 * Exists because the shipped folder is not empty: FlowAgent's own `section-*`
 * defaults live there, so a test that asserts "this file lands in that section"
 * would really be asserting about the defaults as well. Tests give themselves
 * an empty directory and control the whole set.
 *
 * Passing nothing restores the real one.
 */
export function useIllustrationDir(dir?: string): void {
  activeDir = dir ?? ILLUSTRATION_DIR
  cached = null
}

/** Past this an SVG is a photograph traced into paths, and it will make the PDF
 *  enormous for artwork nobody is reading closely. */
const MAX_BYTES = 400 * 1024

/**
 * What each illustration is for.
 *
 * A file is chosen by its own name: `audit.svg` is used for a section whose
 * text mentions auditing. That keeps the mapping in the one place a person
 * controls — what they called the file — rather than in a table here that
 * drifts from the folder.
 *
 * Splitting on non-letters means `data-validation.svg` matches on "data" and
 * on "validation", so a descriptive filename is a better filename.
 */
function keywordsOf(fileName: string): string[] {
  return fileName
    .replace(/\.svg$/i, '')
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((w) => w.length > 2)
}

export interface Illustration {
  file: string
  keywords: string[]
}

let cached: Illustration[] | null = null

/** What is actually in the folder. Read once — the daemon restarts when the
 *  folder changes, and re-reading per lesson would stat the disk for nothing. */
export function availableIllustrations(): Illustration[] {
  if (cached) return cached
  if (!existsSync(activeDir)) { cached = []; return cached }
  try {
    cached = readdirSync(activeDir)
      .filter((f) => /\.svg$/i.test(f))
      .map((file) => ({ file, keywords: keywordsOf(file) }))
      .filter((i) => i.keywords.length > 0)
  } catch {
    cached = []
  }
  return cached
}

/** Forget the folder listing. For tests, and for a caller that has just been
 *  told the folder changed. */
export function resetIllustrationCache(): void {
  cached = null
}

/**
 * The illustration aimed at a named section, or null.
 *
 * `section-ideas.svg` targets the section whose slug is `ideas`, whatever its
 * heading currently reads. This is the exact way to art-direct a document —
 * one file per section, no guessing about which words appear where — and it is
 * checked before any keyword matching, so an explicit aim always wins.
 */
export function illustrationForSection(slug: string): Illustration | null {
  const want = `section-${String(slug || '').toLowerCase()}.svg`
  return availableIllustrations().find((i) => i.file.toLowerCase() === want) ?? null
}

/**
 * The best illustration for some text, or null.
 *
 * Null is the ordinary answer and not a failure. An illustration whose filename
 * has nothing to do with the section is worse than a section with no picture,
 * for the same reason `iconFor` returns null rather than reaching for something
 * decorative.
 */
export function illustrationFor(...text: unknown[]): Illustration | null {
  const pool = availableIllustrations()
  if (pool.length === 0) return null

  const haystack = text.map((t) => String(t ?? '').toLowerCase()).join(' ')
  if (!haystack.trim()) return null

  let best: Illustration | null = null
  let bestScore = 0
  for (const candidate of pool) {
    // Every word in the filename has to appear, so `data-validation.svg` needs
    // both words present rather than matching anything containing "data".
    const hits = candidate.keywords.filter((k) => haystack.includes(k))
    if (hits.length !== candidate.keywords.length) continue
    // A more specific filename wins: two words matched beats one.
    const score = hits.join('').length
    if (score > bestScore) { best = candidate; bestScore = score }
  }
  return best
}

/**
 * The file's markup, recoloured and sized for a section opener.
 *
 * unDraw draws everything it wants tinted in one accent colour, which is what
 * makes recolouring a find-and-replace rather than an edit — the default is
 * `#6c63ff` and swapping it for the brand violet is the whole job. A file that
 * does not use it comes through untouched, which is correct for artwork from
 * anywhere else.
 */
export function illustrationSvg(
  illustration: Illustration | null,
  heightMm = 26,
): string {
  if (!illustration) return ''
  const path = join(activeDir, illustration.file)
  let svg: string
  try {
    // Nothing is executed and nothing is followed: the file is read as text and
    // the only thing done to it is a colour substitution and a size attribute.
    const raw = readFileSync(path)
    if (raw.byteLength > MAX_BYTES) return ''
    svg = raw.toString('utf8')
  } catch {
    return ''
  }
  if (!svg.includes('<svg')) return ''

  // A script or an external reference in an SVG does not belong in a PDF that
  // renders in a browser. Refused rather than stripped: a file that contains
  // one is not a file this was meant to take.
  if (/<\s*script|\son[a-z]+\s*=|xlink:href\s*=\s*["']?https?:/i.test(svg)) return ''

  const recoloured = svg
    .replace(/#6c63ff/gi, BOLT_VIOLET)
    .replace(/#6C63FF/g, BOLT_VIOLET)

  // Sized by height and left to keep its own aspect ratio. The width and height
  // attributes go so the style wins; the viewBox is what carries the shape.
  const sized = recoloured
    .replace(/(<svg\b[^>]*?)\s+width="[^"]*"/i, '$1')
    .replace(/(<svg\b[^>]*?)\s+height="[^"]*"/i, '$1')
    .replace(/<svg\b/i,
      `<svg style="height:${heightMm}mm;width:auto;max-width:100%" role="presentation" `
      + 'aria-hidden="true" ')

  return `<div class="illo">${sized}</div>`
}

export const ILLUSTRATION_CSS = `
.illo { margin: 0 0 6mm; break-inside: avoid; }
.illo svg { display: block; }
`
