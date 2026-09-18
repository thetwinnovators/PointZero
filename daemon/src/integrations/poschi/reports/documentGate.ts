// daemon/src/integrations/poschi/reports/documentGate.ts
//
// Screening a document before it becomes a file.
//
// ── Why a list of fields was not enough ──────────────────────────────────────
//
// Every PDF in this integration is assembled from somebody's source tree — the
// one input here that passed no ingest check — and each one screened itself
// against a list of the strings it believed it printed. Each list drifted. The
// quality review listed a finding's title and detail but not its reason or its
// next step; the product report listed sitemap routes but not the funnel names
// drawn beside them; and none of the four listed the diagrams at all, which is
// where the routes, file paths and the title read out of somebody's index.html
// end up.
//
// A list maintained beside a document describes the document somebody meant to
// write. So the document itself is scanned as well: whatever it renders is
// screened, whether or not anybody remembered to list it.
//
// The field lists stay, because they name WHERE — "f3.detail" is a place to go
// and "text[214]" is a search. The document scan is what makes the guarantee.

import { scanValue } from '../pii.js'
import { htmlTextRuns } from './reportHtml.js'

export interface GateRejection {
  path: string
  detail: string
}

/**
 * A rendered document, as strings to scan.
 *
 * One per element rather than one per document: see `htmlTextRuns`, which
 * explains why flattening a page of statistics invents a phone number.
 */
export function documentStrings(html: string): Array<[string, string]> {
  return htmlTextRuns(html).map((text, i) => [`document.text[${i}]`, text] as [string, string])
}

/**
 * Scan, and say what was found without repeating it.
 *
 * A rejection names the field and what it looks like, never the value. A gate
 * that quoted the address it was refusing would put it in the log of every
 * system that handled the refusal, which is further than the document would
 * have travelled.
 *
 * The same value reached by two paths — a finding's own field and the rendered
 * element containing it — is reported once, under the first path, because the
 * field list is ordered before the document scan and the field is the more
 * useful of the two.
 */
export function screen(
  strings: Array<[string, string]>,
  detail: (label: string) => string,
): GateRejection[] {
  const rejections: GateRejection[] = []
  const seen = new Set<string>()

  for (const [path, text] of strings) {
    for (const hit of scanValue(text)) {
      const key = `${hit.label}::${text}`
      if (seen.has(key)) continue
      seen.add(key)
      rejections.push({ path, detail: detail(hit.label) })
    }
  }
  return rejections
}
