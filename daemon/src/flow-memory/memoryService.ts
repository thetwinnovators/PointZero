// daemon/src/flow-memory/memoryService.ts
//
// The permission gate for durable memory.
//
// Everything FlowAI wants to remember enters through `suggest()`. That method
// is the only way a memory is created from analysis, and it decides between
// two outcomes and no others: save under a category autosave the user granted,
// or file a suggestion that waits for a decision. There is no third path, and
// no other method creates a memory from a model observation.

import Database from 'better-sqlite3'
import { randomUUID } from 'node:crypto'
import { migrateFlowMemory } from './db.js'
import {
  ALL_CATEGORIES, AUTOSAVABLE_CATEGORIES, CATEGORY_DOMAIN, DEFAULT_SETTINGS,
  type AuditAction, type ConfidenceLevel, type FlowMemory, type MemoryAuditEvent,
  type MemoryCategory, type MemoryConfidence, type MemorySettings, type MemorySource,
  type MemoryStatus, type MemorySuggestion, type MemoryValidation, type ResearchTopic,
  type TrendSignal,
} from './types.js'

const now = () => new Date().toISOString()
const j = <T>(s: string | null | undefined, fallback: T): T => {
  if (!s) return fallback
  try { return JSON.parse(s) as T } catch { return fallback }
}

/** Statuses a memory must be in for FlowAI to read it back as knowledge.
 *  Deleted, archived, pending and paused are all excluded — the acceptance
 *  criterion is that deleted memory never influences future reasoning. */
const USABLE_STATUSES: MemoryStatus[] = ['active', 'needs_revalidation']

const REVALIDATE_AFTER_DAYS = 45

/** Words that flip the meaning of an otherwise similar sentence. Used to tell
 *  a genuine contradiction from a restatement. */
const NEGATIVE_MARKERS = /\b(avoid|never|do not|don't|poorly|underperform|worse|fail|weak|reduce|stop)\b/i
const POSITIVE_MARKERS = /\b(prefer|always|perform|outperform|better|strong|success|improve|increase|works)\b/i

const norm = (s: string) => String(s ?? '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim()
const STOP = new Set(['the','and','for','with','that','this','from','have','has','are','was','were','been','during','when','than','into','over','under','a','an','of','in','on','to','is','it','be','at','by','or','as'])
const terms = (s: string) => new Set(norm(s).split(' ').filter((w) => w.length > 3 && !STOP.has(w)))

function overlap(a: string, b: string): number {
  const A = terms(a), B = terms(b)
  if (!A.size || !B.size) return 0
  let shared = 0
  for (const w of A) if (B.has(w)) shared++
  return shared / Math.min(A.size, B.size)
}

export interface SuggestInput {
  title: string
  content: string
  category: MemoryCategory
  rationale?: string
  evidenceSummary?: string
  validation?: MemoryValidation
  source?: MemorySource
  tags?: string[]
}

export type SuggestOutcome =
  | { outcome: 'autosaved'; memory: FlowMemory; undoToken: string }
  | { outcome: 'pending'; suggestion: MemorySuggestion }
  | { outcome: 'muted'; category: MemoryCategory }

export class MemoryService {
  private db: Database.Database

  constructor(dbPath: string) {
    this.db = new Database(dbPath)
    this.db.pragma('journal_mode = WAL')
    migrateFlowMemory(this.db)
  }

  close(): void { this.db.close() }

  // ── audit ────────────────────────────────────────────────────────────────

  private audit(action: AuditAction, actor: 'user' | 'flowai', memoryId?: string, reason?: string): void {
    this.db.prepare(
      `INSERT INTO flow_memory_audit (id, memory_id, action, actor, reason, timestamp) VALUES (?,?,?,?,?,?)`,
    ).run(randomUUID(), memoryId ?? null, action, actor, reason ?? null, now())
  }

  listAudit(limit = 200, memoryId?: string): MemoryAuditEvent[] {
    const rows = memoryId
      ? this.db.prepare(`SELECT * FROM flow_memory_audit WHERE memory_id = ? ORDER BY timestamp DESC LIMIT ?`).all(memoryId, limit)
      : this.db.prepare(`SELECT * FROM flow_memory_audit ORDER BY timestamp DESC LIMIT ?`).all(limit)
    return (rows as any[]).map((r) => ({
      id: r.id, memoryId: r.memory_id ?? undefined, action: r.action,
      actor: r.actor, reason: r.reason ?? undefined, timestamp: r.timestamp,
    }))
  }

  // ── settings ─────────────────────────────────────────────────────────────

  getSettings(): MemorySettings {
    const row = this.db.prepare(`SELECT payload_json FROM flow_memory_settings WHERE id = 1`).get() as { payload_json: string } | undefined
    if (!row) return { ...DEFAULT_SETTINGS }
    const parsed = j<Partial<MemorySettings>>(row.payload_json, {})
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      autosave: { ...(parsed.autosave ?? {}) },
      mutedCategories: parsed.mutedCategories ?? [],
      notifications: { ...DEFAULT_SETTINGS.notifications, ...(parsed.notifications ?? {}) },
    }
  }

  private writeSettings(s: MemorySettings): MemorySettings {
    const next = { ...s, updatedAt: now() }
    this.db.prepare(
      `INSERT INTO flow_memory_settings (id, payload_json, updated_at) VALUES (1,?,?)
         ON CONFLICT(id) DO UPDATE SET payload_json = excluded.payload_json, updated_at = excluded.updated_at`,
    ).run(JSON.stringify(next), next.updatedAt)
    return next
  }

  updateSettings(patch: Partial<MemorySettings>): MemorySettings {
    const cur = this.getSettings()
    return this.writeSettings({
      ...cur,
      ...patch,
      autosave: patch.autosave ? { ...cur.autosave, ...patch.autosave } : cur.autosave,
      notifications: patch.notifications ? { ...cur.notifications, ...patch.notifications } : cur.notifications,
    })
  }

  /**
   * Turn autosave on or off for ONE category. Enabling a category must never
   * imply another, so this writes a single key and nothing else — the
   * acceptance criterion is explicit about per-category isolation.
   */
  setAutosave(category: MemoryCategory, enabled: boolean): MemorySettings {
    if (!ALL_CATEGORIES.includes(category)) throw new Error(`unknown category: ${category}`)
    if (enabled && !AUTOSAVABLE_CATEGORIES.includes(category)) {
      throw new Error(`${category} cannot be autosaved — it is interpretive and always needs review`)
    }
    const cur = this.getSettings()
    const next = this.writeSettings({ ...cur, autosave: { ...cur.autosave, [category]: enabled } })
    this.audit(enabled ? 'autosave_enabled' : 'autosave_disabled', 'user', undefined, category)
    return next
  }

  disableAllAutosave(): MemorySettings {
    const cur = this.getSettings()
    const next = this.writeSettings({ ...cur, autosave: {} })
    this.audit('autosave_disabled', 'user', undefined, 'all categories')
    return next
  }

  muteCategory(category: MemoryCategory): MemorySettings {
    const cur = this.getSettings()
    if (cur.mutedCategories.includes(category)) return cur
    const next = this.writeSettings({ ...cur, mutedCategories: [...cur.mutedCategories, category] })
    this.audit('category_muted', 'user', undefined, category)
    return next
  }

  unmuteCategory(category: MemoryCategory): MemorySettings {
    const cur = this.getSettings()
    return this.writeSettings({ ...cur, mutedCategories: cur.mutedCategories.filter((c) => c !== category) })
  }

  private autosaveAllowed(category: MemoryCategory): boolean {
    const s = this.getSettings()
    if (s.mode === 'always_ask' || s.mode === 'review_queue') return false
    return s.autosave[category] === true && AUTOSAVABLE_CATEGORIES.includes(category)
  }

  // ── confidence + validation ──────────────────────────────────────────────

  /**
   * Grade the evidence behind a proposed memory. A single trade outcome can
   * never reach `validated`: sample size gates the ceiling, so an insight
   * drawn from two trades is labelled experimental no matter how good it looks.
   */
  gradeConfidence(category: MemoryCategory, v?: MemoryValidation): MemoryConfidence {
    // Preferences and source choices are user statements, not measurements.
    if (category === 'user_preference' || category === 'source_preference' || category === 'research_topic') {
      return { score: 1, level: 'high_confidence', explanation: 'Stated by the user rather than inferred.' }
    }
    const n  = v?.sampleSize ?? 0
    const pf = v?.profitFactor
    const wr = v?.winRate

    if (v?.lastValidatedAt) {
      const ageDays = (Date.now() - Date.parse(v.lastValidatedAt)) / 86_400_000
      if (Number.isFinite(ageDays) && ageDays > REVALIDATE_AFTER_DAYS) {
        return {
          score: 0.3,
          level: 'needs_revalidation',
          explanation: `Last validated ${Math.round(ageDays)} days ago — beyond the ${REVALIDATE_AFTER_DAYS}-day window.`,
        }
      }
    }

    let level: ConfidenceLevel
    let score: number
    if (n < 5)       { level = 'experimental'; score = 0.15 }
    else if (n < 20) { level = 'emerging';     score = 0.4 }
    else if (n < 50) { level = 'validated';    score = 0.65 }
    else             { level = 'high_confidence'; score = 0.85 }

    // Weak economics cap the grade regardless of sample size — a large sample
    // of losing trades is well-measured, not trustworthy.
    if (pf != null && pf < 1 && (level === 'validated' || level === 'high_confidence')) {
      level = 'emerging'
      score = Math.min(score, 0.4)
    }
    if (wr != null && wr < 0.3 && level === 'high_confidence') {
      level = 'validated'
      score = Math.min(score, 0.65)
    }

    const bits = [
      n ? `${n} samples` : 'no sample recorded',
      pf != null ? `profit factor ${pf.toFixed(2)}` : null,
      wr != null ? `win rate ${Math.round(wr * 100)}%` : null,
    ].filter(Boolean)
    return { score, level, explanation: bits.join(' · ') }
  }

  /** Blocking reasons why a suggestion should not even be offered. */
  rejectionReason(input: SuggestInput): string | null {
    if (!input.title?.trim() || !input.content?.trim()) return 'A memory needs both a title and content.'
    if (!ALL_CATEGORIES.includes(input.category)) return `Unknown category: ${input.category}`
    // A strategy rule drawn from a handful of trades is exactly the failure the
    // spec forbids — a temporary condition promoted to a permanent rule.
    const measured: MemoryCategory[] = ['strategy_rule', 'pattern_performance', 'risk_rule']
    if (measured.includes(input.category)) {
      const n = input.validation?.sampleSize ?? 0
      if (n < 5) return `Only ${n} supporting samples — too few to propose a durable ${input.category.replace('_', ' ')}.`
    }
    return null
  }

  // ── conflict detection ───────────────────────────────────────────────────

  /**
   * Existing active memories that appear to contradict this one: similar
   * subject matter, opposite polarity. Surfaced so the user can choose a
   * conditional exception instead of silently holding two opposing rules.
   */
  findConflicts(category: MemoryCategory, content: string): FlowMemory[] {
    const domain = CATEGORY_DOMAIN[category]
    const candidates = this.list({ domain, statuses: USABLE_STATUSES })
    const incomingNeg = NEGATIVE_MARKERS.test(content)
    const incomingPos = POSITIVE_MARKERS.test(content)
    return candidates.filter((m) => {
      if (overlap(m.content, content) < 0.45) return false
      const existingNeg = NEGATIVE_MARKERS.test(m.content)
      const existingPos = POSITIVE_MARKERS.test(m.content)
      return (incomingNeg && existingPos) || (incomingPos && existingNeg)
    })
  }

  // ── the permission gate ──────────────────────────────────────────────────

  /**
   * The single entry point for anything FlowAI wants to remember.
   * Returns what happened so the caller can render a permission card, a toast
   * with undo, or nothing at all.
   */
  suggest(input: SuggestInput): SuggestOutcome {
    const blocked = this.rejectionReason(input)
    if (blocked) throw new Error(blocked)

    const settings = this.getSettings()
    if (settings.mutedCategories.includes(input.category)) {
      return { outcome: 'muted', category: input.category }
    }

    const confidence = this.gradeConfidence(input.category, input.validation)
    const conflicts  = this.findConflicts(input.category, input.content)

    // A conflicting insight always goes to a human, even under autosave. Two
    // opposing rules in memory is worse than a delayed save.
    if (this.autosaveAllowed(input.category) && conflicts.length === 0) {
      const memory = this.create({
        ...input,
        confidence,
        savedBy: 'category_autosave',
        autosaveCategory: input.category,
        actor: 'flowai',
      })
      this.audit('autosaved', 'flowai', memory.id, `autosave category: ${input.category}`)
      return { outcome: 'autosaved', memory, undoToken: memory.id }
    }

    const suggestion: MemorySuggestion = {
      id: randomUUID(),
      title: input.title.trim(),
      content: input.content.trim(),
      category: input.category,
      domain: CATEGORY_DOMAIN[input.category],
      rationale: input.rationale ?? '',
      evidenceSummary: input.evidenceSummary ?? confidence.explanation ?? '',
      confidence,
      validation: input.validation,
      source: input.source ?? { type: 'flowai_analysis' },
      tags: input.tags ?? [],
      status: 'pending',
      conflictsWith: conflicts.map((c) => c.id),
      createdAt: now(),
      updatedAt: now(),
    }
    this.db.prepare(
      `INSERT INTO flow_memory_suggestions
         (id,title,content,category,domain,rationale,evidence_summary,confidence_json,validation_json,
          source_json,tags_json,status,conflicts_json,created_at,updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    ).run(
      suggestion.id, suggestion.title, suggestion.content, suggestion.category, suggestion.domain,
      suggestion.rationale, suggestion.evidenceSummary, JSON.stringify(suggestion.confidence),
      suggestion.validation ? JSON.stringify(suggestion.validation) : null,
      JSON.stringify(suggestion.source), JSON.stringify(suggestion.tags),
      suggestion.status, JSON.stringify(suggestion.conflictsWith ?? []),
      suggestion.createdAt, suggestion.updatedAt,
    )
    this.audit('suggested', 'flowai', undefined, `${input.category}: ${suggestion.title}`)
    return { outcome: 'pending', suggestion }
  }

  // ── suggestions queue ────────────────────────────────────────────────────

  private rowToSuggestion(r: any): MemorySuggestion {
    return {
      id: r.id, title: r.title, content: r.content, category: r.category, domain: r.domain,
      rationale: r.rationale, evidenceSummary: r.evidence_summary,
      confidence: j(r.confidence_json, { score: 0, level: 'experimental' as ConfidenceLevel }),
      validation: r.validation_json ? j<MemoryValidation>(r.validation_json, {}) : undefined,
      source: j<MemorySource>(r.source_json, { type: 'flowai_analysis' }),
      tags: j<string[]>(r.tags_json, []),
      status: r.status, snoozedUntil: r.snoozed_until ?? undefined,
      conflictsWith: j<string[]>(r.conflicts_json, []),
      createdAt: r.created_at, updatedAt: r.updated_at,
    }
  }

  /** Pending queue. Snoozed items stay hidden until their time comes. */
  listSuggestions(includeResolved = false): MemorySuggestion[] {
    const rows = includeResolved
      ? this.db.prepare(`SELECT * FROM flow_memory_suggestions ORDER BY created_at DESC`).all()
      : this.db.prepare(
          `SELECT * FROM flow_memory_suggestions
             WHERE status IN ('pending','deferred')
               AND (snoozed_until IS NULL OR snoozed_until <= ?)
             ORDER BY created_at DESC`).all(now())
    return (rows as any[]).map((r) => this.rowToSuggestion(r))
  }

  getSuggestion(id: string): MemorySuggestion | null {
    const r = this.db.prepare(`SELECT * FROM flow_memory_suggestions WHERE id = ?`).get(id)
    return r ? this.rowToSuggestion(r) : null
  }

  /** Approve — optionally with user edits, which are kept verbatim. */
  approveSuggestion(id: string, edits?: { title?: string; content?: string; tags?: string[] }): FlowMemory {
    const s = this.getSuggestion(id)
    if (!s) throw new Error('suggestion not found')
    if (s.status === 'approved') throw new Error('suggestion already approved')

    const memory = this.create({
      title:   edits?.title ?? s.title,
      content: edits?.content ?? s.content,
      category: s.category,
      validation: s.validation,
      source: s.source,
      tags: edits?.tags ?? s.tags,
      confidence: s.confidence,
      savedBy: 'user_confirmation',
      actor: 'user',
    })
    this.db.prepare(`UPDATE flow_memory_suggestions SET status='approved', updated_at=? WHERE id=?`).run(now(), id)
    if (edits && (edits.title || edits.content)) this.audit('edited', 'user', memory.id, 'edited before saving')
    this.audit('saved', 'user', memory.id, `approved from suggestion ${id}`)
    return memory
  }

  rejectSuggestion(id: string, reason?: string): void {
    const s = this.getSuggestion(id)
    if (!s) throw new Error('suggestion not found')
    this.db.prepare(`UPDATE flow_memory_suggestions SET status='rejected', updated_at=? WHERE id=?`).run(now(), id)
    this.audit('rejected', 'user', undefined, reason ?? `${s.category}: ${s.title}`)
  }

  /** "Not now" / "Ask me again later". */
  deferSuggestion(id: string, snoozeHours = 24): MemorySuggestion {
    const s = this.getSuggestion(id)
    if (!s) throw new Error('suggestion not found')
    const until = new Date(Date.now() + snoozeHours * 3_600_000).toISOString()
    this.db.prepare(`UPDATE flow_memory_suggestions SET status='deferred', snoozed_until=?, updated_at=? WHERE id=?`)
      .run(until, now(), id)
    this.audit('deferred', 'user', undefined, `${s.title} — until ${until}`)
    return { ...s, status: 'deferred', snoozedUntil: until }
  }

  clearSuggestions(): number {
    const n = (this.db.prepare(`SELECT COUNT(*) c FROM flow_memory_suggestions WHERE status IN ('pending','deferred')`).get() as any).c
    this.db.prepare(`DELETE FROM flow_memory_suggestions WHERE status IN ('pending','deferred')`).run()
    this.audit('rejected', 'user', undefined, `cleared ${n} pending suggestions`)
    return n
  }

  // ── memories ─────────────────────────────────────────────────────────────

  private rowToMemory(r: any): FlowMemory {
    return {
      id: r.id, title: r.title, content: r.content,
      category: r.category, domain: r.domain, status: r.status,
      source: j<MemorySource>(r.source_json, { type: 'user' }),
      confidence: j(r.confidence_json, { score: 0, level: 'experimental' as ConfidenceLevel }),
      permission: j(r.permission_json, { savedBy: 'user_confirmation' as const, approvedAt: r.created_at }),
      validation: r.validation_json ? j<MemoryValidation>(r.validation_json, {}) : undefined,
      tags: j<string[]>(r.tags_json, []),
      createdAt: r.created_at, updatedAt: r.updated_at,
      expiresAt: r.expires_at ?? undefined, lastUsedAt: r.last_used_at ?? undefined,
    }
  }

  private create(input: {
    title: string; content: string; category: MemoryCategory
    validation?: MemoryValidation; source?: MemorySource; tags?: string[]
    confidence: MemoryConfidence
    savedBy: 'user_confirmation' | 'category_autosave' | 'manual_user_entry'
    autosaveCategory?: string
    actor: 'user' | 'flowai'
  }): FlowMemory {
    const memory: FlowMemory = {
      id: randomUUID(),
      title: input.title.trim(),
      content: input.content.trim(),
      category: input.category,
      domain: CATEGORY_DOMAIN[input.category],
      status: 'active',
      source: input.source ?? { type: input.actor === 'user' ? 'user' : 'flowai_analysis' },
      confidence: input.confidence,
      permission: {
        savedBy: input.savedBy,
        approvedAt: now(),
        autosaveCategory: input.autosaveCategory,
      },
      validation: input.validation,
      tags: input.tags ?? [],
      createdAt: now(),
      updatedAt: now(),
    }
    this.db.prepare(
      `INSERT INTO flow_memories
         (id,title,content,category,domain,status,source_json,confidence_json,permission_json,
          validation_json,tags_json,created_at,updated_at,expires_at,last_used_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,NULL,NULL)`,
    ).run(
      memory.id, memory.title, memory.content, memory.category, memory.domain, memory.status,
      JSON.stringify(memory.source), JSON.stringify(memory.confidence), JSON.stringify(memory.permission),
      memory.validation ? JSON.stringify(memory.validation) : null,
      JSON.stringify(memory.tags), memory.createdAt, memory.updatedAt,
    )
    return memory
  }

  /** Manual entry by the user — always allowed, never needs permission. */
  createManual(input: SuggestInput): FlowMemory {
    const blocked = !input.title?.trim() || !input.content?.trim()
      ? 'A memory needs both a title and content.' : null
    if (blocked) throw new Error(blocked)
    const memory = this.create({
      ...input,
      confidence: this.gradeConfidence(input.category, input.validation),
      savedBy: 'manual_user_entry',
      actor: 'user',
    })
    this.audit('saved', 'user', memory.id, 'manual entry')
    return memory
  }

  list(opts: { domain?: string; category?: MemoryCategory; statuses?: MemoryStatus[]; limit?: number } = {}): FlowMemory[] {
    const where: string[] = []
    const args: unknown[] = []
    if (opts.domain)   { where.push('domain = ?');   args.push(opts.domain) }
    if (opts.category) { where.push('category = ?'); args.push(opts.category) }
    const statuses = opts.statuses ?? ALL_STATUSES_EXCEPT_DELETED
    where.push(`status IN (${statuses.map(() => '?').join(',')})`)
    args.push(...statuses)
    const sql = `SELECT * FROM flow_memories WHERE ${where.join(' AND ')} ORDER BY updated_at DESC${opts.limit ? ' LIMIT ?' : ''}`
    if (opts.limit) args.push(opts.limit)
    return (this.db.prepare(sql).all(...args) as any[]).map((r) => this.rowToMemory(r))
  }

  get(id: string): FlowMemory | null {
    const r = this.db.prepare(`SELECT * FROM flow_memories WHERE id = ?`).get(id)
    return r ? this.rowToMemory(r) : null
  }

  update(id: string, patch: Partial<Pick<FlowMemory, 'title' | 'content' | 'tags' | 'validation'>>): FlowMemory {
    const cur = this.get(id)
    if (!cur) throw new Error('memory not found')
    if (cur.status === 'deleted') throw new Error('cannot edit a deleted memory')
    const next = { ...cur, ...patch, updatedAt: now() }
    // Re-grade whenever the evidence changes; confidence must track the data.
    const confidence = patch.validation ? this.gradeConfidence(cur.category, patch.validation) : cur.confidence
    this.db.prepare(
      `UPDATE flow_memories SET title=?, content=?, tags_json=?, validation_json=?, confidence_json=?, updated_at=? WHERE id=?`,
    ).run(
      next.title, next.content, JSON.stringify(next.tags),
      next.validation ? JSON.stringify(next.validation) : null,
      JSON.stringify(confidence), next.updatedAt, id,
    )
    this.audit('edited', 'user', id)
    return { ...next, confidence }
  }

  private setStatus(id: string, status: MemoryStatus, action: AuditAction, reason?: string): FlowMemory {
    const cur = this.get(id)
    if (!cur) throw new Error('memory not found')
    this.db.prepare(`UPDATE flow_memories SET status=?, updated_at=? WHERE id=?`).run(status, now(), id)
    this.audit(action, 'user', id, reason)
    return { ...cur, status, updatedAt: now() }
  }

  pause(id: string, reason?: string):   FlowMemory { return this.setStatus(id, 'paused',   'paused', reason) }
  archive(id: string):                  FlowMemory { return this.setStatus(id, 'archived', 'archived') }
  restore(id: string):                  FlowMemory { return this.setStatus(id, 'active',   'restored') }

  /** Soft delete. The row is retained so the audit trail keeps its subject,
   *  but `USABLE_STATUSES` excludes it from every read FlowAI performs. */
  delete(id: string, reason?: string): FlowMemory { return this.setStatus(id, 'deleted', 'deleted', reason) }

  /** Undo an autosave. Only valid while the memory is untouched and recent —
   *  an undo that silently reverses later edits would be its own surprise. */
  undo(id: string): { undone: boolean; reason?: string } {
    const m = this.get(id)
    if (!m) return { undone: false, reason: 'memory not found' }
    if (m.permission.savedBy !== 'category_autosave') {
      return { undone: false, reason: 'only autosaved memories can be undone' }
    }
    const ageMs = Date.now() - Date.parse(m.createdAt)
    if (ageMs > 10 * 60_000) return { undone: false, reason: 'undo window has passed — archive or delete instead' }
    this.db.prepare(`UPDATE flow_memories SET status='deleted', updated_at=? WHERE id=?`).run(now(), id)
    this.audit('undone', 'user', id, 'undo of autosave')
    return { undone: true }
  }

  // ── use + revalidation ───────────────────────────────────────────────────

  /**
   * Memories FlowAI may reason with. Deleted, archived, paused and pending are
   * all absent by construction.
   */
  getUsable(domain?: string): FlowMemory[] {
    return this.list({ domain, statuses: USABLE_STATUSES })
  }

  /** Record that a memory informed a response, so the relationship is visible. */
  markUsed(ids: string[], reason?: string): void {
    const stamp = now()
    const upd = this.db.prepare(`UPDATE flow_memories SET last_used_at=? WHERE id=? AND status IN ('active','needs_revalidation')`)
    const tx = this.db.transaction((list: string[]) => {
      for (const id of list) {
        const res = upd.run(stamp, id)
        if (res.changes > 0) this.audit('used_in_response', 'flowai', id, reason)
      }
    })
    tx(ids)
  }

  /**
   * Sweep for memories whose evidence has gone stale or is contradicted.
   * Marks rather than deletes — the user decides whether to keep, amend or pause.
   */
  sweepRevalidation(): FlowMemory[] {
    const flagged: FlowMemory[] = []
    for (const m of this.list({ statuses: ['active'] })) {
      if (m.category === 'user_preference' || m.category === 'source_preference') continue
      const basis = m.validation?.lastValidatedAt ?? m.createdAt
      const ageDays = (Date.now() - Date.parse(basis)) / 86_400_000
      if (!Number.isFinite(ageDays) || ageDays <= REVALIDATE_AFTER_DAYS) continue
      this.db.prepare(`UPDATE flow_memories SET status='needs_revalidation', confidence_json=?, updated_at=? WHERE id=?`)
        .run(
          JSON.stringify({ ...m.confidence, level: 'needs_revalidation', explanation: `Evidence is ${Math.round(ageDays)} days old.` }),
          now(), m.id,
        )
      this.audit('revalidated', 'flowai', m.id, `stale after ${Math.round(ageDays)} days`)
      flagged.push({ ...m, status: 'needs_revalidation' })
    }
    return flagged
  }

  /** Fresh evidence arrived — re-grade and clear the revalidation flag. */
  revalidate(id: string, validation: MemoryValidation): FlowMemory {
    const cur = this.get(id)
    if (!cur) throw new Error('memory not found')
    const confidence = this.gradeConfidence(cur.category, { ...validation, lastValidatedAt: validation.lastValidatedAt ?? now() })
    const status: MemoryStatus = confidence.level === 'needs_revalidation' ? 'needs_revalidation' : 'active'
    this.db.prepare(`UPDATE flow_memories SET validation_json=?, confidence_json=?, status=?, updated_at=? WHERE id=?`)
      .run(JSON.stringify(validation), JSON.stringify(confidence), status, now(), id)
    this.audit('revalidated', 'user', id, confidence.explanation)
    return { ...cur, validation, confidence, status, updatedAt: now() }
  }

  // ── research topics ──────────────────────────────────────────────────────

  private rowToTopic(r: any): ResearchTopic {
    return {
      id: r.id, name: r.name, description: r.description ?? undefined,
      category: r.category, source: r.source, status: r.status,
      monitoringEnabled: !!r.monitoring_enabled,
      permissionStatus: r.permission_status,
      confidenceScore: r.confidence_score ?? undefined,
      createdAt: r.created_at, updatedAt: r.updated_at,
    }
  }

  listTopics(status?: string): ResearchTopic[] {
    const rows = status
      ? this.db.prepare(`SELECT * FROM flow_research_topics WHERE status = ? ORDER BY updated_at DESC`).all(status)
      : this.db.prepare(`SELECT * FROM flow_research_topics ORDER BY updated_at DESC`).all()
    return (rows as any[]).map((r) => this.rowToTopic(r))
  }

  createTopic(input: Omit<ResearchTopic, 'id' | 'createdAt' | 'updatedAt'>): ResearchTopic {
    const topic: ResearchTopic = { ...input, id: randomUUID(), createdAt: now(), updatedAt: now() }
    this.db.prepare(
      `INSERT INTO flow_research_topics
        (id,name,description,category,source,status,monitoring_enabled,permission_status,confidence_score,created_at,updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    ).run(
      topic.id, topic.name, topic.description ?? null, topic.category, topic.source, topic.status,
      topic.monitoringEnabled ? 1 : 0, topic.permissionStatus, topic.confidenceScore ?? null,
      topic.createdAt, topic.updatedAt,
    )
    this.audit('saved', topic.permissionStatus === 'autosaved' ? 'flowai' : 'user', topic.id, `research topic: ${topic.name}`)
    return topic
  }

  updateTopic(id: string, patch: Partial<ResearchTopic>): ResearchTopic {
    const cur = this.listTopics().find((t) => t.id === id)
    if (!cur) throw new Error('topic not found')
    const next = { ...cur, ...patch, updatedAt: now() }
    this.db.prepare(
      `UPDATE flow_research_topics SET name=?, description=?, category=?, status=?, monitoring_enabled=?, updated_at=? WHERE id=?`,
    ).run(next.name, next.description ?? null, next.category, next.status, next.monitoringEnabled ? 1 : 0, next.updatedAt, id)
    this.audit('edited', 'user', id, `research topic: ${next.name}`)
    return next
  }

  deleteTopic(id: string): void {
    this.db.prepare(`DELETE FROM flow_research_topics WHERE id = ?`).run(id)
    this.audit('deleted', 'user', id, 'research topic')
  }

  // ── trend detection ──────────────────────────────────────────────────────

  recordSignal(sig: Omit<TrendSignal, 'id'>): TrendSignal {
    const row: TrendSignal = { ...sig, id: randomUUID() }
    this.db.prepare(
      `INSERT INTO flow_memory_trend_signals (id,subject,kind,weight,occurred_at,metadata_json) VALUES (?,?,?,?,?,?)`,
    ).run(row.id, row.subject.toLowerCase().trim(), row.kind, row.weight, row.occurredAt,
          row.metadata ? JSON.stringify(row.metadata) : null)
    return row
  }

  declineSubject(subject: string): void {
    this.db.prepare(`INSERT INTO flow_memory_declined (subject, declined_at) VALUES (?,?)
                       ON CONFLICT(subject) DO UPDATE SET declined_at = excluded.declined_at`)
      .run(subject.toLowerCase().trim(), now())
  }

  /**
   * Subjects the user keeps returning to, scored by frequency, recency and
   * spread across interaction kinds. A topic is only *proposed* here — adding
   * it to memory still runs through the same permission gate.
   */
  detectTrends(opts: { windowDays?: number; minOccurrences?: number; minKinds?: number } = {}): Array<{
    subject: string; score: number; occurrences: number; kinds: string[]; lastSeen: string; reasons: string[]
  }> {
    const settings = this.getSettings()
    if (!settings.trendSuggestionsEnabled) return []

    const windowDays = opts.windowDays ?? 21
    const minOcc     = opts.minOccurrences ?? 3
    const minKinds   = opts.minKinds ?? 1
    const since = new Date(Date.now() - windowDays * 86_400_000).toISOString()

    const rows = this.db.prepare(
      `SELECT subject, kind, weight, occurred_at FROM flow_memory_trend_signals WHERE occurred_at >= ?`,
    ).all(since) as Array<{ subject: string; kind: string; weight: number; occurred_at: string }>

    const declined = new Set((this.db.prepare(`SELECT subject FROM flow_memory_declined`).all() as any[]).map((r) => r.subject))
    const existing = new Set(this.listTopics().map((t) => t.name.toLowerCase().trim()))

    const bySubject = new Map<string, { n: number; weight: number; kinds: Set<string>; last: string }>()
    for (const r of rows) {
      const e = bySubject.get(r.subject) ?? { n: 0, weight: 0, kinds: new Set<string>(), last: r.occurred_at }
      e.n++
      e.weight += r.weight
      e.kinds.add(r.kind)
      if (r.occurred_at > e.last) e.last = r.occurred_at
      bySubject.set(r.subject, e)
    }

    const out = []
    for (const [subject, e] of bySubject) {
      if (declined.has(subject) || existing.has(subject)) continue
      if (e.n < minOcc || e.kinds.size < minKinds) continue
      const ageDays = (Date.now() - Date.parse(e.last)) / 86_400_000
      const recency = Math.max(0, 1 - ageDays / windowDays)
      // Breadth matters: the same subject reached from searches, symbols and
      // documents is a stronger signal than one repeated in a single channel.
      const breadth = Math.min(1, e.kinds.size / 3)
      const score = Math.min(1, (0.5 * Math.min(1, e.weight / 10)) + (0.3 * recency) + (0.2 * breadth))
      out.push({
        subject,
        score: Math.round(score * 100) / 100,
        occurrences: e.n,
        kinds: [...e.kinds],
        lastSeen: e.last,
        reasons: [
          `${e.n} interactions in the last ${windowDays} days`,
          `across ${e.kinds.size} kind(s): ${[...e.kinds].join(', ')}`,
          ageDays < 2 ? 'active in the last 48 hours' : `last seen ${Math.round(ageDays)} days ago`,
        ],
      })
    }
    return out.sort((a, b) => b.score - a.score)
  }

  // ── privacy controls ─────────────────────────────────────────────────────

  exportAll(): {
    memories: FlowMemory[]; suggestions: MemorySuggestion[]; topics: ResearchTopic[]
    settings: MemorySettings; audit: MemoryAuditEvent[]; exportedAt: string
  } {
    return {
      memories: this.list({ statuses: ['active', 'pending_review', 'paused', 'needs_revalidation', 'archived'] }),
      suggestions: this.listSuggestions(true),
      topics: this.listTopics(),
      settings: this.getSettings(),
      audit: this.listAudit(10_000),
      exportedAt: now(),
    }
  }

  /** Purge one domain. The audit trail survives — it is the record that the
   *  deletion happened, and erasing it would defeat the point. */
  purgeDomain(domain: 'flow_trade' | 'research'): number {
    const ids = (this.db.prepare(`SELECT id FROM flow_memories WHERE domain = ? AND status != 'deleted'`).all(domain) as any[]).map((r) => r.id)
    const tx = this.db.transaction(() => {
      this.db.prepare(`UPDATE flow_memories SET status='deleted', updated_at=? WHERE domain=? AND status != 'deleted'`).run(now(), domain)
      this.db.prepare(`DELETE FROM flow_memory_suggestions WHERE domain=? AND status IN ('pending','deferred')`).run(domain)
      if (domain === 'research') this.db.prepare(`DELETE FROM flow_research_topics`).run()
    })
    tx()
    this.audit('deleted', 'user', undefined, `purged all ${domain} memory (${ids.length} records)`)
    return ids.length
  }

  stats(): Record<string, number> {
    const count = (sql: string, ...a: unknown[]) => (this.db.prepare(sql).get(...a) as any).c as number
    return {
      active:            count(`SELECT COUNT(*) c FROM flow_memories WHERE status='active'`),
      needsRevalidation: count(`SELECT COUNT(*) c FROM flow_memories WHERE status='needs_revalidation'`),
      paused:            count(`SELECT COUNT(*) c FROM flow_memories WHERE status='paused'`),
      archived:          count(`SELECT COUNT(*) c FROM flow_memories WHERE status='archived'`),
      deleted:           count(`SELECT COUNT(*) c FROM flow_memories WHERE status='deleted'`),
      flowTrade:         count(`SELECT COUNT(*) c FROM flow_memories WHERE domain='flow_trade' AND status NOT IN ('deleted')`),
      research:          count(`SELECT COUNT(*) c FROM flow_memories WHERE domain='research' AND status NOT IN ('deleted')`),
      pendingSuggestions: count(`SELECT COUNT(*) c FROM flow_memory_suggestions WHERE status IN ('pending','deferred')`),
      topics:            count(`SELECT COUNT(*) c FROM flow_research_topics`),
      auditEvents:       count(`SELECT COUNT(*) c FROM flow_memory_audit`),
    }
  }
}

const ALL_STATUSES_EXCEPT_DELETED: MemoryStatus[] =
  ['active', 'pending_review', 'paused', 'needs_revalidation', 'archived']
