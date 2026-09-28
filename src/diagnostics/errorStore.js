// src/diagnostics/errorStore.js
// Real runtime error ingestion for FlowAgent's Sitemap + Error Log page.
//
// Captures:
//   - console.error calls (with full args)
//   - window.onerror (uncaught exceptions)
//   - window.onunhandledrejection (unhandled promise rejections)
//   - manual records (call captureError() from anywhere)
//
// Errors are stored in sessionStorage so they survive soft navigation but
// reset on tab close. Each unique (message × routePath) pair is deduplicated;
// subsequent occurrences increment the count.

import { matchPageForPath } from './pageRegistry.js'

// ── Constants ─────────────────────────────────────────────────────────────────
const STORAGE_KEY = 'fm_diagnostics_v1'
const MAX_ERRORS  = 300

// ── Error types ───────────────────────────────────────────────────────────────
// 'console.error'      – came from console.error()
// 'console.warn'       – came from console.warn(), kept distinct from an error by its type
// 'uncaught'           – window.onerror
// 'unhandled-rejection' – unhandledrejection
// 'manual'             – explicitly captured by app code

// ── In-memory state ───────────────────────────────────────────────────────────
let _errors    = []
let _listeners = new Set()
let _installed = false
let _notifyScheduled  = false  // F3-S1: coalesce rapid notifies into one microtask
let _persistScheduled = false  // F4-X3: coalesce rapid saves into one microtask
let _captureDepth     = 0      // F3-S1.C: re-entry guard (captureError must not recurse)

// ── Persistence ───────────────────────────────────────────────────────────────
function load() {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY)
    if (raw) _errors = JSON.parse(raw)
  } catch { _errors = [] }
}

function save() {
  // F4-X3: coalesce rapid sessionStorage writes — one write per microtask batch
  if (_persistScheduled) return
  _persistScheduled = true
  queueMicrotask(() => {
    _persistScheduled = false
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(_errors.slice(-MAX_ERRORS)))
    } catch { /* quota exceeded — silently skip */ }
  })
}

// ── Pub/sub ───────────────────────────────────────────────────────────────────
// F3-S1: coalesce — if notify() is called 20× before the JS stack yields,
// listeners only fire once with the final snapshot, not 20 times.
function notify() {
  if (_notifyScheduled) return
  _notifyScheduled = true
  queueMicrotask(() => {
    _notifyScheduled = false
    const snapshot = [..._errors]
    _listeners.forEach(cb => {
      try { cb(snapshot) } catch { /* listener must not throw */ }
    })
  })
}

// ── Noise filter ─────────────────────────────────────────────────────────────
// Skip known-harmless or infrastructure-level messages.
const IGNORE_CONTAINS = [
  'Warning: ',              // React prop/key/lifecycle warnings
  'Download the React DevTools',
  '[HMR]',
  '[vite]',
  'ResizeObserver loop',    // browser throttle noise, not a real error
  '[Fast Refresh]',
  'Warning: Each child',
  'Warning: ReactDOM.render',
  'BodyStreamBuffer',       // benign fetch/stream abort, not an app error
]

function shouldIgnore(message) {
  if (!message) return true
  return IGNORE_CONTAINS.some(s => message.includes(s))
}

// ── Core capture ─────────────────────────────────────────────────────────────
// routePath / pageId overrides allow proactive (non-intercepted) errors —
// e.g. connection health checks — to be attributed to the correct page.
export function captureError({ type, message, stack, source, lineno, colno, routePath: routePathOverride, pageId: pageIdOverride }) {
  if (_captureDepth > 0) return   // F3-S1.C: prevent re-entry (e.g. error during notify)
  if (shouldIgnore(message)) return
  _captureDepth++

  const routePath = routePathOverride ?? (typeof window !== 'undefined' ? window.location.pathname : '/')
  const page      = pageIdOverride ? null : matchPageForPath(routePath)
  const pageId    = pageIdOverride ?? page?.id    ?? null
  const pageLabel = page?.label ?? routePath

  // Dedup key: first 120 chars of message + route
  const dedupKey = `${(message ?? '').slice(0, 120)}||${routePath}`
  const existing = _errors.find(e => e.dedupKey === dedupKey)

  try {
    if (existing) {
      existing.count++
      existing.lastOccurredAt = Date.now()
      save()
      notify()
      return
    }

    const err = {
      id:            `err_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      type,
      message:       message ?? '(no message)',
      stack:         stack  ?? null,
      source:        source ?? null,
      lineno:        lineno ?? null,
      colno:         colno  ?? null,
      routePath,
      pageId,
      pageLabel,
      timestamp:     Date.now(),
      count:         1,
      lastOccurredAt: Date.now(),
      dedupKey,
      fixStatus:     'none',
    }

    _errors = [..._errors.slice(-(MAX_ERRORS - 1)), err]
    save()
    notify()
  } finally {
    _captureDepth--
  }
}

// ── Fix guidance ─────────────────────────────────────────────────────────────
// Pattern-based diagnosis. Returns { category, suggestion, severity }.
export function getFixGuidance(err) {
  const msg = (err.message ?? '').toLowerCase()
  const stk = (err.stack ?? '').toLowerCase()

  if (msg.includes('connection health') || msg.includes('marked as connected but'))
    return { category: 'Connection health', severity: 'high',
      suggestion: 'A connection is marked as connected but has no valid credentials or fails to authenticate. Open /connections, re-enter the credentials for the flagged integration, and click Save & connect.' }

  if (msg.includes('failed to fetch') || msg.includes('network error') || msg.includes('networkerror'))
    return { category: 'Network', severity: 'high',
      suggestion: 'A fetch request failed. Check that the target server (Ollama, FlowAgent daemon, or external API) is running and reachable. Look at the stack for which service was called.' }

  if (msg.includes('chunkloaderror') || msg.includes('loading chunk') || msg.includes('loading css chunk'))
    return { category: 'Lazy load', severity: 'medium',
      suggestion: 'A code-split chunk failed to load. Try a hard refresh (Ctrl+Shift+R). May indicate a stale build cache or a missed deploy. Check the Network tab for the failing request.' }

  if (msg.includes('cannot read properties of null') || msg.includes('null is not an object'))
    return { category: 'Null reference', severity: 'high',
      suggestion: 'Code tried to read a property from null. Add a null check (e.g. obj?.prop) or ensure data is loaded before the component renders. Check the stack trace for the exact line.' }

  if (msg.includes('cannot read properties of undefined') || msg.includes('undefined is not an object'))
    return { category: 'Undefined reference', severity: 'high',
      suggestion: 'A property was accessed on undefined. Common causes: async data not yet loaded, missing default value in destructuring, or a removed API field. Check the stack for the exact location.' }

  if (msg.includes('too many re-renders') || msg.includes('maximum update depth exceeded'))
    return { category: 'React render loop', severity: 'critical',
      suggestion: 'A React component is triggering infinite re-renders. Likely a setState call inside render or a useEffect with a missing/incorrect dependency array. Check the component in the stack trace.' }

  if (msg.includes('each child in a list should have a unique "key"'))
    return { category: 'React key warning', severity: 'low',
      suggestion: 'A list rendered without unique key props. Add key={item.id} (or similar stable ID) to each list element.' }

  if (msg.includes('401') || msg.includes('unauthorized'))
    return { category: 'Auth', severity: 'medium',
      suggestion: 'A request returned 401 Unauthorized. Check that the API key or token for the relevant integration is configured in Connections.' }

  if (msg.includes('403') || msg.includes('forbidden'))
    return { category: 'Permission', severity: 'medium',
      suggestion: 'A request was denied with 403 Forbidden. Verify the credentials and that the account has the required permissions for this operation.' }

  if (msg.includes('cors') || msg.includes('access-control-allow-origin'))
    return { category: 'CORS', severity: 'high',
      suggestion: 'A cross-origin request was blocked by CORS policy. The target server must include the appropriate Access-Control-Allow-Origin header. For Ollama, start it with OLLAMA_ORIGINS="*".' }

  if (msg.includes('syntaxerror') || msg.includes('unexpected token'))
    return { category: 'JSON/Syntax', severity: 'medium',
      suggestion: 'A JSON parse or JavaScript syntax error occurred. Check that any API responses are valid JSON and that dynamic code strings are well-formed.' }

  if (msg.includes('typeerror'))
    return { category: 'Type error', severity: 'medium',
      suggestion: 'A JavaScript TypeError. Typically caused by calling a method on the wrong type or passing unexpected data to a function. Inspect the stack trace to find the source.' }

  if (msg.includes('timeout') || msg.includes('timed out'))
    return { category: 'Timeout', severity: 'medium',
      suggestion: 'An operation timed out. Check the target service is responsive. For the daemon or Ollama, verify they are running and not overloaded.' }

  if (stk.includes('src/mcp') || stk.includes('mcp'))
    return { category: 'MCP / Tool execution', severity: 'medium',
      suggestion: 'Error originated in the MCP layer. Check Connections for the affected integration status. The Execution Log (/connections/log) may have more detail.' }

  if (msg.includes('flow.ai agent') && msg.includes('empty answer'))
    return { category: 'Flow.AI empty response', severity: 'high',
      suggestion: 'The local model returned nothing. Open Ask Flow.AI, click the model picker, and switch to a 7B+ model (e.g. llama3, mistral, qwen2.5). Small models rarely support tool calling.' }

  if (msg.includes('flow.ai agent') && msg.includes('step limit'))
    return { category: 'Flow.AI step limit', severity: 'medium',
      suggestion: 'The agent hit the maximum step count. The local model may be too small to plan a multi-step response. Switch to a larger model, or simplify the request.' }

  if (msg.includes('flow.ai agent'))
    return { category: 'Flow.AI / Agent', severity: 'medium',
      suggestion: 'An agent loop failure was recorded. Check the Ollama model in use and ensure it supports tool calling. Try rephrasing the prompt or using a larger model.' }

  if (stk.includes('src/flow-ai') || stk.includes('agentloop') || stk.includes('ollama'))
    return { category: 'Flow.AI / Ollama', severity: 'medium',
      suggestion: 'Error in the agent loop or Ollama communication. Ensure Ollama is running (ollama serve) and the selected model is pulled. Try a smaller message to rule out context-window issues.' }

  return { category: 'Runtime error', severity: 'medium',
    suggestion: 'Inspect the stack trace to find the originating file and line. If the error is in a third-party library, the root cause is likely in the code that called it.' }
}

// ── Public API ────────────────────────────────────────────────────────────────

/** Get a snapshot of all captured errors (newest last). */
export function getErrors() { return [..._errors] }

/** Stable reference to the internal array — used by useSyncExternalStore subscribers. */
export function getErrorsSnapshot() { return _errors }

/** Remove all stored errors. */
export function clearErrors() {
  _errors = []
  try { sessionStorage.removeItem(STORAGE_KEY) } catch {}
  notify()
}

/** Remove a single error by id (mark as resolved). */
export function dismissError(id) {
  _errors = _errors.filter(e => e.id !== id)
  save()
  notify()
}

/** Mark an error as fixed (diff approved and applied). Row stays in the log with a Fixed badge. */
export function markFixed(id) {
  const existing = _errors.find(e => e.id === id)
  if (!existing) return
  existing.fixStatus = 'fixed'
  save()
  notify()
}

/** Mark an error fix as rejected (user clicked Reject on the diff). */
export function markRejected(id) {
  const existing = _errors.find(e => e.id === id)
  if (!existing) return
  existing.fixStatus = 'rejected'
  save()
  notify()
}

/** Subscribe to error list changes. Callback receives the full array each time. */
export function onErrorsChange(cb) { _listeners.add(cb) }

/** Unsubscribe. */
export function offErrorsChange(cb) { _listeners.delete(cb) }

// ── Interceptor installation ──────────────────────────────────────────────────
// Called once from main.jsx (before React renders). Safe to call multiple times.

export function initErrorCapture() {
  if (_installed || typeof window === 'undefined') return
  _installed = true

  load() // restore any errors from previous navigation in this session

  // ── console.error ──────────────────────────────────────────────────────────
  const _origConsoleError = console.error.bind(console)
  console.error = (...args) => {
    _origConsoleError(...args) // always pass through
    try {
      const message = args.map(a => {
        if (a instanceof Error) return a.message
        if (typeof a === 'string') return a
        try { return JSON.stringify(a) } catch { return String(a) }
      }).join(' ')
      const errObj = args.find(a => a instanceof Error)
      captureError({
        type:    'console.error',
        message,
        stack:   errObj?.stack ?? null,
      })
    } catch { /* capture must never throw */ }
  }

  // ── console.warn ───────────────────────────────────────────────────────────
  //
  // Added because a warning was the one kind of trouble with nowhere to go.
  // `console.error` has been captured here for a long time and uncaught errors
  // are caught below, but 32 `console.warn` calls in the browser source wrote
  // to a console nobody had open and were gone on the next reload.
  //
  // A warning is almost always the sentence "this did not work and we carried
  // on" — the precise shape of failure that makes a product look fine while
  // doing less than it claims. Several of the faults found in this repository
  // were sitting in exactly such a warning at the time.
  //
  // Kept distinguishable from an error by its `type`, which is what the Error
  // Log already labels each row with — a warning shown as a failure would make
  // the count beside the tab stop being believable.
  //
  // A `severity` field was tried first and silently dropped: `captureError`
  // builds a fixed shape and ignores anything else passed to it. That is this
  // repository's own favourite bug, met while fixing a finding about it, and
  // the fix is to use the field that exists rather than to add one nothing
  // reads.
  const _origConsoleWarn = console.warn.bind(console)
  console.warn = (...args) => {
    _origConsoleWarn(...args) // always pass through
    try {
      const message = args.map(a => {
        if (a instanceof Error) return a.message
        if (typeof a === 'string') return a
        try { return JSON.stringify(a) } catch { return String(a) }
      }).join(' ')
      const errObj = args.find(a => a instanceof Error)
      captureError({
        type:    'console.warn',
        message,
        stack:   errObj?.stack ?? null,
      })
    } catch { /* capture must never throw */ }
  }

  // ── window.onerror ─────────────────────────────────────────────────────────
  window.addEventListener('error', (e) => {
    try {
      captureError({
        type:    'uncaught',
        message: e.message ?? String(e),
        stack:   e.error?.stack ?? null,
        source:  e.filename ?? null,
        lineno:  e.lineno  ?? null,
        colno:   e.colno   ?? null,
      })
    } catch { /* never throw from error handler */ }
  })

  // ── unhandledrejection ─────────────────────────────────────────────────────
  window.addEventListener('unhandledrejection', (e) => {
    try {
      const reason  = e.reason
      const message = reason instanceof Error
        ? reason.message
        : typeof reason === 'string'
          ? reason
          : JSON.stringify(reason) ?? 'Unhandled promise rejection'
      captureError({
        type:    'unhandled-rejection',
        message,
        stack:   reason instanceof Error ? reason.stack : null,
      })
    } catch { /* never throw from error handler */ }
  })
}
