// Tiny module-level pub/sub so QuickChatLauncher can broadcast its
// open/mode/sideWidth state to BackToTop (and anything else) without
// needing a React context that would require re-wiring the component tree.

import { saveLocal, readLocal } from './storage/saveLocal.js'

/**
 * How the panel was left is a preference, not session state.
 *
 * Minimising or closing Ask Flow AI and having it spring back open on every
 * reload is the panel overruling a decision the user already made. These three
 * keys sit alongside the sideWidth one that has always persisted.
 */
const KEYS = {
  open: 'flowagent.chat.open',
  minimized: 'flowagent.chat.minimized',
  mode: 'flowagent.chat.mode',
}

/**
 * ── The trap this works around ───────────────────────────────────────────
 *
 * `saveLocal` passes a string through unchanged; `readLocal` runs JSON.parse on
 * whatever it finds. So a bare string survives the write and dies on the read:
 * JSON.parse('floating') throws, readLocal swallows it, and the caller gets its
 * fallback while the correct value is sitting in storage. Booleans round-trip
 * (JSON.stringify(true) is parseable), which is why only `mode` was affected —
 * the panel saved "floating" on every change and came back docked every time.
 *
 * Encoding the mode on the way out fixes it. Reading the bare token as well
 * keeps a preference saved by an earlier build.
 */
export function loadPanelPrefs() {
  let mode = readLocal(KEYS.mode)
  if (mode == null) {
    try { mode = localStorage.getItem(KEYS.mode) } catch { mode = null }
  }
  return {
    // Defaults match what the panel did before: docked and open.
    open: readLocal(KEYS.open) !== false,
    minimized: readLocal(KEYS.minimized) === true,
    mode: mode === 'floating' || mode === 'side' ? mode : 'side',
  }
}

export function savePanelPrefs({ open, minimized, mode }) {
  // Quiet: a browser that refuses storage should not put an error in front of
  // somebody for a remembered panel position.
  if (open !== undefined) saveLocal(KEYS.open, open)
  if (minimized !== undefined) saveLocal(KEYS.minimized, minimized)
  if (mode !== undefined) saveLocal(KEYS.mode, JSON.stringify(mode))
}

let _listeners = []
let _state = { open: false, mode: 'floating', sideWidth: 480 }

export function getChatPanelState() {
  return _state
}

export function setChatPanelState(patch) {
  _state = { ..._state, ...patch }
  for (const fn of _listeners) fn(_state)
}

export function subscribeChatPanel(fn) {
  _listeners.push(fn)
  return () => {
    _listeners = _listeners.filter((l) => l !== fn)
  }
}

// Dispatch an injected message that QuickChatLauncher will pick up,
// open the panel, and auto-send.
// conceptTarget: optional { conceptId, clusterId, displayName } — when provided,
// the chat panel shows an "Apply to card" banner after the AI responds.
// systemOverride: optional string — when provided, replaces the FlowAgent retrieval
// system prompt entirely. Used by Venture Scope (FLOW.AI) to pass its own
// synthesis contract so the model doesn't get two competing instruction sets.
export function openChatWithMessage(text, conceptTarget = null, systemOverride = null) {
  window.dispatchEvent(new CustomEvent('fm-chat-inject', { detail: { message: text, conceptTarget, systemOverride } }))
}

// Open the chat panel and inject an AI-side greeting bubble directly —
// no user turn is created, no AI call is made. Use when a page wants to
// welcome the user on arrival without fabricating a user query.
export function openChatProactive(text) {
  window.dispatchEvent(new CustomEvent('fm-chat-proactive', { detail: { message: text } }))
}
