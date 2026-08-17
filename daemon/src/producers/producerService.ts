// daemon/src/producers/producerService.ts
//
// The ingest loop. This is the piece that was missing: the learning graph, the
// venture intelligence loop and the memory store all had a single well-guarded
// entrance and nothing that ever walked through it. Every one of them read
// zero because `learn()` and `ingest()` were reachable only over HTTP.
//
// What it does is deliberately unglamorous — read what the daemon already
// holds, convert it to observations, and write through the same guarded
// entrances a human action would use. It invents nothing. If FlowAgent has not
// seen anything new, a run writes nothing and says so.

import Database from 'better-sqlite3'
import type { LearnInput } from '../learning-graph/graphService.js'
import type { IngestInput } from '../venture-intel/intelService.js'
import {
  mergeSets, observeDocuments, observeTradePerformance, observeVentureItems,
  type ObservableDocument, type ObservableScorecardRow, type ObservableVentureItem,
  type ObservationSet,
} from './observe.js'
import { observeMemories, type MemoryObservation } from './memoryObserve.js'
import { fromRepeatedSearches, type ObservedSearch } from './painSignals.js'
import { hashOf } from './observe.js'
import type { SuggestInput } from '../flow-memory/memoryService.js'

/** Ceiling on writes per run. The first run over a large library would
 *  otherwise do everything at once; the rest is picked up on the next tick.
 *  Whatever is deferred is reported, never silently dropped. */
export const MAX_WRITES_PER_RUN = 250

export interface ProducerDeps {
  listDocuments: () => ObservableDocument[]
  listVentureItems: () => ObservableVentureItem[]
  listScorecard: () => ObservableScorecardRow[]
  /** The user's own searches. A query repeated is a need not met — the
   *  telemetry half of the two independent families the problem ladder needs
   *  before it can mature anything. */
  listSearches: () => ObservedSearch[]
  learn: (input: LearnInput) => unknown
  ingest: (input: IngestInput) => unknown
  /** Routed through suggest() so a proposed memory still obeys the permission
   *  gate — this producer creates suggestions, never saved memories. */
  suggestMemory: (input: SuggestInput) => unknown
}

export interface SourceReport {
  source: string
  observed: number
  written: number
  unchanged: number
  deferred: number
  failed: number
  error?: string
}

export interface ProducerRunResult {
  startedAt: string
  finishedAt: string
  sources: SourceReport[]
  learned: number
  signals: number
  memories: number
  unchanged: number
  deferred: number
  failed: number
  /** Plain sentence for the UI and the log. */
  summary: string
}

const now = () => new Date().toISOString()

export class ProducerService {
  private db: Database.Database
  private last: ProducerRunResult | null = null

  constructor(dbPath: string, private readonly deps: ProducerDeps) {
    this.db = new Database(dbPath)
    this.db.pragma('journal_mode = WAL')
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS producer_cursor (
        key           TEXT PRIMARY KEY,
        hash          TEXT NOT NULL,
        kind          TEXT NOT NULL,
        first_seen_at TEXT NOT NULL,
        last_seen_at  TEXT NOT NULL
      )
    `)
  }

  close(): void { this.db.close() }
  lastResult(): ProducerRunResult | null { return this.last }

  /** True when the observation is new or its content has changed. */
  private isNew(key: string, hash: string): boolean {
    const row = this.db.prepare('SELECT hash FROM producer_cursor WHERE key = ?').get(key) as { hash?: string } | undefined
    return !row || row.hash !== hash
  }

  private markSeen(key: string, hash: string, kind: string): void {
    this.db.prepare(`
      INSERT INTO producer_cursor (key, hash, kind, first_seen_at, last_seen_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET hash = excluded.hash, last_seen_at = excluded.last_seen_at
    `).run(key, hash, kind, now(), now())
  }

  /** Each source is read behind its own guard. One module throwing must not
   *  cost the run everything the other modules had to offer. */
  private collect(): { sets: Array<{ source: string; set: ObservationSet; memory: MemoryObservation[]; error?: string }> } {
    const sets: Array<{ source: string; set: ObservationSet; memory: MemoryObservation[]; error?: string }> = []
    const attempt = (source: string, fn: () => { set?: ObservationSet; memory?: MemoryObservation[] }) => {
      try {
        const r = fn()
        sets.push({ source, set: r.set ?? { graph: [], intel: [] }, memory: r.memory ?? [] })
      } catch (e: any) {
        sets.push({ source, set: { graph: [], intel: [] }, memory: [], error: String(e?.message ?? e).slice(0, 300) })
      }
    }
    attempt('documents', () => ({ set: observeDocuments(this.deps.listDocuments()) }))
    attempt('venture_flow', () => ({ set: observeVentureItems(this.deps.listVentureItems()) }))
    attempt('flow_trade', () => ({ set: observeTradePerformance(this.deps.listScorecard()) }))
    attempt('memory', () => ({ memory: observeMemories(this.deps.listScorecard(), this.deps.listDocuments()) }))
    attempt('unmet_needs', () => ({
      set: {
        graph: [],
        intel: fromRepeatedSearches(this.deps.listSearches()).map((input) => ({
          key: `need:${input.sourceRef}`,
          // Re-signals when the count moves, so a need searched again climbs.
          hash: hashOf((input.metadata as any)?.searchCount),
          input,
        })),
      },
    }))
    return { sets }
  }

  runOnce(): ProducerRunResult {
    const startedAt = now()
    const { sets } = this.collect()
    const reports: SourceReport[] = []
    let budget = MAX_WRITES_PER_RUN
    let learned = 0, signals = 0, memories = 0, unchanged = 0, deferred = 0, failed = 0

    for (const { source, set, memory, error } of sets) {
      const merged = mergeSets(set)
      const report: SourceReport = {
        source, observed: merged.graph.length + merged.intel.length + memory.length,
        written: 0, unchanged: 0, deferred: 0, failed: 0, error,
      }

      const apply = (key: string, hash: string, kind: 'graph' | 'intel' | 'memory', write: () => void) => {
        if (!this.isNew(key, hash)) { report.unchanged++; unchanged++; return }
        if (budget <= 0) { report.deferred++; deferred++; return }
        budget--
        try {
          write()
          // Only record the cursor after a successful write, so a failure is
          // retried next run rather than being remembered as done.
          this.markSeen(key, hash, kind)
          report.written++
          if (kind === 'graph') learned++
          else if (kind === 'intel') signals++
          else memories++
        } catch (e: any) {
          report.failed++; failed++
          console.warn(`[producers] ${source} ${key} failed:`, e?.message ?? e)
        }
      }

      for (const obs of merged.graph) apply(obs.key, obs.hash, 'graph', () => this.deps.learn(obs.input))
      for (const obs of merged.intel) apply(obs.key, obs.hash, 'intel', () => this.deps.ingest(obs.input))
      for (const obs of memory) apply(obs.key, obs.hash, 'memory', () => this.deps.suggestMemory(obs.input))

      reports.push(report)
    }

    const parts: string[] = []
    if (learned) parts.push(`${learned} thing${learned === 1 ? '' : 's'} learned`)
    if (signals) parts.push(`${signals} signal${signals === 1 ? '' : 's'} raised`)
    if (memories) parts.push(`${memories} memor${memories === 1 ? 'y' : 'ies'} proposed`)
    if (deferred) parts.push(`${deferred} held for the next run`)
    if (failed) parts.push(`${failed} failed`)
    const summary = parts.length
      ? parts.join(', ')
      : `Nothing new across ${sets.length} sources — ${unchanged} already known.`

    this.last = {
      startedAt, finishedAt: now(), sources: reports,
      learned, signals, memories, unchanged, deferred, failed, summary,
    }
    console.log(`[producers] ${summary}`)
    return this.last
  }
}
