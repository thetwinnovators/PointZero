// src/pointzero/core/copilot/shortcuts.js — keyboard shortcuts (Copilot update §5.2).
//
// The bindings the app acts on. Each one is described in the manifest
// (views/copilot/shortcuts.pz.json, same id and keys), which is where the
// cheat sheet and Help read them from; a test keeps the two in step.
// Single keys (?, G then a letter) are ignored while typing in a field
// (HK-5, test 13). "Mod" is Ctrl, or Cmd on a Mac (HK-7 labels).

export const BINDINGS = [
  { id: 'shortcut.copilot', keys: 'Mod+K' },
  { id: 'shortcut.explain', keys: 'Mod+Shift+E' },
  { id: 'shortcut.show-me', keys: 'Mod+Shift+S' },
  { id: 'shortcut.menu', keys: 'Shift+F10' },
  { id: 'shortcut.cheat-sheet', keys: '?' },
  { id: 'shortcut.comment', keys: 'C' },
  { id: 'shortcut.comment-typing', keys: 'Mod+Alt+M' },
  { id: 'shortcut.go-define', keys: 'G D' },
  { id: 'shortcut.go-ideate', keys: 'G E' },
  { id: 'shortcut.go-decide', keys: 'G C' },
  { id: 'shortcut.go-build', keys: 'G B' },
  { id: 'shortcut.go-ideas', keys: 'G I' },
  { id: 'shortcut.go-report', keys: 'G R' },
  { id: 'shortcut.go-settings', keys: 'G S' },
]

export const isMac = (platform = (typeof navigator !== 'undefined' ? navigator.platform : '')) => /mac|iphone|ipad/i.test(platform)

/** "Mod+Shift+E" → "Ctrl+Shift+E" or "Cmd+Shift+E". */
export function keyLabel(keys, mac = isMac()) {
  return keys.replace(/Mod/g, mac ? 'Cmd' : 'Ctrl').replace(/ /g, ' then ')
}

const typingIn = (target) => {
  const t = target?.tagName
  return t === 'INPUT' || t === 'TEXTAREA' || t === 'SELECT' || target?.isContentEditable === true
}

/**
 * Which binding a key event triggers, given whether "G" was just pressed.
 * Returns { id, pendingG } — id null when no binding matches. Pure.
 */
export function matchShortcut(e, { pendingG = false } = {}) {
  const mod = e.ctrlKey || e.metaKey
  const key = String(e.key ?? '').toLowerCase()
  // Comment, also while typing (the shortcut Word and Google Docs use; user, 2026-12-09).
  if (mod && e.altKey && !e.shiftKey && key === 'm') return { id: 'shortcut.comment-typing', pendingG: false }
  if (mod && !e.altKey) {
    if (key === 'k' && !e.shiftKey) return { id: 'shortcut.copilot', pendingG: false }
    if (key === 'e' && e.shiftKey) return { id: 'shortcut.explain', pendingG: false }
    if (key === 's' && e.shiftKey) return { id: 'shortcut.show-me', pendingG: false }
    return { id: null, pendingG: false }
  }
  if ((key === 'f10' && e.shiftKey) || key === 'contextmenu') return { id: 'shortcut.menu', pendingG: false }
  if (typingIn(e.target) || e.altKey) return { id: null, pendingG: false }
  if (pendingG) {
    const go = { d: 'shortcut.go-define', e: 'shortcut.go-ideate', c: 'shortcut.go-decide', b: 'shortcut.go-build', i: 'shortcut.go-ideas', r: 'shortcut.go-report', s: 'shortcut.go-settings' }[key]
    return { id: go ?? null, pendingG: false }
  }
  if (e.key === '?') return { id: 'shortcut.cheat-sheet', pendingG: false }
  // C, not Ctrl+C: that stays Copy (user, 2026-12-09).
  if (key === 'c' && !e.shiftKey && !mod) return { id: 'shortcut.comment', pendingG: false }
  if (key === 'g' && !e.shiftKey) return { id: null, pendingG: true }
  return { id: null, pendingG: false }
}
