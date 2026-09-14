// daemon/src/integrations/poschi/ingest/classify.ts
//
// Working out which of two documents somebody just uploaded.
//
// ── Why this exists ─────────────────────────────────────────────────────────
//
// Two files matter to this integration: a weekly report of metrics, and the
// business context file describing what Poschi can change. They arrive from
// different places and go to different destinations, and there is one upload
// button. Before this, feeding the context file to the report door produced a
// list of seven missing report fields — accurate, and useless: it described
// what the document was not, and never mentioned the door it wanted.
//
// ── It refuses rather than guesses ──────────────────────────────────────────
//
// A document matching neither shape, or both, is refused and told what each
// kind looks like. Picking the closer match would mean validating a context
// file against a report schema, or worse, writing a report over the business
// context. Neither is recoverable from by a reader looking at a success
// message.

/** What the two documents are recognised by.
 *
 *  Reports arrive snake_case from Poschi's exporter; the context file is
 *  camelCase, from the prompt in docs/poschi/poschi-context-prompt.md. That
 *  difference is incidental and deliberately not relied upon — the keys below
 *  are ones only one kind of document has at all. */
const REPORT_MARKERS = ['report_type', 'metrics', 'report_id', 'source_system'] as const
const CONTEXT_MARKERS = ['contextId', 'levers', 'surfaces', 'metricDefinitions'] as const

export type UploadKind = 'report' | 'context'

export type Classification =
  | { kind: UploadKind; matched: string[] }
  | { kind: null; code: 'not_an_object' | 'unrecognised' | 'ambiguous'; detail: string; matched: string[] }

function present(o: Record<string, unknown>, keys: readonly string[]): string[] {
  return keys.filter((k) => o[k] !== undefined && o[k] !== null)
}

/**
 * Which document this is, or why it cannot be told.
 *
 * Deliberately structural — it looks only at which top-level keys exist, not at
 * whether their contents validate. A malformed report is still a report and
 * should be refused by the report schema, which can say what is wrong with it;
 * routing it to the context door would replace one unhelpful error with
 * another.
 */
export function classifyUpload(raw: unknown): Classification {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      kind: null,
      code: 'not_an_object',
      detail: 'the file is not a JSON object',
      matched: [],
    }
  }
  const o = raw as Record<string, unknown>
  const report = present(o, REPORT_MARKERS)
  const context = present(o, CONTEXT_MARKERS)

  if (report.length > 0 && context.length === 0) return { kind: 'report', matched: report }
  if (context.length > 0 && report.length === 0) return { kind: 'context', matched: context }

  if (report.length > 0 && context.length > 0) {
    return {
      kind: null,
      code: 'ambiguous',
      detail: 'the file carries fields from both a Poschi report and a business context file '
        + `(${report.join(', ')} and ${context.join(', ')}), so it is not clear which it is. `
        + 'Upload them as two files.',
      matched: [...report, ...context],
    }
  }
  return {
    kind: null,
    code: 'unrecognised',
    detail: 'this is neither a Poschi report nor a business context file. A report carries '
      + `${REPORT_MARKERS.slice(0, 3).join(', ')}; a context file carries `
      + `${CONTEXT_MARKERS.slice(0, 3).join(', ')}.`,
    matched: [],
  }
}
