// src/pointzero/design/components/KeyCaps.jsx — a shortcut drawn as keys.
// Light keys with a deeper bottom edge, "+" between keys pressed together and
// "then" between keys pressed one after another (user, 2026-12-09: "make the
// keyboard shortcuts visual", from a keycap reference). Shared by Help and the
// ? sheet. The plain words are read out; the drawn keys are hidden from
// screen readers.

import { keyLabel, isMac } from '../../core/copilot/shortcuts.js'

// The keys as Mac and Windows name them.
const KEY_NAMES = {
  mac: { Mod: '⌘ Cmd', Shift: '⇧ Shift', Alt: '⌥ Option' },
  win: { Mod: 'Ctrl', Shift: 'Shift', Alt: 'Alt' },
}

/** Said under every list of shortcuts. */
export const SINGLE_KEY_NOTE = 'Single-key shortcuts do nothing while you are typing in a field.'

/** One key. */
export function Key({ children }) {
  return (
    <kbd className="inline-flex h-8 min-w-8 items-center justify-center rounded-sm border border-b-[3px] border-line-field bg-tray px-2 font-sans text-caption font-medium text-heading shadow-card">
      {children}
    </kbd>
  )
}

/**
 * @param {object} p
 * @param {string} p.keys   a binding as shortcuts.js writes it: "Mod+Shift+E", or "G D" for G then D
 * @param {boolean} [p.mac] Mac names (Cmd, Option); the platform's by default
 */
export function KeyCaps({ keys, mac = isMac(), className = '' }) {
  const names = KEY_NAMES[mac ? 'mac' : 'win']
  return (
    <span className={`flex shrink-0 flex-wrap items-center gap-1.5 ${className}`}>
      <span className="sr-only">{keyLabel(keys, mac)}</span>
      {keys.split(' ').map((step, i) => (
        <span key={i} aria-hidden="true" className="flex items-center gap-1.5">
          {i > 0 && <span className="px-0.5 text-caption font-normal text-ink-soft">then</span>}
          {step.split('+').map((k, j) => (
            <span key={j} className="flex items-center gap-1.5">
              {j > 0 && <span className="text-caption font-normal text-ink-soft">+</span>}
              <Key>{names[k] ?? k}</Key>
            </span>
          ))}
        </span>
      ))}
    </span>
  )
}
