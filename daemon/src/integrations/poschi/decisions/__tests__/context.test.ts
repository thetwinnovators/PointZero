// The owner-supplied business context, schema 1.1. Produced by Poschi's own
// Claude project against docs/poschi/poschi-context-prompt.md, so it arrives as
// generated text and gets the same gate as anything else that lands in a report.
//
// Three fields carry more weight than the rest, because they say how sure the
// author was rather than what they found: `verification`, `status`, and
// `changes[].scope`. Reading any of them loosely would let the report claim
// more than the file does.

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  checkPoschiContext, CONTEXT_SCHEMA_VERSIONS,
  loadPoschiContext, mergeChanges, activeChanges,
  isRandomisedScope, isProductionScope, coversWindow,
} from '../context.js'
import { RAW_CONTEXT, CHANGE } from './fixtures.js'

describe('checking a context file', () => {
  it('accepts a well-formed 1.1 file', () => {
    const r = checkPoschiContext(RAW_CONTEXT())
    expect(r.state, r.state === 'loaded' ? '' : JSON.stringify(r)).toBe('loaded')
    if (r.state !== 'loaded') return
    expect(r.context.levers).toHaveLength(1)
    expect(r.context.metricDefinitions).toHaveLength(1)
    expect(r.context.changes).toHaveLength(0)
    expect(r.context.coverage.reviewedFrom).toBe('2026-03-14')
  })

  // The nested shapes are the trap. `sides`, `instrumentationGaps` and
  // `constraints` are arrays of strings in no version of this schema, and a
  // loader that filtered to strings would return empty arrays and no error —
  // measurement liveness would silently stop firing and the Claude Code prompt
  // would silently stop carrying the owner's constraints.
  it('reads the nested object shapes rather than dropping them', () => {
    const r = checkPoschiContext(RAW_CONTEXT())
    expect(r.state).toBe('loaded')
    if (r.state !== 'loaded') return
    expect(r.context.business.sides.map((s) => s.id)).toEqual(['providers', 'clients'])
    expect(r.context.constraints[0]!.description).toContain('One developer')
  })

  it('reads an instrumentation gap as an object with a surface link', () => {
    const r = checkPoschiContext(RAW_CONTEXT({
      instrumentationGaps: [{
        id: 'g1', surfaceId: 'provider_signup', description: 'No event between profile and listing.',
        impact: 'medium', recommendedMeasurement: 'Add service-creation tracking.', note: '',
      }],
    }))
    expect(r.state).toBe('loaded')
    if (r.state !== 'loaded') return
    expect(r.context.instrumentationGaps[0]!.surfaceId).toBe('provider_signup')
  })

  it('refuses a schema version it does not know', () => {
    expect(checkPoschiContext(RAW_CONTEXT({ schemaVersion: '9.9' })).state).toBe('malformed')
    expect(checkPoschiContext(RAW_CONTEXT({ schemaVersion: '1.0' })).state).toBe('malformed')
    expect(CONTEXT_SCHEMA_VERSIONS).toContain('1.1')
  })

  it('refuses something that is not an object', () => {
    expect(checkPoschiContext('[]').state).toBe('malformed')
    expect(checkPoschiContext(null).state).toBe('malformed')
  })

  it('drops a lever with no id rather than keeping a nameless one', () => {
    const r = checkPoschiContext(RAW_CONTEXT({
      levers: [{
        id: '', name: 'Nameless', kind: 'code', affects: [], surfaces: [], repoPaths: [],
        effort: 'days', reversible: true, canStageRollout: false, what: 'x',
        status: 'active', verification: 'verified', featureFlagOrConfig: null, note: '',
      }],
    }))
    expect(r.state).toBe('loaded')
    if (r.state !== 'loaded') return
    expect(r.context.levers).toHaveLength(0)
    expect(r.warnings.join(' ')).toContain('lever')
  })

  it('drops a change with no changeId, because the merge is keyed on it', () => {
    const r = checkPoschiContext(RAW_CONTEXT({ changes: [CHANGE({ changeId: '' })] }))
    expect(r.state).toBe('loaded')
    if (r.state !== 'loaded') return
    expect(r.context.changes).toHaveLength(0)
    expect(r.warnings.join(' ')).toContain('changeId')
  })

  // A dangling reference is a fact worth surfacing, not a reason to refuse.
  it('keeps a change that names an unknown lever, and warns', () => {
    const r = checkPoschiContext(RAW_CONTEXT({ changes: [CHANGE({ levers: ['ghost'] })] }))
    expect(r.state).toBe('loaded')
    if (r.state !== 'loaded') return
    expect(r.context.changes).toHaveLength(1)
    expect(r.warnings.join(' ')).toContain('ghost')
  })

  it('keeps an unknown date rather than discarding the change', () => {
    const r = checkPoschiContext(RAW_CONTEXT({ changes: [CHANGE({ date: 'unknown' })] }))
    expect(r.state).toBe('loaded')
    if (r.state !== 'loaded') return
    expect(r.context.changes[0]!.date).toBe('unknown')
  })

  // Every enum normalises to its most cautious member rather than its most
  // useful one, because an unreadable value means the author's intent is
  // unknown and unknown must not read as confirmed.
  it('normalises an unrecognised enum to its cautious default', () => {
    const r = checkPoschiContext(RAW_CONTEXT({
      levers: [{
        id: 'l', name: 'L', what: 'x', kind: 'sorcery', affects: [], surfaces: [], repoPaths: [],
        effort: 'a while', reversible: true, canStageRollout: false,
        status: 'thriving', verification: 'pretty sure', featureFlagOrConfig: null, note: '',
      }],
      changes: [CHANGE({ scope: 'everyone', rolloutMechanism: 'vibes', verification: 'trust me' })],
    }))
    expect(r.state).toBe('loaded')
    if (r.state !== 'loaded') return
    expect(r.context.levers[0]!.effort).toBe('unknown')
    expect(r.context.levers[0]!.status).toBe('unknown')
    expect(r.context.levers[0]!.verification).toBe('unknown')
    // A lever whose kind cannot be read is the owner's call, never Claude Code's.
    expect(r.context.levers[0]!.kind).toBe('business')
    expect(r.context.changes[0]!.scope).toBe('everyone')
    expect(r.context.changes[0]!.rolloutMechanism).toBe('unknown')
    expect(r.context.changes[0]!.verification).toBe('unknown')
  })

  // A step claiming instrumentation with no event is the blind spot the gaps
  // list exists to surface, not a step that is instrumented.
  it('does not believe a step that claims an event it does not name', () => {
    const r = checkPoschiContext(RAW_CONTEXT({
      surfaces: [{
        id: 'provider_signup', name: 'S', side: 'providers', status: 'active', description: '',
        steps: [{ id: 's1', name: 'Step', instrumented: true, event: null, eventLocation: null, platformCoverage: [], note: '' }],
        repoPaths: [], note: '',
      }],
    }))
    expect(r.state).toBe('loaded')
    if (r.state !== 'loaded') return
    expect(r.context.surfaces[0]!.steps[0]!.instrumented).toBe(false)
  })
})

describe('the PII gate on the context file', () => {
  it('refuses a file carrying an email address, and keeps nothing', () => {
    const r = checkPoschiContext(RAW_CONTEXT({
      constraints: [{ id: 'c', description: 'Ask aisha@salon.example before touching pricing.', source: '', note: '' }],
    }))
    expect(r.state).toBe('refused')
    if (r.state !== 'refused') return
    expect(r.rejections[0]!.path).toContain('constraints')
  })

  it('refuses a phone number hidden in a nested field', () => {
    const r = checkPoschiContext(RAW_CONTEXT({
      instrumentationGaps: [{
        id: 'g', surfaceId: 'provider_signup', description: 'Call +44 7700 900123 for the spec.',
        impact: 'low', recommendedMeasurement: '', note: '',
      }],
    }))
    expect(r.state).toBe('refused')
  })

  it('refuses personal data in a metric definition', () => {
    const r = checkPoschiContext(RAW_CONTEXT({
      metricDefinitions: [{
        id: 'm', name: 'M', definition: 'Owned by aisha@salon.example.', numerator: '', denominator: '',
        primarySide: 'providers', knownLimitations: [], note: '',
      }],
    }))
    expect(r.state).toBe('refused')
  })

  it('refuses a file with a forbidden key', () => {
    expect(checkPoschiContext(RAW_CONTEXT({ customers: [{ x: 1 }] })).state).toBe('refused')
  })

  // Repo paths and env var names are wanted and must not trip the gate.
  it('accepts repository paths and environment variable names', () => {
    const r = checkPoschiContext(RAW_CONTEXT({
      constraints: [{
        id: 'c', description: 'Do not touch apps/web/src/billing/**. STRIPE_WEBHOOK_SECRET is set in prod.',
        source: '', note: '',
      }],
    }))
    expect(r.state).toBe('loaded')
  })
})

describe('loading from disk', () => {
  let dir: string
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'poschi-ctx-')) })
  afterEach(() => { try { rmSync(dir, { recursive: true, force: true }) } catch { /* windows lock */ } })

  it('reports an absent file as absent, not as an error', () => {
    expect(loadPoschiContext(join(dir, 'nope.json')).state).toBe('absent')
  })

  it('reports unparsable JSON as malformed, naming the problem', () => {
    const p = join(dir, 'ctx.json')
    writeFileSync(p, '{ not json')
    const r = loadPoschiContext(p)
    expect(r.state).toBe('malformed')
    if (r.state !== 'malformed') return
    expect(r.detail.length).toBeGreaterThan(0)
  })

  it('loads a good file', () => {
    const p = join(dir, 'ctx.json')
    writeFileSync(p, JSON.stringify(RAW_CONTEXT()))
    expect(loadPoschiContext(p).state).toBe('loaded')
  })

  it('refuses a file larger than the cap without parsing it', () => {
    const p = join(dir, 'ctx.json')
    writeFileSync(p, JSON.stringify({ schemaVersion: '1.1', pad: 'x'.repeat(600_000) }))
    const r = loadPoschiContext(p)
    expect(r.state).toBe('malformed')
    if (r.state !== 'malformed') return
    expect(r.detail).toContain('larger than')
  })
})

describe('merging changes', () => {
  const A = CHANGE({ changeId: 'c1', levers: [], scope: 'all' }) as any
  const B = CHANGE({ changeId: 'c2', date: '2026-08-01', what: 'New matching.', levers: [], scope: 'random_10_percent' }) as any

  // Re-running the prompt must not erase accumulated history.
  it('keeps existing changes the incoming file does not mention', () => {
    expect(mergeChanges([A, B], [A]).map((c) => c.changeId).sort()).toEqual(['c1', 'c2'])
  })

  it('takes the incoming version when the changeId matches', () => {
    const merged = mergeChanges([A], [{ ...A, outcome: 'Activation fell 19 points.' }])
    expect(merged).toHaveLength(1)
    expect(merged[0]!.outcome).toBe('Activation fell 19 points.')
  })

  it('orders newest first, with undated changes last', () => {
    const undated = { ...A, changeId: 'c3', date: 'unknown' }
    expect(mergeChanges([], [B, undated, A]).map((c) => c.date)).toEqual(['2026-09-02', '2026-08-01', 'unknown'])
  })
})

describe('corrections', () => {
  // History is append-only: a correction is a new record, and the original
  // stays in the file. Reasoning must use the correction and not both.
  it('drops a change that a later entry corrects', () => {
    const original = CHANGE({ changeId: 'c1', what: 'Shipped to everyone.', scope: 'all' }) as any
    const correction = CHANGE({
      changeId: 'c1_correction', what: 'Shipped to a random tenth, not everyone.',
      scope: 'random_10_percent', verification: 'corrected', correctsChangeId: 'c1',
    }) as any
    expect(activeChanges([original, correction]).map((c) => c.changeId)).toEqual(['c1_correction'])
  })

  it('keeps everything when nothing is corrected', () => {
    expect(activeChanges([CHANGE(), CHANGE({ changeId: 'c2' })] as any)).toHaveLength(2)
  })

  it('ignores a correction pointing at a change that is not there', () => {
    const orphan = CHANGE({ changeId: 'c9', correctsChangeId: 'never_existed' }) as any
    expect(activeChanges([orphan]).map((c) => c.changeId)).toEqual(['c9'])
  })
})

describe('reading a rollout scope', () => {
  it('recognises a randomised percentage rollout', () => {
    expect(isRandomisedScope('random_10_percent')).toBe(true)
    expect(isRandomisedScope('random_25_percent')).toBe(true)
  })

  // A named subset is not randomly assigned, and treating it as one would let a
  // finding claim strength it has not got.
  it('does not treat a named segment or a full rollout as randomised', () => {
    for (const s of ['all', 'all_new_providers', 'segment:uk_only', 'internal_only', 'unknown', '']) {
      expect(isRandomisedScope(s), s).toBe(false)
    }
  })

  // A staging release cannot have moved a production metric.
  it('excludes scopes that never reached a real user', () => {
    for (const s of ['internal_only', 'staging_only', 'unknown', '']) {
      expect(isProductionScope(s), s).toBe(false)
    }
    for (const s of ['all', 'all_new_providers', 'all_clients', 'random_10_percent', 'segment:uk_only']) {
      expect(isProductionScope(s), s).toBe(true)
    }
  })
})

describe('history coverage', () => {
  // "No recorded change touches this metric" is only informative when the
  // history was actually read across the window. Without that, absence of a
  // record says nothing about absence of a change.
  it('confirms a window inside the reviewed range', () => {
    expect(coversWindow({ reviewedFrom: '2026-03-14', reviewedTo: '2026-09-14', notes: [] }, '2026-09-06', '2026-09-13'))
      .toBe(true)
  })

  it('refuses a window that starts before the review did', () => {
    expect(coversWindow({ reviewedFrom: '2026-09-10', reviewedTo: '2026-09-14', notes: [] }, '2026-09-06', '2026-09-13'))
      .toBe(false)
  })

  it('refuses a window that ends after the review did', () => {
    expect(coversWindow({ reviewedFrom: '2026-03-14', reviewedTo: '2026-09-10', notes: [] }, '2026-09-06', '2026-09-13'))
      .toBe(false)
  })

  it('refuses an unknown range rather than assuming it covers anything', () => {
    expect(coversWindow({ reviewedFrom: 'unknown', reviewedTo: 'unknown', notes: [] }, '2026-09-06', '2026-09-13'))
      .toBe(false)
  })
})
