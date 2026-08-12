// daemon/src/learning-graph/graphService.ts
//
// The persistent learning graph's service layer.
//
// `learn()` is the single entrance. Everything it does — resolving identity,
// adding evidence, moving a strength, creating an edge — writes a GraphEvent,
// because the difference between a graph that shows knowledge and a graph that
// shows LEARNING is entirely in whether the changes were recorded.

import Database from 'better-sqlite3'
import { randomUUID } from 'node:crypto'
import { migrateLearningGraph } from './db.js'
import {
  calculateRelationshipStrength, confidenceLevelOf, decayFor, evidenceWeight,
  isProtected, labelKey, labelSimilarity, recencyWeight, resolveNode,
} from './resolve.js'
import {
  bandOf, DEFAULT_GRAPH_SETTINGS, GRAPH_AUTOSAVE_CATEGORIES, GRAPH_TUNING,
  type EventSourceType, type GraphAutosaveCategory, type GraphEdge, type GraphEvent,
  type GraphEventType, type GraphEvidence, type GraphNode, type GraphNodeType,
  type GraphRelationType, type GraphSettings,
} from './types.js'

const now = () => new Date().toISOString()
const j = <T>(s: string | null | undefined, fb: T): T => {
  if (!s) return fb
  try { return JSON.parse(s) as T } catch { return fb }
}

export interface LearnInput {
  node: {
    type: GraphNodeType
    label: string
    description?: string
    tags?: string[]
    aliases?: string[]
    metadata?: Record<string, unknown>
  }
  /** Optional relationship to record at the same time. */
  relatesTo?: {
    type: GraphNodeType
    label: string
    relation: GraphRelationType
    explanation: string
  }
  evidence: {
    sourceType: EventSourceType
    sourceId?: string
    family?: string
    detail: string
    stance?: 'supports' | 'contradicts'
    reliability?: number
    observedAt?: string
  }
  origin?: GraphNode['provenance']['origin']
  createdBy?: 'user' | 'flowai' | 'system'
  /** Which autosave category this falls under. Absent means it needs approval. */
  category?: GraphAutosaveCategory
}

export interface LearnResult {
  node: GraphNode
  edge?: GraphEdge
  events: GraphEvent[]
  /** True when the change was held for approval rather than saved. */
  pendingApproval: boolean
  reason?: string
}

export class LearningGraphService {
  private db: Database.Database

  constructor(dbPath: string) {
    this.db = new Database(dbPath)
    this.db.pragma('journal_mode = WAL')
    migrateLearningGraph(this.db)
  }

  close(): void { this.db.close() }

  // ── settings ─────────────────────────────────────────────────────────────

  getSettings(): GraphSettings {
    const row = this.db.prepare(`SELECT payload_json FROM graph_settings WHERE id=1`).get() as any
    if (!row) return { ...DEFAULT_GRAPH_SETTINGS }
    const p = j<Partial<GraphSettings>>(row.payload_json, {})
    return { ...DEFAULT_GRAPH_SETTINGS, ...p, autosave: { ...DEFAULT_GRAPH_SETTINGS.autosave, ...(p.autosave ?? {}) } }
  }

  updateSettings(patch: Partial<GraphSettings>): GraphSettings {
    const cur = this.getSettings()
    const next: GraphSettings = {
      ...cur, ...patch,
      autosave: patch.autosave ? { ...cur.autosave, ...patch.autosave } : cur.autosave,
      updatedAt: now(),
    }
    this.db.prepare(`INSERT INTO graph_settings (id,payload_json,updated_at) VALUES (1,?,?)
                       ON CONFLICT(id) DO UPDATE SET payload_json=excluded.payload_json, updated_at=excluded.updated_at`)
      .run(JSON.stringify(next), next.updatedAt)
    return next
  }

  setAutosave(category: GraphAutosaveCategory, enabled: boolean): GraphSettings {
    if (!GRAPH_AUTOSAVE_CATEGORIES.includes(category)) throw new Error(`unknown category: ${category}`)
    return this.updateSettings({ autosave: { ...this.getSettings().autosave, [category]: enabled } })
  }

  /** Stamp the visit so "since you last looked" has a reference point. */
  markVisited(): string {
    const at = now()
    this.updateSettings({ lastVisitedAt: at })
    return at
  }

  // ── row mapping ──────────────────────────────────────────────────────────

  private rowToNode(r: any): GraphNode {
    return {
      id: r.id, type: r.type, label: r.label, description: r.description ?? undefined,
      aliases: j<string[]>(r.aliases_json, []),
      status: r.status,
      confidence: { score: r.confidence, level: r.conf_level, reason: r.conf_reason ?? undefined },
      provenance: { origin: r.origin, sourceIds: j<string[]>(r.source_ids_json, []), createdBy: r.created_by },
      evidenceCount: r.evidence_count,
      firstSeenAt: r.first_seen_at, lastSeenAt: r.last_seen_at,
      createdAt: r.created_at, updatedAt: r.updated_at,
      lastViewedAt: r.last_viewed_at ?? undefined, lastChangedAt: r.last_changed_at,
      tags: j<string[]>(r.tags_json, []),
      metadata: r.metadata_json ? j(r.metadata_json, {}) : undefined,
    }
  }

  private rowToEdge(r: any): GraphEdge {
    return {
      id: r.id, sourceNodeId: r.source_node_id, targetNodeId: r.target_node_id,
      relation: r.relation, label: r.label ?? undefined, status: r.status,
      strength: r.strength, confidence: r.confidence, evidenceCount: r.evidence_count,
      supportingSourceIds: j<string[]>(r.supporting_json, []),
      contradictingSourceIds: j<string[]>(r.contradicting_json, []),
      firstObservedAt: r.first_observed_at, lastObservedAt: r.last_observed_at,
      createdAt: r.created_at, updatedAt: r.updated_at, lastChangedAt: r.last_changed_at,
      createdBy: r.created_by, explanation: r.explanation,
      metadata: r.metadata_json ? j(r.metadata_json, {}) : undefined,
    }
  }

  // ── events ───────────────────────────────────────────────────────────────

  private emit(e: {
    type: GraphEventType; title: string; summary: string; explanation?: string
    nodeIds?: string[]; edgeIds?: string[]; sourceType: EventSourceType; sourceIds?: string[]
    importance?: GraphEvent['importance']; confidence?: number; undoable?: boolean
  }): GraphEvent {
    const ev: GraphEvent = {
      id: randomUUID(), type: e.type,
      nodeIds: e.nodeIds ?? [], edgeIds: e.edgeIds ?? [],
      title: e.title, summary: e.summary, explanation: e.explanation,
      sourceType: e.sourceType, sourceIds: e.sourceIds ?? [],
      importance: e.importance ?? 'low', confidence: e.confidence ?? 0.5,
      createdAt: now(), undoable: e.undoable ?? false,
    }
    this.db.prepare(
      `INSERT INTO graph_events (id,type,node_ids_json,edge_ids_json,title,summary,explanation,
         source_type,source_ids_json,importance,confidence,created_at,undoable)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    ).run(ev.id, ev.type, JSON.stringify(ev.nodeIds), JSON.stringify(ev.edgeIds), ev.title, ev.summary,
          ev.explanation ?? null, ev.sourceType, JSON.stringify(ev.sourceIds), ev.importance,
          ev.confidence, ev.createdAt, ev.undoable ? 1 : 0)
    return ev
  }

  listEvents(opts: { since?: string; limit?: number; types?: GraphEventType[]; unreadOnly?: boolean } = {}): GraphEvent[] {
    const where: string[] = []
    const args: unknown[] = []
    if (opts.since) { where.push('created_at >= ?'); args.push(opts.since) }
    if (opts.types?.length) { where.push(`type IN (${opts.types.map(() => '?').join(',')})`); args.push(...opts.types) }
    if (opts.unreadOnly) where.push('read_at IS NULL')
    const sql = `SELECT * FROM graph_events${where.length ? ` WHERE ${where.join(' AND ')}` : ''} ORDER BY created_at DESC LIMIT ?`
    args.push(opts.limit ?? 200)
    return (this.db.prepare(sql).all(...args) as any[]).map((r) => ({
      id: r.id, type: r.type, nodeIds: j<string[]>(r.node_ids_json, []), edgeIds: j<string[]>(r.edge_ids_json, []),
      title: r.title, summary: r.summary, explanation: r.explanation ?? undefined,
      sourceType: r.source_type, sourceIds: j<string[]>(r.source_ids_json, []),
      importance: r.importance, confidence: r.confidence, createdAt: r.created_at,
      readAt: r.read_at ?? undefined, acknowledgedAt: r.acknowledged_at ?? undefined,
      undoable: !!r.undoable, expiresAt: r.expires_at ?? undefined,
    }))
  }

  markEventsRead(ids: string[]): number {
    if (!ids.length) return 0
    const stmt = this.db.prepare(`UPDATE graph_events SET read_at=? WHERE id=? AND read_at IS NULL`)
    let n = 0
    this.db.transaction(() => { for (const id of ids) n += stmt.run(now(), id).changes })()
    return n
  }

  acknowledgeEvent(id: string): void {
    this.db.prepare(`UPDATE graph_events SET acknowledged_at=?, read_at=COALESCE(read_at,?) WHERE id=?`).run(now(), now(), id)
  }

  // ── nodes ────────────────────────────────────────────────────────────────

  listNodes(opts: { status?: string[]; type?: GraphNodeType; limit?: number } = {}): GraphNode[] {
    const where = [`status != 'deleted'`]
    const args: unknown[] = []
    if (opts.status?.length) { where.push(`status IN (${opts.status.map(() => '?').join(',')})`); args.push(...opts.status) }
    if (opts.type) { where.push('type = ?'); args.push(opts.type) }
    const sql = `SELECT * FROM graph_nodes WHERE ${where.join(' AND ')} ORDER BY last_changed_at DESC${opts.limit ? ' LIMIT ?' : ''}`
    if (opts.limit) args.push(opts.limit)
    return (this.db.prepare(sql).all(...args) as any[]).map((r) => this.rowToNode(r))
  }

  getNode(id: string): GraphNode | null {
    const r = this.db.prepare(`SELECT * FROM graph_nodes WHERE id=?`).get(id)
    return r ? this.rowToNode(r) : null
  }

  private writeNode(n: GraphNode): void {
    this.db.prepare(
      `INSERT INTO graph_nodes (id,type,label,label_key,description,aliases_json,status,confidence,conf_level,
         conf_reason,origin,source_ids_json,created_by,evidence_count,first_seen_at,last_seen_at,
         created_at,updated_at,last_viewed_at,last_changed_at,tags_json,metadata_json)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(id) DO UPDATE SET
         label=excluded.label, label_key=excluded.label_key, description=excluded.description,
         aliases_json=excluded.aliases_json, status=excluded.status, confidence=excluded.confidence,
         conf_level=excluded.conf_level, conf_reason=excluded.conf_reason,
         source_ids_json=excluded.source_ids_json, evidence_count=excluded.evidence_count,
         last_seen_at=excluded.last_seen_at, updated_at=excluded.updated_at,
         last_viewed_at=excluded.last_viewed_at, last_changed_at=excluded.last_changed_at,
         tags_json=excluded.tags_json, metadata_json=excluded.metadata_json`,
    ).run(
      n.id, n.type, n.label, labelKey(n.label), n.description ?? null, JSON.stringify(n.aliases),
      n.status, n.confidence.score, n.confidence.level, n.confidence.reason ?? null,
      n.provenance.origin, JSON.stringify(n.provenance.sourceIds), n.provenance.createdBy,
      n.evidenceCount, n.firstSeenAt, n.lastSeenAt, n.createdAt, n.updatedAt,
      n.lastViewedAt ?? null, n.lastChangedAt, JSON.stringify(n.tags),
      n.metadata ? JSON.stringify(n.metadata) : null,
    )
  }

  // ── edges ────────────────────────────────────────────────────────────────

  listEdges(opts: { includeHidden?: boolean; showInferred?: boolean } = {}): GraphEdge[] {
    const rows = this.db.prepare(`SELECT * FROM graph_edges WHERE status != 'deleted'`).all() as any[]
    const edges = rows.map((r) => this.rowToEdge(r))
    if (opts.includeHidden) return edges
    const showInferred = opts.showInferred ?? this.getSettings().showInferred
    // A candidate-band edge is never drawn; an inferred one only when asked for.
    return edges.filter((e) => {
      const band = bandOf(e.confidence)
      if (band === 'candidate') return false
      if (band === 'inferred') return showInferred
      return true
    })
  }

  edgesOf(nodeId: string): GraphEdge[] {
    return (this.db.prepare(
      `SELECT * FROM graph_edges WHERE (source_node_id=? OR target_node_id=?) AND status != 'deleted'`,
    ).all(nodeId, nodeId) as any[]).map((r) => this.rowToEdge(r))
  }

  private writeEdge(e: GraphEdge): void {
    this.db.prepare(
      `INSERT INTO graph_edges (id,source_node_id,target_node_id,relation,label,status,strength,confidence,
         evidence_count,supporting_json,contradicting_json,first_observed_at,last_observed_at,
         created_at,updated_at,last_changed_at,created_by,explanation,metadata_json)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(source_node_id,target_node_id,relation) DO UPDATE SET
         status=excluded.status, strength=excluded.strength, confidence=excluded.confidence,
         evidence_count=excluded.evidence_count, supporting_json=excluded.supporting_json,
         contradicting_json=excluded.contradicting_json, last_observed_at=excluded.last_observed_at,
         updated_at=excluded.updated_at, last_changed_at=excluded.last_changed_at,
         explanation=excluded.explanation, label=excluded.label`,
    ).run(
      e.id, e.sourceNodeId, e.targetNodeId, e.relation, e.label ?? null, e.status,
      e.strength, e.confidence, e.evidenceCount, JSON.stringify(e.supportingSourceIds),
      JSON.stringify(e.contradictingSourceIds), e.firstObservedAt, e.lastObservedAt,
      e.createdAt, e.updatedAt, e.lastChangedAt, e.createdBy, e.explanation,
      e.metadata ? JSON.stringify(e.metadata) : null,
    )
  }

  // ── evidence ─────────────────────────────────────────────────────────────

  private addEvidence(subjectId: string, kind: 'node' | 'edge', ev: LearnInput['evidence']): GraphEvidence {
    const rec: GraphEvidence = {
      id: randomUUID(), subjectId, subjectKind: kind,
      sourceType: ev.sourceType, sourceId: ev.sourceId,
      family: ev.family ?? ev.sourceType,
      detail: ev.detail, stance: ev.stance ?? 'supports',
      reliability: ev.reliability ?? 0.6,
      observedAt: ev.observedAt ?? now(), createdAt: now(),
    }
    this.db.prepare(
      `INSERT INTO graph_evidence (id,subject_id,subject_kind,source_type,source_id,family,detail,stance,reliability,observed_at,created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    ).run(rec.id, rec.subjectId, rec.subjectKind, rec.sourceType, rec.sourceId ?? null,
          rec.family, rec.detail, rec.stance, rec.reliability, rec.observedAt, rec.createdAt)
    return rec
  }

  evidenceFor(subjectId: string): GraphEvidence[] {
    return (this.db.prepare(`SELECT * FROM graph_evidence WHERE subject_id=? ORDER BY observed_at DESC`).all(subjectId) as any[])
      .map((r) => ({
        id: r.id, subjectId: r.subject_id, subjectKind: r.subject_kind, sourceType: r.source_type,
        sourceId: r.source_id ?? undefined, family: r.family, detail: r.detail, stance: r.stance,
        reliability: r.reliability, observedAt: r.observed_at, createdAt: r.created_at,
      }))
  }

  // ── the learning entrance ────────────────────────────────────────────────

  /**
   * Record something learned. Resolves identity first so evidence lands on the
   * existing node rather than a near-duplicate, updates strength using
   * independent-evidence weighting, and emits an event for every change.
   */
  learn(input: LearnInput): LearnResult {
    const settings = this.getSettings()
    const origin = input.origin ?? 'flowai'
    const createdBy = input.createdBy ?? 'flowai'
    const events: GraphEvent[] = []

    // Anything not covered by an enabled autosave category waits for approval.
    const autoAllowed = input.category ? settings.autosave[input.category] === true : false
    const needsApproval = createdBy !== 'user' && !autoAllowed

    const existing = this.listNodes()
    const resolved = resolveNode(input.node.label, input.node.type, existing)

    let node: GraphNode
    if (resolved) {
      const prev = resolved.node
      const aliases = new Set([...prev.aliases, ...(input.node.aliases ?? [])])
      // Any different SPELLING that resolved here becomes an alias, so the next
      // occurrence matches exactly instead of relying on similarity again.
      // Comparing keys rather than labels would miss "FlowTrade" vs "Flow
      // Trade" — they share a key, which is exactly why they resolved.
      if (input.node.label.trim() !== prev.label.trim()) aliases.add(input.node.label.trim())

      node = {
        ...prev,
        aliases: [...aliases],
        description: prev.description ?? input.node.description,
        tags: [...new Set([...prev.tags, ...(input.node.tags ?? [])])],
        evidenceCount: prev.evidenceCount + 1,
        lastSeenAt: now(),
        updatedAt: now(),
        lastChangedAt: now(),
        status: prev.status === 'archived' ? 'updated' : (prev.status === 'new' ? 'active' : 'updated'),
      }
      const bumped = Math.min(1, prev.confidence.score + 0.06)
      node.confidence = {
        score: Number(bumped.toFixed(3)),
        level: confidenceLevelOf(bumped),
        reason: `${node.evidenceCount} supporting observation(s)`,
      }
      this.writeNode(node)
      this.addEvidence(node.id, 'node', input.evidence)
      events.push(this.emit({
        type: 'evidence_added',
        title: `More evidence for ${node.label}`,
        summary: input.evidence.detail.slice(0, 200),
        explanation: `Matched the existing node by ${resolved.how.replace('_', ' ')} (${resolved.score.toFixed(2)}).`,
        nodeIds: [node.id], sourceType: input.evidence.sourceType,
        sourceIds: input.evidence.sourceId ? [input.evidence.sourceId] : [],
        confidence: node.confidence.score,
      }))
    } else {
      node = {
        id: randomUUID(), type: input.node.type, label: input.node.label,
        description: input.node.description, aliases: input.node.aliases ?? [],
        status: needsApproval ? 'pending_review' : 'new',
        confidence: { score: createdBy === 'user' ? 0.9 : 0.4, level: createdBy === 'user' ? 'confirmed' : 'emerging',
                      reason: createdBy === 'user' ? 'Created by you' : 'First observation' },
        provenance: { origin, sourceIds: input.evidence.sourceId ? [input.evidence.sourceId] : [], createdBy },
        evidenceCount: 1,
        firstSeenAt: now(), lastSeenAt: now(), createdAt: now(), updatedAt: now(), lastChangedAt: now(),
        tags: input.node.tags ?? [], metadata: input.node.metadata,
      }
      this.writeNode(node)
      this.addEvidence(node.id, 'node', input.evidence)
      events.push(this.emit({
        type: input.node.type === 'topic' ? 'topic_detected' : 'node_created',
        title: `New ${input.node.type.replace(/_/g, ' ')}: ${node.label}`,
        summary: input.evidence.detail.slice(0, 200),
        explanation: needsApproval ? 'Held for your review — no autosave category covers this.' : undefined,
        nodeIds: [node.id], sourceType: input.evidence.sourceType,
        sourceIds: input.evidence.sourceId ? [input.evidence.sourceId] : [],
        importance: 'medium', confidence: node.confidence.score, undoable: true,
      }))
    }

    let edge: GraphEdge | undefined
    if (input.relatesTo) {
      edge = this.relate({
        from: node,
        toType: input.relatesTo.type,
        toLabel: input.relatesTo.label,
        relation: input.relatesTo.relation,
        explanation: input.relatesTo.explanation,
        evidence: input.evidence,
        createdBy,
        origin,
        events,
      })
    }

    return { node, edge, events, pendingApproval: needsApproval && node.status === 'pending_review',
             reason: needsApproval ? 'No autosave category covers this change.' : undefined }
  }

  private relate(args: {
    from: GraphNode; toType: GraphNodeType; toLabel: string
    relation: GraphRelationType; explanation: string
    evidence: LearnInput['evidence']; createdBy: 'user' | 'flowai' | 'system'
    origin: GraphNode['provenance']['origin']; events: GraphEvent[]
  }): GraphEdge {
    const existingNodes = this.listNodes()
    const targetResolved = resolveNode(args.toLabel, args.toType, existingNodes)
    let target: GraphNode
    if (targetResolved) {
      target = targetResolved.node
    } else {
      target = {
        id: randomUUID(), type: args.toType, label: args.toLabel, aliases: [],
        status: 'new',
        confidence: { score: 0.4, level: 'emerging', reason: 'Created while recording a relationship' },
        provenance: { origin: args.origin, sourceIds: [], createdBy: args.createdBy },
        evidenceCount: 1,
        firstSeenAt: now(), lastSeenAt: now(), createdAt: now(), updatedAt: now(), lastChangedAt: now(),
        tags: [],
      }
      this.writeNode(target)
      args.events.push(this.emit({
        type: 'node_created', title: `New ${args.toType.replace(/_/g, ' ')}: ${target.label}`,
        summary: `Created while recording: ${args.explanation}`,
        nodeIds: [target.id], sourceType: args.evidence.sourceType, importance: 'low',
        confidence: 0.4, undoable: true,
      }))
    }

    const row = this.db.prepare(
      `SELECT * FROM graph_edges WHERE source_node_id=? AND target_node_id=? AND relation=?`,
    ).get(args.from.id, target.id, args.relation) as any

    const stance = args.evidence.stance ?? 'supports'
    const reliability = args.evidence.reliability ?? 0.6
    const observedAt = args.evidence.observedAt ?? now()
    const family = args.evidence.family ?? args.evidence.sourceType

    if (row) {
      const prev = this.rowToEdge(row)
      const prior = this.evidenceFor(prev.id)
      const sameFamily = prior.filter((e) => e.family === family).length
      const families = new Set(prior.map((e) => e.family)).size + (sameFamily ? 0 : 1)

      const weight = evidenceWeight(sameFamily, families)
      const penalty = stance === 'contradicts' ? 0.22 : 0
      const strength = calculateRelationshipStrength(
        prev.strength, stance === 'supports' ? weight : 0, reliability, recencyWeight(observedAt), penalty,
      )

      const next: GraphEdge = {
        ...prev,
        strength,
        // Confidence tracks strength but is held back by contradictions on file.
        confidence: Number(Math.max(0, Math.min(1, strength - 0.1 * prev.contradictingSourceIds.length)).toFixed(4)),
        evidenceCount: prev.evidenceCount + 1,
        supportingSourceIds: stance === 'supports' && args.evidence.sourceId
          ? [...new Set([...prev.supportingSourceIds, args.evidence.sourceId])] : prev.supportingSourceIds,
        contradictingSourceIds: stance === 'contradicts' && args.evidence.sourceId
          ? [...new Set([...prev.contradictingSourceIds, args.evidence.sourceId])] : prev.contradictingSourceIds,
        lastObservedAt: observedAt,
        updatedAt: now(), lastChangedAt: now(),
        status: stance === 'contradicts' ? 'contradicted' : (strength > prev.strength ? 'strengthened' : 'weakened'),
        explanation: args.explanation || prev.explanation,
      }
      this.writeEdge(next)
      this.addEvidence(next.id, 'edge', args.evidence)
      args.events.push(this.emit({
        type: stance === 'contradicts' ? 'edge_contradicted' : (strength > prev.strength ? 'edge_strengthened' : 'edge_weakened'),
        title: `${stance === 'contradicts' ? 'Contradicted' : strength > prev.strength ? 'Relationship strengthened' : 'Relationship weakened'}: ${args.from.label} ${args.relation.replace(/_/g, ' ')} ${target.label}`,
        summary: `${prev.strength.toFixed(2)} → ${strength.toFixed(2)} · ${args.evidence.detail.slice(0, 140)}`,
        explanation: next.explanation,
        nodeIds: [args.from.id, target.id], edgeIds: [next.id],
        sourceType: args.evidence.sourceType,
        sourceIds: args.evidence.sourceId ? [args.evidence.sourceId] : [],
        importance: stance === 'contradicts' ? 'high' : 'medium',
        confidence: next.confidence,
      }))
      return next
    }

    const initial = stance === 'contradicts' ? 0.2 : 0.35 * reliability + 0.1
    const edge: GraphEdge = {
      id: randomUUID(), sourceNodeId: args.from.id, targetNodeId: target.id,
      relation: args.relation, status: 'new',
      strength: Number(initial.toFixed(4)),
      confidence: Number(initial.toFixed(4)),
      evidenceCount: 1,
      supportingSourceIds: stance === 'supports' && args.evidence.sourceId ? [args.evidence.sourceId] : [],
      contradictingSourceIds: stance === 'contradicts' && args.evidence.sourceId ? [args.evidence.sourceId] : [],
      firstObservedAt: observedAt, lastObservedAt: observedAt,
      createdAt: now(), updatedAt: now(), lastChangedAt: now(),
      createdBy: args.createdBy, explanation: args.explanation,
    }
    this.writeEdge(edge)
    this.addEvidence(edge.id, 'edge', args.evidence)
    args.events.push(this.emit({
      type: 'relationship_discovered',
      title: `New connection: ${args.from.label} ${args.relation.replace(/_/g, ' ')} ${target.label}`,
      summary: args.explanation,
      explanation: `Confidence ${edge.confidence.toFixed(2)} — ${bandOf(edge.confidence)} band.`,
      nodeIds: [args.from.id, target.id], edgeIds: [edge.id],
      sourceType: args.evidence.sourceType,
      sourceIds: args.evidence.sourceId ? [args.evidence.sourceId] : [],
      importance: 'medium', confidence: edge.confidence, undoable: true,
    }))
    return edge
  }

  // ── approval + curation ──────────────────────────────────────────────────

  confirmNode(id: string): GraphNode {
    const n = this.getNode(id)
    if (!n) throw new Error('node not found')
    const next: GraphNode = {
      ...n, status: 'active',
      confidence: { score: 0.95, level: 'confirmed', reason: 'Confirmed by you' },
      provenance: { ...n.provenance, createdBy: 'user' },
      updatedAt: now(), lastChangedAt: now(),
    }
    this.writeNode(next)
    this.emit({
      type: 'node_confirmed', title: `Confirmed: ${n.label}`,
      summary: 'You confirmed this as knowledge rather than inference.',
      nodeIds: [id], sourceType: 'user', importance: 'medium', confidence: 0.95,
    })
    return next
  }

  /** Promote an inferred edge to confirmed. Gated because presenting an
   *  inference as fact is the exact failure the confidence bands prevent. */
  confirmEdge(id: string): GraphEdge {
    const r = this.db.prepare(`SELECT * FROM graph_edges WHERE id=?`).get(id) as any
    if (!r) throw new Error('edge not found')
    const prev = this.rowToEdge(r)
    const next: GraphEdge = {
      ...prev, status: 'active', strength: Math.max(prev.strength, 0.85), confidence: 0.9,
      createdBy: 'user', updatedAt: now(), lastChangedAt: now(),
    }
    this.writeEdge(next)
    this.emit({
      type: 'user_approved', title: `Connection confirmed`,
      summary: next.explanation, nodeIds: [next.sourceNodeId, next.targetNodeId], edgeIds: [id],
      sourceType: 'user', importance: 'medium', confidence: 0.9,
    })
    return next
  }

  rejectEdge(id: string, reason?: string): void {
    const r = this.db.prepare(`SELECT * FROM graph_edges WHERE id=?`).get(id) as any
    if (!r) throw new Error('edge not found')
    const prev = this.rowToEdge(r)
    this.db.prepare(`UPDATE graph_edges SET status='deleted', updated_at=?, last_changed_at=? WHERE id=?`)
      .run(now(), now(), id)
    this.emit({
      type: 'user_rejected', title: 'Connection rejected',
      summary: reason ?? prev.explanation, nodeIds: [prev.sourceNodeId, prev.targetNodeId], edgeIds: [id],
      sourceType: 'user', importance: 'low', confidence: 1,
    })
  }

  setNodeStatus(id: string, status: GraphNode['status'], reason?: string): GraphNode {
    const n = this.getNode(id)
    if (!n) throw new Error('node not found')
    const next = { ...n, status, updatedAt: now(), lastChangedAt: now() }
    this.writeNode(next)
    this.emit({
      type: status === 'archived' ? 'node_archived' : status === 'deleted' ? 'node_deleted' : 'node_updated',
      title: `${n.label} — ${status.replace(/_/g, ' ')}`,
      summary: reason ?? `Status changed to ${status}.`,
      nodeIds: [id], sourceType: 'user', importance: 'low', confidence: 1,
    })
    return next
  }

  touchViewed(id: string): void {
    this.db.prepare(`UPDATE graph_nodes SET last_viewed_at=? WHERE id=?`).run(now(), id)
  }

  // ── duplicates ───────────────────────────────────────────────────────────

  /** Possible duplicates, proposed rather than merged — merging established
   *  nodes is destructive and needs a human. */
  duplicateCandidates(): Array<{ a: GraphNode; b: GraphNode; similarity: number; pairKey: string }> {
    const nodes = this.listNodes()
    const decided = new Set((this.db.prepare(`SELECT pair_key FROM graph_merge_decisions`).all() as any[]).map((r) => r.pair_key))
    const out: Array<{ a: GraphNode; b: GraphNode; similarity: number; pairKey: string }> = []
    for (let i = 0; i < nodes.length; i++) {
      for (let k = i + 1; k < nodes.length; k++) {
        const a = nodes[i]!, b = nodes[k]!
        if (a.type !== b.type) continue
        const sim = labelSimilarity(a.label, b.label)
        if (sim < GRAPH_TUNING.duplicateThreshold) continue
        const pairKey = [a.id, b.id].sort().join('|')
        if (decided.has(pairKey)) continue
        out.push({ a, b, similarity: Number(sim.toFixed(2)), pairKey })
      }
    }
    return out.sort((x, y) => y.similarity - x.similarity)
  }

  mergeNodes(keepId: string, mergeId: string): GraphNode {
    const keep = this.getNode(keepId), gone = this.getNode(mergeId)
    if (!keep || !gone) throw new Error('node not found')
    const merged: GraphNode = {
      ...keep,
      aliases: [...new Set([...keep.aliases, gone.label, ...gone.aliases])],
      tags: [...new Set([...keep.tags, ...gone.tags])],
      evidenceCount: keep.evidenceCount + gone.evidenceCount,
      updatedAt: now(), lastChangedAt: now(), status: 'updated',
    }
    this.db.transaction(() => {
      this.writeNode(merged)
      this.db.prepare(`UPDATE graph_evidence SET subject_id=? WHERE subject_id=?`).run(keepId, mergeId)
      // Re-point edges; the unique constraint drops any that would collide.
      for (const e of this.edgesOf(mergeId)) {
        const src = e.sourceNodeId === mergeId ? keepId : e.sourceNodeId
        const tgt = e.targetNodeId === mergeId ? keepId : e.targetNodeId
        if (src === tgt) { this.db.prepare(`UPDATE graph_edges SET status='deleted' WHERE id=?`).run(e.id); continue }
        try {
          this.db.prepare(`UPDATE graph_edges SET source_node_id=?, target_node_id=?, last_changed_at=? WHERE id=?`)
            .run(src, tgt, now(), e.id)
        } catch { this.db.prepare(`UPDATE graph_edges SET status='deleted' WHERE id=?`).run(e.id) }
      }
      this.db.prepare(`UPDATE graph_nodes SET status='deleted', updated_at=?, last_changed_at=? WHERE id=?`)
        .run(now(), now(), mergeId)
      this.db.prepare(`INSERT INTO graph_merge_decisions (pair_key,decision,decided_at) VALUES (?,?,?)
                         ON CONFLICT(pair_key) DO UPDATE SET decision=excluded.decision, decided_at=excluded.decided_at`)
        .run([keepId, mergeId].sort().join('|'), 'merged', now())
    })()
    this.emit({
      type: 'nodes_merged', title: `Merged “${gone.label}” into “${keep.label}”`,
      summary: 'Their evidence and relationships now sit on one node.',
      nodeIds: [keepId, mergeId], sourceType: 'user', importance: 'medium', confidence: 1,
    })
    return merged
  }

  keepSeparate(aId: string, bId: string): void {
    this.db.prepare(`INSERT INTO graph_merge_decisions (pair_key,decision,decided_at) VALUES (?,?,?)
                       ON CONFLICT(pair_key) DO UPDATE SET decision=excluded.decision, decided_at=excluded.decided_at`)
      .run([aId, bId].sort().join('|'), 'separate', now())
  }

  // ── maintenance ──────────────────────────────────────────────────────────

  /**
   * Age the graph. Decay weakens stale inferences toward invisibility but
   * never deletes, and never touches anything the user created or confirmed —
   * a graph that silently forgets what you told it is worse than one that
   * remembers too much.
   */
  runMaintenance(): { decayed: number; staled: number; revalidation: number } {
    const settings = this.getSettings()
    const nodes = new Map(this.listNodes().map((n) => [n.id, n]))
    let decayed = 0, staled = 0, revalidation = 0

    for (const e of this.listEdges({ includeHidden: true })) {
      const src = nodes.get(e.sourceNodeId)
      const prot = e.createdBy === 'user' || (src ? isProtected(src) : false)
      const { strength, applied } = decayFor(e.strength, e.lastObservedAt, { protected: prot, enabled: settings.decayEnabled })
      if (!applied || strength === e.strength) continue
      decayed++
      const status = strength < GRAPH_TUNING.staleBelow ? 'weakened' : e.status
      this.writeEdge({ ...e, strength, confidence: Math.min(e.confidence, strength), status, updatedAt: now(), lastChangedAt: now() })
      if (strength < GRAPH_TUNING.staleBelow) {
        staled++
        this.emit({
          type: 'edge_weakened', title: `Connection weakening: ${src?.label ?? 'node'} → ${nodes.get(e.targetNodeId)?.label ?? 'node'}`,
          summary: `No fresh evidence since ${e.lastObservedAt.slice(0, 10)} — strength now ${strength.toFixed(2)}.`,
          nodeIds: [e.sourceNodeId, e.targetNodeId], edgeIds: [e.id],
          sourceType: 'system', importance: 'low', confidence: strength,
        })
      }
    }

    for (const n of nodes.values()) {
      if (isProtected(n) || n.status === 'archived' || n.status === 'needs_revalidation') continue
      const age = (Date.now() - Date.parse(n.lastSeenAt)) / 86_400_000
      if (age <= GRAPH_TUNING.revalidateAfterDays) continue
      this.writeNode({ ...n, status: 'needs_revalidation', updatedAt: now(), lastChangedAt: now() })
      revalidation++
      this.emit({
        type: 'revalidation_required', title: `Still true? ${n.label}`,
        summary: `Nothing new in ${Math.round(age)} days.`,
        nodeIds: [n.id], sourceType: 'system', importance: 'low', confidence: n.confidence.score,
      })
    }
    return { decayed, staled, revalidation }
  }

  stats(): Record<string, number> {
    const c = (sql: string, ...a: unknown[]) => (this.db.prepare(sql).get(...a) as any).c as number
    return {
      nodes: c(`SELECT COUNT(*) c FROM graph_nodes WHERE status != 'deleted'`),
      edges: c(`SELECT COUNT(*) c FROM graph_edges WHERE status != 'deleted'`),
      pendingReview: c(`SELECT COUNT(*) c FROM graph_nodes WHERE status='pending_review'`)
        + c(`SELECT COUNT(*) c FROM graph_edges WHERE status='pending_review'`),
      needsRevalidation: c(`SELECT COUNT(*) c FROM graph_nodes WHERE status='needs_revalidation'`),
      evidence: c(`SELECT COUNT(*) c FROM graph_evidence`),
      events: c(`SELECT COUNT(*) c FROM graph_events`),
      unreadEvents: c(`SELECT COUNT(*) c FROM graph_events WHERE read_at IS NULL`),
    }
  }
}
