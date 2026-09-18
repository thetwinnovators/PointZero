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

/** What each document is recognised by.
 *
 *  Reports and error digests arrive snake_case from Poschi's exporter; the
 *  context file is camelCase, from the prompt in
 *  docs/poschi/poschi-context-prompt.md. That difference is incidental and
 *  deliberately not relied upon.
 *
 *  ── Only the discriminating keys ───────────────────────────────────────────
 *
 *  `report_type`, `report_id` and `source_system` used to be report markers.
 *  They are not: they are the ENVELOPE, and the error digest carries all three.
 *  Keying on them sent every digest to the weekly-report door, which refused it
 *  for having no `metrics` — an accurate message about a document nobody was
 *  trying to send, and exactly the failure this file was written to prevent
 *  when the context file hit the same wall.
 *
 *  So each marker below is a key that only one kind of document has at all. */
const REPORT_MARKERS = ['metrics'] as const
const ERROR_MARKERS = ['events'] as const
const CONTEXT_MARKERS = ['contextId', 'levers', 'surfaces', 'metricDefinitions'] as const

export type UploadKind = 'report' | 'context' | 'error_digest'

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
  const found = ([
    { kind: 'report', matched: present(o, REPORT_MARKERS) },
    { kind: 'error_digest', matched: present(o, ERROR_MARKERS) },
    { kind: 'context', matched: present(o, CONTEXT_MARKERS) },
  ] as Array<{ kind: UploadKind; matched: string[] }>).filter((f) => f.matched.length > 0)

  if (found.length === 1) return { kind: found[0]!.kind, matched: found[0]!.matched }

  if (found.length > 1) {
    return {
      kind: null,
      code: 'ambiguous',
      detail: `the file carries fields from more than one kind of Poschi upload (${
        found.map((f) => `${f.kind}: ${f.matched.join(', ')}`).join('; ')}), so it is not clear which it `
        + 'is. Upload them as separate files.',
      matched: found.flatMap((f) => f.matched),
    }
  }

  return {
    kind: null,
    code: 'unrecognised',
    detail: 'this is none of the three things this door accepts. A weekly report carries `metrics`; an '
      + 'error digest carries `events`; a business context file carries '
      + `${CONTEXT_MARKERS.slice(0, 3).join(', ')}.`,
    matched: [],
  }
}
