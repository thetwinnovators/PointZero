import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react'
import { classifyQueryIntent, isFreshnessSensitiveQuery } from '../lib/search/queryIntent.js'
import { generateSummary } from '../lib/llm/ollama.js'
import { OLLAMA_CONFIG } from '../lib/llm/ollamaConfig.js'
import { pullFromDisk, pushToDisk } from '../lib/sync/fileSync.js'
import { startSharedSyncLoop } from '../lib/sync/sharedSync.js'
import { notifyWrite } from '../memory-index/memoryService.js'
import { shouldGenerateTopicBrief } from '../lib/briefs/briefTrigger.js'
import { generateTopicBrief } from '../lib/briefs/generateTopicBrief.js'
import * as knowledgeStorage from './knowledgeStorage.js'

export const STORAGE_KEY = 'flowagent.v1'

const EMPTY = {
  saves: {},
  follows: {},
  dismisses: {},
  collections: {},
  views: {},      // contentId -> { count, lastAt }
  searches: {},   // normalized query -> { count, lastAt, order }
  memoryEntries: {},
  memoryDismisses: {},  // seed memory ids the user has dismissed
  userTopics: {},
  manualContent: {},    // id -> { id, item, topicIds, tags, relevanceNote, savedAt, ingestionMethod }
  // Documents Phase 1: long-form content (pasted notes / chat dumps for now;
  // uploads land in Phase 2 alongside LLM summaries via Ollama).
  documents: {},        // id -> DocumentMeta (no content body — keeps the index light)
  documentContents: {}, // id -> { id, plainText, raw? } (lazy-loadable later when SQL lands)
  // Phase 3 chat: conversations index + append-only message log keyed by conversationId.
  conversations: {},    // id -> { id, title, createdAt, updatedAt, pinned, archived, topics }
  chatMessages: {},     // conversationId -> ChatMessage[] in insertion order
  // Per-item user notes. Keyed by content/article/video id; shows up in the
  // reader modals so the user can capture takeaways without leaving the app.
  userNotes: {},        // itemId -> { content, updatedAt }
  folders: {},
  // Per-topic AI overviews. Cached so the SummaryCard renders instantly on
  // revisit. itemSignature is a hash of the item ids the overview was built
  // from — when it drifts from the topic's current items, the card surfaces
  // an "out of date" hint.
  topicSummaries: {},   // topicId -> { overview, report, generatedAt, itemSignature }
  courses: {},          // Flow Academy — courseId -> LearningCourse (lessons inline)
  codeLessons: {},      // Code Academy — lessonKey -> CodeLesson (cached AI-generated)
  codeProgress: {},     // Code Academy — lessonKey -> CodeLessonProgress
  pythonProgress: {},   // Python Curriculum — subLessonId -> SubLessonProgress
  briefs: {},
  // Targeted sharing — items others addressed to me, awaiting Accept/Dismiss.
  inboxShares: {},      // shareId -> { id, table, sender, data, realId, receivedAt, status }
  urlScans: {},  // url -> { clean, malicious, suspicious, total, permalink, checkedAt }

  // ── Flow Globe — synced across browsers (home airport, places, saved routes, price alerts) ──
  // Previously these lived in standalone localStorage keys (flowagent_my_places,
  // flowagent_home_airport, flowagent_saved_routes, flowagent_price_watches) +
  // the daemon. Moving them into the synced store makes them persist reliably and
  // sync across browsers on the same machine. The daemon is mirrored best-effort
  // by callers so server-side features (e.g. Live Sky place matching) stay in sync.
  globeHomeAirport:  '',   // IATA code, e.g. 'LHR'
  globePlaces:       [],   // [{ id, name, lat, lng }]
  globeSavedRoutes:  [],   // [{ id, origin, dest, tripType }]
  globePriceWatches: [],   // [{ id, origin, dest, departDate, returnDate, tripType, targetPrice, currentPrice, lowestSeen, lastChecked, triggered, tgRemind }]

  // ── Money Flow ────────────────────────────────────────────────────────────────
  cashAccounts:       {},   // id -> { id, name, type, institution, balance, updatedAt }
  cashTransactions:   {},   // id -> { id, accountId, date, amount, merchant, category, tags, notes, isSplit, splits }
  cashBudgets:        {},   // categoryId -> { cap, rollover, alertThresholds }
  cashSubscriptions:  {},   // id -> { id, merchant, amount, cadence, lastChargeAt, status }
  cashGoals:          {},   // id -> { id, name, targetAmount, targetDate, currentAmount, accountId }

  investAccounts:     {},   // id -> { id, type, institution, name, holdings, balance, updatedAt }
  investHoldings:     {},   // id -> { id, accountId, ticker, shares, costBasis, purchaseDate }
  investTargetAlloc:  {},   // single record: { stocks, bonds, cash, alts, intl, emerging }
  investContributions:{},   // accountId+year -> contributed amount

  flow401kProfile:    null,          // single record — see spec §5.7.1 Profile inputs
  flow401kSnapshots:  [],            // YTD snapshots
  flow401kAssumptions: {
    expectedReturn:        0.07,
    currentTaxBracket:     0.22,
    retirementTaxBracket:  0.22,
    yearsToRetirement:     25,
  },

  planGoals:          {},   // id -> { id, type, name, targetAmount, targetDate, currentAmount, linkedAccountIds }
  planScenarios:      {},   // id -> { id, type, inputs, computedAt }
  planAssumptions: {
    expectedReturn:        7.0,
    inflationRate:         3.0,
    expectedRetirementAge: 60,
    expectedRetirementBracket: 22,
  },

  taxYears:           {},   // year -> { agi, taxable, federal, state, effectiveRate, contributions }
  taxOpportunities:   {},   // id -> { id, type, condition, surfacedAt, dismissedAt }
  taxAssumptions: {
    filingStatus:   'single',
    state:          'FL',
    numDependents:  0,
  },

  properties:           {},  // id -> { id, address, type, purchaseDate, purchasePrice, value, mortgage }
  propertyMortgages:    {},  // id -> { id, propertyId, balance, rate, term, payment }
  propertyRentals:      {},  // id -> { id, propertyId, monthlyRent, leaseStart, leaseEnd, tenant }
  propertyTransactions: {},  // id -> { id, propertyId, date, type, amount, category, notes }
  propertyWatchlist:    {},  // id -> { id, address, askingPrice, capRate, notes, status }

  moneyObservations:  {},   // id -> { id, module, text, surfacedAt, dismissed }
  moneyConcepts:      {},   // concept library cache
  moneyReferrals:     {},   // refer-out events logged

  // M5 — weekly plan targets. weeklyTargets maps bucketId → dollar amount.
  moneyFlowPlan: {
    weeklyTargets: {},  // bucketId -> dollar amount
    appliedAt: null,
  },

  // Money Flow Agentic Advisor (FlowAgent-Money-Flow-Agentic-Advisor.md)
  moneyFlowGoals:       [],     // goal objects per G.4 data model
  moneyFlowAdvisorPlan: null,   // master plan object per P.3 data model (NOT the weekly plan)
  moneyFlowCheckIns:    [],     // monthly check-in objects per M.4 data model
  moneyFlowReplans:     [],     // replan ledger per R.3 data model
  moneyFlowSpendLog:    [],     // spend entries (vision-extracted, Plaid-imported, quick-logged)

  // Money Flow V2 persistence (2026-07-17 redesign fix #3). Manual accounts and
  // user-added bills/subscriptions previously lived in component useState and
  // evaporated on unmount. Money fields are integer cents (spec §3.1).
  moneyFlowManualAccounts: {},  // id -> { id, name, kind: 'liquid'|'locked', balance_cents, provenance: 'manual', createdAt, updatedAt }
  moneyFlowBills:          {},  // id -> { id, label, amount_cents, dueDay, cadence, kind: 'bill'|'subscription', fixed, provenance: 'manual', createdAt }

  // M2 — conversational onboarding wizard. completedAt === null gates the
  // /money-flow landing page behind the 6-step setup flow.
  moneyFlowOnboarding: {
    startedAt: null,
    completedAt: null,
    currentStep: 1,
    syncedToModulesAt: null, // set once when onboarding data is pushed to module slices
    income: {
      net: 0,
      frequency: 'biweekly',
      additionalSources: [],
      bonusAnnualEstimate: 0,
      hasBonus: false,
    },
    bills: [],        // [{ id, label, amount, dueDay, category, isAssumed }]
    debts: [],        // [{ id, type, balance, apr, minPayment, isAssumed }]
    retirement: {
      fourOhOneK: { enabled: false, balance: 0, contribPct: 0, matchFormula: '', vesting: 'immediate' },
      rothIra: { enabled: false, ytdContrib: 0 },
      tradIra: { enabled: false, balance: 0 },
      taxableBrokerage: { enabled: false, balance: 0 },
      hsa: { enabled: false, balance: 0 },
    },
    goals: [],        // [{ id, label, target, dueDate, priority, monthlyNeeded }]
    personality: {
      riskComfort: 3,
      frugality: 3,
      detailLevel: 3,
      freeNote: '',
    },
    // V2 9-step onboarding
    unlockedDashboard: false,
    v2Step: 1,
    firstName: '',
    // NO income defaults that look like data (redesign fix #1). Absent income is
    // null; every consumer must render/skip a no_data state instead of computing
    // on a fabricated $5,800/mo. incomeProvenance is stamped 'user' whenever an
    // income setter / onboarding actually writes income.
    monthlyTakeHome: null,
    incomeProvenance: null,   // 'user' | null (null = never entered)
    monthlyFixedBills: 0,
    monthlyVariableSpend: 0,
    primaryGoal: null,
    incomeSource: {
      employer: '',
      employerKey: null,
      cadence: 'biweekly',
      takeHomePerPaycheck: null,
    },
    recurringBills: [],
    v2Debts: [],
    v2Retirement: {
      accountType: '401k',
      contributionRatePercent: 6,
      employerMatchPercent: 3,
    },
    notifications: {
      spendAlerts: true,
      billReminders: true,
      weeklyRecap: false,
      goalMilestones: true,
      quietHours: '10p_7a',
    },
  },
}

let memoryState = EMPTY
let searchCounter = 0
const listeners = new Set()

// _workerStarted: prevents double-hydration on re-import (e.g. Vite HMR).
// _stateHasBeenWritten: set true the first time persist() / pullSyncedState()
// / the storage-event handler actually writes to memoryState so the worker
// callback knows not to overwrite a state that arrived via another path.
let _workerStarted = false
let _stateHasBeenWritten = false
// _hydrated: true once initial state loading has settled (worker posted back,
// sync fallback ran, or there was nothing stored). The knowledge daemon sync
// waits on this so the one-shot migration sees the real local state.
let _hydrated = false

export const IDENTITY_DEFAULT_CATEGORIES = new Set([
  'personal_rule', 'preference', 'behavior', 'personal_fact',
])

export function backfillIdentityPins(memoryEntriesRecord) {
  const result = {}
  for (const [id, entry] of Object.entries(memoryEntriesRecord || {})) {
    result[id] = entry.isIdentityPinned !== undefined
      ? entry
      : { ...entry, isIdentityPinned: IDENTITY_DEFAULT_CATEGORIES.has(entry.category) }
  }
  return result
}

// Deep-backfill nested object slices so a blob persisted before a sub-field was
// added doesn't surface `undefined` where code expects an object — e.g.
// moneyFlowPlan.weeklyTargets (App-Wide Audit I3.1). One level deep is enough
// for the shapes we persist; maps (default {}) and arrays are left untouched.
//
// Exported for unit tests (migration must stay additive + idempotent).
export function migrate(loaded) {
  if (!loaded || typeof loaded !== 'object') return loaded
  const out = { ...loaded }
  for (const key of Object.keys(EMPTY)) {
    const def = EMPTY[key]
    if (def && typeof def === 'object' && !Array.isArray(def)) {
      const cur = loaded[key]
      out[key] = cur && typeof cur === 'object' && !Array.isArray(cur)
        ? { ...def, ...cur }
        : def
    }
  }
  // ── Fabricated-income normalization (redesign fix #1) ──────────────────────
  // Older builds shipped EMPTY defaults monthlyTakeHome=5800 / takeHomePerPaycheck
  // =2700 and this migrate() back-filled them into every store — income the user
  // never entered. Heuristic: the exact default pair with no user-entry marker
  // (incomeProvenance) is fabricated → null it once. Idempotent (after nulling,
  // the condition no longer matches) and additive (touches only these two fields).
  const ob = out.moneyFlowOnboarding
  if (
    ob && typeof ob === 'object' &&
    ob.incomeProvenance !== 'user' &&
    Number(ob.monthlyTakeHome) === 5800 &&
    Number(ob.incomeSource?.takeHomePerPaycheck) === 2700
  ) {
    out.moneyFlowOnboarding = {
      ...ob,
      monthlyTakeHome: null,
      incomeSource: { ...ob.incomeSource, takeHomePerPaycheck: null },
    }
  }

  // ── Flow Academy lessons are never gated ───────────────────────────────────
  // Earlier builds opened lesson 1 and locked the rest until each quiz was
  // passed. Courses generated then still carry status 'locked' on disk, which
  // would leave a saved syllabus greyed out for good. Reading ahead is allowed
  // now, so a stored 'locked' becomes 'unlocked'.
  //
  // Idempotent — nothing writes 'locked' any more, so the second pass finds
  // nothing. Additive — 'passed' and bestScore are left exactly as they are, and
  // courses with no locked lesson keep their identity rather than being cloned.
  const courses = out.courses
  if (courses && typeof courses === 'object') {
    let unlockedAny = false
    const next = {}
    for (const [id, course] of Object.entries(courses)) {
      const lessons = course?.lessons
      if (!Array.isArray(lessons) || !lessons.some((l) => l?.status === 'locked')) {
        next[id] = course
        continue
      }
      unlockedAny = true
      next[id] = {
        ...course,
        lessons: lessons.map((l) => (l?.status === 'locked' ? { ...l, status: 'unlocked' } : l)),
      }
    }
    if (unlockedAny) out.courses = next
  }

  return out
}

function loadState() {
  if (typeof localStorage === 'undefined') return EMPTY
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    const base = raw ? migrate({ ...EMPTY, ...JSON.parse(raw) }) : EMPTY
    return { ...base, memoryEntries: backfillIdentityPins(base.memoryEntries) }
  } catch {
    return EMPTY
  }
}

// Reads the raw localStorage string on the main thread (fast — just a string
// copy), hands it to a Worker for the expensive JSON.parse, then hydrates
// memoryState and notifies listeners. React renders the EMPTY shell
// immediately; components re-render once the worker posts back.
function startWorkerHydration() {
  if (_workerStarted) return
  _workerStarted = true

  if (typeof localStorage === 'undefined') { _hydrated = true; return }

  if (typeof Worker === 'undefined') {
    memoryState = loadState()
    _hydrated = true
    return
  }

  const raw = localStorage.getItem(STORAGE_KEY)
  if (!raw) { _hydrated = true; return }  // nothing stored — EMPTY is already correct

  const worker = new Worker(new URL('./workers/storeWorker.js', import.meta.url), { type: 'module' })

  worker.onmessage = ({ data: msg }) => {
    worker.terminate()
    _hydrated = true
    if (_stateHasBeenWritten) return  // persist()/pull/storage-event already won
    if (msg.ok) {
      const base = migrate({ ...EMPTY, ...msg.data })
      memoryState = { ...base, memoryEntries: backfillIdentityPins(base.memoryEntries) }
    }
    listeners.forEach((fn) => fn())
  }

  worker.onerror = () => {
    worker.terminate()
    _hydrated = true
    if (_stateHasBeenWritten) return
    memoryState = loadState()
    listeners.forEach((fn) => fn())
  }

  worker.postMessage(raw)
}

// Sync state — exposed so the gear menu can show a status pip.
export const syncState = {
  status: 'idle',     // 'idle' | 'pulling' | 'pushing' | 'synced' | 'offline' | 'guarded'
  lastModified: null, // timestamp from the disk file (server-side mtime)
  error: null,
}
const syncListeners = new Set()
export function subscribeSyncStatus(fn) {
  syncListeners.add(fn)
  return () => syncListeners.delete(fn)
}
function setSyncStatus(patch) {
  Object.assign(syncState, patch)
  syncListeners.forEach((fn) => fn())
}

let pushTimer = null
let pushRetryTimer = null
function schedulePush(debounce = 800) {
  clearTimeout(pushTimer)
  clearTimeout(pushRetryTimer)
  pushTimer = setTimeout(async () => {
    setSyncStatus({ status: 'pushing', error: null })
    const res = await pushToDisk(memoryState)
    if (res?.ok) {
      // Update lastPulledModified so the next focus/visibility pull skips this
      // version — we just wrote it, there's nothing newer to pull.
      lastPulledModified = res.lastModified
      setSyncStatus({ status: 'synced', lastModified: res.lastModified, error: null })
    } else if (res?.guarded) {
      // Guard rejected a near-empty overwrite. Do NOT retry — keep local state,
      // surface a warning, and stop pushing this (destructive) state.
      setSyncStatus({ status: 'guarded', error: res.error || 'A near-empty state was blocked from overwriting your saved data.' })
    } else {
      setSyncStatus({ status: 'offline', error: res?.error || 'push failed' })
      // Retry after 30 s — catches transient Vite server restarts or brief
      // unavailability without hammering the endpoint on sustained outage.
      pushRetryTimer = setTimeout(() => schedulePush(0), 30_000)
    }
  }, debounce)
}

// Debounce localStorage writes — listeners still fire synchronously so React
// re-renders aren't delayed, but the expensive JSON.stringify + setItem is
// batched. 300 ms is imperceptible to the user and saves multiple round-trips
// for rapid mutations (e.g. typing a note, streaming chat saves).
let _lsPendingWrite = null
function scheduleLsPersist() {
  if (_lsPendingWrite) return
  _lsPendingWrite = setTimeout(() => {
    _lsPendingWrite = null
    let payload = null
    try {
      payload = JSON.stringify(memoryState)
      localStorage.setItem(STORAGE_KEY, payload)
    } catch (error) {
      // QuotaExceededError (or any storage failure). NEVER swallow silently:
      // log with the byte size and dispatch fm-persist-error so the app can
      // surface a visible banner (App.jsx PersistErrorListener).
      const bytes = payload ? (typeof Blob !== 'undefined' ? new Blob([payload]).size : payload.length) : 0
      console.error(`[useStore] localStorage persist failed (${bytes} bytes):`, error)
      try {
        window.dispatchEvent(new CustomEvent('fm-persist-error', { detail: { kind: 'localStorage', bytes, error } }))
      } catch { /* no window/CustomEvent — logging above is the fallback */ }
      // Degraded retry without document content bodies so folders, memory
      // entries, and all metadata still survive a full localStorage. Document
      // bodies stay safe in the daemon knowledge store + disk sync.
      try {
        const slim = { ...memoryState, documentContents: {} }
        localStorage.setItem(STORAGE_KEY, JSON.stringify(slim))
      } catch { /* truly full — disk sync via schedulePush is the safety net */ }
    }
  }, 300)
}

function persist(next) {
  _stateHasBeenWritten = true
  memoryState = next
  notifyWrite(STORAGE_KEY)
  listeners.forEach((fn) => fn())   // synchronous — triggers React re-renders
  scheduleLsPersist()               // debounced — batches the expensive I/O
  schedulePush()
}

// ─── Knowledge daemon sync (documents + folders → daemon SQLite, Phase 1) ────
// Dual-write model per docs/flowmap-sqlite-migration-plan.md Phase B: every
// documents/folders mutation still lands in the localStorage blob exactly as
// before (safety net — cutover is a later phase) and is ALSO pushed to the
// daemon knowledge store. On startup, after hydration, a one-shot migration
// copies local state up; once the daemon answers, it becomes canonical —
// fetchAll() replaces the in-memory documents/folders with daemon truth.
// Local-only items the daemon doesn't know (created while it was offline) are
// KEPT and pushed up, never dropped. Nothing in this phase ever deletes or
// clears localStorage data.
let daemonKnowledgeActive = false
export function isDaemonKnowledgeActive() { return daemonKnowledgeActive }

function reportKnowledgeSyncError(what, err) {
  // Offline/404 daemons never reach here (knowledgeStorage resolves those
  // quietly) — this is a REAL write failure from a live daemon.
  console.error(`[knowledge] daemon write failed (${what}):`, err)
  try {
    window.dispatchEvent(new CustomEvent('fm-persist-error', {
      detail: { kind: 'daemon', what, error: err },
    }))
  } catch { /* no window — the console.error above is the fallback */ }
}

// Merged daemon shape: DocumentMeta + optional `content` body from the
// documentContents slice. Meta-only pushes are fine — the daemon preserves an
// existing body when the incoming document carries none.
function knowledgeDocFor(id) {
  const meta = memoryState.documents?.[id]
  if (!meta) return null
  const content = memoryState.documentContents?.[id]
  return content ? { ...meta, content } : { ...meta }
}

function pushKnowledgeDocument(id) {
  const doc = knowledgeDocFor(id)
  if (!doc) return
  knowledgeStorage.saveDocument(doc).catch((err) => reportKnowledgeSyncError(`document ${id}`, err))
}
function pushKnowledgeDocumentDelete(id) {
  knowledgeStorage.deleteDocument(id).catch((err) => reportKnowledgeSyncError(`delete document ${id}`, err))
}
function pushKnowledgeFolder(id) {
  const folder = memoryState.folders?.[id]
  if (!folder) return
  knowledgeStorage.saveFolder(folder).catch((err) => reportKnowledgeSyncError(`folder ${id}`, err))
}
function pushKnowledgeFolderDelete(id) {
  // The daemon unlinks the folder's documents server-side (folderId → null),
  // mirroring removeFolder's local behavior — no per-document pushes needed.
  knowledgeStorage.deleteFolder(id).catch((err) => reportKnowledgeSyncError(`delete folder ${id}`, err))
}

// Inject a content body fetched from the daemon for a document whose local
// copy lost it (e.g. localStorage quota drop). Meta is untouched. Used by
// Document.jsx on open when the store copy has no content.
export function hydrateDocumentContent(id, content) {
  if (!id || !content || typeof content !== 'object') return
  const cur = memoryState
  if (!cur.documents?.[id]) return
  persist({
    ...cur,
    documentContents: { ...cur.documentContents, [id]: { ...content, id } },
  })
}

// Daemon truth replaces the in-memory documents/folders slices. Light rows
// carry meta only — content bodies stay in the local documentContents slice
// and are lazily fetched on open when missing. Local-only entries are kept
// and pushed up so nothing is ever dropped by the replace.
function applyKnowledgeFetch(all) {
  const cur = memoryState
  const documents = {}
  for (const doc of all.documents) {
    if (!doc?.id) continue
    const { content: _omit, ...meta } = doc
    documents[meta.id] = meta
  }
  const folders = {}
  for (const f of all.folders) if (f?.id) folders[f.id] = f

  const localOnlyDocs    = Object.keys(cur.documents || {}).filter((id) => !documents[id])
  const localOnlyFolders = Object.keys(cur.folders   || {}).filter((id) => !folders[id])
  for (const id of localOnlyDocs)    documents[id] = cur.documents[id]
  for (const id of localOnlyFolders) folders[id]   = cur.folders[id]

  persist({ ...cur, documents, folders })

  for (const id of localOnlyFolders) pushKnowledgeFolder(id)
  for (const id of localOnlyDocs)    pushKnowledgeDocument(id)
}

let _knowledgeSyncStarted = false
function initKnowledgeSync() {
  if (_knowledgeSyncStarted) return
  _knowledgeSyncStarted = true
  ;(async () => {
    // Wait for hydration so the one-shot migration copies the REAL local
    // state, not the EMPTY pre-hydration shell.
    const t0 = Date.now()
    while (!_hydrated && Date.now() - t0 < 10_000) {
      await new Promise((r) => setTimeout(r, 50))
    }
    // Also give the initial disk pull a chance to land: ~/.flowagent/state.json
    // can still hold document bodies that localStorage quota-dropped, and the
    // migration should copy the richest state available. Capped at 5 s.
    const t1 = Date.now()
    while ((syncState.status === 'idle' || syncState.status === 'pulling') && Date.now() - t1 < 5_000) {
      await new Promise((r) => setTimeout(r, 50))
    }
    try {
      const docs = Object.keys(memoryState.documents || {}).map(knowledgeDocFor).filter(Boolean)
      const folders = Object.values(memoryState.folders || {})
      await knowledgeStorage.migrateIfNeeded(docs, folders)
      const all = await knowledgeStorage.fetchAll()
      if (!all) return  // daemon offline or old build — localStorage stays the store
      applyKnowledgeFetch(all)
      daemonKnowledgeActive = true
    } catch (err) {
      console.warn('[knowledge] daemon sync unavailable this session:', err)
    }
  })()

  startKnowledgeRefresh()
}

/**
 * Pick up documents the daemon filed after this page loaded.
 *
 * Without this, fetchAll() ran once at startup and never again, so anything
 * written server-side — a Poschi report filed when its review finished — stayed
 * invisible until a manual reload. The pipeline worked, the document existed,
 * the API served it, and My Documents showed nothing. A feature that only
 * appears if you happen to refresh is one nobody can trust.
 *
 * On focus rather than on a timer: the daemon files while the user is elsewhere,
 * and coming back to the tab is exactly when a stale list gets read. Throttled,
 * because focus fires on every alt-tab.
 */
const KNOWLEDGE_REFRESH_MIN_MS = 15_000
let _lastKnowledgeRefresh = 0

async function refreshKnowledge(force = false) {
  if (!daemonKnowledgeActive) return
  const now = Date.now()
  if (!force && now - _lastKnowledgeRefresh < KNOWLEDGE_REFRESH_MIN_MS) return
  _lastKnowledgeRefresh = now
  try {
    const all = await knowledgeStorage.fetchAll()
    if (all) applyKnowledgeFetch(all)
  } catch {
    // Offline or mid-restart. The next focus tries again; a failed refresh must
    // not clear what is already on screen.
  }
}

function startKnowledgeRefresh() {
  if (typeof window === 'undefined') return
  window.addEventListener('focus', () => { void refreshKnowledge() })
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void refreshKnowledge()
  })
  // Embedded browsers do not always fire focus reliably — the same reason the
  // synced-state poll below exists. Cheap: one light index fetch.
  setInterval(() => {
    if (document.visibilityState === 'visible') void refreshKnowledge()
  }, 30_000)
}

// Direct writers (workflowArtifacts → addDocumentDirect, generatedDocsFolder)
// bypass the store actions and land via storage events. Diff the incoming
// state against the previous one and push new/changed documents + folders so
// those writes reach the daemon too. Deletions are not diffed — the tab that
// deleted already pushed the delete itself.
function syncKnowledgeFromExternalWrite(prev, next) {
  if (!daemonKnowledgeActive) return
  if (prev.documents !== next.documents) {
    for (const [id, meta] of Object.entries(next.documents || {})) {
      const old = prev.documents?.[id]
      if (!old || old.updatedAt !== meta.updatedAt) pushKnowledgeDocument(id)
    }
  }
  if (prev.folders !== next.folders) {
    for (const [id, folder] of Object.entries(next.folders || {})) {
      const old = prev.folders?.[id]
      if (!old || JSON.stringify(old) !== JSON.stringify(folder)) pushKnowledgeFolder(id)
    }
  }
}

// Validate that a pulled payload looks like a real FlowAgent state envelope —
// must be an object containing at least one of the canonical top-level keys.
// Defends against junk on disk (manual edits, test payloads) overwriting good
// local state. If the payload doesn't pass, we treat the file as empty.
const CANONICAL_KEYS = ['documents', 'documentContents', 'conversations', 'chatMessages', 'userTopics', 'manualContent', 'saves', 'follows', 'memoryEntries', 'userNotes']
function looksLikeFlowAgentState(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return false
  return CANONICAL_KEYS.some((k) => k in obj)
}

// Pull from disk and replace memoryState if the file is newer than our last
// pull. Used on app mount and on window focus so cross-browser changes propagate.
//
// Pass force=true to bypass the lastPulledModified timestamp guard and always
// apply disk data regardless. Used by the manual "Restore from disk" button
// and on startup when local state appears empty while disk has content.
let lastPulledModified = 0
let pullInFlight = null
export async function pullSyncedState(force = false) {
  if (pullInFlight) return pullInFlight
  setSyncStatus({ status: 'pulling', error: null })
  pullInFlight = (async () => {
    const res = await pullFromDisk()
    if (res?.exists && looksLikeFlowAgentState(res.data)) {
      // Force-pull when: (a) caller explicitly requests it, (b) local state
      // looks empty while disk clearly has content, or (c) file is newer.
      // Case (b) catches the most common data-loss symptom: localStorage was
      // cleared/expired while ~/.flowagent/state.json still holds the full state.
      const localIsEmpty =
        Object.keys(memoryState.saves       || {}).length === 0 &&
        Object.keys(memoryState.userTopics  || {}).length === 0 &&
        Object.keys(memoryState.documents   || {}).length === 0
      const diskHasContent =
        Object.keys((res.data).saves       || {}).length > 0 ||
        Object.keys((res.data).userTopics  || {}).length > 0 ||
        Object.keys((res.data).documents   || {}).length > 0
      if (force || (localIsEmpty && diskHasContent) || res.lastModified > lastPulledModified) {
        lastPulledModified = res.lastModified
        _stateHasBeenWritten = true
        // Merge over our CURRENT state, not EMPTY: keys the disk file doesn't
        // carry yet (e.g. a slice added after the file was last written, like the
        // globe places/home airport) must keep their local value instead of being
        // reset to defaults. Using EMPTY here silently wiped local-only data
        // whenever a stale disk snapshot was pulled. Disk still wins for every key
        // it DOES contain, so cross-browser edits and deletions still propagate.
        // migrate() must run here too — otherwise a disk snapshot written by an
        // older build re-introduces exactly what the migration normalized (e.g.
        // the fabricated 5800/2700 income defaults).
        memoryState = migrate({ ...memoryState, ...res.data })
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify(memoryState)) } catch { /* LS unavailable/full — disk + memory still hold the state */ }
        notifyWrite(STORAGE_KEY)
        listeners.forEach((fn) => fn())
      }
      setSyncStatus({ status: 'synced', lastModified: res.lastModified, error: null })
    } else if (res?.exists) {
      // File is there but doesn't look like FlowAgent data — don't trust it.
      // Re-seed with our current state so the disk and memory align.
      setSyncStatus({ status: 'pushing', error: 'disk had unrecognized payload — re-seeding from local state' })
      const w = await pushToDisk(memoryState)
      if (w?.ok) {
        lastPulledModified = w.lastModified
        setSyncStatus({ status: 'synced', lastModified: w.lastModified, error: null })
      }
    } else if (res?.error) {
      setSyncStatus({ status: 'offline', error: res.error })
    } else {
      // exists: false — disk is empty. Push our current state to seed it.
      setSyncStatus({ status: 'pushing', error: null })
      const w = await pushToDisk(memoryState)
      if (w?.ok) {
        lastPulledModified = w.lastModified
        setSyncStatus({ status: 'synced', lastModified: w.lastModified, error: null })
      } else {
        setSyncStatus({ status: 'offline', error: w?.error || 'seed push failed' })
      }
    }
  })()
  try { await pullInFlight } finally { pullInFlight = null }
}

function subscribe(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

function getSnapshot() {
  return memoryState
}

// Non-React synchronous read of the live store state. Used by the Flow.AI
// read-only tool registry (src/lib/flowAI/tools/), which runs outside React and
// must read deterministically without subscribing.
export function getState() {
  return memoryState
}

// ─── Flow Globe — synced persistence mutators ────────────────────────────────
// Plain (non-hook) functions so they can be called from both React components
// (alongside useStoreSelector for reactive reads) and module code (the Flow.AI
// actions + the savedRoutes/priceWatches wrappers). Each goes through persist(),
// which writes localStorage (debounced) and pushes to the cross-browser sync
// file — and is protected by the store's near-empty overwrite guards.
export function setGlobeHomeAirport(code) {
  const v = String(code || '').trim().toUpperCase().slice(0, 4)
  if (v === (memoryState.globeHomeAirport || '')) return
  persist({ ...memoryState, globeHomeAirport: v })
}
export function setGlobePlaces(list) {
  persist({ ...memoryState, globePlaces: Array.isArray(list) ? list : [] })
}
export function addGlobePlace(place) {
  if (!place || place.id == null) return
  const cur = memoryState.globePlaces || []
  const dup = cur.some((p) =>
    String(p.id) === String(place.id) ||
    (typeof p.lat === 'number' && typeof place.lat === 'number' &&
     Math.abs(p.lat - place.lat) < 1e-6 && Math.abs(p.lng - place.lng) < 1e-6))
  if (dup) return
  persist({ ...memoryState, globePlaces: [...cur, place] })
}
export function removeGlobePlace(id) {
  const cur = memoryState.globePlaces || []
  persist({ ...memoryState, globePlaces: cur.filter((p) => String(p.id) !== String(id)) })
}
export function setGlobeSavedRoutes(list) {
  persist({ ...memoryState, globeSavedRoutes: Array.isArray(list) ? list : [] })
}
export function addGlobeSavedRoute(route) {
  if (!route || route.id == null) return
  const cur = memoryState.globeSavedRoutes || []
  // One saved route per origin/dest pair — newest replaces any existing match.
  const rest = cur.filter((r) => !(r.origin === route.origin && r.dest === route.dest))
  persist({ ...memoryState, globeSavedRoutes: [route, ...rest] })
}
export function removeGlobeSavedRoute(id) {
  const cur = memoryState.globeSavedRoutes || []
  persist({ ...memoryState, globeSavedRoutes: cur.filter((r) => String(r.id) !== String(id)) })
}
export function setGlobePriceWatches(list) {
  persist({ ...memoryState, globePriceWatches: Array.isArray(list) ? list : [] })
}
export function addGlobePriceWatch(watch) {
  if (!watch || watch.id == null) return
  const cur = memoryState.globePriceWatches || []
  persist({ ...memoryState, globePriceWatches: [watch, ...cur.filter((w) => String(w.id) !== String(watch.id))] })
}
export function patchGlobePriceWatch(id, updates) {
  const cur = memoryState.globePriceWatches || []
  persist({ ...memoryState, globePriceWatches: cur.map((w) => String(w.id) === String(id) ? { ...w, ...updates } : w) })
}
export function removeGlobePriceWatch(id) {
  const cur = memoryState.globePriceWatches || []
  persist({ ...memoryState, globePriceWatches: cur.filter((w) => String(w.id) !== String(id)) })
}

// One-time migration of the legacy standalone localStorage keys into the synced
// store. Safe to call from component mount effects: it runs AFTER hydration (so
// it never races the worker that loads your real state), only fills slices that
// are still empty (never clobbers), leaves the legacy keys intact as a backup,
// and persists once so the data reaches the cross-browser sync file.
let _globeMigrated = false
export function migrateGlobeLegacyData() {
  if (_globeMigrated) return
  _globeMigrated = true
  if (typeof localStorage === 'undefined') return
  const cur = memoryState
  const patch = {}
  try {
    const v = localStorage.getItem('flowagent_home_airport')
    if (v && !cur.globeHomeAirport) patch.globeHomeAirport = v
  } catch { /* ignore */ }
  try {
    const a = JSON.parse(localStorage.getItem('flowagent_my_places') || '[]')
    if (Array.isArray(a) && a.length && !(cur.globePlaces || []).length) patch.globePlaces = a
  } catch { /* ignore */ }
  try {
    const a = JSON.parse(localStorage.getItem('flowagent_saved_routes') || '[]')
    if (Array.isArray(a) && a.length && !(cur.globeSavedRoutes || []).length) patch.globeSavedRoutes = a
  } catch { /* ignore */ }
  try {
    const a = JSON.parse(localStorage.getItem('flowagent_price_watches') || '[]')
    if (Array.isArray(a) && a.length && !(cur.globePriceWatches || []).length) patch.globePriceWatches = a
  } catch { /* ignore */ }
  if (Object.keys(patch).length) persist({ ...memoryState, ...patch })
}

// Kick off the worker as soon as this module is imported — well before React
// renders anything. Components see EMPTY on the first render and re-render
// automatically once the worker posts back the parsed state.
if (typeof window !== 'undefined') startWorkerHydration()

function normalizeQuery(q) {
  return String(q || '').trim().toLowerCase().replace(/\s+/g, ' ')
}

function slugify(s) {
  return String(s || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/[\s-]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

// Recursive merge used by setMoneyFlowOnboarding. Plain objects merge key-by-key;
// arrays and primitives in the patch replace the target wholesale (so e.g. a new
// `bills` array overwrites the old one rather than index-merging). Never mutates
// either argument — always returns a fresh tree so persist()'s reference change
// is detected by useSyncExternalStore.
function isPlainObject(v) {
  return v != null && typeof v === 'object' && !Array.isArray(v)
}
function deepMerge(target, patch) {
  if (!isPlainObject(patch)) return patch
  const out = { ...(isPlainObject(target) ? target : {}) }
  for (const key of Object.keys(patch)) {
    const pv = patch[key]
    out[key] = isPlainObject(pv) ? deepMerge(out[key], pv) : pv
  }
  return out
}

// ─── Module-level sync singleton ─────────────────────────────────────────────
// useStore() is called from ~34 files. If each instance registered its own
// visibilitychange/focus listeners we'd accumulate 68+ identical listeners that
// all fire at once, triggering 68+ concurrent /api/state requests on every tab
// focus. Moving setup to a module-level singleton means exactly ONE listener
// pair is ever registered, no matter how many components call useStore().
let syncInitialized = false
function initSync() {
  if (syncInitialized) return
  syncInitialized = true

  // Knowledge daemon sync: one-shot migration + daemon-truth refresh for
  // documents/folders. Fire-and-forget; waits internally for hydration.
  initKnowledgeSync()

  // Initial pull — retry once after 2 s if the Vite server wasn't ready yet.
  // The force=true on retry ensures data is applied even if lastPulledModified
  // was set by a previous session's stale mtime cached in the module scope.
  pullSyncedState().then(() => {
    if (syncState.status === 'offline') {
      setTimeout(() => pullSyncedState(true), 2000)
    }
  })

  // Pull (and push if previously offline) on tab focus / visibility restore.
  // The push here catches any writes that failed while the Vite server was
  // temporarily unavailable — data stayed in localStorage and now gets flushed.
  function onVis() {
    if (document.visibilityState !== 'visible') return
    pullSyncedState()
    if (syncState.status === 'offline') schedulePush(0)
  }
  document.addEventListener('visibilitychange', onVis)
  window.addEventListener('focus', onVis)

  // Same-browser cross-tab sync via storage events. The 'storage' event fires
  // in OTHER tabs when localStorage changes — this makes edits from one tab
  // appear immediately in sibling tabs without needing a focus event.
  window.addEventListener('storage', (e) => {
    if (e.key !== STORAGE_KEY || e.newValue === null) return
    try {
      const parsed = JSON.parse(e.newValue)
      if (!looksLikeFlowAgentState(parsed)) return
      _stateHasBeenWritten = true
      const prev = memoryState
      // migrate() here too, so a sibling tab on an older build can't re-inject
      // normalized-away data (fabricated income defaults, missing sub-fields).
      memoryState = migrate({ ...EMPTY, ...parsed })
      notifyWrite(STORAGE_KEY)
      listeners.forEach((fn) => fn())
      // Direct/localStorage-only writers (workflow artifacts, sibling tabs)
      // arrive through this path — mirror their document/folder changes to
      // the daemon knowledge store.
      syncKnowledgeFromExternalWrite(prev, memoryState)
    } catch { /* malformed value — ignore */ }
  })

  // Polling fallback for embedded browser contexts (e.g. Claude Code preview,
  // Electron webviews) that may not fire focus/visibilitychange reliably.
  // Polls every 10 s — cheap because pullSyncedState() no-ops when the mtime
  // hasn't changed (lastPulledModified guard).
  setInterval(() => {
    if (document.visibilityState === 'visible') pullSyncedState()
  }, 10_000)

  // Shared KB sync (only active when VITE_SHARE_WORKER_URL is set in .env.local)
  if (import.meta.env.VITE_SHARE_WORKER_URL) {
    startSharedSyncLoop(
      () => memoryState,
      (updater) => {
        memoryState = typeof updater === 'function' ? updater(memoryState) : updater
        _stateHasBeenWritten = true
        listeners.forEach(l => l())
      }
    )
  }
}

export function unreadBriefCount(briefs = {}) {
  return Object.values(briefs).filter((b) => b.readAt == null).length
}

export function pendingShareCount(inboxShares = {}) {
  return Object.values(inboxShares).filter((e) => e.status === 'pending').length
}

export function allBriefsSorted(briefs = {}) {
  // Deduplicate news_digests that share the same calendar day (same-day ID
  // prefix, or legacy UUIDs that were generated on the same day). Keep only
  // the most-recently generated one per day so stale duplicates never show.
  const deduped = Object.values(briefs).filter((brief, _i, arr) => {
    if (brief.type !== 'news_digest') return true
    const dayKey = new Date(brief.generatedAt).toISOString().slice(0, 10)
    const sameDayDigests = arr.filter(
      (b) => b.type === 'news_digest' &&
             new Date(b.generatedAt).toISOString().slice(0, 10) === dayKey,
    )
    // Keep only the newest for this day
    const newest = sameDayDigests.reduce((a, b) => (b.generatedAt > a.generatedAt ? b : a))
    return brief.id === newest.id
  })

  const all    = deduped
  const unread = all.filter((b) => b.readAt == null)
  const read   = all.filter((b) => b.readAt != null)

  // Within unread: news_digest first, then topic briefs by generatedAt desc
  unread.sort((a, b) => {
    if (a.type === 'news_digest' && b.type !== 'news_digest') return -1
    if (b.type === 'news_digest' && a.type !== 'news_digest') return 1
    return b.generatedAt - a.generatedAt
  })
  // Within read: most recent first
  read.sort((a, b) => b.generatedAt - a.generatedAt)

  return [...unread, ...read]
}

// Per-item notes helper — defined at module scope so useActions() can reference
// it without capturing a closure per render.
function normalizeNotes(raw, itemId) {
  if (!raw) return []
  if (Array.isArray(raw)) return raw
  if (typeof raw === 'object' && raw.content) {
    return [{ id: `legacy_${itemId}`, content: raw.content, addedAt: raw.updatedAt || new Date().toISOString() }]
  }
  return []
}

// All action callbacks live here. This hook does NOT call useSyncExternalStore,
// so it carries zero subscription cost. It reads module-level memoryState at
// call-time — always current regardless of render cycle.
function useActions() {
  // Actions are stable (empty deps) — they read the latest module-scope state at call time.
  // This is critical: if these depended on `state`, every state update would create new
  // function identities, and any consumer that includes them in a useEffect dep array
  // would loop infinitely (e.g. recordView in modal mount effects).
  // toggleSave(id, item?) — store full item snapshot so live HN/Reddit/Dailymotion
  // results can be rendered later from localStorage alone, without a live re-fetch.
  const toggleSave = useCallback((id, item) => {
    const cur = memoryState
    const saves = { ...cur.saves }
    if (saves[id]) delete saves[id]
    else saves[id] = { savedAt: new Date().toISOString(), item: item || null }
    persist({ ...cur, saves })
  }, [])

  const toggleFollow = useCallback((id) => {
    const cur = memoryState
    const follows = { ...cur.follows }
    if (follows[id]) delete follows[id]
    else follows[id] = { followedAt: new Date().toISOString() }
    persist({ ...cur, follows })
  }, [])

  const dismiss = useCallback((id) => {
    const cur = memoryState
    persist({ ...cur, dismisses: { ...cur.dismisses, [id]: true } })
  }, [])

  const recordView = useCallback((id) => {
    const cur = memoryState
    const prev = cur.views[id]
    const now = new Date().toISOString()
    const views = { ...cur.views, [id]: { count: (prev?.count ?? 0) + 1, lastAt: now } }
    persist({ ...cur, views })
  }, [])

  // recordSearch logs the search and tags it with the heuristic intents +
  // freshness flag. Persisted on each entry so Phase 3 (topic-aware ranking)
  // can aggregate intent patterns per topic without re-classifying history.
  const recordSearch = useCallback((query) => {
    const norm = normalizeQuery(query)
    if (!norm) return
    const cur = memoryState
    const prev = cur.searches[norm]
    const now = new Date().toISOString()
    const intents = classifyQueryIntent(norm)
    const freshSensitive = isFreshnessSensitiveQuery(norm)
    const searches = {
      ...cur.searches,
      [norm]: {
        count: (prev?.count ?? 0) + 1,
        lastAt: now,
        order: searchCounter++,
        intents,
        freshSensitive,
      },
    }
    persist({ ...cur, searches })
  }, [])

  const addMemory = useCallback((data) => {
    const cur = memoryState
    const id = `mem_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`
    const entry = {
      id,
      category: data.category || 'research_focus',
      content: data.content || '',
      confidence: data.confidence ?? 1.0,
      status: data.status || 'active',
      addedAt: new Date().toISOString().slice(0, 10),
      source: data.source || 'manual',
      isIdentityPinned: IDENTITY_DEFAULT_CATEGORIES.has(data.category || 'research_focus'),
    }
    persist({ ...cur, memoryEntries: { ...cur.memoryEntries, [id]: entry } })
    return id
  }, [])

  const updateMemory = useCallback((id, patch) => {
    const cur = memoryState
    const existing = cur.memoryEntries[id]
    if (!existing) return
    persist({ ...cur, memoryEntries: { ...cur.memoryEntries, [id]: { ...existing, ...patch } } })
  }, [])

  // Seed memory entries (id starts with `mem_seed_`) live in JSON and can't be
  // mutated. Treat delete on those as a "dismiss" — track in localStorage and
  // filter at render time. User-added entries get fully removed.
  const deleteMemory = useCallback((id) => {
    const cur = memoryState
    if (String(id).startsWith('mem_seed_')) {
      persist({ ...cur, memoryDismisses: { ...cur.memoryDismisses, [id]: true } })
      return
    }
    const next = { ...cur.memoryEntries }
    delete next[id]
    persist({ ...cur, memoryEntries: next })
  }, [])

  const isMemoryDismissed = useCallback(
    (id) => Boolean(memoryState.memoryDismisses?.[id]),
    []
  )

  // Forget = soft-delete. Works for both seed and user entries.
  // Sets forgotten:true + forgottenAt timestamp. Entry stays in storage for audit.
  const forgetMemory = useCallback((id) => {
    const cur = memoryState
    const existing = cur.memoryEntries[id]
    if (existing) {
      persist({
        ...cur,
        memoryEntries: {
          ...cur.memoryEntries,
          [id]: { ...existing, forgotten: true, forgottenAt: new Date().toISOString() },
        },
      })
      return
    }
    // Seed entry — also mark in memoryDismisses for existing filter compatibility
    if (String(id).startsWith('mem_seed_')) {
      persist({ ...cur, memoryDismisses: { ...cur.memoryDismisses, [id]: true } })
    }
  }, [])

  const restoreMemory = useCallback((id) => {
    const cur = memoryState
    const existing = cur.memoryEntries[id]
    if (existing) {
      // Strip forgotten/forgottenAt cleanly — do NOT re-add forgotten: false
      const { forgotten: _f, forgottenAt: _fa, ...rest } = existing
      persist({ ...cur, memoryEntries: { ...cur.memoryEntries, [id]: rest } })
      return
    }
    // Seed entry: restore by removing from memoryDismisses
    if (String(id).startsWith('mem_seed_')) {
      const next = { ...cur.memoryDismisses }
      delete next[id]
      persist({ ...cur, memoryDismisses: next })
    }
  }, [])

  const pinMemoryAsIdentity = useCallback((id, pinned) => {
    const cur = memoryState
    const existing = cur.memoryEntries[id]
    if (!existing) return
    persist({
      ...cur,
      memoryEntries: {
        ...cur.memoryEntries,
        [id]: { ...existing, isIdentityPinned: Boolean(pinned) },
      },
    })
  }, [])

  // Per-item notes — sticky-note style, multiple per item, each independently
  // removable. Stored as `userNotes[itemId] = [{ id, content, addedAt }]`. The
  // selector also accepts the legacy single-note shape ({content, updatedAt})
  // and surfaces it as a one-element array so older entries don't disappear.
  const notesFor = useCallback(
    (itemId) => normalizeNotes(memoryState.userNotes?.[itemId], itemId),
    []
  )
  const addNote = useCallback((itemId, content) => {
    if (!itemId) return null
    const text = String(content || '').trim()
    if (!text) return null
    const cur = memoryState
    const existing = normalizeNotes(cur.userNotes?.[itemId], itemId)
    const note = {
      id: `note_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      content: text,
      addedAt: new Date().toISOString(),
    }
    persist({ ...cur, userNotes: { ...(cur.userNotes || {}), [itemId]: [...existing, note] } })
    return note.id
  }, [])
  const removeNote = useCallback((itemId, noteId) => {
    const cur = memoryState
    const arr = normalizeNotes(cur.userNotes?.[itemId], itemId)
    const filtered = arr.filter((n) => n.id !== noteId)
    const next = { ...(cur.userNotes || {}) }
    if (filtered.length === 0) delete next[itemId]
    else next[itemId] = filtered
    persist({ ...cur, userNotes: next })
  }, [])

  // Selectors — stable too. They read memoryState; since useSyncExternalStore re-renders
  // the consumer on state change, callers see fresh values during render.
  const recentSearches = useCallback((n = 8) => {
    return Object.entries(memoryState.searches)
      .map(([query, info]) => ({ query, ...info }))
      .sort((a, b) => {
        const aTime = new Date(a.lastAt || '').getTime()
        const bTime = new Date(b.lastAt || '').getTime()
        if (aTime !== bTime) return bTime - aTime
        return (b.order ?? 0) - (a.order ?? 0)
      })
      .slice(0, n)
  }, [])

  const isSaved = useCallback((id) => Boolean(memoryState.saves[id]), [])
  const isFollowing = useCallback((id) => Boolean(memoryState.follows[id]), [])
  const isDismissed = useCallback((id) => Boolean(memoryState.dismisses[id]), [])
  const viewCount = useCallback((id) => memoryState.views[id]?.count ?? 0, [])

  const addUserTopic = useCallback((data) => {
    const cur = memoryState
    const slug = slugify(data.slug || data.name)
    if (!slug) return null
    // Dedupe by slug
    const existingId = Object.keys(cur.userTopics).find((id) => cur.userTopics[id].slug === slug)
    if (existingId) return cur.userTopics[existingId]
    const id = `utopic_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`
    const summary = data.summary
      || (data.source === 'category'
        ? `Saved from the "${data.name}" category on the search results page.`
        : `Saved from your search for "${data.query || data.name}".`)
    const entry = {
      id,
      slug,
      name: data.name,
      summary,
      source: data.source || 'query',
      query: data.query || data.name,
      category: data.category || null,
      followed: true,
      addedAt: new Date().toISOString().slice(0, 10),
    }
    persist({ ...cur, userTopics: { ...cur.userTopics, [id]: entry } })
    return entry
  }, [])

  const removeUserTopic = useCallback((id) => {
    const cur = memoryState
    const next = { ...cur.userTopics }
    delete next[id]
    persist({ ...cur, userTopics: next })
  }, [])

  // Patch an existing user topic — used by the Topic page's inline title /
  // summary edit. If `name` changes we re-derive the slug so the URL stays
  // in sync, but skip the slug update if a different topic already owns it.
  const updateUserTopic = useCallback((id, patch) => {
    const cur = memoryState
    const existing = cur.userTopics?.[id]
    if (!existing) return null
    let slug = existing.slug
    if (patch?.name && patch.name !== existing.name) {
      const candidate = slugify(patch.name)
      const conflict = candidate
        && Object.entries(cur.userTopics).some(([otherId, t]) => otherId !== id && t.slug === candidate)
      if (candidate && !conflict) slug = candidate
    }
    const next = { ...existing, ...patch, id, slug, updatedAt: new Date().toISOString() }
    persist({ ...cur, userTopics: { ...cur.userTopics, [id]: next } })
    return next
  }, [])

  const userTopicBySlug = useCallback((slug) => {
    const target = slugify(slug)
    return Object.values(memoryState.userTopics).find((t) => t.slug === target)
  }, [])

  // Manual URL ingest — store the normalized item plus topic/tag relationships and
  // provenance metadata. The item itself is shaped exactly like a search/seed result
  // so it renders through the same cards/modals downstream.
  const addManualContent = useCallback((data) => {
    const cur = memoryState
    const item = data.item
    if (!item || !item.id) return null
    const enriched = {
      id: item.id,
      item,
      topicId: (data.topicIds || [])[0] || null,
      topicIds: data.topicIds || [],
      tags: data.tags || [],
      relevanceNote: data.relevanceNote || null,
      savedAt: new Date().toISOString(),
      ingestionMethod: 'manual_url',
    }
    persist({ ...cur, manualContent: { ...cur.manualContent, [item.id]: enriched } })

    // Fire-and-forget: check if this topic now has 3+ new items → generate brief
    if (enriched.topicId) {
      setTimeout(async () => {
        const s = memoryState
        const allItems = Object.values(s.manualContent || {})
        if (!shouldGenerateTopicBrief(enriched.topicId, allItems, s.briefs || {})) return

        const topicEntry = Object.values(s.userTopics || {}).find(
          (t) => t.id === enriched.topicId,
        )
        const topicTitle = topicEntry?.label ?? topicEntry?.name ?? enriched.topicId

        const itemsForTopic = allItems.filter(
          (i) => i.topicId === enriched.topicId || (i.topicIds ?? []).includes(enriched.topicId),
        )
        const brief = await generateTopicBrief(topicTitle, enriched.topicId, itemsForTopic)
        if (brief) persist({ ...memoryState, briefs: { ...memoryState.briefs, [brief.id]: brief } })
      }, 0)
    }

    return enriched
  }, [])

  const setUrlScan = useCallback((url, result) => {
    const cur = memoryState
    persist({
      ...cur,
      urlScans: {
        ...(cur.urlScans || {}),
        [url]: { ...result, checkedAt: Date.now() },
      },
    })
  }, [])

  const setShared = useCallback((type, id, value) => {
    // type: 'userTopics' | 'documents' | 'manualContent' | 'memoryEntries' | 'briefs'
    const cur = memoryState
    const slice = cur[type]
    if (!slice || !slice[id]) return
    persist({
      ...cur,
      [type]: {
        ...slice,
        [id]: { ...slice[id], shared: value, updatedAt: Date.now() },
      },
    })
    if (type === 'documents') pushKnowledgeDocument(id)
    if (type === 'folders')   pushKnowledgeFolder(id)
  }, [])

  // Accept a shared item from the inbox: merge it into the right library slice
  // and mark the inbox entry accepted. entry.table is the store slice name.
  const acceptInboxShare = useCallback((shareId) => {
    const cur = memoryState
    const entry = (cur.inboxShares || {})[shareId]
    if (!entry || entry.status !== 'pending') return
    const slice = cur[entry.table] || {}
    persist({
      ...cur,
      [entry.table]: { ...slice, [entry.realId]: { ...entry.data, updatedAt: Date.now() } },
      inboxShares: { ...cur.inboxShares, [shareId]: { ...entry, status: 'accepted' } },
    })
    if (entry.table === 'documents') pushKnowledgeDocument(entry.realId)
    if (entry.table === 'folders')   pushKnowledgeFolder(entry.realId)
  }, [])

  // Dismiss a shared item: mark dismissed (kept so the /pull cursor never re-adds it).
  const dismissInboxShare = useCallback((shareId) => {
    const cur = memoryState
    const entry = (cur.inboxShares || {})[shareId]
    if (!entry) return
    persist({
      ...cur,
      inboxShares: { ...cur.inboxShares, [shareId]: { ...entry, status: 'dismissed' } },
    })
  }, [])

  const removeManualContent = useCallback((id) => {
    const cur = memoryState
    const next = { ...cur.manualContent }
    delete next[id]
    persist({ ...cur, manualContent: next })
  }, [])

  const manualContentForTopic = useCallback((topicId) => {
    if (!topicId) return []
    return Object.values(memoryState.manualContent || {})
      .filter((e) => (e.topicIds || []).includes(topicId))
      .map((e) => e.item)
  }, [])

  // Documents Phase 1 — local storage only. content.plainText kept inline; will
  // split to a separate column when SQL lands.
  const addDocument = useCallback((data) => {
    const cur = memoryState
    const id = `doc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`
    const now = new Date().toISOString()
    const plainText = String(data.plainText || '').trim()
    const wordCount = plainText ? plainText.split(/\s+/).filter(Boolean).length : 0
    const meta = {
      id,
      title: String(data.title || '').trim() || (plainText.split('\n')[0] || 'Untitled').slice(0, 80),
      sourceType: data.sourceType || 'pasted',
      fileName: data.fileName || null,
      mimeType: data.mimeType || null,
      url: data.url || null,
      createdAt: now,
      updatedAt: now,
      topics: Array.isArray(data.topics) ? data.topics : [],
      tags: Array.isArray(data.tags) ? data.tags : [],
      summary: null,
      excerpt: plainText.slice(0, 240) || null,
      wordCount,
      folderId: data.folderId || null,
      // Markdown processing fields
      processingStatus: data.normalizedMarkdown ? 'processed' : (data.processingStatus || null),
      processingError: data.processingError || null,
      lastProcessedAt: data.normalizedMarkdown ? now : null,
      processingVersion: data.normalizedMarkdown ? (data.processingVersion || null) : null,
    }
    const content = {
      id,
      plainText,
      raw: data.raw || null,
      normalizedMarkdown: data.normalizedMarkdown || null,
    }
    persist({
      ...cur,
      documents: { ...cur.documents, [id]: meta },
      documentContents: { ...cur.documentContents, [id]: content },
    })
    pushKnowledgeDocument(id)
    return meta
  }, [])

  // Re-run Markdown normalization on an already-stored document.
  // Reads the stored plainText, converts it, and updates both the content and
  // the processing status fields on the meta record.
  const reprocessDocument = useCallback((id) => {
    const cur = memoryState
    const meta = cur.documents?.[id]
    const content = cur.documentContents?.[id]
    if (!meta || !content?.plainText) return Promise.resolve()

    // Import lazily so the normalizer is only loaded when actually used
    return import('../lib/document/normalizeMarkdown.js').then(({ normalizeMarkdown, PROCESSING_VERSION }) => {
      const now = new Date().toISOString()
      let normalizedMarkdown = null
      let processingStatus = 'failed'
      let processingError = null

      try {
        normalizedMarkdown = normalizeMarkdown(content.plainText, meta.mimeType || '')
        processingStatus = 'processed'
      } catch (err) {
        processingError = err?.message || 'Normalization failed'
      }

      // Read latest state at completion time to avoid clobbering concurrent edits
      const latest = memoryState
      const latestMeta = latest.documents?.[id]
      const latestContent = latest.documentContents?.[id]
      if (!latestMeta || !latestContent) return

      persist({
        ...latest,
        documents: {
          ...latest.documents,
          [id]: {
            ...latestMeta,
            processingStatus,
            processingError,
            lastProcessedAt: now,
            processingVersion: PROCESSING_VERSION,
            updatedAt: now,
          },
        },
        documentContents: {
          ...latest.documentContents,
          [id]: { ...latestContent, normalizedMarkdown },
        },
      })
      pushKnowledgeDocument(id)
    })
  }, [])

  const updateDocument = useCallback((id, patch) => {
    const cur = memoryState
    const existing = cur.documents?.[id]
    if (!existing) return null
    const now = new Date().toISOString()
    const next = { ...existing, ...patch, id, updatedAt: now }
    // Keep excerpt and wordCount in sync if plainText changes through this path.
    if (patch.plainText !== undefined) {
      const text = String(patch.plainText || '').trim()
      next.excerpt = text.slice(0, 240) || null
      next.wordCount = text ? text.split(/\s+/).filter(Boolean).length : 0
      const contentNext = { ...(cur.documentContents[id] || { id }), plainText: text }
      persist({
        ...cur,
        documents: { ...cur.documents, [id]: next },
        documentContents: { ...cur.documentContents, [id]: contentNext },
      })
    } else {
      persist({ ...cur, documents: { ...cur.documents, [id]: next } })
    }
    pushKnowledgeDocument(id)
    return next
  }, [])

  const removeDocument = useCallback((id) => {
    const cur = memoryState
    const docs = { ...cur.documents }; delete docs[id]
    const contents = { ...cur.documentContents }; delete contents[id]
    persist({ ...cur, documents: docs, documentContents: contents })
    pushKnowledgeDocumentDelete(id)
  }, [])

  const setTopicSummary = useCallback((topicId, patch) => {
    if (!topicId || !patch) return
    const cur = memoryState
    const prev = (cur.topicSummaries || {})[topicId] || {}
    const next = { ...prev, ...patch }
    persist({ ...cur, topicSummaries: { ...(cur.topicSummaries || {}), [topicId]: next } })
  }, [])

  // Find or create the special "AI Memory" folder used by the topic-summary
  // save flow. Centralized so the modal doesn't need to care whether the
  // folder existed beforehand.
  const ensureFolderByName = useCallback((name) => {
    const cur = memoryState
    const trimmed = String(name || '').trim()
    if (!trimmed) return null
    const lc = trimmed.toLowerCase()
    const existing = Object.values(cur.folders || {}).find((f) => String(f.name || '').toLowerCase() === lc)
    if (existing) return existing
    const id = `folder_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`
    const folder = { id, name: trimmed.slice(0, 80), createdAt: new Date().toISOString() }
    persist({ ...cur, folders: { ...(cur.folders || {}), [id]: folder } })
    pushKnowledgeFolder(id)
    return folder
  }, [])

  const addFolder = useCallback((name) => {
    const cur = memoryState
    const id = `folder_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`
    const trimmed = String(name || '').trim().slice(0, 80) || 'New Folder'
    const folder = { id, name: trimmed, createdAt: new Date().toISOString() }
    persist({ ...cur, folders: { ...(cur.folders || {}), [id]: folder } })
    pushKnowledgeFolder(id)
    return folder
  }, [])

  const renameFolder = useCallback((id, name) => {
    const cur = memoryState
    const folder = (cur.folders || {})[id]
    if (!folder) return
    const trimmed = String(name || '').trim().slice(0, 80) || 'New Folder'
    persist({ ...cur, folders: { ...(cur.folders || {}), [id]: { ...folder, name: trimmed } } })
    pushKnowledgeFolder(id)
  }, [])

  const updateFolder = useCallback((id, patch) => {
    const cur = memoryState
    const folder = (cur.folders || {})[id]
    if (!folder) return
    persist({ ...cur, folders: { ...(cur.folders || {}), [id]: { ...folder, ...patch } } })
    pushKnowledgeFolder(id)
  }, [])

  const removeFolder = useCallback((id) => {
    const cur = memoryState
    const folders = { ...(cur.folders || {}) }
    delete folders[id]
    const documents = {}
    for (const [docId, doc] of Object.entries(cur.documents || {})) {
      documents[docId] = doc.folderId === id ? { ...doc, folderId: null } : doc
    }
    persist({ ...cur, folders, documents })
    pushKnowledgeFolderDelete(id)
  }, [])

  const documentById = useCallback((id) => memoryState.documents?.[id] || null, [])
  const documentContentById = useCallback((id) => memoryState.documentContents?.[id] || null, [])

  // Phase 3 chat: conversations + messages. Append-only message log keeps the
  // history cheap to render and easy to migrate to SQL later (one row per
  // message). A conversation is auto-created on first user message; title is
  // derived from that first message and editable.
  const createConversation = useCallback((seed = {}) => {
    const cur = memoryState
    const id = `conv_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`
    const now = new Date().toISOString()
    const conv = {
      id,
      title: String(seed.title || 'New conversation').slice(0, 80),
      createdAt: now,
      updatedAt: now,
      pinned: false,
      archived: false,
      topics: Array.isArray(seed.topics) ? seed.topics : [],
    }
    persist({
      ...cur,
      conversations: { ...cur.conversations, [id]: conv },
      chatMessages: { ...cur.chatMessages, [id]: [] },
    })
    return conv
  }, [])

  const updateConversation = useCallback((id, patch) => {
    const cur = memoryState
    const existing = cur.conversations?.[id]
    if (!existing) return null
    const next = { ...existing, ...patch, id, updatedAt: new Date().toISOString() }
    persist({ ...cur, conversations: { ...cur.conversations, [id]: next } })
    return next
  }, [])

  const deleteConversation = useCallback((id) => {
    const cur = memoryState
    const conversations = { ...cur.conversations }; delete conversations[id]
    const chatMessages = { ...cur.chatMessages }; delete chatMessages[id]
    persist({ ...cur, conversations, chatMessages })
  }, [])

  // Append a message and bump the conversation's updatedAt. Title auto-fills
  // from the first user message if it's still the placeholder.
  const addChatMessage = useCallback((conversationId, message) => {
    const cur = memoryState
    const conv = cur.conversations?.[conversationId]
    if (!conv) return null
    const now = new Date().toISOString()
    const msg = {
      id: `msg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      conversationId,
      role: message.role || 'user',
      content: String(message.content || ''),
      createdAt: now,
      citedDocumentIds: message.citedDocumentIds || [],
      citedItemIds: message.citedItemIds || [],
      // Provenance blob the chat view persists with assistant turns so the
      // user can audit what the model saw. Optional; not set on user msgs.
      context: message.context || null,
    }
    const list = [...(cur.chatMessages?.[conversationId] || []), msg]
    let title = conv.title
    if (msg.role === 'user' && (title === 'New conversation' || !title.trim())) {
      title = msg.content.split('\n')[0].slice(0, 80) || 'New conversation'
    }
    persist({
      ...cur,
      chatMessages: { ...cur.chatMessages, [conversationId]: list },
      conversations: {
        ...cur.conversations,
        [conversationId]: { ...conv, title, updatedAt: now },
      },
    })
    return msg
  }, [])

  // Patch arbitrary fields on an existing message (e.g. attach followUpSuggestions after generation).
  const patchChatMessage = useCallback((conversationId, messageId, patch) => {
    const cur = memoryState
    const list = cur.chatMessages?.[conversationId]
    if (!list) return
    const updated = list.map((m) => m.id === messageId ? { ...m, ...patch } : m)
    persist({ ...cur, chatMessages: { ...cur.chatMessages, [conversationId]: updated } })
  }, [])

  const conversationById = useCallback((id) => memoryState.conversations?.[id] || null, [])
  const chatMessagesFor = useCallback((id) => memoryState.chatMessages?.[id] || [], [])
  const allConversationsSorted = useCallback(() =>
    Object.values(memoryState.conversations || {})
      .sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1
        return (b.updatedAt || '').localeCompare(a.updatedAt || '')
      }),
  [])

  // Phase 2: kick off an async summary job for a document. No-op when the
  // Ollama bridge is disabled or the call fails — the document just keeps
  // its excerpt fallback. Marks `summaryStatus: 'pending'` while running so
  // the UI can show a spinner; clears it when done (or on failure).
  const requestSummary = useCallback((id) => {
    const cur = memoryState
    const meta = cur.documents?.[id]
    const content = cur.documentContents?.[id]
    if (!meta || !content?.plainText) return
    // No-op when Ollama is disabled — don't even mark pending. The UI's
    // "Enable Ollama" hint takes care of the messaging in that state.
    if (!OLLAMA_CONFIG.enabled) return
    persist({
      ...cur,
      documents: { ...cur.documents, [id]: { ...meta, summaryStatus: 'pending' } },
    })
    // Fire-and-forget — read latest state at completion time so concurrent
    // updates (e.g. user editing tags mid-summary) don't get clobbered.
    generateSummary(content.plainText)
      .then((summary) => {
        const latest = memoryState
        const latestMeta = latest.documents?.[id]
        if (!latestMeta) return
        persist({
          ...latest,
          documents: {
            ...latest.documents,
            [id]: {
              ...latestMeta,
              summary: summary || latestMeta.summary || null,
              summaryStatus: summary ? 'done' : 'failed',
              updatedAt: new Date().toISOString(),
            },
          },
        })
        pushKnowledgeDocument(id)
      })
      .catch(() => {
        const latest = memoryState
        const latestMeta = latest.documents?.[id]
        if (!latestMeta) return
        persist({
          ...latest,
          documents: { ...latest.documents, [id]: { ...latestMeta, summaryStatus: 'failed' } },
        })
        pushKnowledgeDocument(id)
      })
  }, [])

  // ── Flow Academy ─────────────────────────────────────────────────────────────
  // Each course stores its full lesson array inline. Lesson bodies + quizzes
  // are null until generated on first open (lazy via courseGenerator).

  const addCourse = useCallback((data) => {
    const cur = memoryState
    const id = `course_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`
    const now = new Date().toISOString()
    const course = {
      id,
      topic:                    String(data.topic || '').trim(),
      title:                    String(data.title || '').trim(),
      summary:                  String(data.summary || '').trim(),
      estimatedDurationMinutes: Number(data.estimatedDurationMinutes) || 45,
      objectives:               Array.isArray(data.objectives)     ? data.objectives     : [],
      keyVocabulary:            Array.isArray(data.keyVocabulary)  ? data.keyVocabulary  : [],
      status:                   'draft',
      createdAt:                now,
      completedAt:              null,
      lessons:                  Array.isArray(data.lessons)        ? data.lessons        : [],
    }
    persist({ ...cur, courses: { ...cur.courses, [id]: course } })
    return course
  }, [])

  const addBrief = useCallback((brief) => {
    const cur = memoryState
    persist({ ...cur, briefs: { ...cur.briefs, [brief.id]: brief } })
  }, [])

  const deleteBrief = useCallback((id) => {
    const cur = memoryState
    const next = { ...cur.briefs }
    delete next[id]
    persist({ ...cur, briefs: next })
  }, [])

  const markBriefRead = useCallback((id) => {
    const cur = memoryState
    const brief = cur.briefs[id]
    if (!brief || brief.readAt != null) return
    persist({ ...cur, briefs: { ...cur.briefs, [id]: { ...brief, readAt: Date.now() } } })
  }, [])

  const markAllBriefsRead = useCallback(() => {
    const cur = memoryState
    const now = Date.now()
    const updated = {}
    for (const [k, v] of Object.entries(cur.briefs)) {
      updated[k] = v.readAt == null ? { ...v, readAt: now } : v
    }
    persist({ ...cur, briefs: updated })
  }, [])

  const updateCourse = useCallback((id, patch) => {
    const cur = memoryState
    const existing = cur.courses?.[id]
    if (!existing) return null
    const next = { ...existing, ...patch, id }
    persist({ ...cur, courses: { ...cur.courses, [id]: next } })
    return next
  }, [])

  const deleteCourse = useCallback((id) => {
    const cur = memoryState
    const next = { ...cur.courses }
    delete next[id]
    persist({ ...cur, courses: next })
  }, [])

  const updateLesson = useCallback((courseId, lessonId, patch) => {
    const cur = memoryState
    const course = cur.courses?.[courseId]
    if (!course) return null
    const lessons = course.lessons.map((l) => l.id === lessonId ? { ...l, ...patch } : l)
    const next = { ...course, lessons }
    persist({ ...cur, courses: { ...cur.courses, [courseId]: next } })
    return next
  }, [])

  const courseById = useCallback((id) => memoryState.courses?.[id] || null, [])

  const allCoursesSorted = useCallback(() =>
    Object.values(memoryState.courses || {})
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')),
  [])

  // ── Code Academy ─────────────────────────────────────────────────────────────

  const addCodeLesson = useCallback((key, lesson) => {
    const cur = memoryState
    persist({ ...cur, codeLessons: { ...cur.codeLessons, [key]: lesson } })
  }, [])

  const getCodeLesson = useCallback((key) => memoryState.codeLessons?.[key] || null, [])

  const saveCodeProgress = useCallback((key, patch) => {
    const cur = memoryState
    const existing = cur.codeProgress?.[key] || {
      lessonKey: key,
      attempts: 0,
      hintsUsed: 0,
      exercisesCompleted: 0,
      exercisesTotal: 0,
      masteryState: 'not_started',
    }
    persist({ ...cur, codeProgress: { ...cur.codeProgress, [key]: { ...existing, ...patch } } })
  }, [])

  const updatePythonProgress = useCallback((id, partial) => {
    const cur = memoryState
    const existing = cur.pythonProgress?.[id] || {
      subLessonId: id, viewed: false, practiced: false, completed: false, skipped: false, lastOpenedAt: '',
    }
    const updated = { ...existing, ...partial, subLessonId: id, lastOpenedAt: new Date().toISOString() }
    persist({ ...cur, pythonProgress: { ...cur.pythonProgress, [id]: updated } })
  }, [])

  // ── Flow Cash ─────────────────────────────────────────────────────────────────

  function genId(prefix) {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`
  }

  const addCashAccount = useCallback((data) => {
    const cur = memoryState
    const id = genId('cacct')
    const now = new Date().toISOString()
    const account = {
      id,
      name: String(data.name || '').trim() || 'Unnamed Account',
      type: data.type || 'checking',
      institution: String(data.institution || '').trim() || '',
      balance: Number(data.balance) || 0,
      notes: String(data.notes || '').trim() || '',
      updatedAt: now,
      createdAt: now,
    }
    persist({ ...cur, cashAccounts: { ...cur.cashAccounts, [id]: account } })
    return account
  }, [])

  const updateCashAccount = useCallback((id, patch) => {
    const cur = memoryState
    const existing = cur.cashAccounts?.[id]
    if (!existing) return null
    const next = { ...existing, ...patch, id, updatedAt: new Date().toISOString() }
    persist({ ...cur, cashAccounts: { ...cur.cashAccounts, [id]: next } })
    return next
  }, [])

  const removeCashAccount = useCallback((id) => {
    const cur = memoryState
    const next = { ...cur.cashAccounts }
    delete next[id]
    persist({ ...cur, cashAccounts: next })
  }, [])

  const addCashTransaction = useCallback((data) => {
    const cur = memoryState
    const id = genId('ctxn')
    const txn = {
      id,
      accountId: data.accountId || null,
      date: data.date || new Date().toISOString().slice(0, 10),
      amount: Number(data.amount) || 0,
      merchant: String(data.merchant || '').trim() || 'Unknown',
      category: data.category || 'Uncategorized',
      tags: Array.isArray(data.tags) ? data.tags : [],
      notes: String(data.notes || '').trim() || '',
      isSplit: Boolean(data.isSplit),
      splits: Array.isArray(data.splits) ? data.splits : [],
    }
    persist({ ...cur, cashTransactions: { ...cur.cashTransactions, [id]: txn } })
    return txn
  }, [])

  const updateCashTransaction = useCallback((id, patch) => {
    const cur = memoryState
    const existing = cur.cashTransactions?.[id]
    if (!existing) return null
    const next = { ...existing, ...patch, id }
    persist({ ...cur, cashTransactions: { ...cur.cashTransactions, [id]: next } })
    return next
  }, [])

  const removeCashTransaction = useCallback((id) => {
    const cur = memoryState
    const next = { ...cur.cashTransactions }
    delete next[id]
    persist({ ...cur, cashTransactions: next })
  }, [])

  const setCashBudget = useCallback((categoryId, data) => {
    const cur = memoryState
    const existing = cur.cashBudgets?.[categoryId] || {}
    const next = { ...existing, ...data, categoryId }
    persist({ ...cur, cashBudgets: { ...cur.cashBudgets, [categoryId]: next } })
    return next
  }, [])

  const addCashSubscription = useCallback((data) => {
    const cur = memoryState
    const id = genId('csub')
    const sub = {
      id,
      merchant: String(data.merchant || '').trim() || 'Unknown',
      amount: Number(data.amount) || 0,
      cadence: data.cadence || 'monthly',
      lastChargeAt: data.lastChargeAt || null,
      status: data.status || 'active',
      notes: String(data.notes || '').trim() || '',
      createdAt: new Date().toISOString(),
    }
    persist({ ...cur, cashSubscriptions: { ...cur.cashSubscriptions, [id]: sub } })
    return sub
  }, [])

  const updateCashSubscription = useCallback((id, patch) => {
    const cur = memoryState
    const existing = cur.cashSubscriptions?.[id]
    if (!existing) return null
    const next = { ...existing, ...patch, id }
    persist({ ...cur, cashSubscriptions: { ...cur.cashSubscriptions, [id]: next } })
    return next
  }, [])

  const removeCashSubscription = useCallback((id) => {
    const cur = memoryState
    const next = { ...cur.cashSubscriptions }
    delete next[id]
    persist({ ...cur, cashSubscriptions: next })
  }, [])

  const addCashGoal = useCallback((data) => {
    const cur = memoryState
    const id = genId('cgoal')
    const now = new Date().toISOString()
    const goal = {
      id,
      name: String(data.name || '').trim() || 'New Goal',
      type: data.type || 'savings',
      targetAmount: Number(data.targetAmount) || 0,
      targetDate: data.targetDate || null,
      currentAmount: Number(data.currentAmount) || 0,
      accountId: data.accountId || null,
      notes: String(data.notes || '').trim() || '',
      createdAt: now,
      updatedAt: now,
    }
    persist({ ...cur, cashGoals: { ...cur.cashGoals, [id]: goal } })
    return goal
  }, [])

  const updateCashGoal = useCallback((id, patch) => {
    const cur = memoryState
    const existing = cur.cashGoals?.[id]
    if (!existing) return null
    const next = { ...existing, ...patch, id, updatedAt: new Date().toISOString() }
    persist({ ...cur, cashGoals: { ...cur.cashGoals, [id]: next } })
    return next
  }, [])

  const removeCashGoal = useCallback((id) => {
    const cur = memoryState
    const next = { ...cur.cashGoals }
    delete next[id]
    persist({ ...cur, cashGoals: next })
  }, [])

  // ── Flow Invest ───────────────────────────────────────────────────────────────

  const addInvestAccount = useCallback((data) => {
    const cur = memoryState
    const id = genId('iacct')
    const now = new Date().toISOString()
    const account = {
      id,
      name: String(data.name || '').trim() || 'Unnamed Account',
      type: data.type || 'taxable',
      institution: String(data.institution || '').trim() || '',
      accountNumber: data.accountNumber ? String(data.accountNumber).slice(-4) : null,
      balance: Number(data.balance) || 0,
      notes: String(data.notes || '').trim() || '',
      updatedAt: now,
      createdAt: now,
    }
    persist({ ...cur, investAccounts: { ...cur.investAccounts, [id]: account } })
    return account
  }, [])

  const updateInvestAccount = useCallback((id, patch) => {
    const cur = memoryState
    const existing = cur.investAccounts?.[id]
    if (!existing) return null
    const next = { ...existing, ...patch, id, updatedAt: new Date().toISOString() }
    persist({ ...cur, investAccounts: { ...cur.investAccounts, [id]: next } })
    return next
  }, [])

  const addInvestHolding = useCallback((data) => {
    const cur = memoryState
    const id = genId('ihold')
    const holding = {
      id,
      accountId: data.accountId || null,
      ticker: String(data.ticker || '').trim().toUpperCase() || '',
      shares: Number(data.shares) || 0,
      costBasisPerShare: Number(data.costBasisPerShare) || 0,
      currentPrice: Number(data.currentPrice) || 0,
      purchaseDate: data.purchaseDate || null,
      assetClass: data.assetClass || 'stocks',  // stocks | bonds | cash | alts
      notes: String(data.notes || '').trim() || '',
      createdAt: new Date().toISOString(),
    }
    persist({ ...cur, investHoldings: { ...cur.investHoldings, [id]: holding } })
    return holding
  }, [])

  const setInvestTargetAlloc = useCallback((alloc) => {
    const cur = memoryState
    // alloc: { stocks, bonds, cash, alts } — percentages (0-100), should sum to 100
    persist({ ...cur, investTargetAlloc: { ...alloc } })
  }, [])

  const setFlow401kProfile = useCallback((profile) => {
    const cur = memoryState
    persist({
      ...cur,
      flow401kProfile: profile ? { ...profile, updatedAt: new Date().toISOString() } : null,
    })
  }, [])

  // ── Flow Tax ──────────────────────────────────────────────────────────────
  const addTaxYear = useCallback((year, data) => {
    const cur = memoryState
    persist({ ...cur, taxYears: { ...cur.taxYears, [year]: { ...data } } })
  }, [])

  const updateTaxYear = useCallback((year, patch) => {
    const cur = memoryState
    const existing = cur.taxYears?.[year] ?? {}
    persist({ ...cur, taxYears: { ...cur.taxYears, [year]: { ...existing, ...patch } } })
  }, [])

  const setTaxAssumptions = useCallback((patch) => {
    const cur = memoryState
    persist({ ...cur, taxAssumptions: { ...cur.taxAssumptions, ...patch } })
  }, [])

  // ── Money Flow Onboarding (M2) ──────────────────────────────────────────────
  // Deep-merges `patch` into moneyFlowOnboarding and persists. Use top-level
  // array keys (bills/debts/goals) to replace those lists; nested objects
  // (income/retirement/personality) merge field-by-field.
  //
  // Any write that carries income marks incomeProvenance 'user' (redesign fix
  // #1) so downstream consumers can distinguish user-entered income from the
  // retired fabricated defaults.
  const setMoneyFlowOnboarding = useCallback((patch) => {
    const cur = memoryState
    const base = cur.moneyFlowOnboarding ?? EMPTY.moneyFlowOnboarding
    const merged = deepMerge(base, patch)
    const patchCarriesIncome =
      Number(patch?.monthlyTakeHome) > 0 ||
      Number(patch?.incomeSource?.takeHomePerPaycheck) > 0 ||
      Number(patch?.income?.net) > 0
    if (patchCarriesIncome && !patch?.incomeProvenance) merged.incomeProvenance = 'user'
    persist({ ...cur, moneyFlowOnboarding: merged })
  }, [])

  // Fully reset Money Flow onboarding to the initial empty state.
  // Used by the Settings → "Restart setup" action.
  const resetMoneyFlowOnboarding = useCallback(() => {
    const cur = memoryState
    persist({ ...cur, moneyFlowOnboarding: EMPTY.moneyFlowOnboarding })
  }, [])

  // M5 — save the weekly plan targets.
  const setMoneyFlowPlan = useCallback((patch) => {
    const cur = memoryState
    const base = cur.moneyFlowPlan ?? EMPTY.moneyFlowPlan
    persist({ ...cur, moneyFlowPlan: deepMerge(base, patch) })
  }, [])

  // ── Money Flow Agentic Advisor — Goals (G.4) ───────────────────────────────
  const addMoneyFlowGoal = useCallback((goalData) => {
    const cur = memoryState
    const id = `goal_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`
    const goal = {
      id,
      label:        goalData.label || '',
      target:       Number(goalData.target) || 0,
      targetDate:   goalData.targetDate || null,
      priority:     goalData.priority ?? 3,
      autoAllocate: Boolean(goalData.autoAllocate),
      monthlyNeeded: Number(goalData.monthlyNeeded) || 0,
      feasibility:  goalData.feasibility || 'feasible',
      status:       goalData.status || 'active',
      createdAt:    new Date().toISOString(),
      achievedAt:   null,
    }
    persist({ ...cur, moneyFlowGoals: [...(cur.moneyFlowGoals || []), goal] })
    return goal
  }, [])

  const updateMoneyFlowGoal = useCallback((id, patch) => {
    const cur = memoryState
    const goals = (cur.moneyFlowGoals || []).map(g => g.id === id ? { ...g, ...patch } : g)
    persist({ ...cur, moneyFlowGoals: goals })
  }, [])

  const deleteMoneyFlowGoal = useCallback((id) => {
    const cur = memoryState
    const goals = (cur.moneyFlowGoals || []).filter(g => g.id !== id)
    persist({ ...cur, moneyFlowGoals: goals })
  }, [])

  // ── Money Flow Agentic Advisor — Master Plan (P.3) ─────────────────────────
  const setMoneyFlowAdvisorPlan = useCallback((plan) => {
    const cur = memoryState
    persist({ ...cur, moneyFlowAdvisorPlan: plan })
  }, [])

  const updateMoneyFlowPlanItem = useCallback((itemId, patch) => {
    const cur = memoryState
    const existing = cur.moneyFlowAdvisorPlan
    if (!existing) return
    const items = (existing.items || []).map(item =>
      item.id === itemId ? { ...item, ...patch } : item
    )
    const doneItems = items.filter(i => i.status === 'done').length
    persist({
      ...cur,
      moneyFlowAdvisorPlan: {
        ...existing,
        items,
        progress: {
          ...existing.progress,
          doneItems,
          onTrackPercent: items.length > 0 ? Math.round(doneItems / items.length * 100) : 0,
        },
      },
    })
  }, [])

  // ── Money Flow Agentic Advisor — Monthly Check-Ins (M.4) ──────────────────
  const addMoneyFlowCheckIn = useCallback((data) => {
    const cur = memoryState
    const id = `checkin_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`
    const checkIn = {
      id,
      forMonth:             data.forMonth || new Date().toISOString().slice(0, 7),
      completedAt:          new Date().toISOString(),
      endingBalance:        Number(data.endingBalance) || 0,
      savedThisMonth:       Number(data.savedThisMonth) || 0,
      paidToDebtThisMonth:  Number(data.paidToDebtThisMonth) || 0,
      spentThisMonth:       Number(data.spentThisMonth) || 0,
      isUnverified:         Boolean(data.isUnverified),
      decisions:            Array.isArray(data.decisions) ? data.decisions : [],
    }
    persist({ ...cur, moneyFlowCheckIns: [...(cur.moneyFlowCheckIns || []), checkIn] })
    return checkIn
  }, [])

  // ── Money Flow Agentic Advisor — Replan Ledger (R.3) ──────────────────────
  const addMoneyFlowReplan = useCallback((data) => {
    const cur = memoryState
    const id = `replan_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`
    const replan = {
      id,
      at:             new Date().toISOString(),
      trigger:        data.trigger || 'manual',
      scope:          data.scope || 'partial',
      itemsAdded:     data.itemsAdded || [],
      itemsRemoved:   data.itemsRemoved || [],
      itemsModified:  data.itemsModified || [],
      goalImpacts:    data.goalImpacts || [],
      userDecision:   data.userDecision || null,
    }
    persist({ ...cur, moneyFlowReplans: [...(cur.moneyFlowReplans || []), replan] })
    return replan
  }, [])

  const updateMoneyFlowReplan = useCallback((id, patch) => {
    const cur = memoryState
    const replans = (cur.moneyFlowReplans || []).map(r => r.id === id ? { ...r, ...patch } : r)
    persist({ ...cur, moneyFlowReplans: replans })
  }, [])

  // ── Vision Pipeline — Spend Log (Vision Pipeline V1) ──────────────────────
  const addSpendEntry = useCallback((entry) => {
    const cur = memoryState
    const updated = [
      ...(cur.moneyFlowSpendLog ?? []),
      { id: crypto.randomUUID(), createdAt: Date.now(), ...entry },
    ]
    persist({ ...cur, moneyFlowSpendLog: updated })
  }, [])

  // Reconcile the spend log with the latest Plaid transactions. REPLACES all
  // prior Plaid-sourced entries with the current set, so: re-syncing never
  // duplicates, transactions from an unlinked bank drop out, and passing an
  // empty list clears all imported entries. Only outflows (Plaid: positive =
  // money out) become spend entries; inflows are income (handled elsewhere).
  const importPlaidTransactions = useCallback((txns) => {
    const cur = memoryState
    const log = cur.moneyFlowSpendLog ?? []
    const nonPlaid = log.filter((e) => e._source !== 'plaid')
    const humanize = (c) =>
      c ? String(c).toLowerCase().split(/[_\s]+/).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ') : 'Uncategorized'
    const fresh = []
    for (const t of txns || []) {
      if (!t || !t.id) continue
      const amt = Number(t.amount) || 0
      if (amt <= 0) continue
      fresh.push({
        id: crypto.randomUUID(),
        createdAt: Date.now(),
        date: t.date,
        amount: amt,
        merchant: t.name || 'Transaction',
        category: humanize(t.category),
        _plaidId: t.id,
        _source: 'plaid',
      })
    }
    persist({ ...cur, moneyFlowSpendLog: [...nonPlaid, ...fresh] })
    return { count: fresh.length }
  }, [])

  // ── Money Flow V2 — manual accounts (redesign fix #3) ─────────────────────
  // Manual (non-Plaid) accounts persisted so net worth survives unmount and the
  // getNetWorth AI tool reads the same data the dashboard shows. Integer cents.
  const addMoneyFlowManualAccount = useCallback((data) => {
    const cur = memoryState
    const id = `macct_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`
    const now = new Date().toISOString()
    const account = {
      id,
      name:          String(data.name || '').trim() || 'Account',
      kind:          data.kind === 'locked' ? 'locked' : 'liquid',
      balance_cents: Math.round(Number(data.balance_cents) || 0),
      provenance:    'manual',
      createdAt:     now,
      updatedAt:     now,
    }
    persist({ ...cur, moneyFlowManualAccounts: { ...(cur.moneyFlowManualAccounts || {}), [id]: account } })
    return account
  }, [])

  const updateMoneyFlowManualAccount = useCallback((id, patch) => {
    const cur = memoryState
    const existing = (cur.moneyFlowManualAccounts || {})[id]
    if (!existing) return
    persist({
      ...cur,
      moneyFlowManualAccounts: {
        ...cur.moneyFlowManualAccounts,
        [id]: { ...existing, ...patch, id, provenance: 'manual', updatedAt: new Date().toISOString() },
      },
    })
  }, [])

  const deleteMoneyFlowManualAccount = useCallback((id) => {
    const cur = memoryState
    const next = { ...(cur.moneyFlowManualAccounts || {}) }
    if (!(id in next)) return
    delete next[id]
    persist({ ...cur, moneyFlowManualAccounts: next })
  }, [])

  // ── Money Flow V2 — bills + subscriptions (redesign fix #3) ───────────────
  const addMoneyFlowBill = useCallback((data) => {
    const cur = memoryState
    const id = `mbill_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`
    const bill = {
      id,
      label:        String(data.label || '').trim() || 'Bill',
      amount_cents: Math.round(Number(data.amount_cents) || 0),
      dueDay:       Math.min(31, Math.max(1, Math.round(Number(data.dueDay) || 1))),
      cadence:      data.cadence || 'monthly',
      kind:         data.kind === 'subscription' ? 'subscription' : 'bill',
      fixed:        data.fixed !== false,
      provenance:   data.provenance || 'manual',
      createdAt:    new Date().toISOString(),
    }
    persist({ ...cur, moneyFlowBills: { ...(cur.moneyFlowBills || {}), [id]: bill } })
    return bill
  }, [])

  const updateMoneyFlowBill = useCallback((id, patch) => {
    const cur = memoryState
    const existing = (cur.moneyFlowBills || {})[id]
    if (!existing) return
    persist({ ...cur, moneyFlowBills: { ...cur.moneyFlowBills, [id]: { ...existing, ...patch, id } } })
  }, [])

  const deleteMoneyFlowBill = useCallback((id) => {
    const cur = memoryState
    const next = { ...(cur.moneyFlowBills || {}) }
    if (!(id in next)) return
    delete next[id]
    persist({ ...cur, moneyFlowBills: next })
  }, [])

  // ── Settings: planning assumptions + full-data export / import / reset ──────
  const setPlanAssumptions = useCallback((patch) => {
    const cur = memoryState
    persist({ ...cur, planAssumptions: { ...(cur.planAssumptions || {}), ...patch } })
  }, [])

  // Export everything (store + Plaid cache) as a single JSON backup string.
  const exportAllData = useCallback(() => {
    let plaid = null
    try { plaid = JSON.parse(localStorage.getItem('flowagent_plaid_data') || 'null') } catch { /* ignore */ }
    return JSON.stringify({ __flowmap_backup: 1, exportedAt: new Date().toISOString(), store: memoryState, plaid }, null, 2)
  }, [])

  // Replace all data from a backup. persist() updates memoryState so the on-unload
  // flush writes the imported data (a raw localStorage write would get clobbered).
  const importAllData = useCallback((raw) => {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw
    const incoming = parsed && parsed.store ? parsed.store : parsed
    if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) throw new Error('Not a valid FlowMap backup file.')
    if (parsed && 'plaid' in parsed) {
      try {
        if (parsed.plaid) localStorage.setItem('flowagent_plaid_data', JSON.stringify(parsed.plaid))
        else localStorage.removeItem('flowagent_plaid_data')
      } catch { /* ignore */ }
    }
    persist({ ...EMPTY, ...incoming })
    // Push the restored library up so the daemon store matches the imported
    // backup (bulk upsert — never deletes daemon-side rows).
    try {
      const docs = Object.keys(memoryState.documents || {}).map(knowledgeDocFor).filter(Boolean)
      const folders = Object.values(memoryState.folders || {})
      if (docs.length || folders.length) {
        knowledgeStorage.migrate(docs, folders).catch((err) =>
          console.warn('[knowledge] post-import daemon sync failed:', err))
      }
    } catch { /* best-effort */ }
    return true
  }, [])

  const resetAllData = useCallback(() => {
    try { localStorage.removeItem('flowagent_plaid_data') } catch { /* ignore */ }
    persist({ ...EMPTY })
    return true
  }, [])

  return {
    toggleSave, toggleFollow, dismiss,
    recordView, recordSearch,
    addMemory, updateMemory, deleteMemory, isMemoryDismissed, pinMemoryAsIdentity,
    forgetMemory, restoreMemory,
    notesFor, addNote, removeNote,
    addUserTopic, removeUserTopic, updateUserTopic, userTopicBySlug,
    addManualContent, removeManualContent, manualContentForTopic, setUrlScan, setShared,
    acceptInboxShare, dismissInboxShare,
    addDocument, updateDocument, removeDocument, reprocessDocument, documentById, documentContentById, requestSummary,
    addFolder, renameFolder, removeFolder, updateFolder, ensureFolderByName,
    setTopicSummary,
    createConversation, updateConversation, deleteConversation, addChatMessage, patchChatMessage,
    conversationById, chatMessagesFor, allConversationsSorted,
    isSaved, isFollowing, isDismissed, viewCount, recentSearches,
    // Flow Academy
    addCourse, updateCourse, deleteCourse, updateLesson,
    courseById, allCoursesSorted,
    addBrief,
    deleteBrief,
    markBriefRead,
    markAllBriefsRead,
    // Code Academy
    addCodeLesson, getCodeLesson, saveCodeProgress,
    // Python Curriculum
    updatePythonProgress,
    // Flow Cash
    addCashAccount, updateCashAccount, removeCashAccount,
    addCashTransaction, updateCashTransaction, removeCashTransaction,
    setCashBudget,
    addCashSubscription, updateCashSubscription, removeCashSubscription,
    addCashGoal, updateCashGoal, removeCashGoal,
    // Flow Invest
    addInvestAccount, updateInvestAccount,
    addInvestHolding,
    setInvestTargetAlloc,
    // Flow 401k
    setFlow401kProfile,
    // Flow Tax
    addTaxYear, updateTaxYear, setTaxAssumptions,
    // Money Flow Onboarding (M2)
    setMoneyFlowOnboarding,
    resetMoneyFlowOnboarding,
    // Money Flow Plan (M5)
    setMoneyFlowPlan,
    // Money Flow Agentic Advisor — Goals / Plan / Check-Ins / Replans
    addMoneyFlowGoal, updateMoneyFlowGoal, deleteMoneyFlowGoal,
    setMoneyFlowAdvisorPlan, updateMoneyFlowPlanItem,
    addMoneyFlowCheckIn,
    addMoneyFlowReplan, updateMoneyFlowReplan,
    // Vision Pipeline V1
    addSpendEntry,
    importPlaidTransactions,
    // Money Flow V2 — persisted manual accounts + bills (redesign fix #3)
    addMoneyFlowManualAccount, updateMoneyFlowManualAccount, deleteMoneyFlowManualAccount,
    addMoneyFlowBill, updateMoneyFlowBill, deleteMoneyFlowBill,
    // Settings — assumptions + data export/import/reset
    setPlanAssumptions, exportAllData, importAllData, resetAllData,
  }
}

export function useStore() {
  // Bootstrap the sync singleton on first component mount. Subsequent calls
  // from other components are no-ops (syncInitialized guard above).
  useEffect(() => { initSync() }, [])

  const state = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
  const actions = useActions()

  return { ...state, ...actions }
}

// Actions-only hook — zero state subscription cost. Use this in components
// that need to call store actions but don't need to read any store state
// (they get their data via useStoreSelector instead). The initSync() call
// here ensures the sync singleton boots even if this is the first hook to
// mount (e.g. a topbar-only component that mounts before any useStore consumer).
//
// NOTE: Do not place read-selectors (functions that return derived data) here.
// Their return values are frozen to the snapshot at the consumer's last render.
// Use useStoreSelector for any derived reads that must stay fresh.
export function useStoreActions() {
  useEffect(() => { initSync() }, [])
  return useActions()
}

// Selector-based subscription — only re-renders when the selected slice changes.
// useSyncExternalStore uses Object.is for snapshot equality, so a selector that
// returns the same object reference (e.g. `s => s.documents`) won't cause a
// re-render unless that exact slice was replaced by a persist() call.
//
// Usage:
//   const documents = useStoreSelector(s => s.documents)
//   const msgs = useStoreSelector(s => s.chatMessages[convId])
//   const ids = useStoreSelector(s => Object.keys(s.userTopics), shallowEqual)

// F4-X4: shallow-equality helper for callers whose selectors return new-reference
// computed values (arrays, mapped objects). Object.is is fine for direct slice
// references but not for `s => Object.values(s.foo).map(x => x.id)`.
export function shallowEqual(a, b) {
  if (Object.is(a, b)) return true
  if (typeof a !== 'object' || !a || typeof b !== 'object' || !b) return false
  const keysA = Object.keys(a)
  if (keysA.length !== Object.keys(b).length) return false
  return keysA.every((k) => Object.is(a[k], b[k]))
}

// F4-X4: optional equalFn prevents re-renders when a computed selector returns
// a new reference with the same content. The ref memoizes the previous value so
// useSyncExternalStore sees the same object reference and bails out of the render.
export function useStoreSelector(selector, equalFn = Object.is) {
  const ref = useRef()
  const getVal = () => {
    const next = selector(getSnapshot())
    if (ref.current !== undefined && equalFn(ref.current, next)) return ref.current
    ref.current = next
    return next
  }
  return useSyncExternalStore(subscribe, getVal, getVal)
}
