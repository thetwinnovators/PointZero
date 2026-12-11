// scripts/pointzero/check-design.mjs — the design rules, as a CI gate (FR-31).
//
//   npm run check:pointzero-design
//
// Over PointZero's UI files (views, design, ui, the shell, the HTML page):
//
//   colour     no literal colours (hex, rgb(), hsl()) and no Tailwind default
//              palette classes (text-white, bg-slate-100 …) outside tokens.css;
//   radius     on the scale 0–24 px (user, 2026-12-05; was 0–4 px), in classes, inline styles,
//              CSS, and every --radius-* token; the one exception is the
//              named token --radius-pill (rounded-pill), for chips, badges and
//              radio marks (user, 2026-12-03);
//   weight     only 300, 400, 500, 600 or 700 (user rule; Bold added 2026-12-04), likewise;
//   text size  nothing below 14 px (user rule, 2026-12-03): no text-xs, no
//              text-[Npx] under 14, no CSS font-size under 14 px, and the
//              --text-* tokens at 14 px or more; the one exception is the
//              named token --text-chip (13 px), for the start page's starter
//              chips (user, 2026-12-03);
//   left rule  no thick or coloured left border on a box (user rule,
//              2026-12-02): border-l-2/4/8 and border-l-<colour>;
//   dark mode  none at all: no prefers-color-scheme, no dark: variant, no
//              data-theme, no color-scheme other than light (PRD §7.1);
//   contrast   every text/background pair the components use, computed from
//              the tokens: 4.5:1 for text, 3:1 for large text and UI parts;
//   font       Public Sans and Hanken Grotesk only, falling back to the generic
//              sans-serif (typeface correction, 2026-12-02), with Aptos first
//              where the computer has it (user, 2026-12-11; never bundled): any other family,
//              generic monospace and system-ui included, fails, in the UI
//              files, the exports and the built bundle (dist-pointzero); and
//              each role keeps its face (headings, brand and score in Public
//              Sans; body, data and code in Hanken Grotesk).
//
// Files in legacyFiles.mjs are skipped for colour, radius and weight (they are
// redesigned in Phase 4b), but a listed file that no longer breaks a rule
// fails the check, so the list can only shrink.

import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs'
import { join, relative, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { LEGACY_FILES, isLegacy } from './legacyFiles.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const rel = (p) => relative(ROOT, p).split('\\').join('/')

const TOKENS = 'src/pointzero/design/tokens.css'
const LEGACY_CSS = 'src/pointzero/design/legacy.css'
const SCAN_DIRS = ['src/pointzero/views', 'src/pointzero/design', 'src/pointzero/ui']
const SCAN_FILES = ['src/pointzero/PointZeroApp.jsx', 'src/pointzero/NotFound.jsx', 'src/pointzero/main.jsx', 'src/pointzero/app.css', 'pointzero.html']

const PALETTE = 'white|black|slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose'
const UTIL = 'text|bg|border|ring|outline|fill|stroke|from|via|to|divide|placeholder|accent|caret|decoration|shadow'
// The app's radius scale (user, 2026-12-05: softer corners for polish; was 0–4 px).
// Exports (PDF, PPTX, print) keep 0–4 px below.
// 8 px is the card radius (user, 2026-12-06: "Card radius 8px").
// 12 px: modal dialogs (user, 2026-12-09: "modal curve radius = 12px").
const ALLOWED_RADIUS_PX = new Set([0, 2, 3, 4, 6, 8, 10, 12, 14, 18, 22, 24])
const RADIUS_MSG = 'radius is on the scale: 0, 2, 3, 4, 6, 8, 10, 12, 14, 18, 22 or 24 px'

// ── Exports (PDF, PPTX, HTML, SVG, print views) ─────────────────────────────
// Files that write documents outside the app's stylesheet, so they may hold
// colour values, but only colours from the PRD palette (§7.3), and the same
// radius and weight rules apply ("exports included", user rules 2026-12-01).
export const EXPORT_FILES = [
  'src/pointzero/brand/app-icon.svg',
  'daemon/src/pointzero/report/sprintPdf.ts',
  'daemon/src/pointzero/report/htmlPdf.ts',
  'daemon/src/pointzero/report/brand.ts',
  'daemon/src/pointzero/report/markdown.ts',
  'src/pointzero/core/exportPptx.js',
  'src/pointzero/core/intentDiscoveryExport.js',
  'src/pointzero/core/intentDiscoverySvg.js',
  'src/pointzero/views/SprintPrint.jsx',
]
/** Other files that set fonts outside the app's stylesheet (font rule only). */
export const FONT_FILES = [
  'src/pointzero/core/pptx/ooxml.js',
  'src/pointzero/core/textMeasure.js',
  'src/pointzero/core/buildKit.js',
  'daemon/src/pointzero/server.ts',
]
export const PRD_PALETTE = new Set([
  '#FFFFFF',
  '#002F35', '#006E74', '#4D9A9E', '#BFDBDC',   // teal
  '#005974', '#0097AC', '#82CCD6', '#E8F6F7',   // blue-teal
  '#050404', '#231F20', '#939192', '#EBEBEB',   // neutral
  '#333E48',                                     // body text (user, 2026-12-03)
  '#490447', '#881E87', '#C591C4', '#F4EBF4',   // purple
  '#007C3C', '#01B27C', '#82D9BF', '#E8F8F3',   // green
  '#000E1A', '#003C51', '#82A0AA', '#E8EEEF',   // navy
  '#F92C1F', '#FC6A59', '#FEB6AE', '#FFF2F0',   // red / coral
  '#BCAF8C', '#DBD3BD', '#EDE9DF', '#FCFBF9',   // sand
  '#3A3540', '#7A7480', '#BEBBC1', '#F3F2F4',   // slate
])

// ── Typefaces (typeface correction, 2026-12-02) ────────────────────────────
/** The only families a font list may name. */
const ALLOWED_FAMILY = /^(?:aptos(?: display)?|public sans(?: variable)?|hanken grotesk(?: variable)?|sans-serif|inherit|initial|unset)$/i

/** Drop comments so prose about fonts is not read as a font list. */
function stripComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1')
}

/** Each comma-separated family in a font list, unquoted; parts built at run time are skipped. */
function families(list) {
  return list.split(',').map((f) => f.trim().replace(/^['"`]+|['"`]+$/g, '').trim())
    .filter((f) => f && !/\$\{|var\(|\+|^[A-Z_]+(?:\.\w+)?$|^\w+\.\w+$/.test(f))
}

/**
 * Font findings in a source, export or built file: every font list it sets
 * (font-family, the font shorthand, --font-* tokens, fontFamily, @font-face,
 * OOXML typeface, and constants named *STACK, *FAMILY, SANS, MONO or HEAD)
 * may name only Public Sans, Hanken Grotesk and sans-serif; and no Tailwind
 * font-mono, font-serif or arbitrary font-[family] class.
 */
export function checkFonts(file, text) {
  const out = []
  const lines = stripComments(text).split('\n')
  const lists = [
    /font-family\s*[:=]\s*(\\?"[^"]*\\?"|'[^']*'|[^;}\n"]+)/gi,
    /(?<![\w-])font\s*:\s*(?:[\w-]+\s+)*?[\d.]+(?:px|pt|em|rem|%)(?:\s*\/\s*[\d.]+\w*)?\s+([^;}\n]+)/gi,
    /--(?:font-[\w-]+|default-(?:mono-)?font-family)\s*:\s*([^;\n]+)/g,
    /\bfontFamily\s*:\s*(['"`])(.*?)\1/g,
    /\btypeface="([^"]*)"/g,
    /\b(?:[A-Z_]*(?:STACK|FAMILY)|SANS|MONO|HEAD)\s*=\s*(['"`])(.*?)\1/g,
    /\bfamily\s*=\s*(['"`])(.*?)\1/g,
    /\b(?:heading|body)\s*:\s*'([^']+)'/g,
  ]
  lines.forEach((line, i) => {
    for (const re of lists) {
      for (const m of line.matchAll(re)) {
        const list = m[m.length - 1]
        if (re.source.startsWith('\\b(?:heading|body)') && !/FACE\s*=/.test(line)) continue
        if (/^--font-\*/.test(m[0]) && /initial/.test(list)) continue
        for (const f of families(list.replace(/\\"/g, '"'))) {
          if (/^\d|^normal$|^bold$|^italic$/i.test(f)) continue
          if (!ALLOWED_FAMILY.test(f)) out.push({ file, line: i + 1, rule: 'font', msg: `"${f}": only Aptos, Public Sans and Hanken Grotesk, falling back to sans-serif` })
        }
      }
    }
    for (const m of line.matchAll(/(?<![\w-])font-(mono|serif)(?![\w-])/g)) out.push({ file, line: i + 1, rule: 'font', msg: `${m[0]}: there is no ${m[1]} face; use font-data (Hanken Grotesk)` })
    for (const m of line.matchAll(/(?<![\w-])font-\[(?!\d)[^\]]+\]/g)) out.push({ file, line: i + 1, rule: 'font', msg: `${m[0]}: use font-sans, font-heading, font-brand or font-data` })
  })
  return out
}

/** Each role in its face: the tokens, the heading rule, the score display and the export faces. */
export function checkFontRoles(read) {
  const out = []
  const want = (file, ok, msg) => { if (!ok) out.push({ file, line: 0, rule: 'font-role', msg }) }
  const first = (css, token) => (css.match(new RegExp(`--font-${token}\\s*:\\s*["']?([^"',;]+)`)) ?? [])[1]
  // The whole list: Aptos where installed (user, 2026-12-11), then the self-hosted face.
  const stack = (css, token) => ((css.match(new RegExp(`--font-${token}\\s*:\\s*([^;]+);`)) ?? [])[1] ?? '').split(',').map((f) => f.trim().replace(/^["']|["']$/g, '')).join(', ')
  const tokens = read(TOKENS)
  want(TOKENS, stack(tokens, 'sans') === 'Aptos, Hanken Grotesk Variable, sans-serif', '--font-sans (body, UI, labels) is Aptos where installed, else Hanken Grotesk')
  want(TOKENS, stack(tokens, 'data') === 'Aptos, Hanken Grotesk Variable, sans-serif', '--font-data (numbers, IDs, code) is Aptos where installed, else Hanken Grotesk')
  want(TOKENS, stack(tokens, 'heading') === 'Aptos Display, Aptos, Public Sans Variable, sans-serif', '--font-heading is Aptos Display where installed, else Public Sans')
  want(TOKENS, first(tokens, 'brand') === 'Public Sans Variable', '--font-brand (brand lines) is Public Sans')
  want(TOKENS, /--default-mono-font-family\s*:\s*var\(--font-data\)/.test(tokens), 'code, kbd, samp and pre take --font-data, not a monospace face')
  want(TOKENS, /--font-\*\s*:\s*initial/.test(tokens), "Tailwind's own mono and serif families are cleared (--font-*: initial)")
  const imports = [...tokens.matchAll(/@import\s+"@fontsource[^/]*\/([\w-]+)/g)].map((m) => m[1]).sort().join(',')
  want(TOKENS, imports === 'hanken-grotesk,public-sans', `self-hosts exactly Public Sans and Hanken Grotesk (imports: ${imports || 'none'})`)
  const base = read('src/pointzero/design/base.css')
  want('src/pointzero/design/base.css', /h1,\s*h2,\s*h3,\s*h4,\s*h5,\s*h6\s*\{\s*font-family:\s*var\(--font-heading\)/.test(base), 'headings h1–h6 use --font-heading (Public Sans)')
  want('src/pointzero/design/base.css', /html\s*\{[^}]*font-family:\s*var\(--font-sans\)/.test(base), 'the page body uses --font-sans (Hanken Grotesk)')
  for (const f of ['src/pointzero/views/sprint/parts.jsx', 'src/pointzero/views/ideas/IdeaCard.jsx']) {
    const scores = [...read(f).matchAll(/<[^>]*data-pz-role="score"[^>]*>/g)].map((m) => m[0])
    want(f, scores.length > 0 && scores.every((t) => /font-heading/.test(t)), 'the score display is set in Public Sans (font-heading)')
  }
  const brand = read('daemon/src/pointzero/report/brand.ts')
  want('daemon/src/pointzero/report/brand.ts', /HEADING_FAMILY = 'Public Sans'/.test(brand) && /BODY_FAMILY = 'Hanken Grotesk'/.test(brand), 'the PDF sets headings in Public Sans and body in Hanken Grotesk')
  const ooxml = read('src/pointzero/core/pptx/ooxml.js')
  want('src/pointzero/core/pptx/ooxml.js', /FACE = \{ heading: 'Public Sans', body: 'Hanken Grotesk' \}/.test(ooxml), 'the PPTX sets headings in Public Sans and body in Hanken Grotesk')
  return out
}

/** Font findings in the built app: every font list in its CSS and JS, and no font files but the two. */
export function checkBundleFonts(dist) {
  const out = []
  const assets = join(dist, 'assets')
  if (!existsSync(assets)) return out
  for (const name of readdirSync(assets)) {
    if (/\.(woff2?|ttf|otf|eot|fntdata)$/i.test(name) &&!/^(public-sans|hanken-grotesk)-/i.test(name)) {
      out.push({ file: `${rel(dist)}/assets/${name}`, line: 0, rule: 'font', msg: 'a font file other than Public Sans or Hanken Grotesk' })
    }
    if (/\.(css|js)$/.test(name)) {
      const text = readFileSync(join(assets, name), 'utf8')
      // Built files are one long line: report the family, not the line.
      for (const f of checkFonts(`${rel(dist)}/assets/${name}`, text.replace(/([;{}])/g, '$1\n'))) out.push({ ...f, line: 0 })
    }
  }
  return out
}

/** Findings for an export file: palette colours only, radius and weight rules (300–700). */
export function checkExport(file, text) {
  const out = []
  text.split(/\r?\n/).forEach((line, i) => {
    const hit = (rule, msg) => out.push({ file, line: i + 1, rule, msg })
    for (const m of line.matchAll(/(?<![\w&/#-])#([0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/g)) {
      const hex = m[1].length === 3 ? m[1].split('').map((c) => c + c).join('') : m[1]
      if (!PRD_PALETTE.has(`#${hex.toUpperCase()}`)) hit('export-colour', `#${m[1]} is not a PointZero palette colour`)
    }
    // PPTX colours are written without '#'
    for (const m of line.matchAll(/\b(?:color|fill|lineColor|fontColor|bgColor)\s*:\s*['"]([0-9a-fA-F]{6})['"]/g)) {
      if (!PRD_PALETTE.has(`#${m[1].toUpperCase()}`)) hit('export-colour', `${m[1]} is not a PointZero palette colour`)
    }
    for (const m of line.matchAll(/font-?weight\s*:\s*['"]?(\d{3}|bold(?:er)?)/gi)) {
      const n = /^bold/i.test(m[1]) ? 700 : Number(m[1])
      if (n > 700 || n < 300) hit('weight', `${m[0]}: weight is 300–700`)
    }
    for (const m of line.matchAll(/border-radius\s*:\s*([\d.]+)(px|%)?/gi)) {
      const v = Number(m[1])
      if (m[2] === '%' ? v > 0 : v > 4) hit('radius', `${m[0]}: radius is 0, 2, 3 or 4 px`)
    }
    for (const m of line.matchAll(/\b(rx|ry|rectRadius)\s*[=:]\s*['"]?([\d.]+)/g)) {
      if (Number(m[2]) > 4) hit('radius', `${m[0]}: radius is 0, 2, 3 or 4 px`)
    }
    if (/<circle\b/.test(line)) hit('radius', '<circle>: shapes have corners of 0–4 px')
  })
  return out
}

// Bold (700) joined the options (user, 2026-12-04: "increase the font weight options to Bold").
const ALLOWED_WEIGHTS = new Set([300, 400, 500, 600, 700])

/** Rule findings for one file's text. Pure; exported for tests. */
export function checkSource(file, text, { legacy = false, tokens = false } = {}) {
  const out = []
  const lines = text.split('\n')
  const hit = (rule, i, msg) => out.push({ file, line: i + 1, rule, msg })

  lines.forEach((line, i) => {
    // Dark mode: never, legacy or not.
    if (/prefers-color-scheme/.test(line)) hit('dark-mode', i, 'prefers-color-scheme')
    if (/(^|[\s"'`])dark:[a-z]/.test(line)) hit('dark-mode', i, 'dark: variant')
    if (/data-theme/.test(line)) hit('dark-mode', i, 'data-theme')
    if (/(?<!prefers-)color-scheme\s*:(?!\s*light\b)/i.test(line) || /name="color-scheme"\s+content="(?!light")/.test(line)) hit('dark-mode', i, 'color-scheme other than light')

    if (legacy) return

    // Colour
    if (!tokens) {
      for (const m of line.matchAll(/(?<![\w&/#-])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})\b/g)) hit('colour', i, `literal colour ${m[0]}`)
      if (/\b(?:rgba?|hsla?)\(/.test(line)) hit('colour', i, 'literal rgb()/hsl() colour')
      for (const m of line.matchAll(new RegExp(`\\b(?:${UTIL})-(?:${PALETTE})(?:-\\d{2,3})?(?:\\/[\\d.\\[\\]]+)?\\b`, 'g'))) {
        hit('colour', i, `Tailwind palette class ${m[0]}; use a token class`)
      }
    }

    // Text size: nothing below 14 px (user rule, 2026-12-03).
    for (const m of line.matchAll(/(?<![\w-])(?:[a-z]+:)*text-(xs|\[(\d+(?:\.\d+)?)px\])(?![\w-])/g)) {
      if (m[1] === 'xs' || Number(m[2]) < 14) hit('text size', i, `${m[0]}: text is 14 px or more; use text-caption (14 px) or text-body`)
    }
    for (const m of line.matchAll(/font-size\s*:\s*(\d+(?:\.\d+)?)px/g)) {
      if (Number(m[1]) < 14) hit('text size', i, `${m[0]}: text is 14 px or more`)
    }
    for (const m of line.matchAll(/--text-([a-z0-9-]+?)\s*:\s*(\d+(?:\.\d+)?)px/g)) {
      // Named exceptions: starter chips 13 px (the 10 px eyebrow was retired
      // 2026-12-09); the project cards' metric labels 12 px (user, 2026-12-09);
      // the source-file link 11 px bold (user, 2026-12-10).
      const fixed = { chip: 13, 'card-label': 12, 'source-link': 11 }[m[1]]
      if (fixed != null ? Number(m[2]) !== fixed : Number(m[2]) < 14) hit('text size', i, `${m[0]}: text is 14 px or more`)
    }

    // No thick or coloured left border (user rule, 2026-12-02: "AI slop").
    for (const m of line.matchAll(/(?<![\w-])(?:[a-z]+:)*border-l-(?:[2-9]\d*|\[[^\]]+\]|(?!transparent\b|line\b|0\b)[a-z][a-z-]*)\b/g)) {
      hit('left rule', i, `${m[0]}: no thick or coloured left border; use a full border, a tint or an icon`)
    }

    // Radius
    for (const m of line.matchAll(/\brounded(?:-[trblse]{1,2})?-(full|\[[^\]]+\])/g)) {
      const v = m[1]
      const px = v === 'full' ? Infinity : parsePx(v.slice(1, -1))
      if (!ALLOWED_RADIUS_PX.has(px)) hit('radius', i, `${m[0]}: ${RADIUS_MSG}`)
    }
    for (const m of line.matchAll(/border-?[a-z-]*radius\s*:\s*([^;}{]+)/gi)) {
      for (const part of m[1].trim().split(/\s+/)) {
        if (part.startsWith('var(') || part === '0') continue
        const px = parsePx(part.replace(/[,'"]/g, ''))
        if (!ALLOWED_RADIUS_PX.has(px)) hit('radius', i, `${m[0].trim()}: ${RADIUS_MSG}`)
      }
    }
    if (tokens) {
      for (const m of line.matchAll(/--radius-([\w-]+)\s*:\s*([^;]+);/g)) {
        // --radius-pill is the one named exception (user, 2026-12-02): chips and badges are round.
        if (m[1] === 'pill') continue
        if (!ALLOWED_RADIUS_PX.has(parsePx(m[2].trim()))) hit('radius', i, `${m[0]}: ${RADIUS_MSG}`)
      }
    }

    // Weight
    for (const m of line.matchAll(/\bfont-\[(\d+)\]/g)) if (!ALLOWED_WEIGHTS.has(Number(m[1]))) hit('weight', i, `${m[0]}: weight is 300–700`)
    if (!tokens) for (const m of line.matchAll(/\bfont-(extrabold|black|thin|extralight)\b/g)) hit('weight', i, `${m[0]}: weight is light, normal, medium, semibold or bold`)
    for (const m of line.matchAll(/font-?weight[\w-]*\s*:\s*['"]?([\w-]+)/gi)) {
      const w = m[1].toLowerCase()
      const n = w === 'bold' || w === 'bolder' ? 700 : w === 'normal' ? 400 : w === 'lighter' ? 100 : Number(w)
      if (/^var/.test(w) || w === 'inherit') continue
      if (!ALLOWED_WEIGHTS.has(n)) hit('weight', i, `${m[0]}: weight is 300–700`)
    }
  })
  return out
}

function parsePx(v) {
  const s = String(v).trim()
  if (s === '0') return 0
  const px = s.match(/^(\d+(?:\.\d+)?)px$/)
  if (px) return Number(px[1])
  const num = s.match(/^(\d+(?:\.\d+)?)$/)          // inline style numbers are px
  if (num) return Number(num[1])
  return NaN                                        // %, rem, em … are refused
}

// ── Contrast ────────────────────────────────────────────────────────────────

export function tokenColours(css) {
  const out = {}
  for (const m of css.matchAll(/--color-([\w-]+)\s*:\s*(#[0-9a-fA-F]{6})\b/g)) out[m[1]] = m[2]
  return out
}

function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function contrast(a, b) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}

/** The pairs the components actually use: [foreground, background, minimum, where]. */
export const PAIRS = [
  ...['page', 'subtle', 'primary-tint', 'copilot-tint', 'copilot-soft', 'build-tint', 'validate-tint', 'park-tint', 'drop-tint', 'provisional-tint', 'success-tint', 'warning-tint', 'error-tint', 'info-tint']
    .map((bg) => ['ink', bg, 4.5, 'body text']),
  ...['page', 'subtle', 'canvas', 'primary-tint', 'copilot-tint', 'copilot-soft', 'build-tint', 'validate-tint', 'park-tint', 'drop-tint', 'provisional-tint']
    .map((bg) => ['ink-soft', bg, 4.5, 'secondary text']),
  ...['primary', 'primary-hover', 'primary-pressed', 'copilot', 'build'].map((bg) => ['page', bg, 4.5, 'white text on a fill']),
  // White on the filled-button colour. #008AAF (user, 2026-12-09) is 4.0:1, a
  // known exception the user chose; hover and pressed still meet 4.5:1.
  ['page', 'action', 3.95, 'white text on a filled button (user exception)'],
  ...['action-hover', 'action-pressed'].map((bg) => ['page', bg, 4.5, 'white text on a filled button']),
  // The selected tab on the dark bar of a section's parts (user, 2026-12-09): same exception.
  ['page', 'signal', 3.95, 'selected part tab and selected project filter (user exception)'],
  ['primary', 'page', 4.5, 'link text'],
  ['open', 'page', 4.5, 'Open project link'],
  ['ink', 'canvas', 4.5, 'text on the page background'],
  ['primary', 'canvas', 4.5, 'links on the page background'],
  // Section titles are 16 px semibold, not large text, so 4.5:1 (2026-12-09).
  ...['page', 'canvas', 'tray'].map((bg) => ['title', bg, 4.5, 'teal section titles']),
  ['ink-soft', 'page', 4.5, 'placeholder text'],
  ['ink-faint', 'page', 4.5, 'project card labels (white cards only)'],
  // Component library semantic colours (2026-12-09): text on its own tint and on white.
  ...['success', 'warning', 'error', 'info'].flatMap((c) => [[c, 'page', 4.5, `${c} text`], [c, `${c}-tint`, 4.5, `${c} text on its tint`]]),
  ['error-accent', 'page', 3, 'error icons and borders'],
  // Chart series marks on white (3:1, graphics).
  ...[1, 2, 3, 4].map((n) => [`data-${n}`, 'page', 3, `chart series ${n}`]),
  ['data-other', 'page', 3, 'chart Other series'],
  ['primary', 'primary-tint', 4.5, 'selected-row text'],
  ['build', 'build-tint', 4.5, 'BUILD label'],
  ['validate', 'validate-tint', 4.5, 'VALIDATE label'],
  ['copilot', 'copilot-tint', 4.5, 'Copilot label'],
  ['copilot-dark', 'copilot-tint', 4.5, 'Copilot text on tint'],
  // The focus ring on every surface it can sit on (2026-12-09).
  ...['page', 'canvas', 'tray', 'subtle', 'primary-tint', 'copilot-soft', 'copilot-tint', 'bar'].map((bg) => ['focus', bg, 3, 'focus ring']),
  ['page', 'ink', 4.5, 'navigation text on the dark bar'],
  ['page', 'copilot-dark', 4.5, 'Copilot button text, magenta end of its gradient'],
  ['signal', 'bar', 3, 'active navigation marker and logo dot on the dark bar'],
  ['ink-muted', 'ink', 3, 'navigation hover marker on the dark bar'],
  ['ink-muted', 'page', 3, 'control borders'],
  ['drop-accent', 'page', 3, 'error icon and border'],
  ['primary', 'page', 3, 'primary control'],
  // Teammates' name tags (white on their colour) and their avatar outlines on white.
  ...[1, 2, 3, 4, 5, 6].map((n) => ['page', `presence-${n}`, 4.5, 'white name tag on a teammate colour']),
  ...[1, 2, 3, 4, 5, 6].map((n) => [`presence-${n}`, 'page', 3, 'teammate avatar outline']),
  ['claude', 'page', 3, 'Claude mark on white'],
]

export function checkContrast(colours) {
  const out = []
  for (const [fg, bg, min, where] of PAIRS) {
    if (!colours[fg] || !colours[bg]) { out.push({ file: TOKENS, line: 0, rule: 'contrast', msg: `missing token --color-${!colours[fg] ? fg : bg}` }); continue }
    const r = contrast(colours[fg], colours[bg])
    if (r < min) out.push({ file: TOKENS, line: 0, rule: 'contrast', msg: `${fg} on ${bg} (${where}) is ${r.toFixed(2)}:1, needs ${min}:1` })
  }
  return out
}

// ── Run ─────────────────────────────────────────────────────────────────────

function walk(dir, acc = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) { if (name !== '__tests__') walk(p, acc) }
    else if (/\.(jsx?|css|html)$/.test(name)) acc.push(p)
  }
  return acc
}

function main() {
  const files = [...SCAN_DIRS.flatMap((d) => walk(join(ROOT, d))), ...SCAN_FILES.map((f) => join(ROOT, f))]
  const findings = []
  const legacyClean = []
  for (const p of files) {
    const r = rel(p)
    const text = readFileSync(p, 'utf8')
    if (EXPORT_FILES.includes(r)) continue          // checked by checkExport below
    const legacy = isLegacy(r) || r === LEGACY_CSS
    findings.push(...checkSource(r, text, { legacy, tokens: r === TOKENS }))
    if (isLegacy(r) && checkSource(r, text).length === 0) legacyClean.push(r)
  }
  for (const r of LEGACY_FILES) if (!existsSync(join(ROOT, r))) findings.push({ file: 'scripts/pointzero/legacyFiles.mjs', line: 0, rule: 'legacy-list', msg: `${r} no longer exists; take it off the list` })
  for (const r of legacyClean) findings.push({ file: r, line: 0, rule: 'legacy-list', msg: 'follows every rule now; take it off the legacy list' })
  if (LEGACY_FILES.length === 0 && existsSync(join(ROOT, LEGACY_CSS))) findings.push({ file: LEGACY_CSS, line: 0, rule: 'legacy-list', msg: 'no legacy files remain; delete this file' })

  for (const f of EXPORT_FILES) {
    if (existsSync(join(ROOT, f))) findings.push(...checkExport(f, readFileSync(join(ROOT, f), 'utf8')))
  }

  // Typefaces: the UI files, the exports and the daemon's server pages, then each role, then the built app.
  for (const r of [...new Set([...files.map(rel), ...EXPORT_FILES, ...FONT_FILES])]) {
    if (existsSync(join(ROOT, r))) findings.push(...checkFonts(r, readFileSync(join(ROOT, r), 'utf8')))
  }
  findings.push(...checkFontRoles((r) => readFileSync(join(ROOT, r), 'utf8')))
  const dist = join(ROOT, 'dist-pointzero')
  findings.push(...checkBundleFonts(dist))

  const colours = tokenColours(readFileSync(join(ROOT, TOKENS), 'utf8'))
  findings.push(...checkContrast(colours))

  const html = readFileSync(join(ROOT, 'pointzero.html'), 'utf8')
  if (!/<meta name="color-scheme" content="light"/.test(html)) findings.push({ file: 'pointzero.html', line: 0, rule: 'dark-mode', msg: 'missing <meta name="color-scheme" content="light">' })

  console.log(`PointZero design check: ${files.length} files (${LEGACY_FILES.length} legacy, skipped for colour, radius and weight), ${EXPORT_FILES.length} export files, ${PAIRS.length} contrast pairs.`)
  if (findings.length) {
    for (const f of findings) console.error(`  ${f.file}${f.line ? `:${f.line}` : ''}  [${f.rule}] ${f.msg}`)
    console.error(`\nFAIL — ${findings.length} finding(s).`)
    process.exit(1)
  }
  console.log(`PASS — tokens only, radius on the scale, weight 300–700, light only, contrast met, Aptos where installed, else Public Sans and Hanken Grotesk${existsSync(dist) ? ' (built app included)' : ' (no build to scan)'}.`)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
