// Taking a report in by hand, and by email.
//
// The whole risk of a manual upload is that it becomes the looser path. If
// hand-uploading skipped a check, then the way to get customer records into the
// store would be to upload the file rather than email it — and nobody would
// have to break anything to do it.
//
// So the central test here takes the same bad inputs through both doors and
// requires not merely that both refuse, but that both refuse for the same
// reasons. Then it checks the one thing that legitimately differs, which is
// provenance: a file somebody chose is a weaker claim about where a number came
// from than a message a verified sender sent, and the record has to say so.

import { describe, it, expect } from 'vitest'
import { importPoschiReport, analysisTaskFor, provenanceNoteFor } from '../import.js'
import { POSCHI_SENDER } from '../envelope.js'
import { POSCHI_SCOPE } from '../../reports/types.js'

const bytes = (o: unknown) => Buffer.from(JSON.stringify(o), 'utf8')

const nothingSeen = {
  messageIds: new Set<string>(),
  reportIds: new Set<string>(),
  attachmentHashes: new Set<string>(),
}

const GOOD = {
  schema_version: '1.0',
  report_type: 'weekly_poschi_intelligence_input',
  report_id: 'rep_2026w37',
  generated_at: '2026-09-13T02:00:00.000Z',
  period: { from: '2026-09-06', to: '2026-09-13', timezone: 'Europe/London' },
  privacy_level: 'aggregate_only',
  source_system: 'poschi',
  metrics: [{
    resource: 'provider_activation',
    metric_definition: 'Share of providers reaching a first confirmed booking.',
    sample_size: 318,
    validity: 'usable',
    overall: { rate: 0.42 },
    comparison: { rate: 0.61 },
    segments: [],
    data_quality: { missing_data_notes: [], tracking_notes: [], privacy_level: 'aggregate_only' },
  }],
}

const NOW = new Date('2026-09-13T10:00:00.000Z')

const manual = (content: Buffer, filename = 'poschi-intelligence-report.json') => importPoschiReport({
  content,
  filename,
  declaredMime: 'application/json',
  source: { kind: 'manual_upload', filename, uploadedAt: '2026-09-13T10:00:00.000Z' },
  seen: nothingSeen,
  now: NOW,
})

const emailed = (content: Buffer, authenticated = true) => importPoschiReport({
  content,
  filename: 'metrics.json',
  declaredMime: 'application/json',
  source: {
    kind: 'gmail',
    messageId: 'msg_1',
    from: POSCHI_SENDER,
    receivedAt: '2026-09-13T09:00:00.000Z',
    authenticated,
    labelled: true,
  },
  seen: nothingSeen,
  now: NOW,
})

describe('a report uploaded by hand', () => {
  it('is accepted, and the record says what it is', () => {
    const r = manual(bytes(GOOD))
    expect(r.ok, r.ok ? '' : JSON.stringify(r.record.rejections)).toBe(true)
    expect(r.record.status).toBe('accepted')
    expect(r.record.reportId).toBe('rep_2026w37')
    expect(r.record.domainScope).toBe(POSCHI_SCOPE)
    expect(r.record.contentSha256).toMatch(/^[0-9a-f]{64}$/)
  })

  it('keys the import by content, so the same file twice is one import', () => {
    const a = manual(bytes(GOOD))
    const b = manual(bytes(GOOD), 'a-different-name.json')
    expect(a.record.ingestionKey).toBe(b.record.ingestionKey)
  })
})

// The property that stops the manual path being the way in.
describe('both doors reach the same gate', () => {
  const bad: Array<[string, unknown]> = [
    ['raw provider records', { ...GOOD, providers: [{ id: 1 }] }],
    ['booking rows', { ...GOOD, bookings: [{ id: 1 }] }],
    ['an address in free text', {
      ...GOOD,
      metrics: [{ ...GOOD.metrics[0], metric_definition: 'Ask aisha@salon.example about the gap.' }],
    }],
    ['a missing sample size', { ...GOOD, metrics: [{ ...GOOD.metrics[0], sample_size: undefined }] }],
    ['a missing metric definition', { ...GOOD, metrics: [{ ...GOOD.metrics[0], metric_definition: '' }] }],
    ['an unsupported schema version', { ...GOOD, schema_version: '2.0' }],
    ['a non-aggregate privacy level', { ...GOOD, privacy_level: 'identified' }],
    ['no timezone', { ...GOOD, period: { from: '2026-09-06', to: '2026-09-13' } }],
  ]

  for (const [what, payload] of bad) {
    it(`refuses ${what} identically by hand and by email`, () => {
      const byHand = manual(bytes(payload))
      const byEmail = emailed(bytes(payload))
      expect(byHand.ok, `${what}: by hand`).toBe(false)
      expect(byEmail.ok, `${what}: by email`).toBe(false)
      // Not merely both refused — refused for the same reasons.
      const reasons = (r: typeof byHand) => (r.record.rejections ?? [])
        .map((x) => `${x.code}:${x.path}`).sort()
      expect(reasons(byHand), what).toEqual(reasons(byEmail))
    })
  }
})

describe('files that are not reports', () => {
  it('refuses something that is not JSON', () => {
    const r = manual(Buffer.from('this is not json at all', 'utf8'))
    expect(r.ok).toBe(false)
    expect(r.record.rejections?.[0]!.detail).toMatch(/not valid JSON/i)
  })

  // A PDF is a rendering. Reading figures back out of one is a guess that fails
  // silently the day the template changes.
  it('refuses a PDF even when correctly labelled', () => {
    const pdf = Buffer.concat([Buffer.from([0x25, 0x50, 0x44, 0x46]), Buffer.from('-1.7 body', 'utf8')])
    const r = importPoschiReport({
      content: pdf,
      filename: 'report.pdf',
      declaredMime: 'application/pdf',
      source: { kind: 'manual_upload', filename: 'report.pdf', uploadedAt: NOW.toISOString() },
      seen: nothingSeen,
    })
    expect(r.ok).toBe(false)
    expect(r.record.rejections?.[0]!.detail).toMatch(/preview format|rendering/i)
  })

  it('refuses an executable however it is named', () => {
    const r = manual(Buffer.from([0x4d, 0x5a, 0x90, 0x00]))
    expect(r.ok).toBe(false)
  })

  it('never lets an uploaded filename reach a path', () => {
    const r = manual(bytes(GOOD), '../../../etc/passwd.json')
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.attachment.storedName).toMatch(/^poschi-[0-9a-f]{16}\.json$/)
      expect(r.attachment.storedName).not.toContain('/')
      expect(r.record.id).not.toContain('/')
    }
  })
})

describe('a refusal leaves a record', () => {
  // "Did last Monday's report arrive?" is a question an absence cannot answer.
  it('records the rejection, the time and the hash', () => {
    const r = manual(bytes({ ...GOOD, report_id: undefined }))
    expect(r.record.status).toBe('rejected')
    expect(r.record.createdAt).toBe(NOW.toISOString())
    expect(r.record.contentSha256).toMatch(/^[0-9a-f]{64}$/)
    expect((r.record.rejections ?? []).length).toBeGreaterThan(0)
  })

  it('keeps the claimed report id, so a turned-away report is identifiable', () => {
    const r = manual(bytes({ ...GOOD, privacy_level: 'identified' }))
    expect(r.record.status).toBe('rejected')
    expect(r.record.reportId).toBe('rep_2026w37')
  })
})

describe('not analysing one week twice', () => {
  it('catches a report id already imported', () => {
    const r = importPoschiReport({
      content: bytes(GOOD),
      filename: 'x.json',
      declaredMime: 'application/json',
      source: { kind: 'manual_upload', filename: 'x.json', uploadedAt: NOW.toISOString() },
      seen: { ...nothingSeen, reportIds: new Set(['rep_2026w37']) },
    })
    expect(r.record.status).toBe('duplicate')
    expect(r.record.duplicateOf).toBe('report_id')
  })

  // A duplicate of something invalid is simply invalid, and reporting it as
  // "already seen" would hide the reason it could never have been accepted.
  it('reports the reason, not the duplication, when both apply', () => {
    const r = importPoschiReport({
      content: bytes({ ...GOOD, privacy_level: 'identified' }),
      filename: 'x.json',
      declaredMime: 'application/json',
      source: { kind: 'manual_upload', filename: 'x.json', uploadedAt: NOW.toISOString() },
      seen: { ...nothingSeen, reportIds: new Set(['rep_2026w37']) },
    })
    expect(r.record.status).toBe('rejected')
  })
})

// The one thing that legitimately differs between the doors.
describe('provenance', () => {
  it('says nothing verified a hand-uploaded file', () => {
    expect(manual(bytes(GOOD)).record.provenanceNote)
      .toMatch(/Nothing verified that Poschi produced this file/i)
  })

  it('names the sender and the authentication for an emailed one', () => {
    const note = emailed(bytes(GOOD)).record.provenanceNote
    expect(note).toContain(POSCHI_SENDER)
    expect(note).toMatch(/confirmed its DKIM and DMARC/i)
  })

  // A message that arrived unauthenticated is a different kind of evidence, and
  // reading identically to one that did not would be the whole failure.
  it('says loudly when an emailed report did not authenticate', () => {
    expect(emailed(bytes(GOOD), false).record.provenanceNote).toMatch(/did NOT confirm/i)
  })

  it('names the uploader when one was recorded', () => {
    const note = provenanceNoteFor({
      kind: 'manual_upload', filename: 'r.json', uploadedAt: NOW.toISOString(), uploadedBy: 'Jeno',
    })
    expect(note).toContain('by Jeno')
  })
})

describe('the task handed to the agent', () => {
  it('is shaped so the Poschi agent finds the report where it looks', () => {
    const r = manual(bytes(GOOD))
    if (!r.ok) throw new Error('fixture failed')
    const task = analysisTaskFor(r.record, r.report)
    expect(task.type).toBe('poschi_report_analysis')
    // snake_case, as it arrived — the agent re-validates at the point of use.
    expect((task.inputs as any).poschiReport.report_id).toBe('rep_2026w37')
    expect((task.inputs as any).poschiReport.metrics[0].sample_size).toBe(318)
    expect((task.inputs as any).poschiReport.metrics[0].metric_definition).toBeTruthy()
  })

  it('carries the provenance with the work rather than leaving it behind', () => {
    const r = manual(bytes(GOOD))
    if (!r.ok) throw new Error('fixture failed')
    const task = analysisTaskFor(r.record, r.report)
    expect((task.inputs as any).poschiProvenance).toMatch(/Uploaded by hand/i)
    expect((task.inputs as any).poschiImportId).toBe(r.record.id)
    expect((task.inputs as any).domainScope).toBe(POSCHI_SCOPE)
  })

  // ── Regeneration ──
  //
  // The analysis changes, and a report drafted before that change is missing
  // whatever was added. Rebuilding it from the payload still on its task is the
  // answer, and the only thing that makes it safe is the version: without one,
  // the rebuilt document carries the same `report.id` and the same `version: 1`
  // as the one it differs from, and the approval bound to the old bytes comes
  // to point at a file nobody read.
  it('builds a regeneration at the version it was given', () => {
    const r = manual(bytes(GOOD))
    if (!r.ok) throw new Error('fixture failed')
    const task = analysisTaskFor(r.record, r.report, { version: 3, regeneratedFromTaskId: 'task_old' })
    expect((task.inputs as any).reportVersion).toBe(3)
    expect((task.inputs as any).regeneratedFromTaskId).toBe('task_old')
    expect(task.title).toContain('Regenerate')
    expect(task.title).toContain('v3')
  })

  it('says in its own title that it is a rebuild, not a new week', () => {
    const r = manual(bytes(GOOD))
    if (!r.ok) throw new Error('fixture failed')
    expect(analysisTaskFor(r.record, r.report).title).not.toContain('Regenerate')
  })

  it('leaves a first analysis without a version, so it defaults to 1', () => {
    const r = manual(bytes(GOOD))
    if (!r.ok) throw new Error('fixture failed')
    expect((analysisTaskFor(r.record, r.report).inputs as any).reportVersion).toBeUndefined()
  })

  it('carries the same payload into a regeneration as into a first analysis', () => {
    const r = manual(bytes(GOOD))
    if (!r.ok) throw new Error('fixture failed')
    const first = analysisTaskFor(r.record, r.report)
    const again = analysisTaskFor(r.record, r.report, { version: 2, regeneratedFromTaskId: 't' })
    expect((again.inputs as any).poschiReport).toEqual((first.inputs as any).poschiReport)
  })

  it('round-trips through the agent gate it will actually face', async () => {
    const { checkReportInput } = await import('../schema.js')
    const r = manual(bytes(GOOD))
    if (!r.ok) throw new Error('fixture failed')
    const task = analysisTaskFor(r.record, r.report)
    // The agent re-validates what it is handed. If this failed, an accepted
    // import would block the moment the agent looked at it.
    expect(checkReportInput((task.inputs as any).poschiReport).ok).toBe(true)
  })
})
