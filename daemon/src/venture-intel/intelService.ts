// daemon/src/venture-intel/intelService.ts
//
// The loop's orchestrator, and its permission gate.
//
// Signals arrive freely — observing costs nothing and refusing to observe
// would blind the loop. Everything downstream that becomes durable (a problem
// record, a promotion, a sprint, reusable-pattern guidance) passes through a
// human decision, and every step of the journey is written to the audit trail
// so a recommendation can always answer "why am I looking at this?".

import Database from 'better-sqlite3'
import { randomUUID } from 'node:crypto'
import { migrateVentureIntel } from './db.js'
import {
  bestCluster, classificationReasons, classify, confidenceOf, impactOf, maturityOf,
  normalise, opportunityScore, statsOf, subjectKey, urgencyOf, gapToNext, type ClusterStats,
} from './detect.js'
import { crossCheck } from './crossCheck.js'
import { decide, renderProblemStatement } from './recommend.js'
import {
  DEFAULT_INTEL_SETTINGS, INTEL_AUTOSAVE_CATEGORIES, MATURITY_ORDER, SOURCE_FAMILY,
  type CrossCheckResult, type IntelAuditAction, type IntelAuditEvent, type IntelAutosaveCategory,
  type IntelSettings, type Maturity, type RecommendationCard, type SignalSource,
  type VentureOutcome, type VentureProblemStatement, type VentureRecommendation,
  type VentureSignal, type VentureSignalType, type VentureSolutionRecord,
} from './types.js'

const now = () => new Date().toISOString()
const j = <T>(s: string | null | undefined, fb: T): T => {
  if (!s) return fb
  try { return JSON.parse(s) as T } catch { return fb }
}

export interface IngestInput {
  raw: string
  source: SignalSource
  sourceRef?: string
  severity?: VentureSignal['severity']
  occurredAt?: string
  types?: VentureSignalType[]
  metadata?: Record<string, unknown>
}

export interface CandidateView {
  clusterId: string
  label: string
  maturity: Maturity
  stats: ClusterStats
  signals: VentureSignal[]
  contradictions: string[]
  confidence: ReturnType<typeof confidenceOf>
  opportunityScore: number
  gap: ReturnType<typeof gapToNext>
  surfaceable: boolean
  /** Why it is or is not being shown — never silently withheld. */
  surfaceReason: string
}

export class VentureIntelService {
  private db: Database.Database

  constructor(dbPath: string) {
    this.db = new Database(dbPath)
    this.db.pragma('journal_mode = WAL')
    migrateVentureIntel(this.db)
  }

  close(): void { this.db.close() }

  // ── audit ────────────────────────────────────────────────────────────────

  private audit(
    action: IntelAuditAction, actor: 'user' | 'flowagent',
    subjectId?: string, subjectKind?: IntelAuditEvent['subjectKind'], reason?: string,
  ): void {
    this.db.prepare(
      `INSERT INTO venture_intel_audit (id, subject_id, subject_kind, action, actor, reason, timestamp)
       VALUES (?,?,?,?,?,?,?)`,
    ).run(randomUUID(), subjectId ?? null, subjectKind ?? null, action, actor, reason ?? null, now())
  }

  listAudit(limit = 200, subjectId?: string): IntelAuditEvent[] {
    const rows = subjectId
      ? this.db.prepare(`SELECT * FROM venture_intel_audit WHERE subject_id = ? ORDER BY timestamp DESC LIMIT ?`).all(subjectId, limit)
      : this.db.prepare(`SELECT * FROM venture_intel_audit ORDER BY timestamp DESC LIMIT ?`).all(limit)
    return (rows as any[]).map((r) => ({
      id: r.id, subjectId: r.subject_id ?? undefined, subjectKind: r.subject_kind ?? undefined,
      action: r.action, actor: r.actor, reason: r.reason ?? undefined, timestamp: r.timestamp,
    }))
  }

  // ── settings ─────────────────────────────────────────────────────────────

  getSettings(): IntelSettings {
    const row = this.db.prepare(`SELECT payload_json FROM venture_intel_settings WHERE id = 1`).get() as { payload_json: string } | undefined
    if (!row) return { ...DEFAULT_INTEL_SETTINGS }
    const p = j<Partial<IntelSettings>>(row.payload_json, {})
    return {
      ...DEFAULT_INTEL_SETTINGS, ...p,
      autosave: { ...(p.autosave ?? {}) },
      mutedSources: p.mutedSources ?? [],
    }
  }

  updateSettings(patch: Partial<IntelSettings>): IntelSettings {
    const next: IntelSettings = {
      ...this.getSettings(), ...patch,
      autosave: patch.autosave ? { ...this.getSettings().autosave, ...patch.autosave } : this.getSettings().autosave,
      updatedAt: now(),
    }
    this.db.prepare(
      `INSERT INTO venture_intel_settings (id, payload_json, updated_at) VALUES (1,?,?)
         ON CONFLICT(id) DO UPDATE SET payload_json = excluded.payload_json, updated_at = excluded.updated_at`,
    ).run(JSON.stringify(next), next.updatedAt)
    return next
  }

  setAutosave(category: IntelAutosaveCategory, enabled: boolean): IntelSettings {
    if (!INTEL_AUTOSAVE_CATEGORIES.includes(category)) throw new Error(`unknown autosave category: ${category}`)
    const cur = this.getSettings()
    const next = this.updateSettings({ autosave: { ...cur.autosave, [category]: enabled } })
    this.audit('confidence_adjusted', 'user', undefined, undefined, `autosave ${enabled ? 'on' : 'off'}: ${category}`)
    return next
  }

  // ── signal ingestion ─────────────────────────────────────────────────────

  /**
   * Record an observation. Cheap and always allowed — the permission gate is
   * on what becomes durable, not on looking. Muted sources are dropped here so
   * a source the user switched off cannot influence anything downstream.
   */
  ingest(input: IngestInput): { signal: VentureSignal | null; clusterId?: string; dropped?: string } {
    const settings = this.getSettings()
    if (settings.mutedSources.includes(input.source)) {
      return { signal: null, dropped: `source ${input.source} is muted` }
    }
    if (!input.raw?.trim()) return { signal: null, dropped: 'empty signal' }

    const raw = input.raw.trim()
    const types = input.types?.length ? input.types : classify(raw, input.source)
    const subject = subjectKey(raw)
    const signal: VentureSignal = {
      id: randomUUID(),
      raw,
      subject,
      types,
      source: input.source,
      sourceRef: input.sourceRef,
      severity: input.severity ?? 'info',
      occurredAt: input.occurredAt ?? now(),
      createdAt: now(),
      metadata: input.metadata,
    }

    const clusters = this.db.prepare(
      `SELECT id, subject_key AS subjectKey, label FROM venture_clusters WHERE status = 'open'`,
    ).all() as Array<{ id: string; subjectKey: string; label: string }>
    const match = bestCluster(subject, clusters)

    let clusterId: string
    if (match) {
      clusterId = match.id
    } else {
      clusterId = randomUUID()
      this.db.prepare(
        `INSERT INTO venture_clusters (id,label,subject_key,types_json,maturity,signal_count,distinct_days,
           source_families_json,contradiction_searched,contradictions_json,status,first_seen,last_seen,updated_at)
         VALUES (?,?,?,?, 'single_observation', 0, 0, '[]', 0, '[]', 'open', ?,?,?)`,
      ).run(clusterId, raw.slice(0, 120), subject, JSON.stringify(types), signal.occurredAt, signal.occurredAt, now())
      this.audit('cluster_formed', 'flowagent', clusterId, 'cluster', raw.slice(0, 80))
    }

    signal.clusterId = clusterId
    this.db.prepare(
      `INSERT INTO venture_signals (id,raw,subject,types_json,source,source_ref,severity,occurred_at,created_at,cluster_id,metadata_json)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    ).run(
      signal.id, signal.raw, signal.subject, JSON.stringify(signal.types), signal.source,
      signal.sourceRef ?? null, signal.severity, signal.occurredAt, signal.createdAt, clusterId,
      signal.metadata ? JSON.stringify(signal.metadata) : null,
    )
    this.audit('signal_ingested', 'flowagent', signal.id, 'signal',
      `${input.source}: ${classificationReasons(raw, input.source)[0] ?? types.join(', ')}`)

    this.recomputeCluster(clusterId)
    return { signal, clusterId }
  }

  private signalsOf(clusterId: string): VentureSignal[] {
    return (this.db.prepare(
      `SELECT * FROM venture_signals WHERE cluster_id = ? ORDER BY occurred_at ASC`,
    ).all(clusterId) as any[]).map((r) => ({
      id: r.id, raw: r.raw, subject: r.subject, types: j<VentureSignalType[]>(r.types_json, []),
      source: r.source, sourceRef: r.source_ref ?? undefined, severity: r.severity,
      occurredAt: r.occurred_at, createdAt: r.created_at, clusterId: r.cluster_id,
      metadata: r.metadata_json ? j(r.metadata_json, {}) : undefined,
    }))
  }

  private recomputeCluster(clusterId: string): void {
    const signals = this.signalsOf(clusterId)
    if (!signals.length) return
    const row = this.db.prepare(`SELECT contradiction_searched, contradictions_json FROM venture_clusters WHERE id = ?`).get(clusterId) as any
    const stats: ClusterStats = {
      ...statsOf(signals),
      contradictionSearched: !!row?.contradiction_searched,
    }
    const maturity = maturityOf(stats)
    const types = [...new Set(signals.flatMap((s) => s.types))]
    this.db.prepare(
      `UPDATE venture_clusters SET types_json=?, maturity=?, signal_count=?, distinct_days=?,
         source_families_json=?, first_seen=?, last_seen=?, updated_at=? WHERE id=?`,
    ).run(
      JSON.stringify(types), maturity, stats.signalCount, stats.distinctDays,
      JSON.stringify(stats.sourceFamilies),
      signals[0]!.occurredAt, signals[signals.length - 1]!.occurredAt, now(), clusterId,
    )
  }

  /** Record that someone looked for disconfirming evidence — and what they
   *  found. Required before any cluster can reach high confidence. */
  recordContradictionSearch(clusterId: string, contradictions: string[]): CandidateView {
    const existing = j<string[]>(
      (this.db.prepare(`SELECT contradictions_json FROM venture_clusters WHERE id = ?`).get(clusterId) as any)?.contradictions_json, [])
    const merged = [...new Set([...existing, ...contradictions.filter((c) => c.trim())])]
    this.db.prepare(`UPDATE venture_clusters SET contradiction_searched=1, contradictions_json=?, updated_at=? WHERE id=?`)
      .run(JSON.stringify(merged), now(), clusterId)
    this.audit('edited', 'user', clusterId, 'cluster',
      merged.length ? `${merged.length} contradiction(s) recorded` : 'searched, none found')
    this.recomputeCluster(clusterId)
    return this.candidate(clusterId)!
  }

  // ── candidates ───────────────────────────────────────────────────────────

  candidate(clusterId: string): CandidateView | null {
    const row = this.db.prepare(`SELECT * FROM venture_clusters WHERE id = ?`).get(clusterId) as any
    if (!row) return null
    const signals = this.signalsOf(clusterId)
    const contradictions = j<string[]>(row.contradictions_json, [])
    const stats: ClusterStats = { ...statsOf(signals), contradictionSearched: !!row.contradiction_searched }
    const maturity = maturityOf(stats)
    const confidence = confidenceOf(stats, contradictions)
    const impact = impactOf(signals)
    const urgency = urgencyOf(signals, stats)
    const score = opportunityScore({ confidence: confidence.score, user: impact.user, business: impact.business, urgency })

    const settings = this.getSettings()
    const meetsMaturity = MATURITY_ORDER.indexOf(maturity) >= MATURITY_ORDER.indexOf(settings.minMaturityToSurface)
    const meetsConfidence = confidence.score >= settings.minConfidenceToSurface
    const dismissed = !!this.db.prepare(`SELECT 1 FROM venture_intel_dismissed WHERE subject_key = ?`).get(row.subject_key)

    const surfaceReason = dismissed
      ? 'You dismissed this subject.'
      : !meetsMaturity
        ? `Held at ${maturity.replace(/_/g, ' ')} — your threshold is ${settings.minMaturityToSurface.replace(/_/g, ' ')}.`
        : !meetsConfidence
          ? `Confidence ${confidence.score.toFixed(2)} is below your ${settings.minConfidenceToSurface} threshold.`
          : 'Meets your thresholds for surfacing.'

    return {
      clusterId, label: row.label, maturity, stats, signals, contradictions,
      confidence, opportunityScore: score, gap: gapToNext(stats),
      surfaceable: meetsMaturity && meetsConfidence && !dismissed,
      surfaceReason,
    }
  }

  /** Every open candidate, surfaceable or not. The UI shows the held-back ones
   *  under their own heading so the loop is never a black box. */
  listCandidates(): CandidateView[] {
    const ids = (this.db.prepare(`SELECT id FROM venture_clusters WHERE status='open' ORDER BY updated_at DESC`).all() as any[]).map((r) => r.id)
    return ids.map((id) => this.candidate(id)).filter(Boolean) as CandidateView[]
  }

  dismissSubject(clusterId: string, reason?: string): void {
    const row = this.db.prepare(`SELECT subject_key FROM venture_clusters WHERE id = ?`).get(clusterId) as any
    if (!row) throw new Error('cluster not found')
    this.db.prepare(`INSERT INTO venture_intel_dismissed (subject_key, reason, dismissed_at) VALUES (?,?,?)
                       ON CONFLICT(subject_key) DO UPDATE SET reason=excluded.reason, dismissed_at=excluded.dismissed_at`)
      .run(row.subject_key, reason ?? null, now())
    this.db.prepare(`UPDATE venture_clusters SET status='dismissed', updated_at=? WHERE id=?`).run(now(), clusterId)
    this.audit('dismissed', 'user', clusterId, 'cluster', reason)
  }

  // ── problem drafting + recommendation ────────────────────────────────────

  /**
   * Draft a problem statement and a recommendation for a candidate.
   *
   * Drafting is not saving. Nothing durable is written here — the draft is
   * returned for a human to approve, edit or reject, which is what keeps a
   * detected pattern from quietly becoming an accepted fact.
   */
  draft(clusterId: string): { problem: VentureProblemStatement; card: RecommendationCard; document: string } {
    const cand = this.candidate(clusterId)
    if (!cand) throw new Error('cluster not found')
    if (cand.maturity === 'single_observation') {
      throw new Error('A single observation cannot become a problem statement — it needs to recur first.')
    }

    const signals = cand.signals
    const impact = impactOf(signals)
    const urgency = urgencyOf(signals, cand.stats)
    const audience = deriveAudience(signals)
    const supporting = signals.slice(-8).map((s) => `${s.source}: ${s.raw.slice(0, 160)}`)

    const problem: VentureProblemStatement = {
      id: randomUUID(),
      title: titleFrom(cand.label),
      problemSummary: summarise(signals),
      affectedAudience: audience,
      currentBehavior: inferWorkaround(signals),
      desiredOutcome: `Remove the cause of "${titleFrom(cand.label)}" so the people affected stop paying for it in time, retries or lost trust.`,
      evidence: {
        signalCount: cand.stats.signalCount,
        sources: [...new Set(signals.map((s) => s.source))],
        supportingEvidence: supporting,
        contradictoryEvidence: cand.contradictions,
        contradictionSearched: cand.stats.contradictionSearched,
        sourceReferences: signals.map((s) => s.sourceRef).filter(Boolean) as string[],
      },
      impact: {
        userImpact: impact.user,
        businessImpact: impact.business,
        urgency,
        opportunityScore: cand.opportunityScore,
      },
      assumptions: [
        `The ${cand.stats.signalCount} signals describe one problem rather than several that share vocabulary.`,
        'The people affected are represented by the sources observed.',
      ],
      unknowns: cand.gap.missing.length
        ? [`Not yet established: ${cand.gap.missing.join('; ')}`]
        : ['Whether the cause is the surface behaviour or something upstream of it.'],
      risks: [],
      recommendedNextStep: 'monitor',
      confidence: cand.confidence,
      maturity: cand.maturity,
      clusterId,
      status: 'proposed',
      createdAt: now(),
      updatedAt: now(),
    }

    const cc = crossCheck(problem, this.listSolutions())
    const decision = decide({
      maturity: cand.maturity,
      confidence: cand.confidence,
      stats: cand.stats,
      urgency,
      opportunityScore: cand.opportunityScore,
      contradictions: cand.contradictions,
      crossCheck: cc,
    })
    problem.recommendedNextStep = decision.nextStep
    problem.risks = decision.risks
    problem.unknowns = [...new Set([...problem.unknowns, ...decision.openQuestions])]

    const card: RecommendationCard = {
      id: randomUUID(),
      problemId: problem.id,
      problemTitle: problem.title,
      recommendation: decision.recommendation,
      confidence: cand.confidence,
      maturity: cand.maturity,
      evidenceSummary: cand.confidence.explanation,
      affected: audience,
      urgency,
      expectedImpact: impact.user,
      crossCheck: cc,
      reasons: decision.reasons,
      risks: decision.risks,
      openQuestions: decision.openQuestions,
      status: 'pending',
      createdAt: now(),
      updatedAt: now(),
    }

    this.audit('problem_drafted', 'flowagent', clusterId, 'cluster', problem.title)
    this.audit('cross_check_run', 'flowagent', clusterId, 'cluster',
      `${cc.matches.length} historical match(es)`)
    this.audit('recommendation_made', 'flowagent', clusterId, 'cluster', decision.recommendation)

    return { problem, card, document: renderProblemStatement(problem) }
  }

  // ── approval gate ────────────────────────────────────────────────────────

  /**
   * Persist a drafted problem. This is the gate: only a caller acting for the
   * user reaches it, and the record is stamped with who approved it.
   */
  approveProblem(problem: VentureProblemStatement, card?: RecommendationCard, edits?: Partial<VentureProblemStatement>): VentureProblemStatement {
    const merged: VentureProblemStatement = {
      ...problem, ...edits,
      status: 'approved',
      updatedAt: now(),
    }
    this.db.prepare(
      `INSERT INTO venture_problems (id,cluster_id,title,payload_json,status,maturity,confidence,created_at,updated_at)
       VALUES (?,?,?,?,?,?,?,?,?)`,
    ).run(
      merged.id, merged.clusterId ?? null, merged.title, JSON.stringify(merged),
      merged.status, merged.maturity, merged.confidence.score, merged.createdAt, merged.updatedAt,
    )
    if (card) {
      this.db.prepare(
        `INSERT INTO venture_recommendations (id,problem_id,payload_json,status,created_at,updated_at)
         VALUES (?,?,?, 'approved', ?,?)`,
      ).run(card.id, merged.id, JSON.stringify({ ...card, status: 'approved' }), card.createdAt, now())
    }
    if (merged.clusterId) {
      this.db.prepare(`UPDATE venture_clusters SET status='promoted', updated_at=? WHERE id=?`).run(now(), merged.clusterId)
    }
    if (edits && Object.keys(edits).length) this.audit('edited', 'user', merged.id, 'problem', 'edited before approval')
    this.audit('approved', 'user', merged.id, 'problem', merged.title)
    this.audit('promoted', 'user', merged.clusterId ?? merged.id, 'cluster', `promoted to problem ${merged.id}`)
    return merged
  }

  rejectProblem(clusterId: string, reason?: string): void {
    this.db.prepare(`UPDATE venture_clusters SET status='rejected', updated_at=? WHERE id=?`).run(now(), clusterId)
    this.audit('rejected', 'user', clusterId, 'cluster', reason)
  }

  listProblems(status?: string): VentureProblemStatement[] {
    const rows = status
      ? this.db.prepare(`SELECT payload_json FROM venture_problems WHERE status=? ORDER BY updated_at DESC`).all(status)
      : this.db.prepare(`SELECT payload_json FROM venture_problems ORDER BY updated_at DESC`).all()
    return (rows as any[]).map((r) => j<VentureProblemStatement>(r.payload_json, {} as any))
  }

  getProblem(id: string): VentureProblemStatement | null {
    const r = this.db.prepare(`SELECT payload_json FROM venture_problems WHERE id=?`).get(id) as any
    return r ? j<VentureProblemStatement>(r.payload_json, {} as any) : null
  }

  /** Explicit, separate permission — a problem record is not a sprint mandate. */
  startSprint(problemId: string): VentureProblemStatement {
    const p = this.getProblem(problemId)
    if (!p) throw new Error('problem not found')
    if (p.status !== 'approved') throw new Error('only an approved problem can start a sprint')
    const next = { ...p, status: 'approved' as const, updatedAt: now() }
    this.db.prepare(`UPDATE venture_problems SET payload_json=?, updated_at=? WHERE id=?`)
      .run(JSON.stringify(next), next.updatedAt, problemId)
    this.audit('sprint_started', 'user', problemId, 'problem', p.title)
    return next
  }

  // ── historical solutions ─────────────────────────────────────────────────

  listSolutions(): VentureSolutionRecord[] {
    return (this.db.prepare(`SELECT payload_json FROM venture_solutions ORDER BY recorded_at DESC`).all() as any[])
      .map((r) => j<VentureSolutionRecord>(r.payload_json, {} as any))
  }

  recordSolution(input: Omit<VentureSolutionRecord, 'id' | 'createdAt' | 'updatedAt' | 'patternsApproved'> & { patternsApproved?: boolean }): VentureSolutionRecord {
    const rec: VentureSolutionRecord = {
      ...input,
      // Patterns are history until the user approves them as guidance.
      patternsApproved: input.patternsApproved ?? false,
      id: randomUUID(), createdAt: now(), updatedAt: now(),
    }
    this.db.prepare(
      `INSERT INTO venture_solutions (id,title,payload_json,patterns_approved,outcome_status,recorded_at,created_at,updated_at)
       VALUES (?,?,?,?,?,?,?,?)`,
    ).run(rec.id, rec.title, JSON.stringify(rec), rec.patternsApproved ? 1 : 0,
          rec.outcome.status, rec.recordedAt, rec.createdAt, rec.updatedAt)
    this.audit('outcome_recorded', 'user', rec.id, 'solution', `${rec.title} — ${rec.outcome.status}`)
    return rec
  }

  /** Approving patterns is its own permission: it turns a record of what
   *  happened into advice the loop will repeat. */
  approvePatterns(solutionId: string, approved = true): VentureSolutionRecord {
    const r = this.db.prepare(`SELECT payload_json FROM venture_solutions WHERE id=?`).get(solutionId) as any
    if (!r) throw new Error('solution not found')
    const rec = j<VentureSolutionRecord>(r.payload_json, {} as any)
    const next = { ...rec, patternsApproved: approved, updatedAt: now() }
    this.db.prepare(`UPDATE venture_solutions SET payload_json=?, patterns_approved=?, updated_at=? WHERE id=?`)
      .run(JSON.stringify(next), approved ? 1 : 0, next.updatedAt, solutionId)
    this.audit('patterns_approved', 'user', solutionId, 'solution', approved ? 'approved as reusable' : 'withdrawn')
    return next
  }

  crossCheckProblem(problemId: string): CrossCheckResult {
    const p = this.getProblem(problemId)
    if (!p) throw new Error('problem not found')
    const res = crossCheck(p, this.listSolutions())
    this.audit('cross_check_run', 'user', problemId, 'problem', `${res.matches.length} match(es)`)
    return res
  }

  // ── outcomes and learning ────────────────────────────────────────────────

  /**
   * Record what actually happened.
   *
   * This is the only path by which confidence in a pattern may rise, and it is
   * driven by external results — never by the fact that FlowAgent recommended
   * something. A recommendation is not evidence for itself.
   */
  recordOutcome(input: Omit<VentureOutcome, 'id' | 'recordedAt'>): VentureOutcome {
    const outcome: VentureOutcome = { ...input, id: randomUUID(), recordedAt: now() }
    this.db.prepare(`INSERT INTO venture_outcomes (id,problem_id,payload_json,recorded_at) VALUES (?,?,?,?)`)
      .run(outcome.id, outcome.problemId, JSON.stringify(outcome), outcome.recordedAt)
    this.audit('outcome_recorded', 'user', outcome.problemId, 'problem',
      outcome.problemWasReal === false ? 'problem was not real' : 'outcome captured')
    return outcome
  }

  listOutcomes(problemId?: string): VentureOutcome[] {
    const rows = problemId
      ? this.db.prepare(`SELECT payload_json FROM venture_outcomes WHERE problem_id=? ORDER BY recorded_at DESC`).all(problemId)
      : this.db.prepare(`SELECT payload_json FROM venture_outcomes ORDER BY recorded_at DESC`).all()
    return (rows as any[]).map((r) => j<VentureOutcome>(r.payload_json, {} as any))
  }

  /**
   * What the loop has learned about its own judgement. Reported rather than
   * silently applied — a system that quietly retunes itself on thin data is
   * how a loop drifts.
   */
  learningReport(): {
    outcomes: number
    problemsConfirmedReal: number
    problemsNotReal: number
    recommendationUsefulRate: number | null
    predictiveEvidence: Array<{ item: string; n: number }>
    misleadingEvidence: Array<{ item: string; n: number }>
    patternsThatWorked: Array<{ item: string; n: number }>
    patternsThatFailed: Array<{ item: string; n: number }>
    note: string
  } {
    const outcomes = this.listOutcomes()
    const tally = (xs: string[][]) => {
      const m = new Map<string, number>()
      for (const list of xs) for (const x of list) m.set(x, (m.get(x) ?? 0) + 1)
      return [...m.entries()].map(([item, n]) => ({ item, n })).sort((a, b) => b.n - a.n)
    }
    const useful = outcomes.filter((o) => o.recommendationUseful !== null)
    return {
      outcomes: outcomes.length,
      problemsConfirmedReal: outcomes.filter((o) => o.problemWasReal === true).length,
      problemsNotReal: outcomes.filter((o) => o.problemWasReal === false).length,
      recommendationUsefulRate: useful.length
        ? Number((useful.filter((o) => o.recommendationUseful).length / useful.length).toFixed(2))
        : null,
      predictiveEvidence: tally(outcomes.map((o) => o.predictiveEvidence ?? [])),
      misleadingEvidence: tally(outcomes.map((o) => o.misleadingEvidence ?? [])),
      patternsThatWorked: tally(outcomes.map((o) => o.patternsThatWorked ?? [])),
      patternsThatFailed: tally(outcomes.map((o) => o.patternsThatFailed ?? [])),
      note: outcomes.length < 5
        ? 'Too few outcomes to draw conclusions — this is a record, not yet a lesson.'
        : 'Based on recorded outcomes only. FlowAgent never counts its own recommendation as evidence.',
    }
  }

  stats(): Record<string, number> {
    const c = (sql: string, ...a: unknown[]) => (this.db.prepare(sql).get(...a) as any).c as number
    return {
      signals:    c(`SELECT COUNT(*) c FROM venture_signals`),
      openClusters: c(`SELECT COUNT(*) c FROM venture_clusters WHERE status='open'`),
      surfaceable: this.listCandidates().filter((x) => x.surfaceable).length,
      problems:   c(`SELECT COUNT(*) c FROM venture_problems`),
      solutions:  c(`SELECT COUNT(*) c FROM venture_solutions`),
      outcomes:   c(`SELECT COUNT(*) c FROM venture_outcomes`),
      auditEvents: c(`SELECT COUNT(*) c FROM venture_intel_audit`),
    }
  }
}

// ── small derivations ──────────────────────────────────────────────────────

const AUDIENCE_HINT: Array<[RegExp, string]> = [
  [/\bworkflow|automation|agent\b/i, 'Users running workflows and automations'],
  [/\btrade|position|watchlist|signal\b/i, 'Flow Trade operators'],
  [/\bdocument|folder|upload|pdf\b/i, 'Users managing documents'],
  [/\btopic|research|search\b/i, 'Users doing research'],
  [/\bmoney|budget|invoice|expense\b/i, 'Money Flow users'],
  [/\bventure|idea|sprint|prd\b/i, 'Venture Flow users'],
]

function deriveAudience(signals: readonly VentureSignal[]): string[] {
  const text = signals.map((s) => s.raw).join(' ')
  const out = AUDIENCE_HINT.filter(([re]) => re.test(text)).map(([, label]) => label)
  return out.length ? [...new Set(out)] : ['FlowAgent users (segment not yet identified)']
}

function titleFrom(label: string): string {
  const t = label.replace(/\s+/g, ' ').trim()
  return t.length > 90 ? `${t.slice(0, 87)}…` : t
}

function summarise(signals: readonly VentureSignal[]): string {
  const sources = [...new Set(signals.map((s) => s.source))]
  const worst = signals.reduce((m, s) => (['critical', 'high'].includes(s.severity) ? s : m), signals[0]!)
  return `Observed ${signals.length} times across ${sources.length} source type(s) (${sources.join(', ')}). `
    + `Representative observation: “${worst.raw.slice(0, 200)}”.`
}

const WORKAROUND = [
  [/retry|retries|again/i, 'People retry the action.'],
  [/manual|by hand|spreadsheet/i, 'People fall back to doing it manually.'],
  [/support|ask|help/i, 'People ask for help.'],
  [/ignore|skip|abandon/i, 'People abandon the task.'],
] as const

function inferWorkaround(signals: readonly VentureSignal[]): string {
  const text = signals.map((s) => s.raw).join(' ')
  const hits = WORKAROUND.filter(([re]) => re.test(text)).map(([, s]) => s)
  return hits.length ? hits.join(' ') : ''
}
