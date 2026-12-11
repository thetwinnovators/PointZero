// The design gate (FR-31 and the user's radius and weight rules) and the
// Copilot anchor lint rule (AW-1): each catches what it should and passes
// what it should.
import { describe, it, expect } from 'vitest'
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { tmpdir } from 'node:os'
import { cwd } from 'node:process'
import { RuleTester } from 'eslint'
import { checkSource, contrast, tokenColours, checkContrast, checkExport, checkFonts, checkFontRoles, checkBundleFonts } from '../../../scripts/pointzero/check-design.mjs'
import { dropFontFallbacks } from '../../../scripts/pointzero/fontFallbacks.mjs'
import plugin from '../../../scripts/pointzero/eslint-plugin-pointzero.mjs'

const rules = (text, opts) => checkSource('f.jsx', text, opts).map((f) => f.rule)

describe('check-design', () => {
  it('refuses literal colours and palette classes outside the tokens', () => {
    expect(rules(`<div style={{ color: '#fff' }} />`)).toEqual(['colour'])
    expect(rules(`<div style={{ background: 'rgba(0,0,0,.2)' }} />`)).toEqual(['colour'])
    expect(rules(`<p className="text-white/70 bg-slate-100" />`)).toEqual(['colour', 'colour'])
    expect(rules(`<p className="text-ink bg-primary-tint border-line" />`)).toEqual([])
    expect(rules(`<a href="#main">`)).toEqual([])
    expect(rules(`--color-ink: #231F20;`, { tokens: true })).toEqual([])
  })

  it('allows radius on the scale only (8 px is the card radius)', () => {
    expect(rules(`className="rounded-full"`)).toEqual(['radius'])
    expect(rules(`className="rounded-[9px] rounded-t-[4px]"`)).toEqual(['radius'])
    expect(rules(`border-radius: 9px;`)).toEqual(['radius'])
    expect(rules(`style={{ borderRadius: 13 }}`)).toEqual(['radius'])
    expect(rules(`border-radius: 50%;`)).toEqual(['radius'])
    expect(rules(`className="rounded-md rounded-[3px]" border-radius: 4px; border-radius: var(--radius-md);`)).toEqual([])
    expect(rules(`--radius-xl: 13px;`, { tokens: true })).toEqual(['radius'])
  })

  it('allows weights 300 to 700 only', () => {
    expect(rules(`className="font-bold" font-weight: bold; font-weight: 700;`)).toEqual([])
    expect(rules(`className="font-black"`)).toEqual(['weight'])
    expect(rules(`font-weight: 800;`)).toEqual(['weight'])
    expect(rules(`className="font-[800]"`)).toEqual(['weight'])
    expect(rules(`className="font-semibold font-light" font-weight: 500;`)).toEqual([])
  })

  it('refuses any dark mode, even in legacy files', () => {
    const legacy = { legacy: true }
    expect(rules(`@media (prefers-color-scheme: dark) {}`, legacy)).toEqual(['dark-mode'])
    expect(rules(`className="dark:bg-ink"`, legacy)).toEqual(['dark-mode'])
    expect(rules(`<html data-theme="dark">`, legacy)).toEqual(['dark-mode'])
    expect(rules(`color-scheme: dark;`, legacy)).toEqual(['dark-mode'])
    expect(rules(`color-scheme: light;`)).toEqual([])
  })

  it('computes WCAG contrast, and the real tokens pass every pair', () => {
    expect(contrast('#FFFFFF', '#000000')).toBeCloseTo(21, 0)
    expect(contrast('#231F20', '#FFFFFF')).toBeGreaterThan(15)
    const colours = tokenColours(readFileSync(resolve(cwd(), 'src/pointzero/design/tokens.css'), 'utf8'))
    expect(checkContrast(colours)).toEqual([])
    // The PRD's link colour fails as text, which is why links use primary.
    expect(contrast(colours.focus, colours.page)).toBeLessThan(4.5)
  })
})

RuleTester.describe = describe
RuleTester.it = it
RuleTester.itOnly = it.only
describe('export rules', () => {
  const rules = (t) => checkExport('x.js', t).map((f) => f.rule)
  it('palette colours only, weight 300–700, radius 0–4, no circles', () => {
    expect(rules(`color: #231F20; background:#e8f6f7; fill: '006E74'`)).toEqual([])
    expect(rules(`color: #6366f1`)).toEqual(['export-colour'])
    expect(rules(`{ color: '4f46e5' }`)).toEqual(['export-colour'])
    expect(rules(`{ bold: true } font-weight: 700`)).toEqual([])
    expect(rules(`font-weight: 800`)).toEqual(['weight'])
    expect(rules(`border-radius: 8px; rx="6"`)).toEqual(['radius', 'radius'])
    expect(rules(`<circle r="3"/>`)).toEqual(['radius'])
  })
})

// Typeface correction (2026-12-02): Public Sans and Hanken Grotesk only.
describe('font rules', () => {
  const fonts = (t) => checkFonts('x.js', t).map((f) => f.msg.match(/^"([^"]+)"|^(font-[\w-]+|font-\[[^\]]+\])/)?.slice(1).find(Boolean))
  it('passes the two faces and the generic sans-serif, in every place a font is set', () => {
    expect(fonts(`font-family: 'Hanken Grotesk', sans-serif;`)).toEqual([])
    expect(fonts(`body{font:15px/1.65 "Hanken Grotesk Variable","Hanken Grotesk",sans-serif;}`)).toEqual([])
    expect(fonts(`--font-heading: "Public Sans Variable", sans-serif;`)).toEqual([])
    // Aptos first where the computer has it (user, 2026-12-11).
    expect(fonts(`--font-heading: "Aptos Display", "Aptos", "Public Sans Variable", sans-serif;`)).toEqual([])
    expect(fonts(`<a:latin typeface="Public Sans"/>`)).toEqual([])
    expect(fonts('font-family="${SANS}" font-family:${BODY_STACK}; font-family: var(--font-data);')).toEqual([])
    expect(fonts(`className="font-data font-heading font-brand font-[600]"`)).toEqual([])
  })
  it('fails Inter, Oxanium, JetBrains Mono, system stacks and generic monospace', () => {
    expect(fonts(`font-family: Inter, system-ui, sans-serif;`)).toEqual(['Inter', 'system-ui'])
    expect(fonts(`.n{font:600 11px/1 Oxanium,sans-serif}`)).toEqual(['Oxanium'])
    expect(fonts(`--font-mono: "JetBrains Mono Variable", monospace;`)).toEqual(['JetBrains Mono Variable', 'monospace'])
    expect(fonts(`<a:buFont typeface="Inter"/>`)).toEqual(['Inter'])
    expect(fonts(`const SANS = "Arial, sans-serif"`)).toEqual(['Arial'])
    expect(fonts(`style={{ fontFamily: 'Georgia, serif' }}`)).toEqual(['Georgia', 'serif'])
    expect(fonts(`fontOf({ family = 'Courier New' })`)).toEqual(['Courier New'])
    expect(fonts(`className="font-mono" className="font-serif" className="font-['Inter']"`)).toEqual(['font-mono', 'font-serif', "font-['Inter']"])
  })
  it('reads prose about fonts in comments as prose', () => {
    expect(fonts(`/* no monospace font: font-family: Inter */\n// font-family: Oxanium`)).toEqual([])
  })
  it('each role keeps its face in the app, the PDF and the deck', () => {
    expect(checkFontRoles((r) => readFileSync(resolve(cwd(), r), 'utf8'))).toEqual([])
    const swapped = (r) => {
      const t = readFileSync(resolve(cwd(), r), 'utf8')
      return r.endsWith('tokens.css') ? t.replace('--font-heading: "Aptos Display", "Aptos", "Public Sans Variable"', '--font-heading: "Aptos Display", "Aptos", "Hanken Grotesk Variable"') : t
    }
    expect(checkFontRoles(swapped).map((f) => f.msg)).toEqual(['--font-heading is Aptos Display where installed, else Public Sans'])
  })
  it('scans the built app: its CSS and JS, and its font files', () => {
    const dist = mkdtempSync(join(tmpdir(), 'pz-dist-'))
    try {
      mkdirSync(join(dist, 'assets'))
      writeFileSync(join(dist, 'assets', 'public-sans-latin-wght-normal-abc.woff2'), '')
      writeFileSync(join(dist, 'assets', 'app.css'), 'html{font-family:var(--default-font-family)}code{font-family:var(--font-data)}')
      expect(checkBundleFonts(dist)).toEqual([])
      writeFileSync(join(dist, 'assets', 'inter-latin-wght-normal-abc.woff2'), '')
      writeFileSync(join(dist, 'assets', 'app.css'), 'code{font-family:ui-monospace,monospace}')
      expect(checkBundleFonts(dist).map((f) => f.msg).sort()).toEqual([
        '"monospace": only Aptos, Public Sans and Hanken Grotesk, falling back to sans-serif',
        '"ui-monospace": only Aptos, Public Sans and Hanken Grotesk, falling back to sans-serif',
        'a font file other than Public Sans or Hanken Grotesk',
      ])
    } finally { rmSync(dist, { recursive: true, force: true }) }
  })
  it("the build takes Tailwind's unused system and monospace fallbacks out", () => {
    const css = 'html{font-family:var(--default-font-family,ui-sans-serif, system-ui, sans-serif, "Noto Color Emoji")}code{font-family:var(--default-mono-font-family,ui-monospace, Consolas, monospace);x:1}'
    expect(dropFontFallbacks(css)).toBe('html{font-family:var(--default-font-family)}code{font-family:var(--default-mono-font-family);x:1}')
  })
})

describe('pointzero/require-anchor', () => {
  const tester = new RuleTester({ languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } } })
  {
    tester.run('require-anchor', plugin.rules['require-anchor'], {
      valid: [
        { code: '<button data-pz-id="a.b">x</button>', filename: '/r/src/pointzero/views/x.jsx' },
        { code: '<Button pzId="a.b" />', filename: '/r/src/pointzero/views/x.jsx' },
        { code: '<div className="x">plain</div>', filename: '/r/src/pointzero/views/x.jsx' },
        { code: '<input type="hidden" name="t" />', filename: '/r/src/pointzero/views/x.jsx' },
        { code: '<button data-pz-id={pzId} />', filename: '/r/src/pointzero/design/components/Button.jsx' },
        { code: '<Button pzId={pzId} />', filename: '/r/src/pointzero/views/x.jsx' },
        { code: '<Button pzId={props.pzId} />', filename: '/r/src/pointzero/views/x.jsx' },
      ],
      invalid: [
        { code: '<button>x</button>', filename: '/r/src/pointzero/views/x.jsx', errors: [{ messageId: 'missing' }] },
        { code: '<Link to="/" />', filename: '/r/src/pointzero/views/x.jsx', errors: [{ messageId: 'missing' }] },
        { code: '<div onClick={f} />', filename: '/r/src/pointzero/views/x.jsx', errors: [{ messageId: 'missing' }] },
        { code: '<span role="button" />', filename: '/r/src/pointzero/views/x.jsx', errors: [{ messageId: 'missing' }] },
        { code: '<button data-pz-id={id} />', filename: '/r/src/pointzero/views/x.jsx', errors: [{ messageId: 'literal' }] },
        { code: '<button data-pz-id={`${pzId}.text`} />', filename: '/r/src/pointzero/views/x.jsx', errors: [{ messageId: 'literal' }] },
      ],
    })
  }
})
