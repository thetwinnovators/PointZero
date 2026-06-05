// src/lib/flowAI/chatHistoryStore.js
//
// Persistent Flow.AI conversation. The unified right-side panel is mounted at
// the app shell (outside any page container), so the thread must survive route
// changes AND reloads — "conversations will not always reset". One continuous
// thread carries the user across pages; `page-marker` entries record where the
// context switched (rendered as "──── Money Flow ────" dividers). History is
// grouped by date so past conversations can be revisited day-by-day.
//
// Storage: localStorage (single-user, local-first per the FlowMap memory). Pub/
// sub mirrors chatPanelState.js so React can subscribe via useSyncExternalStore.

const KEY = 'flowagent.flowai.conversation'
const MAX_MESSAGES = 400 // cap so localStorage can't grow unbounded

let listeners = new Set()

function nowTs() {
  // Plain app code (browser) — Date.now() is fine here (the ban is workflow-only).
  return Date.now()
}

function load() {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return { messages: [] }
    const parsed = JSON.parse(raw)
    if (!parsed || !Array.isArray(parsed.messages)) return { messages: [] }
    return { messages: parsed.messages }
  } catch {
    return { messages: [] }
  }
}

// In-memory snapshot. useSyncExternalStore requires a stable reference between
// renders, so we only replace `state` on an actual mutation.
let state = load()

function persist() {
  try {
    localStorage.setItem(KEY, JSON.stringify({ messages: state.messages }))
  } catch {
    /* quota / disabled storage — keep the in-memory thread alive regardless */
  }
}

function emit() {
  for (const fn of listeners) {
    try {
      fn(state)
    } catch {
      /* a bad listener must not break the others */
    }
  }
}

/** Current conversation snapshot. Stable reference until the next mutation. */
export function getConversation() {
  return state
}

/** Subscribe to conversation changes. Returns an unsubscribe fn. */
export function subscribeConversation(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

function commit(messages) {
  // Keep the tail when we exceed the cap (most recent context matters most).
  const trimmed = messages.length > MAX_MESSAGES ? messages.slice(-MAX_MESSAGES) : messages
  state = { messages: trimmed }
  persist()
  emit()
}

/**
 * Append a chat turn. `page` is { key, label, pathname } from the agent profile
 * so the history browser can show which agent/persona produced each message.
 */
export function appendMessage(msg) {
  if (!msg || !msg.role || typeof msg.content !== 'string') return
  const entry = {
    role: msg.role,
    content: msg.content,
    ts: msg.ts || nowTs(),
    page: msg.page || null,
  }
  commit([...state.messages, entry])
}

/**
 * Record a context switch as a divider entry. No-op when the thread is empty
 * (no divider before the very first message) or when the last entry is already
 * a marker for the same page (avoid stacked dividers on rapid nav).
 */
export function appendPageMarker(label, pageKey) {
  if (!label) return
  const msgs = state.messages
  if (!msgs.length) return
  const last = msgs[msgs.length - 1]
  if (last && last.type === 'page-marker' && last.pageKey === pageKey) return
  commit([...msgs, { type: 'page-marker', label, pageKey: pageKey || null, ts: nowTs() }])
}

/** The page key of the most recent real (non-marker) message, or null. */
export function getLastMessagePageKey() {
  for (let i = state.messages.length - 1; i >= 0; i--) {
    const m = state.messages[i]
    if (m.type === 'page-marker') continue
    return m.page?.key || null
  }
  return null
}

/** Group the thread into [{ date, label, messages }] newest-day-last for a history view. */
export function getHistoryByDate() {
  const groups = new Map()
  for (const m of state.messages) {
    const d = new Date(m.ts || 0)
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    if (!groups.has(key)) {
      groups.set(key, { date: key, label: d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }), messages: [] })
    }
    groups.get(key).messages.push(m)
  }
  return [...groups.values()]
}

/**
 * Persist a full message array (the panel mirrors its working copy here on every
 * change). Markers pass through untouched; chat turns keep any existing ts/page
 * and otherwise get stamped now + the current page — so brand-new turns are
 * attributed to the page they were sent from without re-stamping older ones.
 */
export function replaceConversation(messages, currentPage) {
  const stamped = (messages || []).map((m) => {
    if (m.type === 'page-marker') return m
    return {
      role: m.role,
      content: m.content,
      ts: m.ts || nowTs(),
      page: m.page || currentPage || null,
    }
  })
  commit(stamped)
}

/** Wipe the conversation (e.g. a "Clear chat" control). */
export function clearConversation() {
  commit([])
}
