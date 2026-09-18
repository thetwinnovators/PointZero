// daemon/src/integrations/poschi/product/provenance.ts
//
// Which repository the findings came from, checked before any of them are
// presented as facts about a product.
//
// ── The mistake this exists to make impossible ───────────────────────────────
//
// An audit was run against `thetwinnovators/-digital_book` to prove the
// machinery worked. It produced a clean, confident result: nothing measurable,
// no analytics helper, no service entity. Every one of those statements is true
// about that repository and meaningless about POSCHI — and nothing in the
// stored result would have stopped a report printing them under POSCHI's name,
// on POSCHI's letterhead, with file paths that look like evidence.
//
// A report that is wrong is recoverable. A report that is wrong and looks
// exactly like a right one is not, because nobody goes back to check a document
// that reads correctly.
//
// So the product report will not render product conclusions unless the analysis
// came from the repository it is about, and when it cannot, it says what it has
// instead of quietly saying less.

export interface Provenance {
  /** The repository the reader believes this is about. */
  expected: string | null
  /** Where the analysis actually came from. Null when none has been run. */
  actual: string | null
  ref: string | null
  at: string | null
}

export type ProvenanceVerdict =
  /** The analysis came from the expected repository. Findings may be presented
   *  as findings about that product. */
  | { ok: true; repo: string; ref: string; at: string }
  /** Nothing has been analysed. Not a mismatch — an absence. */
  | { ok: false; code: 'none'; detail: string }
  /** Nobody said which repository this is supposed to be about, so nothing can
   *  be checked and nothing may be claimed. */
  | { ok: false; code: 'no_expectation'; detail: string }
  /** The analysis is from a different repository. The loud one. */
  | { ok: false; code: 'mismatch'; detail: string; expected: string; actual: string }

/** Case and a leading `github.com/` are not differences. `owner/name` is. */
export function normaliseRepo(repo: string | null | undefined): string | null {
  const t = String(repo ?? '').trim()
    .replace(/^https?:\/\/(www\.)?github\.com\//i, '')
    .replace(/\.git$/i, '')
    .replace(/^\/+|\/+$/g, '')
  return /^[^/\s]+\/[^/\s]+$/.test(t) ? t.toLowerCase() : null
}

/**
 * Whether the analysis may be spoken about as this product.
 *
 * Refusing is the default. Anything this cannot positively confirm — no
 * analysis, no stated expectation, a name it cannot parse — is a refusal, not a
 * shrug, because the cost of the two is not symmetric: a report that declines
 * to conclude wastes a reader's time, and a report that concludes from the
 * wrong repository sends a team to build against a codebase that is not theirs.
 */
export function checkProvenance(p: Provenance): ProvenanceVerdict {
  const actual = normaliseRepo(p.actual)
  const expected = normaliseRepo(p.expected)

  if (!actual) {
    return {
      ok: false,
      code: 'none',
      detail: 'No repository has been analysed. There are no product findings to report, which is '
        + 'not the same as a product with no findings.',
    }
  }
  if (!expected) {
    return {
      ok: false,
      code: 'no_expectation',
      detail: `The analysis came from ${p.actual}, but nothing records which repository this report `
        + 'is supposed to be about, so that cannot be checked. Record the repository on the GitHub '
        + 'connection first.',
    }
  }
  if (actual !== expected) {
    return {
      ok: false,
      code: 'mismatch',
      expected: p.expected!,
      actual: p.actual!,
      detail: `This analysis came from ${p.actual}, not ${p.expected}. Nothing in it is evidence `
        + 'about this product, however specific it looks: the file paths are real, the counts are '
        + 'real, and they describe a different codebase. Re-run the analysis against '
        + `${p.expected} before any of it is read as a finding.`,
    }
  }

  return { ok: true, repo: p.actual!, ref: p.ref ?? 'unknown', at: p.at ?? 'unknown' }
}
