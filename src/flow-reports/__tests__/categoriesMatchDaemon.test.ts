// The page's list of sections, against the daemon's.
//
// These are two copies of one taxonomy: the daemon's decides which analysers
// run, this one decides what gets drawn. Nothing connects them, and when the
// Marketing opportunity scan was added to the daemon this copy was missed —
// so the section ran, finished, and appeared on the page under the heading
// "marketing_opportunity", while the progress checklist never showed it at all
// because that iterates the page's list.
//
// Reading the daemon's file as text rather than importing it: the daemon is a
// separate package with its own module resolution, and a test that needs its
// build to pass is a test that stops running for unrelated reasons.

import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { CATEGORY_LABEL, REPORT_CATEGORIES } from '../api.js'

/** The daemon's `REPORT_CATEGORIES`, in order. */
function daemonCategories(): string[] {
  const src = readFileSync(
    join(process.cwd(), 'daemon/src/flow-reports/types.ts'), 'utf8')
  const block = /export const REPORT_CATEGORIES = \[([\s\S]*?)\] as const/.exec(src)
  if (!block) throw new Error('could not find REPORT_CATEGORIES in the daemon types')
  return [...block[1]!.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]!)
}

describe('the page draws every section the daemon produces', () => {
  it('has the same categories, in the same order', () => {
    expect(REPORT_CATEGORIES).toEqual(daemonCategories())
  })

  it('has a human label for each one', () => {
    for (const c of daemonCategories()) {
      expect(CATEGORY_LABEL[c], `no label for ${c} — it will render as its raw id`)
        .toBeTruthy()
    }
  })

  // The case that prompted this: present in the daemon, absent here.
  it('includes the marketing opportunity scan', () => {
    expect(REPORT_CATEGORIES).toContain('marketing_opportunity')
    expect(CATEGORY_LABEL.marketing_opportunity).toBe('Marketing opportunity scan')
  })
})
