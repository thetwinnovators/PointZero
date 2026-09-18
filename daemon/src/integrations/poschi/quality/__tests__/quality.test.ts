// The engineering review: what it may call a finding.
//
// Almost everything this report says is an absence — no tests, no boundary, no
// CI — and an absence is only as good as the files it was read from. So the
// tests here are mostly about that: staleness downgrading confidence, a
// credential never being quoted, and severity staying separate from certainty.

import { describe, it, expect } from 'vitest'
import { analyseQuality, type SourceFile } from '../analyse.js'
import { buildQualityReportHtml } from '../qualityReportHtml.js'
import { renderQualityReportPdf, qualityStrings } from '../qualityPdf.js'

const f = (path: string, text = 'export const x = 1'): SourceFile => ({ path, text })
const META = { root: '/checkout', analysedAt: '2026-09-18T09:00:00.000Z', newest: '2026-09-15T00:00:00.000Z' }

const BASE = [f('src/a.tsx'), f('src/b.ts')]
const find = (r: ReturnType<typeof analyseQuality>, id: string) => r.findings.find((x) => x.id === id)

/** Something the live product is known to have, to test the checkout against. */
const EXPECT_LIVE = [{
  expected: 'an agent error feed function',
  knownFrom: 'the deployed endpoint answers requests',
  pattern: /agent-error-feed/,
}]

describe('tests and CI', () => {
  it('reports no tests as high severity', () => {
    const r = analyseQuality(BASE)
    expect(find(r, 'no-tests')?.severity).toBe('high')
    expect(find(r, 'no-tests')?.isAbsence).toBe(true)
  })

  it('counts tests when they exist, and stops calling it a finding', () => {
    const r = analyseQuality([...BASE, f('src/a.test.ts')])
    expect(find(r, 'no-tests')).toBeUndefined()
    expect(find(r, 'tests')?.severity).toBe('info')
    expect(r.metrics.testFiles).toBe(1)
  })

  it('notices a configured runner with nothing to run', () => {
    const r = analyseQuality(BASE, { pkg: { devDependencies: { vitest: '^2' } } })
    expect(find(r, 'no-tests')?.title).toMatch(/test runner is configured and no tests/)
  })

  // CI with nothing to run is a green tick that means nothing, so it is not the
  // more urgent of the two.
  it('ranks missing CI below missing tests when there are no tests', () => {
    const r = analyseQuality(BASE)
    expect(find(r, 'no-ci')?.severity).toBe('medium')
    const withTests = analyseQuality([...BASE, f('src/a.test.ts')])
    expect(find(withTests, 'no-ci')?.severity).toBe('high')
  })

  it('finds a CI config among non-source paths', () => {
    const r = analyseQuality(BASE, { allPaths: ['.github/workflows/ci.yml'] })
    expect(find(r, 'no-ci')).toBeUndefined()
    expect(r.metrics.hasCi).toBe(true)
  })
})

describe('staleness gates every absence', () => {
  it('downgrades absences to indicated when the checkout is behind', () => {
    const r = analyseQuality(BASE, { expectLive: EXPECT_LIVE })
    expect(r.stale).toBe(true)
    expect(find(r, 'no-tests')?.confidence).toBe('indicated')
    expect(find(r, 'no-error-capture')?.confidence).toBe('indicated')
    expect(find(r, 'no-tests')?.because).toMatch(/demonstrably behind the deployed product/)
  })

  it('leaves absences verified when nothing proves the checkout is behind', () => {
    const r = analyseQuality([...BASE, f('supabase/functions/agent-error-feed/index.ts')], {
      expectLive: EXPECT_LIVE,
    })
    expect(r.stale).toBe(false)
    expect(find(r, 'no-tests')?.confidence).toBe('verified')
  })

  // A finding that is present rather than absent is unaffected: a file that IS
  // there is there whatever else is missing.
  it('does not downgrade a finding that rests on something present', () => {
    const r = analyseQuality([...BASE, f('src/big.ts', 'x\n'.repeat(900))], { expectLive: EXPECT_LIVE })
    expect(find(r, 'size-outliers')?.confidence).toBe('verified')
    expect(find(r, 'size-outliers')?.isAbsence).toBe(false)
  })
})

describe('error capture', () => {
  it('reports the absence of any boundary or global handler', () => {
    expect(find(analyseQuality(BASE), 'no-error-capture')?.severity).toBe('high')
  })

  it('reports it as present when a boundary exists', () => {
    const r = analyseQuality([...BASE, f('src/Boundary.tsx', 'class B { componentDidCatch() {} }')])
    expect(find(r, 'no-error-capture')).toBeUndefined()
    expect(find(r, 'error-capture')?.severity).toBe('info')
  })

  it('counts a global handler as capture too', () => {
    const r = analyseQuality([...BASE, f('src/boot.ts', "window.addEventListener('error', fn)")])
    expect(find(r, 'no-error-capture')).toBeUndefined()
  })
})

describe('security-sensitive shapes', () => {
  // Named so somebody can open them, graded so nobody treats the grading as the
  // answer: whether user text reaches these is a data-flow question.
  it('flags html-writing and string evaluation as indicated, not verified', () => {
    const r = analyseQuality([...BASE, f('src/r.tsx', 'el.innerHTML = value')])
    expect(find(r, 'html-injection-surface')?.confidence).toBe('indicated')
    expect(find(r, 'html-injection-surface')?.files).toContain('src/r.tsx')
  })

  it('does not flag an ordinary identifier containing eval', () => {
    const r = analyseQuality([...BASE, f('src/x.ts', 'const reevaluate = () => 1; obj.evaluate(1)')])
    expect(find(r, 'html-injection-surface')).toBeUndefined()
  })

  // The joke that writes itself: a review that quotes the secret it warns about.
  it('names the file holding a credential and never the value', () => {
    const secret = 'sk_' + 'live_ABCDEF1234567890abcdef'
    const r = analyseQuality([...BASE, f('src/pay.ts', `const key = "${secret}"`)])
    const finding = find(r, 'possible-secrets')!
    expect(finding.severity).toBe('high')
    expect(finding.files).toContain('src/pay.ts')
    expect(JSON.stringify(r)).not.toContain(secret)
    expect(buildQualityReportHtml(r, META).html).not.toContain(secret)
  })

  it('grades a credential shape as something to check, not to believe', () => {
    const r = analyseQuality([...BASE, f('src/pay.ts', 'const k = "sk_test_placeholder_value"')])
    expect(find(r, 'possible-secrets')?.confidence).toBe('indicated')
    expect(find(r, 'possible-secrets')?.because).toMatch(/placeholder/)
  })
})

describe('size and dependencies', () => {
  it('reports what share of the codebase the largest files hold', () => {
    const r = analyseQuality([f('src/huge.ts', 'x\n'.repeat(2000)), f('src/small.ts', 'x')])
    expect(find(r, 'size-outliers')?.detail).toMatch(/100% of all source lines/)
  })

  it('says a line count is not a defect', () => {
    const r = analyseQuality([f('src/huge.ts', 'x\n'.repeat(900))])
    expect(find(r, 'size-outliers')?.because).toMatch(/not a defect in itself/)
  })

  it('cannot judge a dependency from a manifest, and says so', () => {
    const r = analyseQuality(BASE, { pkg: { dependencies: { react: '^19' }, devDependencies: {} } })
    expect(find(r, 'dependencies')?.because).toMatch(/needs the registry, which this does not reach/)
  })
})

describe('the document', () => {
  it('puts staleness before any finding', () => {
    const html = buildQualityReportHtml(analyseQuality(BASE, { expectLive: EXPECT_LIVE }), META).html
    expect(html.indexOf('This checkout is behind the deployed product'))
      .toBeLessThan(html.indexOf('What would make this product hard to change safely'))
  })

  it('prints severity and confidence as two labels, not one', () => {
    const html = buildQualityReportHtml(analyseQuality(BASE, { expectLive: EXPECT_LIVE }), META).html
    expect(html).toMatch(/Severity is how bad it would be\. Confidence is how sure we are/)
    expect(html).toContain('>Indicated<')
    expect(html).toContain('>High<')
  })

  it('marks which findings rest on an absence', () => {
    const html = buildQualityReportHtml(analyseQuality(BASE, { expectLive: EXPECT_LIVE }), META).html
    expect(html).toContain('absence')
    expect(html).toMatch(/discount those as a\s+group/)
  })

  it('renders a PDF, identical across two runs of one analysis', async () => {
    const r = analyseQuality(BASE, { expectLive: EXPECT_LIVE })
    const one = await renderQualityReportPdf(r, META)
    expect(one.ok).toBe(true)
    if (!one.ok) return
    expect(one.bytes.subarray(0, 5).toString()).toBe('%PDF-')
    const two = await renderQualityReportPdf(r, META)
    expect(two.ok && two.sha256).toBe(one.sha256)
  }, 120_000)

  it('scans the file paths it names, not only the copy', async () => {
    const r = analyseQuality([...BASE, f('src/fixtures/sam.brown@example.com.ts', 'el.innerHTML = v')])
    expect(qualityStrings(r, META).some(([k]) => /\.files\[\d+\]/.test(k))).toBe(true)
    const pdf = await renderQualityReportPdf(r, META)
    expect(pdf.ok).toBe(false)
    if (pdf.ok) return
    expect(pdf.rejections[0]!.detail).toMatch(/the path is exactly where a name tends to be/)
  })
})

describe('the prompts', () => {
  const BEHIND = { expectLive: EXPECT_LIVE }

  it('gives an absence finding a prompt that confirms the absence first', () => {
    const p = find(analyseQuality(BASE, BEHIND), 'no-tests')?.prompt
    expect(p).toMatch(/behind the deployed product/)
    expect(p).toMatch(/confirm the absence still holds/)
  })

  // A second error boundary would swallow the first one's errors.
  it('tells the agent to stop if the thing already exists', () => {
    expect(find(analyseQuality(BASE, BEHIND), 'no-error-capture')?.prompt)
      .toMatch(/stop and say so rather than adding a second one/)
  })

  it('gives every prompt an acceptance test', () => {
    for (const f of analyseQuality(BASE, BEHIND).findings) {
      if (f.prompt) expect(f.prompt).toMatch(/Acceptance:/)
    }
  })

  // Rotating a credential is a human decision, so the prompt audits and stops.
  it('does not ask an agent to touch a credential', () => {
    const r = analyseQuality([...BASE, f('src/pay.ts', 'const k = "sk_' + 'live_AAAAAAAAAAAAAAAAAAAAAAAA"')])
    const p = find(r, 'possible-secrets')?.prompt
    expect(p).toMatch(/Change nothing in this pass/)
    expect(p).toMatch(/rotating it is a\s+human decision/)
    expect(p).toMatch(/report names no secret values/)
  })

  // A line count is not a defect and a manifest cannot date a dependency.
  it('offers no prompt where code is not the response', () => {
    const r = analyseQuality([...BASE, f('src/big.ts', 'x\n'.repeat(900))], {
      pkg: { dependencies: { react: '^19' } },
    })
    expect(find(r, 'size-outliers')?.prompt).toBeNull()
    expect(find(r, 'dependencies')?.prompt).toBeNull()
  })
})
