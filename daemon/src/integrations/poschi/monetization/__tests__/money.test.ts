// The monetization inventory.
//
// The failure this guards against is specific: a product with a complete
// monetization SURFACE — plans, prices, a transaction history, revenue totals —
// that collects nothing. Every one of those reads as evidence of a working
// business model, and a report that counted them would say so.

import { describe, it, expect } from 'vitest'
import { analyseMonetization, type SourceFile } from '../analyse.js'
import { buildMoneyReportHtml } from '../moneyReportHtml.js'
import { renderMoneyReportPdf, moneyStrings } from '../moneyPdf.js'

const f = (path: string, text: string): SourceFile => ({ path, text })
const META = { root: '/checkout', analysedAt: '2026-09-18T09:00:00.000Z', stale: false }
const find = (r: ReturnType<typeof analyseMonetization>, id: string) =>
  r.findings.find((x) => x.id === id)

/** A surface with no collection behind it — POSCHI's shape. */
const SURFACE = [
  f('src/pages/SubscriptionPlans.tsx', 'fetch("/functions/v1/x/subscription-plans")\nconst price = 20'),
  f('src/pages/TransactionHistory.tsx', 'fetch("/functions/v1/x/transactions/" + userId)'),
]

// ── A money path is something that runs ──────────────────────────────────────
//
// Run against a repository that keeps its reports in `docs/`, this reported "49
// money path(s) carry a placeholder marker" and cited lines like
// `docs/…report.md:1103 - 'src/…/ExceptionRadar.tsx:163 placeholder="e.g.
// known, price ids land with the new processor account"'` — a sentence about a
// form field, not a payment path. The reports it was reading were this tool's
// own output, so every run quoted the last one back and the count grew by
// itself: a high-severity finding manufactured out of its own prose.
//
// Scanning skips documentation now. This is the guard for somebody turning that
// back on, which is a reasonable thing to want and must not bring the fault
// with it.
describe('placeholders are read from code, not from writing about code', () => {
  const PROSE = 'A line quoted from a report: '
    + 'src/components/admin/ExceptionRadar.tsx:163 placeholder="e.g. known, price ids land '
    + 'with the new processor account". Also: TODO wire the subscription amount.'

  it('does not count a placeholder quoted in a document', () => {
    for (const path of ['docs/report.md', 'NOTES.markdown', 'a/b/audit.mdx', 'plan.txt']) {
      const r = analyseMonetization([f(path, PROSE)], { pkg: { dependencies: {} } })
      expect(r.surfaces.placeholders, `${path} was counted as a money path`).toHaveLength(0)
      expect(find(r, 'placeholder-money')).toBeUndefined()
    }
  })

  it('still counts the same words in something that runs', () => {
    const r = analyseMonetization(
      [f('src/billing/charge.ts', 'const amount = 0 // TODO placeholder until the processor lands')],
      { pkg: { dependencies: {} } },
    )
    expect(r.surfaces.placeholders).toHaveLength(1)
    expect(find(r, 'placeholder-money')?.severity).toBe('high')
  })

  // The narrow claim: only the placeholder count changed. A charge call or a
  // price written in a document was never what this finding rested on, and
  // widening the exclusion would be a different change with its own risks.
  it('leaves the other inventories alone', () => {
    const r = analyseMonetization(
      [f('docs/guide.md', 'await stripe.paymentIntents.create({ amount })\nconst price = 20')],
      { pkg: { dependencies: {} } },
    )
    expect(r.surfaces.chargeSites).toHaveLength(1)
  })
})

describe('does money move', () => {
  it('reports a surface with nothing collecting it', () => {
    const r = analyseMonetization(SURFACE, { pkg: { dependencies: { react: '^19' } } })
    expect(r.surfaceWithoutCollection).toBe(true)
    expect(find(r, 'surface-without-collection')?.severity).toBe('high')
  })

  it('reports collection when a processor is declared', () => {
    const r = analyseMonetization(SURFACE, { pkg: { dependencies: { stripe: '^14' } } })
    expect(r.surfaceWithoutCollection).toBe(false)
    expect(find(r, 'collection')?.title).toMatch(/wired through stripe/)
  })

  it('counts a charge call as collection even with no processor declared', () => {
    const r = analyseMonetization(
      [...SURFACE, f('api/pay.ts', 'await client.paymentIntents.create({ amount })')],
      { pkg: { dependencies: {} } },
    )
    expect(r.surfaceWithoutCollection).toBe(false)
    expect(r.surfaces.chargeSites).toHaveLength(1)
  })

  // The claim has a real limit and the report has to carry it: a link sent by
  // hand leaves no trace in code.
  it('says that absence of collection is not absence of revenue', () => {
    const r = analyseMonetization(SURFACE, { pkg: { dependencies: {} } })
    expect(find(r, 'surface-without-collection')?.next).toMatch(/link sent by hand/)
    expect(buildMoneyReportHtml(r, META).html).toMatch(/absence of collection\s+here is not absence of revenue/i)
  })
})

describe('placeholders on the money path', () => {
  // The strongest evidence available: not an inference from absence, a note the
  // author left.
  it('quotes a line the author marked as unfinished', () => {
    const r = analyseMonetization([
      ...SURFACE,
      f('api/subscription.ts', "  amount: 0, // No charge for plan changes in demo"),
    ])
    const p = find(r, 'placeholder-money')
    expect(p?.severity).toBe('high')
    expect(p?.confidence).toBe('verified')
    expect(p?.files[0]).toMatch(/api\/subscription\.ts:1/)
    expect(p?.files[0]).toMatch(/No charge for plan changes in demo/)
  })

  // "demo" in a component name says nothing about whether the product charges.
  it('ignores a placeholder word away from a money path', () => {
    const r = analyseMonetization([...SURFACE, f('src/DemoBanner.tsx', 'export const DemoBanner = 1')])
    expect(find(r, 'placeholder-money')).toBeUndefined()
  })

  it('does not treat an unrelated TODO in a money file as a money placeholder', () => {
    const r = analyseMonetization([f('src/billing.ts', '// TODO: rename this component')])
    expect(find(r, 'placeholder-money')).toBeUndefined()
  })
})

describe('what follows from not collecting', () => {
  it('flags revenue totalled from records no payment created', () => {
    const r = analyseMonetization([
      ...SURFACE,
      f('api/admin.ts', 'const revenue = txns.reduce((sum, t) => sum + (t.amount || 0), 0)'),
    ])
    expect(find(r, 'revenue-from-records')?.severity).toBe('medium')
    expect(find(r, 'revenue-from-records')?.detail).toMatch(/rows the application wrote/)
  })

  it('does not flag revenue aggregation when payment is actually taken', () => {
    const r = analyseMonetization([
      ...SURFACE,
      f('api/admin.ts', 'const revenue = txns.reduce((sum, t) => sum + (t.amount || 0), 0)'),
    ], { pkg: { dependencies: { stripe: '^14' } } })
    expect(find(r, 'revenue-from-records')).toBeUndefined()
  })

  it('flags collection with no webhook behind it', () => {
    const r = analyseMonetization(SURFACE, { pkg: { dependencies: { stripe: '^14' } } })
    expect(find(r, 'no-webhook')?.severity).toBe('high')
  })

  it('is satisfied when a webhook handler exists', () => {
    const r = analyseMonetization(
      [...SURFACE, f('api/webhook.ts', 'stripe.webhooks.constructEvent(body, sig, secret)')],
      { pkg: { dependencies: { stripe: '^14' } } },
    )
    expect(find(r, 'no-webhook')).toBeUndefined()
  })
})

describe('the inventory and its limits', () => {
  it('lists the paid endpoints it found', () => {
    const r = analyseMonetization(SURFACE)
    expect(find(r, 'surface-inventory')?.detail).toMatch(/subscription-plans/)
  })

  it('says plainly when there is no monetization at all', () => {
    const r = analyseMonetization([f('src/a.ts', 'export const x = 1')])
    expect(find(r, 'no-monetization')?.confidence).toBe('verified')
  })

  it('downgrades absences on a stale checkout', () => {
    const r = analyseMonetization(SURFACE, { stale: true })
    expect(find(r, 'surface-without-collection')?.confidence).toBe('indicated')
  })

  it('lists the questions a repository cannot answer', () => {
    const html = buildMoneyReportHtml(analyseMonetization(SURFACE), META).html
    expect(html).toMatch(/How much revenue there is/)
    expect(html).toMatch(/Whether the pricing is right/)
    expect(html).toMatch(/need financial data\s+and customers/)
  })
})

describe('what may be printed', () => {
  it('scans the quoted snippets, not only the copy', async () => {
    const r = analyseMonetization([
      ...SURFACE,
      f('api/pay.ts', '  amount: 0, // demo — ask billing@example.com before enabling'),
    ])
    expect(moneyStrings(r, META).some(([k]) => /placeholders\[\d+\]\.snippet/.test(k))).toBe(true)
    const pdf = await renderMoneyReportPdf(r, META)
    expect(pdf.ok).toBe(false)
    if (pdf.ok) return
    expect(pdf.rejections[0]!.detail).toMatch(/quotes lines from payment/)
  })

  it('renders a PDF, identical across two runs', async () => {
    const r = analyseMonetization(SURFACE)
    const one = await renderMoneyReportPdf(r, META)
    expect(one.ok).toBe(true)
    if (!one.ok) return
    expect(one.bytes.subarray(0, 5).toString()).toBe('%PDF-')
    expect(one.collects).toBe(false)
    const two = await renderMoneyReportPdf(r, META)
    expect(two.ok && two.sha256).toBe(one.sha256)
  }, 120_000)
})

describe('the prompts', () => {
  // The most important finding in this report deliberately has no prompt:
  // choosing a processor is a business decision, and an agent handed that
  // prompt would make it on somebody else's behalf.
  it('gives the headline finding no implementation prompt', () => {
    expect(find(analyseMonetization(SURFACE), 'surface-without-collection')?.prompt).toBeNull()
  })

  it('asks for an inventory of the demo paths rather than for payments', () => {
    const r = analyseMonetization([...SURFACE, f('api/subscription.ts', 'amount: 0, // demo, no charge')])
    const p = find(r, 'placeholder-money')?.prompt
    expect(p).toMatch(/Do not implement payments/)
    expect(p).toMatch(/Change nothing/)
  })

  it('asks for the revenue figure to be labelled, not hidden', () => {
    const r = analyseMonetization([
      ...SURFACE,
      f('api/admin.ts', 'const revenue = t.reduce((s, x) => s + (x.amount || 0), 0)'),
    ])
    const p = find(r, 'revenue-from-records')?.prompt
    expect(p).toMatch(/do not hide the figure/)
    expect(p).toMatch(/Do not change the arithmetic/)
  })

  it('makes the webhook prompt verify the signature before reading the body', () => {
    const r = analyseMonetization(SURFACE, { pkg: { dependencies: { stripe: '^14' } } })
    const p = find(r, 'no-webhook')?.prompt
    expect(p).toMatch(/verifies the processor’s signature before reading the body/)
    expect(p).toMatch(/idempotent/)
  })

  it('gives every prompt an acceptance test', () => {
    for (const x of analyseMonetization(SURFACE).findings) {
      if (x.prompt) expect(x.prompt).toMatch(/Acceptance:/)
    }
  })
})
