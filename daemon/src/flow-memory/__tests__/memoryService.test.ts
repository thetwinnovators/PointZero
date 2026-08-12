import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MemoryService } from '../memoryService.js'

let dir: string
let svc: MemoryService

const strategyInput = (over: Record<string, unknown> = {}) => ({
  title: 'ORB favours high relative volume',
  content: 'Opening range breakouts perform better during high relative volume sessions.',
  category: 'pattern_performance' as const,
  validation: { sampleSize: 42, winRate: 0.55, profitFactor: 1.6, lastValidatedAt: new Date().toISOString() },
  ...over,
})

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'flowmem-'))
  svc = new MemoryService(join(dir, 'test.db'))
})
afterEach(() => {
  svc.close()
  rmSync(dir, { recursive: true, force: true })
})

describe('permission gate', () => {
  it('does not persist a memory when autosave is off — it files a suggestion', () => {
    const res = svc.suggest(strategyInput())
    expect(res.outcome).toBe('pending')
    // The decisive assertion: nothing readable by FlowAI was created.
    expect(svc.getUsable()).toHaveLength(0)
    expect(svc.list()).toHaveLength(0)
    expect(svc.listSuggestions()).toHaveLength(1)
  })

  it('records the suggestion in the audit log', () => {
    svc.suggest(strategyInput())
    expect(svc.listAudit().map((e) => e.action)).toContain('suggested')
  })

  it('saves on approval and marks it as user-confirmed', () => {
    const res = svc.suggest(strategyInput())
    if (res.outcome !== 'pending') throw new Error('expected pending')
    const m = svc.approveSuggestion(res.suggestion.id)
    expect(m.status).toBe('active')
    expect(m.permission.savedBy).toBe('user_confirmation')
    expect(svc.getUsable()).toHaveLength(1)
  })

  it('keeps user edits made before saving', () => {
    const res = svc.suggest(strategyInput())
    if (res.outcome !== 'pending') throw new Error('expected pending')
    const m = svc.approveSuggestion(res.suggestion.id, { title: 'My wording', content: 'Edited body.' })
    expect(m.title).toBe('My wording')
    expect(m.content).toBe('Edited body.')
    expect(svc.listAudit().map((e) => e.action)).toContain('edited')
  })

  it('never saves a rejected suggestion', () => {
    const res = svc.suggest(strategyInput())
    if (res.outcome !== 'pending') throw new Error('expected pending')
    svc.rejectSuggestion(res.suggestion.id)
    expect(svc.list()).toHaveLength(0)
    expect(svc.listSuggestions()).toHaveLength(0)
    expect(svc.listAudit().map((e) => e.action)).toContain('rejected')
  })

  it('hides a deferred suggestion until its snooze expires', () => {
    const res = svc.suggest(strategyInput())
    if (res.outcome !== 'pending') throw new Error('expected pending')
    svc.deferSuggestion(res.suggestion.id, 24)
    expect(svc.listSuggestions()).toHaveLength(0)
    expect(svc.listSuggestions(true)).toHaveLength(1)
  })

  it('stops suggesting a muted category', () => {
    svc.muteCategory('pattern_performance')
    const res = svc.suggest(strategyInput())
    expect(res.outcome).toBe('muted')
    expect(svc.listSuggestions()).toHaveLength(0)
  })
})

describe('autosave is per category', () => {
  beforeEach(() => { svc.updateSettings({ mode: 'autosave_approved' }) })

  it('autosaves only the enabled category and asks for every other', () => {
    svc.setAutosave('pattern_performance', true)

    const auto = svc.suggest(strategyInput())
    expect(auto.outcome).toBe('autosaved')

    // A different category must still ask, which is the isolation guarantee.
    const asked = svc.suggest({
      title: 'Never size up after a loss',
      content: 'Do not increase position size after a losing trade.',
      category: 'risk_rule',
      validation: { sampleSize: 30 },
    })
    expect(asked.outcome).toBe('pending')

    const topic = svc.suggest({
      title: 'Options flow', content: 'Track unusual options activity.', category: 'research_topic',
    })
    expect(topic.outcome).toBe('pending')
  })

  it('marks autosaved memory as category_autosave and logs it', () => {
    svc.setAutosave('pattern_performance', true)
    const res = svc.suggest(strategyInput())
    if (res.outcome !== 'autosaved') throw new Error('expected autosaved')
    expect(res.memory.permission.savedBy).toBe('category_autosave')
    expect(res.memory.permission.autosaveCategory).toBe('pattern_performance')
    expect(svc.listAudit().map((e) => e.action)).toContain('autosaved')
  })

  it('supports undo of an autosave, and excludes it afterwards', () => {
    svc.setAutosave('pattern_performance', true)
    const res = svc.suggest(strategyInput())
    if (res.outcome !== 'autosaved') throw new Error('expected autosaved')
    expect(svc.undo(res.undoToken).undone).toBe(true)
    expect(svc.getUsable()).toHaveLength(0)
  })

  it('refuses to undo a memory the user confirmed by hand', () => {
    const res = svc.suggest(strategyInput())
    if (res.outcome !== 'pending') throw new Error('expected pending')
    const m = svc.approveSuggestion(res.suggestion.id)
    expect(svc.undo(m.id).undone).toBe(false)
  })

  it('always_ask overrides an enabled autosave category', () => {
    svc.setAutosave('pattern_performance', true)
    svc.updateSettings({ mode: 'always_ask' })
    expect(svc.suggest(strategyInput()).outcome).toBe('pending')
  })

  it('disableAllAutosave clears every category at once', () => {
    svc.setAutosave('pattern_performance', true)
    svc.setAutosave('risk_rule', true)
    svc.disableAllAutosave()
    expect(svc.getSettings().autosave).toEqual({})
    expect(svc.suggest(strategyInput()).outcome).toBe('pending')
  })

  it('refuses autosave for interpretive categories', () => {
    expect(() => svc.setAutosave('market_context', true)).toThrow()
  })
})

describe('validation gates', () => {
  it('refuses to propose a durable rule from a couple of trades', () => {
    expect(() => svc.suggest(strategyInput({ validation: { sampleSize: 2 } }))).toThrow(/too few/i)
  })

  it('caps a small sample at experimental', () => {
    expect(svc.gradeConfidence('pattern_performance', { sampleSize: 6 }).level).toBe('emerging')
    expect(svc.gradeConfidence('pattern_performance', { sampleSize: 3 }).level).toBe('experimental')
    expect(svc.gradeConfidence('pattern_performance', { sampleSize: 42 }).level).toBe('validated')
    expect(svc.gradeConfidence('pattern_performance', { sampleSize: 120, profitFactor: 1.5 }).level).toBe('high_confidence')
  })

  it('will not call a large losing sample high confidence', () => {
    expect(svc.gradeConfidence('pattern_performance', { sampleSize: 200, profitFactor: 0.7 }).level).toBe('emerging')
  })

  it('flags stale evidence as needing revalidation', () => {
    const old = new Date(Date.now() - 120 * 86_400_000).toISOString()
    expect(svc.gradeConfidence('strategy_rule', { sampleSize: 80, lastValidatedAt: old }).level).toBe('needs_revalidation')
  })

  it('treats a stated preference as the user speaking, not a measurement', () => {
    expect(svc.gradeConfidence('user_preference').level).toBe('high_confidence')
  })
})

describe('conflict detection', () => {
  const existing = {
    title: 'Avoid low-volume breakouts',
    content: 'Avoid breakout entries during low volume sessions because they underperform.',
    category: 'strategy_rule' as const,
    validation: { sampleSize: 40, lastValidatedAt: new Date().toISOString() },
  }

  it('spots an opposing finding on the same subject', () => {
    svc.createManual(existing)
    const conflicts = svc.findConflicts(
      'strategy_rule',
      'Breakout entries during low volume sessions perform well and outperform in technology stocks.',
    )
    expect(conflicts).toHaveLength(1)
    expect(conflicts[0]!.title).toBe('Avoid low-volume breakouts')
  })

  it('routes a conflicting insight to a human even under autosave', () => {
    svc.createManual(existing)
    svc.updateSettings({ mode: 'autosave_approved' })
    svc.setAutosave('strategy_rule', true)
    const res = svc.suggest({
      title: 'Low-volume breakouts working',
      content: 'Breakout entries during low volume sessions perform well and outperform lately.',
      category: 'strategy_rule',
      validation: { sampleSize: 25 },
    })
    expect(res.outcome).toBe('pending')
    if (res.outcome !== 'pending') return
    expect(res.suggestion.conflictsWith?.length).toBe(1)
  })

  it('does not treat a restatement as a conflict', () => {
    svc.createManual(existing)
    expect(svc.findConflicts('strategy_rule', 'Avoid breakout entries during low volume sessions.')).toHaveLength(0)
  })
})

describe('lifecycle and exclusion', () => {
  const make = () => svc.createManual(strategyInput())

  it('excludes deleted memory from everything FlowAI reads', () => {
    const m = make()
    expect(svc.getUsable()).toHaveLength(1)
    svc.delete(m.id)
    expect(svc.getUsable()).toHaveLength(0)
    expect(svc.list()).toHaveLength(0)          // default list hides deleted too
  })

  it('excludes paused and archived memory from reasoning but keeps them listed', () => {
    const paused = make(), archived = make()
    svc.pause(paused.id)
    svc.archive(archived.id)
    expect(svc.getUsable()).toHaveLength(0)
    expect(svc.list()).toHaveLength(2)
  })

  it('restores an archived memory', () => {
    const m = make()
    svc.archive(m.id)
    svc.restore(m.id)
    expect(svc.getUsable()).toHaveLength(1)
  })

  it('will not mark a deleted memory as used', () => {
    const m = make()
    svc.delete(m.id)
    svc.markUsed([m.id])
    expect(svc.listAudit(50).filter((e) => e.action === 'used_in_response')).toHaveLength(0)
  })

  it('records use when a live memory informs a response', () => {
    const m = make()
    svc.markUsed([m.id], 'ranked a setup')
    expect(svc.listAudit(50).some((e) => e.action === 'used_in_response' && e.memoryId === m.id)).toBe(true)
    expect(svc.get(m.id)!.lastUsedAt).toBeTruthy()
  })

  it('flags stale memories for revalidation without deleting them', () => {
    const old = new Date(Date.now() - 200 * 86_400_000).toISOString()
    const m = svc.createManual(strategyInput({ validation: { sampleSize: 40, lastValidatedAt: old } }))
    const flagged = svc.sweepRevalidation()
    expect(flagged.map((f) => f.id)).toContain(m.id)
    expect(svc.get(m.id)!.status).toBe('needs_revalidation')
  })

  it('clears the revalidation flag when fresh evidence arrives', () => {
    const old = new Date(Date.now() - 200 * 86_400_000).toISOString()
    const m = svc.createManual(strategyInput({ validation: { sampleSize: 40, lastValidatedAt: old } }))
    svc.sweepRevalidation()
    const back = svc.revalidate(m.id, { sampleSize: 60, profitFactor: 1.4, lastValidatedAt: new Date().toISOString() })
    expect(back.status).toBe('active')
    expect(back.confidence.level).toBe('high_confidence')
  })
})

describe('trend detection', () => {
  const signal = (subject: string, kind: any, daysAgo = 0) =>
    svc.recordSignal({ subject, kind, weight: 1, occurredAt: new Date(Date.now() - daysAgo * 86_400_000).toISOString() })

  it('surfaces a repeated subject across several interaction kinds', () => {
    signal('options flow', 'search', 1)
    signal('options flow', 'question', 2)
    signal('options flow', 'symbol', 3)
    const trends = svc.detectTrends()
    expect(trends[0]!.subject).toBe('options flow')
    expect(trends[0]!.occurrences).toBe(3)
    expect(trends[0]!.reasons.length).toBeGreaterThan(0)
  })

  it('ignores a subject seen only once', () => {
    signal('one off', 'search')
    expect(svc.detectTrends().find((t) => t.subject === 'one off')).toBeUndefined()
  })

  it('never re-suggests a declined subject', () => {
    signal('options flow', 'search'); signal('options flow', 'question'); signal('options flow', 'symbol')
    svc.declineSubject('options flow')
    expect(svc.detectTrends()).toHaveLength(0)
  })

  it('does not suggest a topic that already exists', () => {
    signal('options flow', 'search'); signal('options flow', 'question'); signal('options flow', 'symbol')
    svc.createTopic({
      name: 'Options Flow', category: 'strategy', source: 'user_created', status: 'active',
      monitoringEnabled: true, permissionStatus: 'user_approved',
    })
    expect(svc.detectTrends()).toHaveLength(0)
  })

  it('returns nothing when trend suggestions are switched off', () => {
    signal('options flow', 'search'); signal('options flow', 'question'); signal('options flow', 'symbol')
    svc.updateSettings({ trendSuggestionsEnabled: false })
    expect(svc.detectTrends()).toHaveLength(0)
  })
})

describe('flow trade guardrails', () => {
  it('saving an insight grants no execution surface', () => {
    // The structural guarantee: this service can create and read memory and
    // nothing else. If an execution method ever appears here, a saved memory
    // becomes one refactor away from placing an order.
    const forbidden = ['placeOrder', 'submitOrder', 'enableAutopilot', 'promote',
                       'approveForAutopilot', 'setStrategyState', 'execute']
    const surface = new Set([
      ...Object.getOwnPropertyNames(Object.getPrototypeOf(svc)),
      ...Object.keys(svc as unknown as Record<string, unknown>),
    ])
    for (const name of forbidden) expect(surface.has(name)).toBe(false)
  })

  it('a saved strategy memory carries no autopilot approval field', () => {
    const m = svc.createManual({
      title: 'Morning bull flags', content: 'High-volume bull flags perform well in morning trend sessions.',
      category: 'strategy_rule', validation: { sampleSize: 38 },
    })
    expect(JSON.stringify(m)).not.toMatch(/autopilot/i)
    expect(m.permission.savedBy).toBe('manual_user_entry')
  })
})

describe('privacy controls', () => {
  it('exports every store together', () => {
    svc.createManual(strategyInput())
    const dump = svc.exportAll()
    expect(dump.memories).toHaveLength(1)
    expect(dump.settings.mode).toBe('always_ask')
    expect(dump.audit.length).toBeGreaterThan(0)
  })

  it('purges one domain and leaves the other intact', () => {
    svc.createManual(strategyInput())
    svc.createManual({ title: 'Prefer filings', content: 'Prioritise SEC filings.', category: 'source_preference' })
    expect(svc.purgeDomain('flow_trade')).toBe(1)
    expect(svc.getUsable('flow_trade')).toHaveLength(0)
    expect(svc.getUsable('research')).toHaveLength(1)
  })

  it('keeps the audit trail after a purge — it is the record that it happened', () => {
    svc.createManual(strategyInput())
    svc.purgeDomain('flow_trade')
    expect(svc.listAudit().some((e) => e.action === 'deleted' && /purged/.test(e.reason ?? ''))).toBe(true)
  })
})
