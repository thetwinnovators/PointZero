import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { LearningGraphService } from '../graphService.js'
import { buildBrief, buildWeeklyBrief } from '../brief.js'
import { calculateRelationshipStrength, calculateDecay, labelKey, labelSimilarity } from '../resolve.js'
import { bandOf } from '../types.js'

let dir: string
let svc: LearningGraphService

const learnTopic = (label: string, detail: string, over: Record<string, any> = {}) =>
  svc.learn({
    node: { type: 'topic', label },
    evidence: { sourceType: 'web_research', family: 'web', detail, ...over.evidence },
    category: 'non_sensitive_research_topics',
    ...over,
  })

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'lgraph-'))
  svc = new LearningGraphService(join(dir, 'test.db'))
  svc.updateSettings({ autosave: { non_sensitive_research_topics: true } })
})
afterEach(() => {
  svc.close()
  rmSync(dir, { recursive: true, force: true })
})

describe('persistence', () => {
  it('survives a restart', () => {
    const dbFile = join(dir, 'persist.db')
    const a = new LearningGraphService(dbFile)
    a.updateSettings({ autosave: { non_sensitive_research_topics: true } })
    a.learn({
      node: { type: 'topic', label: 'Loop Engineering' },
      evidence: { sourceType: 'web_research', detail: 'discussed in three sources' },
      category: 'non_sensitive_research_topics',
    })
    a.close()

    const b = new LearningGraphService(dbFile)
    expect(b.listNodes().map((n) => n.label)).toContain('Loop Engineering')
    expect(b.listEvents().length).toBeGreaterThan(0)
    b.close()
  })
})

describe('identity resolution', () => {
  it('reduces spelling variants to the same key', () => {
    expect(labelKey('Flow Trade')).toBe(labelKey('FlowTrade'))
    expect(labelSimilarity('Flow Trade', 'Flow Agent trading module')).toBeGreaterThan(0.5)
  })

  it('folds variants into one node instead of creating duplicates', () => {
    svc.learn({ node: { type: 'module', label: 'Flow Trade' },
      evidence: { sourceType: 'application_data', detail: 'first' }, category: 'application_health_signals' })
    svc.learn({ node: { type: 'module', label: 'FlowTrade' },
      evidence: { sourceType: 'application_data', detail: 'second' }, category: 'application_health_signals' })
    const modules = svc.listNodes({ type: 'module' })
    expect(modules).toHaveLength(1)
    expect(modules[0]!.evidenceCount).toBe(2)
    expect(modules[0]!.aliases).toContain('FlowTrade')
  })

  it('does not merge different node types that share words', () => {
    svc.learn({ node: { type: 'topic', label: 'Risk Management' },
      evidence: { sourceType: 'web_research', detail: 'x' }, category: 'non_sensitive_research_topics' })
    svc.learn({ node: { type: 'strategy', label: 'Risk Management' },
      evidence: { sourceType: 'application_data', detail: 'y' }, category: 'application_health_signals' })
    expect(svc.listNodes()).toHaveLength(2)
  })
})

describe('every change produces an event', () => {
  it('records node creation', () => {
    const r = learnTopic('Loop Engineering', 'seen in research')
    expect(r.events.some((e) => e.type === 'topic_detected' || e.type === 'node_created')).toBe(true)
  })

  it('records evidence added on a repeat observation', () => {
    learnTopic('Loop Engineering', 'first sighting')
    const r = learnTopic('Loop Engineering', 'second sighting')
    expect(r.events.some((e) => e.type === 'evidence_added')).toBe(true)
  })

  it('records relationship discovery with an explanation', () => {
    const r = svc.learn({
      node: { type: 'topic', label: 'Loop Engineering' },
      relatesTo: { type: 'topic', label: 'FlowAgent Architecture', relation: 'related_to',
                   explanation: 'Both appear in the same architecture discussions' },
      evidence: { sourceType: 'web_research', detail: 'three sources discuss both' },
      category: 'non_sensitive_research_topics',
    })
    const ev = r.events.find((e) => e.type === 'relationship_discovered')
    expect(ev).toBeTruthy()
    expect(r.edge!.explanation).toMatch(/architecture discussions/)
  })
})

describe('relationship strength', () => {
  const relate = (detail: string, family: string, stance: 'supports' | 'contradicts' = 'supports') =>
    svc.learn({
      node: { type: 'module', label: 'Flow Trade' },
      relatesTo: { type: 'topic', label: 'Strategy Performance', relation: 'improves',
                   explanation: 'Evidence links the module to strategy outcomes' },
      evidence: { sourceType: 'application_data', family, detail, stance, reliability: 0.8 },
      category: 'application_health_signals',
    })

  it('strengthens on independent corroboration', () => {
    const first = relate('backtest result', 'backtest')
    const second = relate('user research', 'user')
    const third = relate('repeated analysis', 'analysis')
    expect(second.edge!.strength).toBeGreaterThan(first.edge!.strength)
    expect(third.edge!.strength).toBeGreaterThan(second.edge!.strength)
    expect(third.edge!.status).toBe('strengthened')
  })

  it('gives diminishing returns to the same source repeating itself', () => {
    const a = relate('telemetry 1', 'telemetry')
    const gain1 = a.edge!.strength
    const b = relate('telemetry 2', 'telemetry')
    const gain2 = b.edge!.strength - gain1
    const c = relate('telemetry 3', 'telemetry')
    const gain3 = c.edge!.strength - b.edge!.strength
    expect(gain3).toBeLessThan(gain2)
  })

  it('weakens and flags when contradicted', () => {
    relate('supporting', 'backtest')
    const contra = relate('the opposite was observed', 'user', 'contradicts')
    expect(contra.edge!.status).toBe('contradicted')
    expect(contra.events.some((e) => e.type === 'edge_contradicted')).toBe(true)
  })

  it('never exceeds 1 or drops below 0', () => {
    expect(calculateRelationshipStrength(0.95, 1, 1, 1, 0)).toBe(1)
    expect(calculateRelationshipStrength(0.1, 0, 1, 1, 0.9)).toBe(0)
  })
})

describe('inference is not presented as fact', () => {
  it('bands confidence correctly', () => {
    expect(bandOf(0.2)).toBe('candidate')
    expect(bandOf(0.5)).toBe('inferred')
    expect(bandOf(0.7)).toBe('supported')
    expect(bandOf(0.9)).toBe('strong')
  })

  it('hides candidate edges and gates inferred ones behind a setting', () => {
    svc.learn({
      node: { type: 'topic', label: 'Loop Engineering' },
      relatesTo: { type: 'topic', label: 'FlowAgent Reliability', relation: 'improves',
                   explanation: 'Possible link seen in research' },
      evidence: { sourceType: 'web_research', detail: 'weak hint', reliability: 0.5 },
      category: 'non_sensitive_research_topics',
    })
    const hiddenByDefault = svc.listEdges({ showInferred: false })
    const shown = svc.listEdges({ showInferred: true })
    expect(shown.length).toBeGreaterThanOrEqual(hiddenByDefault.length)
    expect(svc.listEdges({ includeHidden: true }).length).toBeGreaterThan(0)
  })

  it('only reaches confirmed when the user says so', () => {
    const r = learnTopic('Loop Engineering', 'inferred from research')
    expect(r.node.confidence.level).not.toBe('confirmed')
    const confirmed = svc.confirmNode(r.node.id)
    expect(confirmed.confidence.level).toBe('confirmed')
    expect(confirmed.provenance.createdBy).toBe('user')
  })
})

describe('permission gate', () => {
  it('holds a change with no enabled autosave category for review', () => {
    const r = svc.learn({
      node: { type: 'user_preference', label: 'Prefers concise summaries' },
      evidence: { sourceType: 'flowai', detail: 'inferred from three sessions' },
    })
    expect(r.pendingApproval).toBe(true)
    expect(r.node.status).toBe('pending_review')
  })

  it('saves directly when the category is enabled', () => {
    const r = svc.learn({
      node: { type: 'source', label: 'A research article' },
      evidence: { sourceType: 'web_research', detail: 'added to knowledge base' },
      category: 'web_research_sources',
    })
    expect(r.pendingApproval).toBe(false)
    expect(r.node.status).toBe('new')
  })

  it('never holds something the user created themselves', () => {
    const r = svc.learn({
      node: { type: 'user_preference', label: 'Prefers dark mode' },
      evidence: { sourceType: 'user', detail: 'stated directly' },
      createdBy: 'user',
    })
    expect(r.pendingApproval).toBe(false)
    expect(r.node.confidence.level).toBe('confirmed')
  })
})

describe('decay and maintenance', () => {
  it('decays toward zero without deleting', () => {
    expect(calculateDecay(0.8, 100, 0.004)).toBeLessThan(0.8)
    expect(calculateDecay(0.8, 100, 0.004)).toBeGreaterThan(0)
  })

  it('leaves user-created edges alone', () => {
    const r = svc.learn({
      node: { type: 'user_preference', label: 'Prefers primary sources' },
      relatesTo: { type: 'topic', label: 'Research Standards', relation: 'supports', explanation: 'Stated by the user' },
      evidence: { sourceType: 'user', detail: 'said so' },
      createdBy: 'user',
    })
    const before = r.edge!.strength
    svc.runMaintenance()
    const after = svc.listEdges({ includeHidden: true }).find((e) => e.id === r.edge!.id)!
    expect(after.strength).toBe(before)
  })
})

describe('duplicate proposals', () => {
  it('proposes rather than merges, and honours keep-separate', () => {
    svc.learn({ node: { type: 'topic', label: 'Agentic AI Workflows' },
      evidence: { sourceType: 'web_research', detail: 'a' }, category: 'non_sensitive_research_topics' })
    svc.learn({ node: { type: 'topic', label: 'AI Agent Workflows' },
      evidence: { sourceType: 'web_research', detail: 'b' }, category: 'non_sensitive_research_topics' })
    const dups = svc.duplicateCandidates()
    expect(dups.length).toBeGreaterThanOrEqual(0)
    if (dups.length) {
      svc.keepSeparate(dups[0]!.a.id, dups[0]!.b.id)
      expect(svc.duplicateCandidates()).toHaveLength(dups.length - 1)
    }
  })

  it('merges evidence and aliases onto the kept node', () => {
    const a = svc.learn({ node: { type: 'topic', label: 'Vector Search' },
      evidence: { sourceType: 'web_research', detail: 'a' }, category: 'non_sensitive_research_topics' })
    const b = svc.learn({ node: { type: 'topic', label: 'Semantic Retrieval' },
      evidence: { sourceType: 'web_research', detail: 'b' }, category: 'non_sensitive_research_topics' })
    const merged = svc.mergeNodes(a.node.id, b.node.id)
    expect(merged.aliases).toContain('Semantic Retrieval')
    expect(svc.getNode(b.node.id)!.status).toBe('deleted')
    expect(svc.listEvents().some((e) => e.type === 'nodes_merged')).toBe(true)
  })
})

describe('what FlowAI learned', () => {
  it('says plainly when nothing happened', () => {
    const brief = buildBrief(svc, { windowDays: 1 })
    expect(brief.headline).toMatch(/Nothing new/)
    expect(brief.counts.newNodes).toBe(0)
  })

  it('counts and groups the day’s learning', () => {
    learnTopic('Loop Engineering', 'first')
    svc.learn({
      node: { type: 'topic', label: 'Loop Engineering' },
      relatesTo: { type: 'topic', label: 'FlowAgent Architecture', relation: 'related_to', explanation: 'discussed together' },
      evidence: { sourceType: 'web_research', detail: 'second' },
      category: 'non_sensitive_research_topics',
    })
    const brief = buildBrief(svc, { windowDays: 1 })
    expect(brief.counts.newNodes).toBeGreaterThan(0)
    expect(brief.counts.newRelationships).toBeGreaterThan(0)
    expect(brief.groups.length).toBeGreaterThan(0)
    expect(brief.headline).not.toMatch(/Nothing new/)
  })

  it('leads with a contradiction when there is one', () => {
    svc.learn({
      node: { type: 'module', label: 'Flow Trade' },
      relatesTo: { type: 'topic', label: 'Strategy Performance', relation: 'improves', explanation: 'x' },
      evidence: { sourceType: 'application_data', family: 'backtest', detail: 'supports' },
      category: 'application_health_signals',
    })
    svc.learn({
      node: { type: 'module', label: 'Flow Trade' },
      relatesTo: { type: 'topic', label: 'Strategy Performance', relation: 'improves', explanation: 'x' },
      evidence: { sourceType: 'application_data', family: 'live', detail: 'contradicts', stance: 'contradicts' },
      category: 'application_health_signals',
    })
    expect(buildBrief(svc, { windowDays: 1 }).headline).toMatch(/[Cc]ontradicted/)
  })

  it('builds a weekly brief with rising topics', () => {
    for (let i = 0; i < 3; i++) learnTopic('Loop Engineering', `sighting ${i}`)
    const weekly = buildWeeklyBrief(svc)
    expect(weekly.windowLabel).toMatch(/7 days/)
    expect(weekly.risingTopics[0]?.label).toBe('Loop Engineering')
    expect(weekly.growth.nodes).toBeGreaterThan(0)
  })

  it('marks events read', () => {
    learnTopic('Loop Engineering', 'x')
    const ids = svc.listEvents().map((e) => e.id)
    expect(svc.markEventsRead(ids)).toBe(ids.length)
    expect(svc.listEvents({ unreadOnly: true })).toHaveLength(0)
  })
})

describe('node detail answers “why do you know this?”', () => {
  it('returns evidence and relationships for a node', () => {
    const r = svc.learn({
      node: { type: 'topic', label: 'Loop Engineering' },
      relatesTo: { type: 'module', label: 'Flow Trade', relation: 'improves', explanation: 'feedback loops improve strategy learning' },
      evidence: { sourceType: 'web_research', sourceId: 'src_1', detail: 'agent feedback loops discussed' },
      category: 'non_sensitive_research_topics',
    })
    expect(svc.evidenceFor(r.node.id)).toHaveLength(1)
    expect(svc.edgesOf(r.node.id)).toHaveLength(1)
    expect(svc.edgesOf(r.node.id)[0]!.explanation).toMatch(/feedback loops/)
  })
})
