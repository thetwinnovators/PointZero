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
// The window has two tabs (user, 2026-12-02): Copilot, and Help.
let panel = { open: false, pending: null, tab: 'copilot' }
const panelListeners = new Set()
const emit = () => { for (const fn of panelListeners) fn(panel) }
export function subscribePanel(fn) { panelListeners.add(fn); fn(panel); return () => panelListeners.delete(fn) }
/** Open (on a tab, Copilot unless said) or close the window. */
export function setPanelOpen(open, tab = 'copilot') { panel = { ...panel, open, ...(open ? { tab } : {}) }; emit() }
export function setPanelTab(tab) { panel = { ...panel, tab }; emit() }
export function togglePanel() { setPanelOpen(!(panel.open && panel.tab === 'copilot')) }
/** The header's Help button: open the window on Help, or close it if Help is showing. */
export function toggleHelp() { setPanelOpen(!(panel.open && panel.tab === 'help'), 'help') }
/** Open the panel and send it a message (used by inline assist buttons). */
export function askCopilot(text) { panel = { open: true, tab: 'copilot', pending: { text, at: Date.now() } }; emit() }
/** Open the panel, show a ready answer, then have the model add to it without a question bubble (Explain this). */
export function askCopilotAfter(lead, text) { panel = { open: true, tab: 'copilot', pending: { text, opts: { lead, quiet: true }, at: Date.now() } }; emit() }
/** Open the panel and add a ready answer to it (Explain this answers without the model). */
export function postToCopilot(message) { panel = { open: true, tab: 'copilot', pending: { message, at: Date.now() } }; emit() }
export function takePending() { const p = panel.pending; panel = { ...panel, pending: null }; return p }
