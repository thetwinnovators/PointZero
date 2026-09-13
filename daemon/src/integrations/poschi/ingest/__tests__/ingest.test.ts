// What may enter FlowAgent from a mailbox.
//
// The inbound direction has a property the outbound one does not: anyone can
// send to a mailbox. The sender check is a claim about an envelope, so every
// test here is really asking the same question — does the pipeline refuse
// something it was told to trust.

import { describe, it, expect } from 'vitest'
import {
  checkEnvelope, addressOf, authenticationVerdicts, duplicateOf, ingestionKey,
  poschiQuery, POSCHI_SENDER, POSCHI_MAILBOX, POSCHI_LABEL,
  type InboundEnvelope,
} from '../envelope.js'
import { checkAttachment, primaryStructured, MAX_ATTACHMENT_BYTES } from '../attachment.js'
import { checkReportInput, MAX_REPORT_BYTES } from '../schema.js'
import { PERSONAL_KEYS, COLLECTION_KEYS } from '../../pii.js'

// ── Envelope ─────────────────────────────────────────────────────────────────

const envelope = (over: Partial<InboundEnvelope> = {}): InboundEnvelope => ({
  messageId: 'msg_1',
  from: 'Poschi Reports <info@thetwinnovators.com>',
  to: ['twindirectorsuk@gmail.com'],
  subject: '[POSCHI INTELLIGENCE] Weekly provider activation',
  labels: [POSCHI_LABEL, 'INBOX'],
  authenticationResults: 'mx.google.com; spf=pass; dkim=pass header.i=@thetwinnovators.com; dmarc=pass',
  attachmentCount: 2,
  ...over,
})

describe('the envelope', () => {
  it('accepts a report that satisfies every rule', () => {
    expect(checkEnvelope(envelope()).ok).toBe(true)
  })

  it('reads the address out of a display name', () => {
    expect(addressOf('Poschi Reports <INFO@TheTwinnovators.com>')).toBe(POSCHI_SENDER)
    expect(addressOf('info@thetwinnovators.com')).toBe(POSCHI_SENDER)
  })

  it('refuses any other sender', () => {
    for (const from of [
      'attacker@example.com',
      'Poschi <info@thetwinnovators.com.evil.example>',
      'info@thetwinnovators.co',
      '',
    ]) {
      const check = checkEnvelope(envelope({ from }))
      expect(check.ok, from).toBe(false)
      expect(check.ok === false && check.rejections.some((r) => r.code === 'wrong_sender'), from).toBe(true)
    }
  })

  it('refuses mail addressed somewhere else', () => {
    const check = checkEnvelope(envelope({ to: ['someone@else.example'] }))
    expect(check.ok === false && check.rejections.some((r) => r.code === 'wrong_recipient')).toBe(true)
  })

  it('accepts the mailbox among several recipients', () => {
    expect(checkEnvelope(envelope({ to: ['cc@elsewhere.example', POSCHI_MAILBOX] })).ok).toBe(true)
  })

  it('refuses mail outside the label, however right everything else is', () => {
    const check = checkEnvelope(envelope({ labels: ['INBOX'] }))
    expect(check.ok === false && check.rejections.some((r) => r.code === 'missing_label')).toBe(true)
  })

  it('refuses a subject without the prefix', () => {
    for (const subject of ['Weekly report', 'POSCHI INTELLIGENCE weekly', '', 're: [POSCHI INTELLIGENCE] x']) {
      const check = checkEnvelope(envelope({ subject }))
      expect(check.ok, subject).toBe(false)
    }
  })

  it('refuses a message with nothing attached', () => {
    const check = checkEnvelope(envelope({ attachmentCount: 0 }))
    expect(check.ok === false && check.rejections.some((r) => r.code === 'no_attachments')).toBe(true)
  })

  it('searches the label only, never the whole mailbox', () => {
    const q = poschiQuery()
    expect(q).toContain(`label:"${POSCHI_LABEL}"`)
    expect(q).toContain(`from:${POSCHI_SENDER}`)
    expect(q).toContain('has:attachment')
  })
})

describe('what Google said about the sender', () => {
  it('reads the verdicts out of the header', () => {
    const v = authenticationVerdicts('mx.google.com; spf=pass; dkim=fail header.i=@x; dmarc=none')
    expect(v).toEqual({ spf: 'pass', dkim: 'fail', dmarc: 'none' })
  })

  it('refuses a message whose DKIM or DMARC did not pass', () => {
    for (const header of [
      'mx.google.com; spf=pass; dkim=fail; dmarc=pass',
      'mx.google.com; spf=pass; dkim=pass; dmarc=fail',
      'mx.google.com; spf=softfail; dkim=none; dmarc=none',
    ]) {
      const check = checkEnvelope(envelope({ authenticationResults: header }))
      expect(check.ok, header).toBe(false)
      expect(check.ok === false && check.rejections.some((r) => r.code === 'failed_authentication')).toBe(true)
    }
  })

  // A missing header means nobody recorded a result. Treating that as success
  // is how the check would silently disappear the day the format changes.
  it('treats an absent header as unverified, not as passing', () => {
    const check = checkEnvelope(envelope({ authenticationResults: undefined }))
    expect(check.ok).toBe(false)
    expect(authenticationVerdicts(undefined)).toEqual({ spf: null, dkim: null, dmarc: null })
  })

  it('can be relaxed deliberately, for a sender still configuring DNS', () => {
    const env = envelope({ authenticationResults: 'mx.google.com; spf=pass; dkim=none; dmarc=none' })
    expect(checkEnvelope(env).ok).toBe(false)
    expect(checkEnvelope(env, { requireAuthentication: false }).ok).toBe(true)
  })
})

describe('not analysing the same figures twice', () => {
  const seen = {
    messageIds: new Set(['msg_seen']),
    reportIds: new Set(['rep_seen']),
    attachmentHashes: new Set(['abc123']),
  }

  it('catches a re-delivered message', () => {
    expect(duplicateOf({ messageId: 'msg_seen' }, seen)).toBe('message_id')
  })

  // The same report regenerated: new message, same report id.
  it('catches a report id already analysed', () => {
    expect(duplicateOf({ messageId: 'new', reportId: 'rep_seen' }, seen)).toBe('report_id')
  })

  // Resent under a new id, byte-identical content.
  it('catches identical content under a fresh id', () => {
    expect(duplicateOf({ messageId: 'new', reportId: 'fresh', attachmentHash: 'abc123' }, seen))
      .toBe('attachment_hash')
  })

  it('lets a genuinely new report through', () => {
    expect(duplicateOf({ messageId: 'new', reportId: 'fresh', attachmentHash: 'def456' }, seen)).toBeNull()
  })

  it('keys an ingestion by content, so two routes resolve to one import', () => {
    const a = ingestionKey({ reportId: 'r1', attachmentHash: 'f'.repeat(64) })
    const b = ingestionKey({ reportId: 'r1', attachmentHash: 'f'.repeat(64) })
    expect(a).toBe(b)
    expect(a).not.toBe(ingestionKey({ reportId: 'r1', attachmentHash: 'e'.repeat(64) }))
  })
})

// ── Attachments ──────────────────────────────────────────────────────────────

const json = (obj: unknown) => Buffer.from(JSON.stringify(obj), 'utf8')

describe('deciding whether a file is what it says', () => {
  it('accepts a JSON attachment that agrees with itself', () => {
    const c = checkAttachment({ filename: 'metrics.json', declaredMime: 'application/json', content: json({ a: 1 }) })
    expect(c.ok).toBe(true)
    expect(c.ok === true && c.attachment.role).toBe('structured')
  })

  it('names the stored file itself, never using the sender\'s', () => {
    const c = checkAttachment({
      // A filename is attacker-controlled text; it must never reach the disk.
      filename: '../../../etc/passwd.json',
      declaredMime: 'application/json',
      content: json({ a: 1 }),
    })
    expect(c.ok).toBe(true)
    if (c.ok) {
      expect(c.attachment.storedName).toMatch(/^poschi-[0-9a-f]{16}\.json$/)
      expect(c.attachment.storedName).not.toContain('..')
      expect(c.attachment.storedName).not.toContain('/')
      // Kept for display, so the rejection can say what arrived.
      expect(c.attachment.declaredFilename).toContain('passwd')
    }
  })

  it('refuses an executable however it is labelled', () => {
    const c = checkAttachment({
      filename: 'metrics.json',
      declaredMime: 'application/json',
      content: Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03]),
    })
    expect(c.ok).toBe(false)
    expect(c.ok === false && c.rejections.some((r) => r.code === 'refused_format')).toBe(true)
  })

  it('refuses archives in every flavour', () => {
    const archives: Array<[string, number[]]> = [
      ['zip', [0x50, 0x4b, 0x03, 0x04]],
      ['gzip', [0x1f, 0x8b, 0x08]],
      ['rar', [0x52, 0x61, 0x72, 0x21]],
      ['7z', [0x37, 0x7a, 0xbc, 0xaf]],
    ]
    for (const [label, bytes] of archives) {
      const c = checkAttachment({
        filename: 'metrics.json', declaredMime: 'application/json', content: Buffer.from(bytes),
      })
      expect(c.ok, label).toBe(false)
    }
  })

  it('refuses a file whose name and header disagree', () => {
    const c = checkAttachment({ filename: 'metrics.json', declaredMime: 'application/pdf', content: json({ a: 1 }) })
    expect(c.ok === false && c.rejections.some((r) => r.code === 'mime_extension_mismatch')).toBe(true)
  })

  it('refuses a PDF that does not begin like one', () => {
    const c = checkAttachment({
      filename: 'report.pdf', declaredMime: 'application/pdf', content: Buffer.from('not a pdf at all', 'utf8'),
    })
    expect(c.ok === false && c.rejections.some((r) => r.code === 'signature_mismatch')).toBe(true)
  })

  it('accepts a real PDF as preview only', () => {
    const pdf = Buffer.concat([Buffer.from([0x25, 0x50, 0x44, 0x46]), Buffer.from('-1.7\n%…', 'utf8')])
    const c = checkAttachment({ filename: 'report.pdf', declaredMime: 'application/pdf', content: pdf })
    expect(c.ok).toBe(true)
    expect(c.ok === true && c.attachment.role).toBe('preview')
  })

  it('refuses binary content wearing a text type', () => {
    const c = checkAttachment({
      filename: 'metrics.csv',
      declaredMime: 'text/csv',
      content: Buffer.from([0x61, 0x00, 0x01, 0x62, 0x03]),
    })
    expect(c.ok === false && c.rejections.some((r) => r.code === 'undecodable')).toBe(true)
  })

  it('refuses unsupported extensions and empty files', () => {
    expect(checkAttachment({ filename: 'x.exe', declaredMime: 'application/json', content: json({}) }).ok).toBe(false)
    expect(checkAttachment({ filename: 'x.json', declaredMime: 'application/json', content: Buffer.alloc(0) }).ok)
      .toBe(false)
  })

  it('refuses anything over the size limit', () => {
    const big = Buffer.alloc(MAX_ATTACHMENT_BYTES + 1, 0x20)
    const c = checkAttachment({ filename: 'metrics.csv', declaredMime: 'text/csv', content: big })
    expect(c.ok === false && c.rejections.some((r) => r.code === 'too_large')).toBe(true)
  })

  it('hashes the content, so the same bytes are recognisable later', () => {
    const a = checkAttachment({ filename: 'a.json', declaredMime: 'application/json', content: json({ x: 1 }) })
    const b = checkAttachment({ filename: 'b.json', declaredMime: 'application/json', content: json({ x: 1 }) })
    expect(a.ok && b.ok && a.attachment.sha256).toBe(b.ok ? b.attachment.sha256 : '')
  })
})

describe('which attachment the figures come from', () => {
  const made = (name: string, mime: string, content: Buffer) => {
    const c = checkAttachment({ filename: name, declaredMime: mime, content })
    if (!c.ok) throw new Error(`fixture rejected: ${JSON.stringify(c.rejections)}`)
    return c.attachment
  }
  const pdf = Buffer.concat([Buffer.from([0x25, 0x50, 0x44, 0x46]), Buffer.from('-1.7', 'utf8')])

  // The rule the spec is emphatic about: a PDF is a rendering, and reading
  // numbers back out of one is a guess that fails silently.
  it('never reads the PDF when structured data exists', () => {
    const chosen = primaryStructured([
      made('report.pdf', 'application/pdf', pdf),
      made('metrics.json', 'application/json', json({ a: 1 })),
    ])
    expect(chosen?.mime).toBe('application/json')
  })

  it('prefers JSON over CSV, because CSV has already lost the nesting', () => {
    const chosen = primaryStructured([
      made('metrics.csv', 'text/csv', Buffer.from('a,b\n1,2', 'utf8')),
      made('metrics.json', 'application/json', json({ a: 1 })),
    ])
    expect(chosen?.mime).toBe('application/json')
  })

  it('takes CSV when that is all there is', () => {
    const chosen = primaryStructured([made('metrics.csv', 'text/csv', Buffer.from('a,b\n1,2', 'utf8'))])
    expect(chosen?.mime).toBe('text/csv')
  })

  // Null is a rejection of the email, not a cue to parse the PDF.
  it('returns nothing when only a PDF arrived', () => {
    expect(primaryStructured([made('report.pdf', 'application/pdf', pdf)])).toBeNull()
  })
})

// ── Schema ───────────────────────────────────────────────────────────────────

const REPORT = () => ({
  schema_version: '1.0',
  report_type: 'weekly_poschi_intelligence_input',
  report_id: 'rep_2026_09_13',
  generated_at: '2026-09-13T02:00:00.000Z',
  period: { from: '2026-09-06', to: '2026-09-13', timezone: 'Europe/London' },
  privacy_level: 'aggregate_only',
  source_system: 'poschi',
  metrics: [{
    resource: 'provider_activation',
    metric_definition: 'Share of providers registering in the window who reached a first confirmed booking',
    sample_size: 318,
    validity: 'usable',
    overall: { rate: 0.42 },
    comparison: { previous_rate: 0.61 },
    segments: [{ cohort: 'last_30_days', rate: 0.42, n: 318 }],
    data_quality: {
      missing_data_notes: ['Bookings made outside the app are not counted.'],
      tracking_notes: ['Activation event added 2026-07-01.'],
      privacy_level: 'aggregate_only',
    },
  }],
})

describe('a well-formed report', () => {
  it('passes, and normalises to camelCase', () => {
    const c = checkReportInput(REPORT())
    expect(c.ok, c.ok ? '' : JSON.stringify(c.rejections)).toBe(true)
    if (c.ok) {
      expect(c.report.reportId).toBe('rep_2026_09_13')
      expect(c.report.metrics[0]!.sampleSize).toBe(318)
      expect(c.report.metrics[0]!.dataQuality.missingDataNotes).toHaveLength(1)
    }
  })
})

describe('fields whose absence renders as a legitimate value', () => {
  const missing = (mutate: (r: any) => void, path: string) => {
    const r = REPORT(); mutate(r)
    const c = checkReportInput(r)
    expect(c.ok, path).toBe(false)
    expect(c.ok === false && c.rejections.some((x) => x.path === path), path).toBe(true)
  }

  it('requires a schema version', () => missing((r) => { delete r.schema_version }, 'schema_version'))
  it('requires a report id', () => missing((r) => { delete r.report_id }, 'report_id'))
  it('requires a timezone', () => missing((r) => { delete r.period.timezone }, 'period.timezone'))
  it('requires a privacy level', () => missing((r) => { delete r.privacy_level }, 'privacy_level'))

  // The two that decide whether a number means anything.
  it('requires a metric definition', () =>
    missing((r) => { delete r.metrics[0].metric_definition }, 'metrics[0].metric_definition'))
  it('requires a sample size', () =>
    missing((r) => { delete r.metrics[0].sample_size }, 'metrics[0].sample_size'))

  it('requires at least one metric', () => missing((r) => { r.metrics = [] }, 'metrics'))

  it('names every missing field at once, not one per round trip', () => {
    const c = checkReportInput({})
    expect(c.ok).toBe(false)
    const paths = c.ok === false ? c.rejections.map((r) => r.path) : []
    for (const p of ['schema_version', 'report_type', 'report_id', 'period', 'privacy_level', 'metrics']) {
      expect(paths, p).toContain(p)
    }
  })
})

describe('versions and shapes it will not read', () => {
  it('refuses a schema version it does not know', () => {
    const r = REPORT(); (r as any).schema_version = '2.0'
    const c = checkReportInput(r)
    expect(c.ok === false && c.rejections.some((x) => x.code === 'unsupported_schema_version')).toBe(true)
  })

  it('refuses an unknown report type', () => {
    const r = REPORT(); (r as any).report_type = 'something_else'
    expect(checkReportInput(r).ok).toBe(false)
  })

  it('refuses a privacy level other than aggregate_only', () => {
    for (const level of ['redacted', 'full', 'identified']) {
      const r = REPORT(); (r as any).privacy_level = level
      expect(checkReportInput(r).ok, level).toBe(false)
    }
  })

  it('refuses a period that ends before it starts', () => {
    const r = REPORT(); r.period.from = '2026-09-20'
    const c = checkReportInput(r)
    expect(c.ok === false && c.rejections.some((x) => x.code === 'bad_period')).toBe(true)
  })

  it('refuses a validity outside the ladder', () => {
    const r = REPORT(); (r.metrics[0] as any).validity = 'very good'
    expect(checkReportInput(r).ok).toBe(false)
  })

  it('refuses a non-object outright', () => {
    for (const bad of [null, undefined, 'a string', 42, []]) {
      expect(checkReportInput(bad).ok, String(bad)).toBe(false)
    }
  })

  it('refuses a payload large enough to be carrying rows', () => {
    const c = checkReportInput(REPORT(), MAX_REPORT_BYTES + 1)
    expect(c.ok === false && c.rejections.some((x) => x.code === 'too_large')).toBe(true)
  })

  it('refuses a segment list that is really a record list', () => {
    const r = REPORT()
    r.metrics[0]!.segments = Array.from({ length: 500 }, (_, i) => ({ cohort: `c${i}`, rate: 0.4, n: 10 }))
    const c = checkReportInput(r)
    expect(c.ok === false && c.rejections.some((x) => x.code === 'too_many_records')).toBe(true)
  })
})

describe('refusing raw records rather than stripping them', () => {
  // Stripping would mean the report Poschi sent and the report FlowAgent read
  // are different documents, with nothing recording the difference.
  it('refuses a personal field at any depth, and names its path', () => {
    const r: any = REPORT()
    r.metrics[0].segments[0].provider_email = 'aisha@salon.example'
    const c = checkReportInput(r)
    expect(c.ok).toBe(false)
    expect(c.ok === false && c.rejections.some((x) => x.path.includes('segments[0]'))).toBe(true)
  })

  it('refuses raw record collections', () => {
    for (const field of ['bookings', 'payments', 'payouts', 'messages', 'rows', 'records', 'intake']) {
      const r: any = REPORT(); r[field] = [{ id: 1 }]
      expect(checkReportInput(r).ok, field).toBe(false)
    }
  })

  it('catches an address written into free text, where the key is innocent', () => {
    const r: any = REPORT()
    r.metrics[0].data_quality.tracking_notes = ['Ask aisha@salon.example about the gap.']
    const c = checkReportInput(r)
    expect(c.ok).toBe(false)
    expect(c.ok === false && c.rejections.some((x) => x.code === 'personal_value')).toBe(true)
  })

  it('catches a credential in free text', () => {
    const r: any = REPORT()
    r.metrics[0].metric_definition = 'Pulled with Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9 over the window'
    const c = checkReportInput(r)
    expect(c.ok === false && c.rejections.some((x) => x.code === 'credential')).toBe(true)
  })

  it('leaves ordinary reporting alone', () => {
    // A guard that rejects real metrics is a guard that gets switched off.
    const r = REPORT()
    r.metrics[0]!.metric_definition = 'Activation moved 61% to 42% across 318 providers over 90 days in 2026'
    expect(checkReportInput(r).ok).toBe(true)
  })
})

describe('the two directions agree about what is personal', () => {
  // Inbound and outbound share one list now, after they diverged accidentally
  // once. This proves the sharing holds through the outbound gate's own
  // behaviour rather than by comparing two constants.
  const publication = (extra: Record<string, unknown>) => ({
    reportId: 'r', reportVersion: 1, title: 't',
    period: { start: '2026-09-06', end: '2026-09-13', timezone: 'UTC' },
    classification: 'internal_business_intelligence', privacyLevel: 'aggregate_only',
    executiveSummary: 's', observations: [], recommendations: [],
    limitations: [], possibleConfounders: [],
    source: { system: 'flowagent', agentId: 'a', domainScope: 'business:poschi' },
    approval: { approvalRequestId: 'x', actionFingerprint: 'y', approvedAt: '2026-09-13T00:00:00.000Z' },
    publishedAt: '2026-09-13T00:00:00.000Z',
    ...extra,
  })

  it('refuses every personal key on the way out, whatever it holds', async () => {
    const payload = await import('../../reports/payload.js')
    for (const key of PERSONAL_KEYS) {
      expect(payload.checkPublicationPayload(publication({ [key]: 'anything' })).ok,
        `outbound should refuse "${key}"`).toBe(false)
    }
  })

  // The distinction that a real report depends on: a population name over a
  // number is a COUNT of that population, and refusing those turned away a
  // genuine report carrying `providers_created`.
  it('refuses a population that holds records, and allows a count of one', async () => {
    const payload = await import('../../reports/payload.js')
    for (const key of COLLECTION_KEYS) {
      expect(payload.checkPublicationPayload(publication({ [key]: [{ id: 1 }] })).ok,
        `outbound should refuse "${key}: [...]"`).toBe(false)
      expect(payload.checkPublicationPayload(publication({ [`${key}_created`]: 318 })).ok,
        `outbound should allow "${key}_created: 318"`).toBe(true)
    }
  })
})
