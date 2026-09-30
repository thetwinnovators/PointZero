/**
 * Colour maths for the token compiler.
 *
 * Spec §4.3 says failing contrast pairs are "adjusted in OKLCH lightness until
 * they pass". That needs two things this file provides and nothing else in the
 * repo does: a real OKLab round trip, and WCAG contrast.
 *
 * Why OKLCH rather than HSL, which would be a tenth of the code: HSL lightness
 * is not perceptual. Lightening a saturated blue and a saturated yellow by the
 * same HSL amount moves one a little and the other a lot, so a palette fixed in
 * HSL comes back visibly uneven. OKLab was built so that equal steps look
 * equal, which is the whole point when the adjustment is automatic and nobody
 * is looking at each result.
 *
 * Contrast itself is still computed in sRGB relative luminance, because that is
 * what WCAG defines. OKLCH is used to *move* a colour; sRGB luminance is used to
 * decide whether it has moved far enough.
 */

export interface RGB { r: number; g: number; b: number }   // 0–1
export interface OKLCH { l: number; c: number; h: number } // l 0–1, c 0–~0.4, h deg

const clamp01 = (n: number): number => Math.min(1, Math.max(0, n))

export function parseHex(hex: string): RGB | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(hex).trim())
  if (!m) return null
  let h = m[1] as string
  if (h.length === 3) h = h.split('').map((c) => c + c).join('')
  return {
    r: parseInt(h.slice(0, 2), 16) / 255,
    g: parseInt(h.slice(2, 4), 16) / 255,
    b: parseInt(h.slice(4, 6), 16) / 255,
  }
}

export function toHex({ r, g, b }: RGB): string {
  const part = (n: number): string => Math.round(clamp01(n) * 255).toString(16).padStart(2, '0')
  return `#${part(r)}${part(g)}${part(b)}`
}

// ── sRGB transfer function ────────────────────────────────────────────────

const toLinear = (c: number): number =>
  c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4

const fromLinear = (c: number): number =>
  c <= 0.0031308 ? c * 12.92 : 1.055 * (c ** (1 / 2.4)) - 0.055

// ── OKLab (Björn Ottosson's matrices) ─────────────────────────────────────

export function rgbToOklch(rgb: RGB): OKLCH {
  const r = toLinear(rgb.r)
  const g = toLinear(rgb.g)
  const b = toLinear(rgb.b)

  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)

  const L = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s
  const A = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s

  const c = Math.hypot(A, B)
  let h = (Math.atan2(B, A) * 180) / Math.PI
  if (h < 0) h += 360
  return { l: L, c, h }
}

export function oklchToRgb({ l, c, h }: OKLCH): RGB {
  const rad = (h * Math.PI) / 180
  const A = c * Math.cos(rad)
  const B = c * Math.sin(rad)

  const l_ = (l + 0.3963377774 * A + 0.2158037573 * B) ** 3
  const m_ = (l - 0.1055613458 * A - 0.0638541728 * B) ** 3
  const s_ = (l - 0.0894841775 * A - 1.2914855480 * B) ** 3

  return {
    r: clamp01(fromLinear(+4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_)),
    g: clamp01(fromLinear(-1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_)),
    b: clamp01(fromLinear(-0.0041960863 * l_ - 0.7034186147 * m_ + 1.7076147010 * s_)),
  }
}

// ── WCAG contrast ─────────────────────────────────────────────────────────

export function relativeLuminance({ r, g, b }: RGB): number {
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b)
}

export function contrastRatio(a: RGB, b: RGB): number {
  const la = relativeLuminance(a)
  const lb = relativeLuminance(b)
  const [hi, lo] = la > lb ? [la, lb] : [lb, la]
  return (hi + 0.05) / (lo + 0.05)
}

export interface ContrastFix {
  /** The colour after adjustment; equal to the input when nothing was needed. */
  hex: string
  achieved: number
  /** Null when the target could not be reached even at pure black or white. */
  adjustedFrom: string | null
  note: string
}

/**
 * Move `fg` in OKLCH lightness until it meets `target` against `bg`.
 *
 * Direction is chosen by which way there is more room: a foreground on a dark
 * background goes lighter, on a light background darker. Binary search on L,
 * because contrast is monotonic in lightness once the direction is fixed but
 * not linear in it — stepping by a constant either overshoots into near-white
 * or takes fifty iterations.
 *
 * Hue and chroma are left alone. The palette's character lives in those; a fix
 * that quietly desaturated a brand colour to pass a check would be trading the
 * thing the user chose for the thing the checker measures.
 */
export function ensureContrast(fgHex: string, bgHex: string, target: number): ContrastFix {
  const fg = parseHex(fgHex)
  const bg = parseHex(bgHex)
  if (!fg || !bg) {
    return { hex: fgHex, achieved: 0, adjustedFrom: null, note: `could not parse ${!fg ? fgHex : bgHex}` }
  }

  const start = contrastRatio(fg, bg)
  if (start >= target) {
    return { hex: toHex(fg), achieved: round2(start), adjustedFrom: null, note: 'already passes' }
  }

  const base = rgbToOklch(fg)
  const bgLum = relativeLuminance(bg)
  // More headroom towards white on a dark background, towards black on a light.
  const towards = bgLum < 0.5 ? 1 : 0

  let lo = base.l
  let hi = towards
  let best = { rgb: fg, ratio: start, l: base.l }

  // Measured on the *quantised* colour, not the float one. The value that
  // ships is an 8-bit hex, and rounding to it can cost a hundredth of a ratio
  // point — enough to report 4.5 and render 4.48, which is a compliance claim
  // the browser does not honour.
  const quantise = (c: OKLCH): RGB => parseHex(toHex(oklchToRgb(c))) as RGB

  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2
    const candidate = quantise({ ...base, l: mid })
    const ratio = contrastRatio(candidate, bg)
    if (ratio >= target) {
      // Passing: keep it, and try to stay closer to the original.
      best = { rgb: candidate, ratio, l: mid }
      hi = mid
    } else {
      lo = mid
    }
    if (Math.abs(hi - lo) < 0.0005) break
  }

  if (best.ratio < target) {
    // The extreme is the best available. Reported honestly rather than silently
    // returning something that still fails.
    const extreme = quantise({ ...base, l: towards })
    const ratio = contrastRatio(extreme, bg)
    return {
      hex: toHex(extreme),
      achieved: round2(ratio),
      adjustedFrom: toHex(fg),
      note: `could not reach ${target}:1 against ${bgHex}; best possible is ${round2(ratio)}:1`,
    }
  }

  return {
    hex: toHex(best.rgb),
    achieved: round2(best.ratio),
    adjustedFrom: toHex(fg),
    note: `lightness ${round3(base.l)} → ${round3(best.l)} to reach ${target}:1 (got ${round2(best.ratio)}:1)`,
  }
}

const round2 = (n: number): number => Math.round(n * 100) / 100
const round3 = (n: number): number => Math.round(n * 1000) / 1000

/** A readable text colour for a background, when the palette offers none. */
export function readableOn(bgHex: string): string {
  const bg = parseHex(bgHex)
  if (!bg) return '#000000'
  return relativeLuminance(bg) > 0.4 ? '#101014' : '#f7f7f8'
}
