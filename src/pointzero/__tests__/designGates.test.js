// The design gate (FR-31 and the user's radius and weight rules) and the
// Copilot anchor lint rule (AW-1): each catches what it should and passes
// what it should.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { cwd } from 'node:process'
import { RuleTester } from 'eslint'
import { checkSource, contrast, tokenColours, checkContrast, checkExport } from '../../../scripts/pointzero/check-design.mjs'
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

  it('allows radius 0, 2, 3 and 4 px only', () => {
    expect(rules(`className="rounded-full"`)).toEqual(['radius'])
    expect(rules(`className="rounded-[9px] rounded-t-[4px]"`)).toEqual(['radius'])
    expect(rules(`border-radius: 8px;`)).toEqual(['radius'])
    expect(rules(`style={{ borderRadius: 12 }}`)).toEqual(['radius'])
    expect(rules(`border-radius: 50%;`)).toEqual(['radius'])
    expect(rules(`className="rounded-md rounded-[3px]" border-radius: 4px; border-radius: var(--radius-md);`)).toEqual([])
    expect(rules(`--radius-xl: 12px;`, { tokens: true })).toEqual(['radius'])
  })

  it('allows weights 300 to 600 only', () => {
    expect(rules(`className="font-bold"`)).toEqual(['weight'])
    expect(rules(`style={{ fontWeight: 700 }}`)).toEqual(['weight'])
    expect(rules(`font-weight: bold;`)).toEqual(['weight'])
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
  it('palette colours only, Inter, weight 300–600, radius 0–4, no circles', () => {
    expect(rules(`color: #231F20; background:#e8f6f7; fill: '006E74'`)).toEqual([])
    expect(rules(`color: #6366f1`)).toEqual(['export-colour'])
    expect(rules(`{ color: '4f46e5' }`)).toEqual(['export-colour'])
    expect(rules(`{ bold: true }`)).toEqual(['weight'])
    expect(rules(`font-weight: 700`)).toEqual(['weight'])
    expect(rules(`border-radius: 8px; rx="6"`)).toEqual(['radius', 'radius'])
    expect(rules(`<circle r="3"/>`)).toEqual(['radius'])
    expect(rules(`font-family: Georgia, serif`)).toEqual(['font'])
    expect(rules(`font-family: Inter, system-ui`)).toEqual([])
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
