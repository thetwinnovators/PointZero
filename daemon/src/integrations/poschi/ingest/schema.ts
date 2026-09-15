// daemon/src/integrations/poschi/ingest/schema.ts
//
// What a Poschi report has to be before FlowAgent will read it.
//
// ── This runs before the model, not after ────────────────────────────────────
//
// The order is the security property. An attachment arrives from a mailbox; a
// mailbox is a surface anyone can send to, and the sender check is a claim
// about the envelope rather than the contents. So the payload is validated
// structurally FIRST, and only a payload that passes reaches an agent. Handing
// unvalidated JSON to a model and asking it to judge the data is asking the
// component with the least ability to refuse to be the one that refuses.
//
// ── Missing is not zero, and absent is not aggregate ─────────────────────────
//
// Every required field here is required because its absence renders identically
// to a legitimate value. A metric with no `sample_size` reads as a finding
// backed by nothing at all, and a metric with no `metric_definition` reads as
// whatever the reader assumes it means. A report missing `privacy_level` is the
// worst of them: it looks exactly like an aggregate-only report, right up to
// the point where it is not.
//
// ── Why raw records are refused rather than stripped ─────────────────────────
//
// Stripping would mean the report Poschi sent and the report FlowAgent analysed
// are different documents, with nothing recording the difference. A refusal
// names the field and stops, and somebody then decides what the report should
// have said — which is the correct place for that decision.

import { isForbiddenKey, keyKind, scanValue } from '../pii.js'

export const SUPPORTED_SCHEMA_VERSIONS: readonly string[] = ['1.0'] as const
export const SUPPORTED_REPORT_TYPES: readonly string[] = ['weekly_poschi_intelligence_input'] as const

/** Aggregate-only is the only privacy level an inbound report may declare.
 *  Anything else is a report describing individuals, which this pipeline has no
 *  authority to hold. */
export const REQUIRED_PRIVACY_LEVEL = 'aggregate_only' as const

/** How sure the sender is that the number means anything. Carried through to
 *  the Critic rather than collapsed into a boolean — "usable" and "strong"
 *  support different claims. */
export type MetricValidity = 'insufficient' | 'limited' | 'usable' | 'strong'
export const METRIC_VALIDITY: readonly MetricValidity[] = [
  'insufficient', 'limited', 'usable', 'strong',
] as const

export interface PoschiMetricInput {
  resource: string
  metricDefinition: string
  sampleSize: number
  validity: MetricValidity
  overall: Record<string, unknown>
  comparison: Record<string, unknown>
  segments: Array<Record<string, unknown>>
  /** Ordered funnel steps. Empty when the metric is not a funnel. */
  stages: PoschiStageInput[]
  /** Per-surface aggregates. Empty when the metric is not about pages. */
  pages: PoschiPageInput[]
  /** What the sender counts as a stall. Required once any page reports one —
   *  "stalled" with no threshold means whatever the reader assumes. */
  stallDefinition: string | null
  dataQuality: {
    missingDataNotes: string[]
    trackingNotes: string[]
    privacyLevel: string
  }
}

export interface PoschiReportInput {
  schemaVersion: string
  reportType: string
  reportId: string
  generatedAt: string
  period: { from: string; to: string; timezone: string }
  privacyLevel: string
  sourceSystem: string
  metrics: PoschiMetricInput[]
}

export type IngestRejectionCode =
  | 'not_an_object'
  | 'missing_field'
  | 'unsupported_schema_version'
  | 'unsupported_report_type'
  | 'bad_privacy_level'
  | 'bad_period'
  | 'bad_metric'
  | 'personal_field'
  | 'personal_value'
  | 'credential'
  | 'too_large'
  | 'too_many_records'

export interface IngestRejection {
  code: IngestRejectionCode
  /** Dotted path, so a rejection can be acted on without searching the file. */
  path: string
  detail: string
}

export type SchemaCheck =
  | { ok: true; report: PoschiReportInput }
  | { ok: false; rejections: IngestRejection[] }

/** A report is a page of aggregates. Anything near this size is carrying rows,
 *  whatever its field names say. */
export const MAX_REPORT_BYTES = 512 * 1024
export const MAX_METRICS = 64
export const MAX_SEGMENTS_PER_METRIC = 200
export const MAX_STAGES_PER_METRIC = 40
export const MAX_PAGES_PER_METRIC = 200

// ── Usability data: stages and pages ─────────────────────────────────────────
//
// Click-through, drop-off, stalls and funnel completion are the questions the
// owner actually wants answered, and none of them fit `overall` — a funnel is
// ORDERED, and an ordering carried in an object's key order is an ordering
// nobody promised to preserve.
//
// The rule that shapes both structures is the one this whole pipeline is built
// on. A stage nobody instrumented must arrive as `reached: null` with
// `instrumented: false`, and it must never arrive as `0`. Those two render
// identically on a chart and mean opposite things: one says everybody dropped
// out here, the other says nobody looked. Drop-off is therefore DERIVED between
// adjacent instrumented stages and refused across an uninstrumented one, rather
// than being a number the sender computes and FlowAgent trusts.
//
// The same reason `pages[].path` must be a route PATTERN. `/client/stylist/:id`
// is a surface; `/client/stylist/7f3a91` is one provider's page, and a list of
// those is a record list with a different column heading. The check below
// refuses the second, because aggregate-only is a property this pipeline has to
// enforce rather than request.

/** One step of an ordered funnel. */
export interface PoschiStageInput {
  id: string
  name: string
  /** How many reached this stage. Null when the stage emits no event — which is
   *  a different fact from nobody reaching it, and must stay different. */
  reached: number | null
  instrumented: boolean
  /** The event name, when one fires. Null when the stage is not instrumented. */
  event: string | null
  note: string
}

/** One surface, aggregated. Never one visitor's path through it. */
export interface PoschiPageInput {
  /** A route pattern. Any concrete identifier in it is refused. */
  path: string
  name: string
  visits: number | null
  /** Visitors who left the product from this page. */
  exits: number | null
  /** Sessions that stayed past the sender's own stall threshold. Meaningless
   *  without `stallDefinition`, so one is required when this is present. */
  stalls: number | null
  medianDwellMs: number | null
  /** Share who followed the page's primary action. */
  clickThroughRate: number | null
  note: string
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v)
}

/**
 * Walk every key at every depth, refusing personal ones.
 *
 * Depth-first over the whole document rather than over a list of known places,
 * because the fields that matter are the ones nobody anticipated — a
 * `segments[3].provider_email` that no schema field describes is exactly the
 * shape a leak takes.
 */
function walkForPersonalKeys(value: unknown, path: string, out: IngestRejection[], depth = 0): void {
  if (depth > 16 || !value || typeof value !== 'object') return
  if (Array.isArray(value)) {
    value.forEach((v, i) => walkForPersonalKeys(v, `${path}[${i}]`, out, depth + 1))
    return
  }
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    const here = path ? `${path}.${k}` : k
    // The value goes in too: a population name over a number is a count of
    // that population, and refusing those turned away a real report.
    if (isForbiddenKey(k, v)) {
      out.push({
        code: keyKind(k) === 'credential' ? 'credential' : 'personal_field',
        path: here,
        detail: `"${k}" may not enter FlowAgent — a Poschi report carries aggregates, never the records behind them.`,
      })
      continue
    }
    walkForPersonalKeys(v, here, out, depth + 1)
  }
}

/**
 * Value-scan every string, wherever it sits.
 *
 * An earlier version descended only into fields it recognised as free text.
 * That is the wrong instinct twice over: it skipped plain objects, so
 * `data_quality.tracking_notes` — nested one level inside an object — was never
 * reached at all, and more importantly the fields worth scanning are precisely
 * the ones nobody listed. Same reasoning as the key walk above: a leak lives in
 * the field the schema does not describe.
 *
 * Scanning everything costs nothing here. Numbers and enums are not strings,
 * and the strings that ARE structural — ids, resources, ISO dates — do not trip
 * the value rules.
 */
function walkForPersonalValues(value: unknown, path: string, out: IngestRejection[], depth = 0): void {
  if (depth > 16 || value == null) return
  if (typeof value === 'string') {
    for (const hit of scanValue(value)) {
      out.push({
        code: hit.kind === 'credential' ? 'credential' : 'personal_value',
        path,
        detail: `contains what looks like ${hit.label}. A report holds aggregates only.`,
      })
    }
    return
  }
  if (Array.isArray(value)) {
    value.forEach((v, i) => walkForPersonalValues(v, `${path}[${i}]`, out, depth + 1))
    return
  }
  if (isPlainObject(value)) {
    for (const [k, v] of Object.entries(value)) {
      walkForPersonalValues(v, path ? `${path}.${k}` : k, out, depth + 1)
    }
  }
}

/** A number the sender measured, or null because it did not. Never coerced to
 *  zero: that is the substitution this whole schema exists to prevent. */
function optionalCount(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null
}

/**
 * Whether a route segment is a concrete identifier rather than a name.
 *
 * `:id`, `{id}` and `[id]` are parameters and fine. A uuid, a long hex string,
 * or a segment that is mostly digits is one record — and a page list full of
 * those is a record list with a different column heading.
 */
export function looksLikeIdentifierSegment(segment: string): boolean {
  const s = segment.trim()
  if (!s) return false
  if (/^[:{[]/.test(s)) return false            // :id, {id}, [id]
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(s)) return true          // uuid
  if (/^[0-9a-f]{12,}$/i.test(s)) return true                    // long hex
  if (/^\d{4,}$/.test(s)) return true                            // bare numeric id
  const digits = (s.match(/\d/g) ?? []).length
  return s.length >= 8 && digits / s.length >= 0.5
}

function checkStages(raw: unknown, path: string, out: IngestRejection[]): PoschiStageInput[] {
  if (!Array.isArray(raw)) return []
  if (raw.length > MAX_STAGES_PER_METRIC) {
    out.push({
      code: 'too_many_records', path: `${path}.stages`,
      detail: `${raw.length} stages, over the ${MAX_STAGES_PER_METRIC} limit`,
    })
    return []
  }
  const stages: PoschiStageInput[] = []
  for (const [i, s] of raw.entries()) {
    const at = `${path}.stages[${i}]`
    if (!isPlainObject(s)) {
      out.push({ code: 'bad_metric', path: at, detail: 'each stage must be an object' })
      continue
    }
    const id = String(s.id ?? '').trim()
    if (!id) {
      out.push({ code: 'missing_field', path: `${at}.id`, detail: 'stage id is required' })
      continue
    }
    const instrumented = s.instrumented === true
    const reached = optionalCount(s.reached)

    // The substitution this structure exists to refuse.
    if (!instrumented && typeof s.reached === 'number') {
      out.push({
        code: 'bad_metric', path: `${at}.reached`,
        detail: `stage "${id}" is not instrumented but reports ${s.reached} — an uninstrumented stage has no `
          + 'count, and zero would read as everybody dropping out here rather than as nobody looking',
      })
      continue
    }
    if (instrumented && reached === null) {
      out.push({
        code: 'missing_field', path: `${at}.reached`,
        detail: `stage "${id}" says it is instrumented, so it must report how many reached it`,
      })
      continue
    }
    stages.push({
      id,
      name: String(s.name ?? id),
      reached,
      instrumented,
      event: instrumented ? String(s.event ?? '') || null : null,
      note: String(s.note ?? ''),
    })
  }
  return stages
}

function checkPages(raw: unknown, path: string, out: IngestRejection[]): PoschiPageInput[] {
  if (!Array.isArray(raw)) return []
  if (raw.length > MAX_PAGES_PER_METRIC) {
    out.push({
      code: 'too_many_records', path: `${path}.pages`,
      detail: `${raw.length} pages, over the ${MAX_PAGES_PER_METRIC} limit — a page list this long is a `
        + 'record list wearing a different name',
    })
    return []
  }
  const pages: PoschiPageInput[] = []
  for (const [i, p] of raw.entries()) {
    const at = `${path}.pages[${i}]`
    if (!isPlainObject(p)) {
      out.push({ code: 'bad_metric', path: at, detail: 'each page must be an object' })
      continue
    }
    const route = String(p.path ?? '').trim()
    if (!route) {
      out.push({ code: 'missing_field', path: `${at}.path`, detail: 'page path is required' })
      continue
    }
    const offending = route.split('/').find(looksLikeIdentifierSegment)
    if (offending) {
      out.push({
        code: 'personal_field', path: `${at}.path`,
        detail: `"${route}" names one record, not a surface — send the route pattern (".../:id") so the row `
          + 'is about a page rather than about whoever was on it',
      })
      continue
    }
    pages.push({
      path: route,
      name: String(p.name ?? route),
      visits: optionalCount(p.visits),
      exits: optionalCount(p.exits),
      stalls: optionalCount(p.stalls),
      medianDwellMs: optionalCount(p.median_dwell_ms),
      clickThroughRate: typeof p.click_through_rate === 'number'
        && p.click_through_rate >= 0 && p.click_through_rate <= 1
        ? p.click_through_rate : null,
      note: String(p.note ?? ''),
    })
  }
  return pages
}

function checkMetric(raw: unknown, path: string, out: IngestRejection[]): PoschiMetricInput | null {
  if (!isPlainObject(raw)) {
    out.push({ code: 'bad_metric', path, detail: 'each metric must be an object' })
    return null
  }
  const before = out.length

  const resource = String(raw.resource ?? '').trim()
  if (!resource) out.push({ code: 'missing_field', path: `${path}.resource`, detail: 'resource is required' })

  // The two that exist entirely to stop a number meaning whatever the reader
  // assumes. See the header note.
  const definition = String(raw.metric_definition ?? '').trim()
  if (!definition) {
    out.push({
      code: 'missing_field',
      path: `${path}.metric_definition`,
      detail: 'metric_definition is required — a number nobody defined means whatever the reader assumes',
    })
  }

  const sample = raw.sample_size
  if (typeof sample !== 'number' || !Number.isFinite(sample) || sample < 0) {
    out.push({
      code: 'missing_field',
      path: `${path}.sample_size`,
      detail: 'sample_size is required and must be a non-negative number — a rate over 8 and a rate over 8000 '
        + 'are different claims that render identically without it',
    })
  }

  const validity = String(raw.validity ?? '')
  if (!METRIC_VALIDITY.includes(validity as MetricValidity)) {
    out.push({
      code: 'bad_metric',
      path: `${path}.validity`,
      detail: `validity must be one of ${METRIC_VALIDITY.join(', ')} — got "${validity || 'nothing'}"`,
    })
  }

  const segments = Array.isArray(raw.segments) ? raw.segments : []
  if (segments.length > MAX_SEGMENTS_PER_METRIC) {
    out.push({
      code: 'too_many_records',
      path: `${path}.segments`,
      detail: `${segments.length} segments, over the ${MAX_SEGMENTS_PER_METRIC} limit — a segment list this long `
        + 'is a record list wearing a different name',
    })
  }

  const dq = isPlainObject(raw.data_quality) ? raw.data_quality : {}
  const dqPrivacy = String(dq.privacy_level ?? '')
  if (dqPrivacy && dqPrivacy !== REQUIRED_PRIVACY_LEVEL) {
    out.push({
      code: 'bad_privacy_level',
      path: `${path}.data_quality.privacy_level`,
      detail: `must be "${REQUIRED_PRIVACY_LEVEL}" — got "${dqPrivacy}"`,
    })
  }

  const stages = checkStages(raw.stages, path, out)
  const pages = checkPages(raw.pages, path, out)

  // A stall count with no threshold behind it means whatever the reader
  // assumes — the same failure `metric_definition` exists to close.
  const stallDefinition = String(raw.stall_definition ?? '').trim() || null
  if (!stallDefinition && pages.some((p) => p.stalls !== null)) {
    out.push({
      code: 'missing_field',
      path: `${path}.stall_definition`,
      detail: 'pages report stalls but nothing says what a stall is — state the threshold, or the number '
        + 'means whatever the reader assumes it means',
    })
  }

  if (out.length !== before) return null

  return {
    resource,
    metricDefinition: definition,
    sampleSize: sample as number,
    validity: validity as MetricValidity,
    overall: isPlainObject(raw.overall) ? raw.overall : {},
    comparison: isPlainObject(raw.comparison) ? raw.comparison : {},
    segments: segments.filter(isPlainObject),
    stages,
    pages,
    stallDefinition,
    dataQuality: {
      missingDataNotes: Array.isArray(dq.missing_data_notes) ? dq.missing_data_notes.map(String) : [],
      trackingNotes: Array.isArray(dq.tracking_notes) ? dq.tracking_notes.map(String) : [],
      privacyLevel: dqPrivacy || REQUIRED_PRIVACY_LEVEL,
    },
  }
}

/**
 * Validate an inbound Poschi report.
 *
 * Collects every rejection rather than stopping at the first: the person fixing
 * the generator on the Poschi side wants the whole list, and a one-at-a-time
 * gate turns a single fix into a week of round trips.
 */
export function checkReportInput(raw: unknown, rawBytes?: number): SchemaCheck {
  const out: IngestRejection[] = []

  if (!isPlainObject(raw)) {
    return {
      ok: false,
      rejections: [{ code: 'not_an_object', path: '', detail: 'the attachment did not parse to a JSON object' }],
    }
  }

  const size = rawBytes ?? Buffer.byteLength(JSON.stringify(raw), 'utf8')
  if (size > MAX_REPORT_BYTES) {
    out.push({
      code: 'too_large',
      path: '',
      detail: `${size} bytes, over the ${MAX_REPORT_BYTES} limit — a report of aggregates does not reach this size`,
    })
  }

  const schemaVersion = String(raw.schema_version ?? '').trim()
  if (!schemaVersion) {
    out.push({ code: 'missing_field', path: 'schema_version', detail: 'schema_version is required' })
  } else if (!SUPPORTED_SCHEMA_VERSIONS.includes(schemaVersion)) {
    out.push({
      code: 'unsupported_schema_version',
      path: 'schema_version',
      detail: `"${schemaVersion}" is not supported (this build reads ${SUPPORTED_SCHEMA_VERSIONS.join(', ')}). `
        + 'A newer report read by an older parser is how a field silently changes meaning.',
    })
  }

  const reportType = String(raw.report_type ?? '').trim()
  if (!reportType) {
    out.push({ code: 'missing_field', path: 'report_type', detail: 'report_type is required' })
  } else if (!SUPPORTED_REPORT_TYPES.includes(reportType)) {
    out.push({
      code: 'unsupported_report_type',
      path: 'report_type',
      detail: `"${reportType}" is not a report type this build handles`,
    })
  }

  const reportId = String(raw.report_id ?? '').trim()
  if (!reportId) {
    out.push({
      code: 'missing_field',
      path: 'report_id',
      detail: 'report_id is required — it is what makes a re-sent report recognisable as the same one',
    })
  }

  if (!String(raw.generated_at ?? '').trim()) {
    out.push({ code: 'missing_field', path: 'generated_at', detail: 'generated_at is required' })
  }

  const period = isPlainObject(raw.period) ? raw.period : null
  if (!period) {
    out.push({ code: 'missing_field', path: 'period', detail: 'period is required' })
  } else {
    const from = String(period.from ?? ''), to = String(period.to ?? '')
    const tz = String(period.timezone ?? '').trim()
    if (!ISO_DAY.test(from)) {
      out.push({ code: 'bad_period', path: 'period.from', detail: `expected YYYY-MM-DD, got "${from}"` })
    }
    if (!ISO_DAY.test(to)) {
      out.push({ code: 'bad_period', path: 'period.to', detail: `expected YYYY-MM-DD, got "${to}"` })
    }
    if (ISO_DAY.test(from) && ISO_DAY.test(to) && from > to) {
      out.push({ code: 'bad_period', path: 'period', detail: `period ends before it starts (${from} → ${to})` })
    }
    if (!tz) {
      out.push({
        code: 'missing_field',
        path: 'period.timezone',
        detail: 'timezone is required — a daily boundary without one is a different day depending on who reads it',
      })
    }
  }

  const privacy = String(raw.privacy_level ?? '').trim()
  if (!privacy) {
    out.push({
      code: 'missing_field',
      path: 'privacy_level',
      detail: 'privacy_level is required — a report that omits it looks exactly like an aggregate-only one',
    })
  } else if (privacy !== REQUIRED_PRIVACY_LEVEL) {
    out.push({
      code: 'bad_privacy_level',
      path: 'privacy_level',
      detail: `must be "${REQUIRED_PRIVACY_LEVEL}" — got "${privacy}"`,
    })
  }

  const metricsRaw = Array.isArray(raw.metrics) ? raw.metrics : null
  if (!metricsRaw || metricsRaw.length === 0) {
    out.push({ code: 'missing_field', path: 'metrics', detail: 'at least one metric is required' })
  } else if (metricsRaw.length > MAX_METRICS) {
    out.push({
      code: 'too_many_records',
      path: 'metrics',
      detail: `${metricsRaw.length} metrics, over the ${MAX_METRICS} limit`,
    })
  }

  const metrics: PoschiMetricInput[] = []
  for (const [i, m] of (metricsRaw ?? []).entries()) {
    const parsed = checkMetric(m, `metrics[${i}]`, out)
    if (parsed) metrics.push(parsed)
  }

  // Both PII passes run over the WHOLE document, including fields the schema
  // does not describe. An unexpected key is exactly where a leak lives.
  walkForPersonalKeys(raw, '', out)
  walkForPersonalValues(raw, '', out)

  if (out.length > 0) return { ok: false, rejections: out }

  return {
    ok: true,
    report: {
      schemaVersion,
      reportType,
      reportId,
      generatedAt: String(raw.generated_at),
      period: {
        from: String(period!.from),
        to: String(period!.to),
        timezone: String(period!.timezone),
      },
      privacyLevel: privacy,
      sourceSystem: String(raw.source_system ?? 'poschi'),
      metrics,
    },
  }
}
