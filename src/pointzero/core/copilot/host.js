// src/pointzero/core/copilot/host.js — what Copilot is acting on right now.
//
// The open sprint workspace (or the home composer) registers a host: the
// item, the phase, and the same functions its own buttons use (save, run,
// cancel, navigate, export, research). The panel acts only through it, so a
// Copilot change takes exactly the path a person's click takes. One host at
// a time; a page unregisters when it closes.

let current = null
const listeners = new Set()

export function setCopilotHost(host) {
  current = host
  for (const fn of listeners) fn(current)
  return () => { if (current === host) { current = null; for (const fn of listeners) fn(current) } }
}

export function getCopilotHost() { return current }

export function subscribeCopilotHost(fn) { listeners.add(fn); fn(current); return () => listeners.delete(fn) }

// The panel's open/closed state and a way for inline buttons to ask it
// something ("Improve with Copilot" sends /improve).
let panel = { open: false, pending: null }
const panelListeners = new Set()
const emit = () => { for (const fn of panelListeners) fn(panel) }
export function subscribePanel(fn) { panelListeners.add(fn); fn(panel); return () => panelListeners.delete(fn) }
export function setPanelOpen(open) { panel = { ...panel, open }; emit() }
export function togglePanel() { setPanelOpen(!panel.open) }
/** Open the panel and send it a message (used by inline assist buttons). */
export function askCopilot(text) { panel = { open: true, pending: { text, at: Date.now() } }; emit() }
/** Open the panel and add a ready answer to it (Explain this answers without the model). */
export function postToCopilot(message) { panel = { open: true, pending: { message, at: Date.now() } }; emit() }
export function takePending() { const p = panel.pending; panel = { ...panel, pending: null }; return p }
