// src/pointzero/core/study.js — study mode for usability sessions (Client
// Discovery update §5.5): the same app with Copilot hidden, or with Copilot
// and all help hidden, so a session tests whether the screens are
// understandable on their own ("Copilot accelerates, never rescues", §5.2).
//
//   ?study=copilot-off   Copilot hidden: the Copilot dependency check
//   ?study=unassisted    Copilot, Help, Show me, tours and What's new hidden:
//                        the unassisted task test
//   ?study=off           back to normal
//
// Kept in this tab only (sessionStorage), so closing the tab ends it. What to
// hide comes from the app guide, so a new Copilot control is hidden without a
// change here. Inline term definitions stay: they are part of the screen.

import { manifest } from '../manifest/index.js'

const KEY = 'pz_study'
const MODES = new Set(['copilot-off', 'unassisted'])

export function studyMode() {
  try { const v = sessionStorage.getItem(KEY); return MODES.has(v) ? v : null } catch { return null }
}
export const copilotHidden = () => studyMode() !== null
export const helpHidden = () => studyMode() === 'unassisted'

const COPILOT = /^(copilot\.|doit\.|shell\.copilot$)/
// ".0" as a word (the agent's name since 2026-12-09), not any "x0".
const COPILOT_WORDS = /(^|\s)\.0\b|\b(Do it for me|Explain this)\b/
const HELP = /^(help\.|guide\.|whatsnew\.|shell\.help$|shortcut\.)/

/** The guide entries a study mode hides. */
export function hiddenAnchors(mode = studyMode()) {
  if (!mode) return []
  return manifest.components
    .filter((c) => COPILOT.test(c.id) || COPILOT_WORDS.test(c.label ?? '') || (mode === 'unassisted' && HELP.test(c.id)))
    .map((c) => c.id)
}

const css = (id) => `[data-pz-id="${id.replace(/"/g, '\\"')}"]`

/** Keyboard shortcuts a study mode switches off (Copilot ones; and help ones when unassisted). */
export function studyBlocks(shortcutId) {
  if (!studyMode()) return false
  if (/copilot|explain|show-me|do-it/.test(shortcutId)) return true
  return helpHidden() && /sheet|help|tour/.test(shortcutId)
}

/** Read ?study= from the address, remember it for this tab, and hide what it says. */
export function initStudy() {
  if (typeof window === 'undefined') return null
  try {
    const q = new URLSearchParams(window.location.search).get('study')
    if (q === 'off') sessionStorage.removeItem(KEY)
    else if (MODES.has(q)) sessionStorage.setItem(KEY, q)
  } catch { /* storage blocked: no study mode */ }
  const mode = studyMode()
  document.getElementById('pz-study')?.remove()
  if (!mode) return null
  const style = document.createElement('style')
  style.id = 'pz-study'
  style.textContent = `${hiddenAnchors(mode).map(css).join(',\n')} { display: none !important; }`
  document.head.appendChild(style)
  document.documentElement.dataset.study = mode
  return mode
}
