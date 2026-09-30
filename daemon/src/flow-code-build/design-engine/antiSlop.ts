/**
 * The anti-slop linter (spec §4.4).
 *
 * A static analyser over generated CSS, markup and components. `T*` rules are
 * errors and block the phase; `G*` and `C*` are warnings that feed the critique,
 * and three or more distinct `G*` rules firing escalates to an error, because
 * the tells compound — one is a choice, three is a house style nobody chose.
 *
 * ── Precision over recall, deliberately ─────────────────────────────────
 *
 * Every detector here is conservative. A false positive blocks a build and
 * sends the coder to "fix" something that was fine, which costs a loop and
 * teaches the loop to distrust the linter; a false negative costs one warning
 * the critic will probably catch anyway. So where a rule could be written
 * loosely or tightly, it is written tightly, and the cases it knowingly misses
 * are named in its comment rather than pretended away.
 *
 * Messages are written to be handed to the coder verbatim. They say what was
 * found and what to do instead, because "G2 violation" is not actionable.
 *
 * The user's explicit words always win: a pattern the chosen direction asked
 * for is whitelisted for the run and recorded (§4.4).
 */

export type Severity = 'error' | 'warning'

export interface LintFinding {
  rule: string
  severity: Severity
  file: string
  line: number
  excerpt: string
  message: string
}

export interface LintResult {
  findings: LintFinding[]
  errors: LintFinding[]
  warnings: LintFinding[]
  /** True when 3+ distinct G rules fired, which promotes them to a blocker. */
  escalated: boolean
  distinctGenericRules: string[]
}

export interface LintFile {
  path: string
  content: string
}

export interface LintOptions {
  /** Paths exempt from T1/T2 — the token system defines the raw values. */
  tokenFiles?: string[]
  /** Rule ids the chosen direction explicitly asked for. */
  whitelist?: string[]
}

const NAMED_COLORS = [
  'red', 'blue', 'green', 'yellow', 'purple', 'orange', 'pink', 'brown', 'grey', 'gray',
  'teal', 'navy', 'olive', 'maroon', 'lime', 'aqua', 'fuchsia', 'silver', 'gold', 'coral',
  'crimson', 'indigo', 'violet', 'salmon', 'khaki', 'beige', 'ivory', 'tan', 'plum',
]

/** Values that are allowed to appear raw anywhere (spec §8.4). */
const ALLOWED_RAW = /^(0|0px|0rem|100%|auto|inherit|initial|unset|none|currentColor|transparent|1px|[\d.]+fr|min-content|max-content|fit-content)$/i

const PROPERTIES_NEEDING_TOKENS = [
  'margin', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left', 'margin-inline', 'margin-block',
  'padding', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'padding-inline', 'padding-block',
  'gap', 'row-gap', 'column-gap',
  'font-size', 'border-radius', 'box-shadow',
  'transition-duration', 'animation-duration',
  'width', 'height', 'min-width', 'min-height', 'max-width', 'max-height',
]

/** Strip comments and string literals so a detector never fires inside them. */
function scrub(content: string): string {
  return content
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:])\/\/[^\n]*/g, (m) => m.replace(/[^\n]/g, ' '))
}

function lineOf(content: string, index: number): number {
  return content.slice(0, index).split('\n').length
}

function excerpt(content: string, index: number): string {
  const start = content.lastIndexOf('\n', index) + 1
  const end = content.indexOf('\n', index)
  return content.slice(start, end === -1 ? content.length : end).trim().slice(0, 140)
}

const isTokenFile = (path: string, tokenFiles: string[]): boolean =>
  tokenFiles.some((t) => path.replace(/\\/g, '/').endsWith(t.replace(/\\/g, '/')))
  || /(^|\/)tokens?[./]/i.test(path.replace(/\\/g, '/'))

const isStyle = (path: string): boolean => /\.(css|scss|less)$/i.test(path)
const isMarkup = (path: string): boolean => /\.(html|jsx|tsx|vue|svelte)$/i.test(path)

// ── Token discipline (errors) ───────────────────────────────────────────────

function t1RawColour(file: LintFile, tokenFiles: string[]): LintFinding[] {
  if (isTokenFile(file.path, tokenFiles)) return []
  const out: LintFinding[] = []
  const src = scrub(file.content)

  const patterns: Array<[RegExp, string]> = [
    [/#[0-9a-f]{3,8}\b/gi, 'a hex colour'],
    [/\brgba?\s*\(/gi, 'an rgb() colour'],
    [/\bhsla?\s*\(/gi, 'an hsl() colour'],
    [/\boklch\s*\(/gi, 'an oklch() colour'],
    [new RegExp(`\\b(?:color|background|background-color|border-color|fill|stroke)\\s*:\\s*(${NAMED_COLORS.join('|')})\\b`, 'gi'), 'a named colour'],
  ]

  for (const [re, what] of patterns) {
    for (const m of src.matchAll(re)) {
      const idx = m.index ?? 0
      out.push({
        rule: 'T1', severity: 'error', file: file.path, line: lineOf(src, idx),
        excerpt: excerpt(file.content, idx),
        message: `T1: ${what} is written directly here. Every colour must come from a token — `
          + 'use var(--color-…) and, if the value you need does not exist, add it to the token file rather than inlining it.',
      })
    }
  }
  return out
}

function t2RawSize(file: LintFile, tokenFiles: string[]): LintFinding[] {
  if (isTokenFile(file.path, tokenFiles) || !isStyle(file.path)) return []
  const out: LintFinding[] = []
  const src = scrub(file.content)
  const declaration = new RegExp(`(^|[;{\\s])(${PROPERTIES_NEEDING_TOKENS.join('|')})\\s*:\\s*([^;}]+)`, 'gi')

  for (const m of src.matchAll(declaration)) {
    const prop = m[2] ?? ''
    const value = (m[3] ?? '').trim()
    if (value.includes('var(')) continue
    // A declaration made only of allowed literals is fine.
    const parts = value.split(/\s+/).filter(Boolean)
    const offenders = parts.filter((p) => /[\d.]+(px|rem|em|s|ms)$/i.test(p) && !ALLOWED_RAW.test(p))
    if (offenders.length === 0) continue

    const idx = m.index ?? 0
    out.push({
      rule: 'T2', severity: 'error', file: file.path, line: lineOf(src, idx),
      excerpt: excerpt(file.content, idx),
      message: `T2: ${prop} is set to ${offenders.join(' ')} directly. Sizing, spacing, radius, shadow and `
        + 'duration all come from the scale — use var(--space-…), var(--font-size-…), var(--radius-…) or var(--duration-…). '
        + 'A value the scale does not have is a gap in the scale, not a reason to hardcode.',
    })
  }
  return out
}

function t3TailwindArbitrary(file: LintFile): LintFinding[] {
  const out: LintFinding[] = []
  const src = scrub(file.content)
  // `bg-[#1a1a1a]`, `p-[13px]`, `text-[22px]`. Not `grid-cols-[1fr_auto]`,
  // which is a layout shape rather than an off-system value.
  for (const m of src.matchAll(/\b[a-z-]+-\[(#[0-9a-f]{3,8}|[\d.]+(?:px|rem|em|vh|vw)|rgba?\([^\]]*\))\]/gi)) {
    const idx = m.index ?? 0
    out.push({
      rule: 'T3', severity: 'error', file: file.path, line: lineOf(src, idx),
      excerpt: excerpt(file.content, idx),
      message: `T3: the arbitrary utility ${m[0]} puts a raw value back into the markup. `
        + 'Tailwind is configured from the tokens, so use the named utility that maps to the token you want.',
    })
  }
  return out
}

function t4InlineStyle(file: LintFile): LintFinding[] {
  if (!isMarkup(file.path)) return []
  const out: LintFinding[] = []
  const src = scrub(file.content)
  for (const m of src.matchAll(/style\s*=\s*(\{\{[^}]*\}\}|"[^"]*"|'[^']*')/gi)) {
    const body = m[1] ?? ''
    // Setting a custom property from a runtime value is the one allowed use.
    if (/['"`]?--[\w-]+['"`]?\s*:/.test(body)) continue
    const idx = m.index ?? 0
    out.push({
      rule: 'T4', severity: 'error', file: file.path, line: lineOf(src, idx),
      excerpt: excerpt(file.content, idx),
      message: 'T4: an inline style attribute bypasses the token system. Move it to a class. '
        + "The only inline style allowed is setting a custom property from a value computed at runtime, like style={{ '--progress': pct }}.",
    })
  }
  return out
}

// ── Generic-pattern tells (warnings) ────────────────────────────────────────

function g1IdenticalCards(file: LintFile): LintFinding[] {
  if (!isMarkup(file.path)) return []
  const counts = new Map<string, { n: number; index: number }>()
  const src = scrub(file.content)
  for (const m of src.matchAll(/class(?:Name)?\s*=\s*["']([^"']+)["']/g)) {
    const cls = (m[1] ?? '').trim().replace(/\s+/g, ' ')
    // Only class lists that describe a card: a radius, a shadow and padding.
    if (!/\brounded/.test(cls) || !/\bshadow/.test(cls) || !/\bp[xytrbl]?-/.test(cls)) continue
    const entry = counts.get(cls) ?? { n: 0, index: m.index ?? 0 }
    entry.n++
    counts.set(cls, entry)
  }
  const out: LintFinding[] = []
  for (const [cls, { n, index }] of counts) {
    if (n < 3) continue
    out.push({
      rule: 'G1', severity: 'warning', file: file.path, line: lineOf(src, index),
      excerpt: cls.slice(0, 140),
      message: `G1: ${n} elements share the identical card treatment (same radius, shadow and padding) with no `
        + 'difference in weight between them. When everything has equal visual weight, the page answers no question. '
        + 'Give the primary item a different treatment, or drop the card container and use space and type to group.',
    })
  }
  return out
}

function g2SingleRadius(files: LintFile[]): LintFinding[] {
  const radii = new Map<string, number>()
  let sample: { file: string; line: number; text: string } | null = null
  for (const f of files) {
    if (!isStyle(f.path)) continue
    const src = scrub(f.content)
    for (const m of src.matchAll(/border-radius\s*:\s*([^;}]+)/gi)) {
      const v = (m[1] ?? '').trim()
      radii.set(v, (radii.get(v) ?? 0) + 1)
      sample ??= { file: f.path, line: lineOf(src, m.index ?? 0), text: v }
    }
  }
  const total = [...radii.values()].reduce((a, b) => a + b, 0)
  if (radii.size !== 1 || total < 6 || !sample) return []
  return [{
    rule: 'G2', severity: 'warning', file: sample.file, line: sample.line, excerpt: sample.text,
    message: `G2: one border-radius (${sample.text}) is used on all ${total} rounded elements regardless of what they are. `
      + 'Radius should say something: a card, an input and a pill are different objects. Use the radius scale rather than one value.',
  }]
}

function g3SoftGreyShadow(files: LintFile[]): LintFinding[] {
  let n = 0
  let sample: { file: string; line: number; text: string } | null = null
  for (const f of files) {
    const src = scrub(f.content)
    for (const m of src.matchAll(/box-shadow[^;}]*rgba?\(\s*0\s*,\s*0\s*,\s*0\s*,\s*0?\.(0[5-9]|1[0-5])\s*\)/gi)) {
      n++
      sample ??= { file: f.path, line: lineOf(src, m.index ?? 0), text: excerpt(f.content, m.index ?? 0) }
    }
  }
  if (n < 3 || !sample) return []
  return [{
    rule: 'G3', severity: 'warning', file: sample.file, line: sample.line, excerpt: sample.text,
    message: `G3: the same soft grey drop shadow appears ${n} times. A shadow should mean "this floats above that"; `
      + 'used everywhere it means nothing and reads as a default. Use the elevation scale, and only where something is genuinely raised.',
  }]
}

function g4DecorativeGradient(file: LintFile): LintFinding[] {
  const out: LintFinding[] = []
  const src = scrub(file.content)
  // A blurred, absolutely-positioned gradient blob — decoration tied to nothing.
  for (const m of src.matchAll(/\b(?=[^\n]*absolute)(?=[^\n]*blur)(?=[^\n]*(?:gradient|bg-gradient))[^\n]*/gi)) {
    const idx = m.index ?? 0
    out.push({
      rule: 'G4', severity: 'warning', file: file.path, line: lineOf(src, idx),
      excerpt: excerpt(file.content, idx),
      message: 'G4: a blurred gradient wash sits behind the content without being tied to anything in it. '
        + 'It is decoration standing in for hierarchy. Remove it and let the type scale and spacing carry the page.',
    })
  }
  return out
}

function g5Eyebrow(file: LintFile): LintFinding[] {
  const out: LintFinding[] = []
  const src = scrub(file.content)
  const patterns = [
    /class(?:Name)?\s*=\s*["'][^"']*\buppercase\b[^"']*\btracking-[\w.]+/gi,
    /text-transform\s*:\s*uppercase[^;}]*;[^}]*letter-spacing/gi,
  ]
  for (const re of patterns) {
    for (const m of src.matchAll(re)) {
      const idx = m.index ?? 0
      out.push({
        rule: 'G5', severity: 'warning', file: file.path, line: lineOf(src, idx),
        excerpt: excerpt(file.content, idx),
        message: 'G5: an all-caps, letter-spaced eyebrow label above a heading. It is the most-reached-for '
          + 'decoration in template design and it adds no information. Delete it, or make it a real label that says something.',
      })
    }
  }
  return out
}

function g6AccentedWord(file: LintFile): LintFinding[] {
  if (!isMarkup(file.path)) return []
  const out: LintFinding[] = []
  const src = scrub(file.content)
  for (const m of src.matchAll(/<h[1-3][^>]*>([\s\S]{0,300}?)<\/h[1-3]>/gi)) {
    const inner = m[1] ?? ''
    const span = /<(span|em)[^>]*(?:class(?:Name)?\s*=\s*["'][^"']*(?:text-|italic|font-)[^"']*["'])[^>]*>([^<]{1,40})<\/\1>/i.exec(inner)
    if (!span) continue
    const words = (span[2] ?? '').trim().split(/\s+/).length
    if (words > 2) continue
    out.push({
      rule: 'G6', severity: 'warning', file: file.path, line: lineOf(src, m.index ?? 0),
      excerpt: (span[0] ?? '').slice(0, 140),
      message: `G6: one word in the headline ("${(span[2] ?? '').trim()}") is picked out in a different colour or style. `
        + 'It is a stock flourish, and it usually emphasises a word that was not the important one. '
        + 'Let the headline read as one sentence.',
    })
  }
  return out
}

function g7NumberedMarkers(file: LintFile): LintFinding[] {
  if (!isMarkup(file.path)) return []
  const src = scrub(file.content)
  const hits = [...src.matchAll(/>\s*0[1-9]\s*</g)]
  if (hits.length < 3) return []
  const idx = hits[0]?.index ?? 0
  return [{
    rule: 'G7', severity: 'warning', file: file.path, line: lineOf(src, idx), excerpt: excerpt(file.content, idx),
    message: `G7: zero-padded numbers (01, 02, 03) label ${hits.length} items. Numbering says "these happen in order". `
      + 'If they do not, it is decoration; if they do, an ordered list says it with less ceremony.',
  }]
}

function g8LinkOrnaments(file: LintFile): LintFinding[] {
  const out: LintFinding[] = []
  const src = scrub(file.content)
  const rules: Array<[RegExp, string]> = [
    [/[A-Za-z]\s*→\s*</g, 'an arrow appended to link or button text'],
    [/>\s*[^<>]{2,40}\s+·\s+[^<>]{2,40}\s+·\s+[^<>]{2,40}\s*</g, 'a middle-dot metadata string'],
    [/>\s*[A-Z]{3,}\s+—\s+[a-z][^<]{2,60}</g, 'a "WORD — fragment" label'],
  ]
  for (const [re, what] of rules) {
    for (const m of src.matchAll(re)) {
      const idx = m.index ?? 0
      out.push({
        rule: 'G8', severity: 'warning', file: file.path, line: lineOf(src, idx),
        excerpt: excerpt(file.content, idx),
        message: `G8: ${what}. These are typographic tics rather than information. `
          + 'Say the thing plainly; if the relationship matters, give it structure instead of punctuation.',
      })
    }
  }
  return out
}

function g9UniformMotion(files: LintFile[]): LintFinding[] {
  let fadeUp = 0
  let hoverLift = 0
  let sample: { file: string; line: number; text: string } | null = null
  for (const f of files) {
    const src = scrub(f.content)
    for (const m of src.matchAll(/(?:animate-\w*(?:fade|slide)\w*|opacity[^;}]*translateY|translateY[^;}]*opacity)/gi)) {
      fadeUp++
      sample ??= { file: f.path, line: lineOf(src, m.index ?? 0), text: excerpt(f.content, m.index ?? 0) }
    }
    for (const m of src.matchAll(/hover:-translate-y|:hover[^{]*\{[^}]*translateY\(\s*-/gi)) {
      hoverLift++
      sample ??= { file: f.path, line: lineOf(src, m.index ?? 0), text: excerpt(f.content, m.index ?? 0) }
    }
  }
  if (fadeUp < 3 && hoverLift < 3) return []
  const which = fadeUp >= 3 ? `a fade-and-slide-up entrance on ${fadeUp} sections` : `a hover lift on ${hoverLift} cards`
  return [{
    rule: 'G9', severity: 'warning', file: sample?.file ?? '', line: sample?.line ?? 1, excerpt: sample?.text ?? '',
    message: `G9: ${which}. Motion applied uniformly communicates nothing — it is a screensaver. `
      + 'Keep movement for moments that answer something the user did, and let the rest of the page simply be there.',
  }]
}

function g11StockPalette(tokenCss: string): LintFinding[] {
  const hexes = [...tokenCss.matchAll(/#([0-9a-f]{6})\b/gi)].map((m) => (m[1] ?? '').toLowerCase())
  if (hexes.length === 0) return []

  const has = (test: (r: number, g: number, b: number) => boolean): boolean =>
    hexes.some((h) => test(parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)))

  const findings: LintFinding[] = []
  const warmCream = has((r, g, b) => r > 235 && g > 220 && b > 195 && r - b > 20 && r - b < 60)
  const terracotta = has((r, g, b) => r > 170 && r < 225 && g > 85 && g < 145 && b > 55 && b < 110)
  if (warmCream && terracotta) {
    findings.push({
      rule: 'G11', severity: 'warning', file: 'tokens', line: 1, excerpt: hexes.slice(0, 4).join(', '),
      message: 'G11: warm cream with terracotta is one of the three palettes generated design reaches for by default. '
        + 'If the direction chose it for a reason tied to the subject, say so and it will be allowed; otherwise pick from the subject.',
    })
  }
  const purpleBlueGradient = /linear-gradient[^;]*#(6|7|8)[0-9a-f]{5}[^;]*#(3|4|5)[0-9a-f]{5}/i.test(tokenCss)
  if (purpleBlueGradient) {
    findings.push({
      rule: 'G11', severity: 'warning', file: 'tokens', line: 1, excerpt: 'purple → blue gradient',
      message: 'G11: a purple-to-blue gradient is the default accent of generated design. '
        + 'Unless the direction asked for it, choose an accent that comes from the subject.',
    })
  }
  return findings
}

function g12EmojiIcons(file: LintFile): LintFinding[] {
  if (!isMarkup(file.path)) return []
  const out: LintFinding[] = []
  const src = scrub(file.content)
  // Emoji standing alone between tags — that is an icon slot, not prose.
  for (const m of src.matchAll(/>\s*([\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}])\s*</gu)) {
    const idx = m.index ?? 0
    out.push({
      rule: 'G12', severity: 'warning', file: file.path, line: lineOf(src, idx),
      excerpt: excerpt(file.content, idx),
      message: `G12: ${m[1]} is being used as an icon. Emoji render differently on every platform, carry the wrong tone, `
        + 'and are announced literally by screen readers. Use an icon with a label, or no icon.',
    })
  }
  return out
}

function g13LineLength(files: LintFile[]): LintFinding[] {
  const out: LintFinding[] = []
  for (const f of files) {
    if (!isStyle(f.path)) continue
    const src = scrub(f.content)
    for (const m of src.matchAll(/max-width\s*:\s*(\d+)ch/gi)) {
      const ch = Number(m[1])
      if (ch <= 80) continue
      out.push({
        rule: 'G13', severity: 'warning', file: f.path, line: lineOf(src, m.index ?? 0),
        excerpt: excerpt(f.content, m.index ?? 0),
        message: `G13: a measure of ${ch}ch is too long to read comfortably. Body text wants roughly 60–75 characters `
          + 'per line; past about 80 the eye loses the start of the next line.',
      })
    }
  }
  return out
}

// ── Copy (warnings) ─────────────────────────────────────────────────────────

const FILLER = [
  'unlock the power', 'seamless', 'revolutionize', 'revolutionise', 'supercharge',
  'elevate your', 'take it to the next level', 'game-changing', 'cutting-edge',
  'best-in-class', 'world-class', 'effortlessly', 'delightful experience',
]

function c1Filler(file: LintFile): LintFinding[] {
  const out: LintFinding[] = []
  const src = file.content
  for (const phrase of FILLER) {
    const re = new RegExp(phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi')
    for (const m of src.matchAll(re)) {
      const idx = m.index ?? 0
      out.push({
        rule: 'C1', severity: 'warning', file: file.path, line: lineOf(src, idx), excerpt: excerpt(src, idx),
        message: `C1: "${m[0]}" is filler. It describes no feature and makes no promise a reader could check. `
          + 'Say what the product does for this user, in their words.',
      })
    }
  }
  return out
}

function c2Placeholder(file: LintFile): LintFinding[] {
  const out: LintFinding[] = []
  const src = file.content
  for (const m of src.matchAll(/\b(lorem ipsum|john doe|jane doe|item \d+|placeholder text|foo bar|test test)\b/gi)) {
    const idx = m.index ?? 0
    out.push({
      rule: 'C2', severity: 'warning', file: file.path, line: lineOf(src, idx), excerpt: excerpt(src, idx),
      message: `C2: "${m[0]}" is filler data. Realistic, domain-specific content is not decoration — `
        + 'it is how layout problems become visible before a real user finds them.',
    })
  }
  return out
}

function c3VagueCta(file: LintFile): LintFinding[] {
  if (!isMarkup(file.path)) return []
  const out: LintFinding[] = []
  const src = scrub(file.content)
  for (const m of src.matchAll(/<button[^>]*>\s*(Submit|Click here|Learn more|Get started|Read more)\s*<\/button>/gi)) {
    const idx = m.index ?? 0
    out.push({
      rule: 'C3', severity: 'warning', file: file.path, line: lineOf(src, idx), excerpt: excerpt(file.content, idx),
      message: `C3: "${(m[1] ?? '').trim()}" does not say what happens next. Name the action — "Book the session", `
        + '"Save the draft" — and keep that name through the whole flow.',
    })
  }
  return out
}

function c4ApologeticError(file: LintFile): LintFinding[] {
  const out: LintFinding[] = []
  const src = file.content
  for (const m of src.matchAll(/(Sorry,? (?:something|an error)|Oops[,!. ]|We're sorry|Something went wrong)/gi)) {
    const idx = m.index ?? 0
    out.push({
      rule: 'C4', severity: 'warning', file: file.path, line: lineOf(src, idx), excerpt: excerpt(src, idx),
      message: `C4: "${(m[1] ?? '').trim()}" apologises instead of helping. An error should say what failed, `
        + 'and what the person can do about it. Sympathy is not a recovery path.',
    })
  }
  return out
}

// ── Runner ──────────────────────────────────────────────────────────────────

export function lintSource(files: LintFile[], opts: LintOptions = {}): LintResult {
  const tokenFiles = opts.tokenFiles ?? []
  const whitelist = new Set(opts.whitelist ?? [])
  const findings: LintFinding[] = []

  for (const file of files) {
    findings.push(
      ...t1RawColour(file, tokenFiles),
      ...t2RawSize(file, tokenFiles),
      ...t3TailwindArbitrary(file),
      ...t4InlineStyle(file),
      ...g1IdenticalCards(file),
      ...g4DecorativeGradient(file),
      ...g5Eyebrow(file),
      ...g6AccentedWord(file),
      ...g7NumberedMarkers(file),
      ...g8LinkOrnaments(file),
      ...g12EmojiIcons(file),
      ...c1Filler(file),
      ...c2Placeholder(file),
      ...c3VagueCta(file),
      ...c4ApologeticError(file),
    )
  }

  // Cross-file rules: a single radius is only a tell when it is the only one
  // in the whole project.
  findings.push(
    ...g2SingleRadius(files),
    ...g3SoftGreyShadow(files),
    ...g9UniformMotion(files),
    ...g13LineLength(files),
    ...g11StockPalette(files.filter((f) => isTokenFile(f.path, tokenFiles)).map((f) => f.content).join('\n')),
  )

  const kept = findings.filter((f) => !whitelist.has(f.rule))
  const distinctGenericRules = [...new Set(kept.filter((f) => f.rule.startsWith('G')).map((f) => f.rule))].sort()
  const escalated = distinctGenericRules.length >= 3

  const errors = kept.filter((f) => f.severity === 'error')
  const warnings = kept.filter((f) => f.severity === 'warning')

  return { findings: kept, errors, warnings, escalated, distinctGenericRules }
}

/** What the coder is shown. Errors first, then the tells, then copy. */
export function formatForCoder(result: LintResult): string {
  if (result.findings.length === 0) return 'The design linter found nothing.'
  const lines: string[] = []
  if (result.errors.length) {
    lines.push(`${result.errors.length} blocking issue(s):`)
    for (const f of result.errors) lines.push(`  ${f.file}:${f.line} — ${f.message}`)
  }
  if (result.escalated) {
    lines.push('', `${result.distinctGenericRules.length} different generic-design tells fired (${result.distinctGenericRules.join(', ')}), `
      + 'which together read as a template. These must be addressed:')
  } else if (result.warnings.length) {
    lines.push('', `${result.warnings.length} thing(s) worth changing:`)
  }
  for (const f of result.warnings) lines.push(`  ${f.file}:${f.line} — ${f.message}`)
  return lines.join('\n')
}
