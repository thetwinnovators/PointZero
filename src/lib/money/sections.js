// src/lib/money/sections.js
//
// Optional Money Flow sections the user enables during onboarding or in Settings
// (Investments, 401k, Property Wealth, Tax). Small reactive store backed by
// localStorage so the shell tabs and the Settings screen stay in sync without
// touching the global useStore.
//
// We persist the set of HIDDEN section ids (not the enabled ones) so that newly
// added optional sections appear by default — only sections the user explicitly
// turns off are hidden.

import { useSyncExternalStore } from 'react'

const KEY = 'mf2.hiddenSections'

export const OPTIONAL_SECTIONS = [
  { id: 'investments', label: 'Investments', path: '/money-flow/investments', desc: 'Portfolio, advice, and a growth scenario calculator.' },
  { id: 'retirement', label: '401k', path: '/money-flow/401k', desc: 'Balance, employer match, and a retirement calculator.' },
  { id: 'property', label: 'Property Wealth', path: '/money-flow/property', desc: 'Equity and value tracking for your properties.' },
  { id: 'tax', label: 'Tax', path: '/money-flow/tax', desc: 'Running taxable tally and a tax-prep checklist.' },
]
const ALL_IDS = OPTIONAL_SECTIONS.map((s) => s.id)

const listeners = new Set()

function readHidden() {
  if (typeof localStorage === 'undefined') return []
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || 'null')
    return Array.isArray(v) ? ALL_IDS.filter((id) => v.includes(id)) : []
  } catch {
    return []
  }
}

let hidden = readHidden()
let snapshot = ALL_IDS.filter((id) => !hidden.includes(id))

export function getEnabledSections() {
  return snapshot
}
export function subscribe(fn) {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}
export function setSectionEnabled(id, on) {
  const set = new Set(hidden)
  if (on) set.delete(id)
  else set.add(id)
  hidden = ALL_IDS.filter((x) => set.has(x)) // keep canonical order
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(KEY, JSON.stringify(hidden))
    } catch {
      /* ignore quota / private mode */
    }
  }
  snapshot = ALL_IDS.filter((x) => !hidden.includes(x))
  listeners.forEach((fn) => fn())
}

export function useEnabledSections() {
  return useSyncExternalStore(subscribe, getEnabledSections, getEnabledSections)
}
