// src/lib/money/profileStore.js
//
// Household profile (Closing-the-Gap §2). Reactive localStorage store, same
// pattern as entities.js / onboarding.js. Flow.AI reads this (via the §3
// getProfile tool) so every tax / safe-to-spend / goal suggestion factors in
// household reality (filing status, dependents, state, cash buffer).
//
// Required for full Flow.AI awareness: filing_status, state. Everything else
// optional. dependents.length may be 0.

import { useSyncExternalStore } from 'react'

const KEY = 'mf2.profile'
const listeners = new Set()

const DEFAULTS = {
  filing_status: null, // 'single' | 'mfj' | 'mfs' | 'hoh'
  spouse_income_annual: null,
  dependents: [], // { id, name, dob (YYYY-MM-DD), relationship: 'child' | 'other' }
  state: '', // 2-letter, e.g. 'FL'
  household_type: 'single', // 'single' | 'shared'
  shared_with: null, // { instance_id, display_name }
  minimum_buffer: 300, // preferred cash cushion floor
  updated_at: null,
}

function read() {
  if (typeof localStorage === 'undefined') return DEFAULTS
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || 'null')
    if (v && typeof v === 'object') {
      return { ...DEFAULTS, ...v, dependents: Array.isArray(v.dependents) ? v.dependents : [] }
    }
  } catch {
    /* ignore parse / quota errors */
  }
  return DEFAULTS
}

let state = read()

function persist() {
  state = { ...state, updated_at: new Date().toISOString() }
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(KEY, JSON.stringify(state))
    } catch {
      /* ignore quota / private mode */
    }
  }
  listeners.forEach((fn) => fn())
}

export function getProfile() {
  return state
}
export function subscribe(fn) {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}
export function setProfile(patch) {
  state = { ...state, ...patch }
  persist()
}
export function addDependent(dep = {}) {
  const id = dep.id || `dep-${Math.round(Math.random() * 1e9)}`
  state = { ...state, dependents: [...state.dependents, { name: '', dob: '', relationship: 'child', ...dep, id }] }
  persist()
}
export function updateDependent(id, patch) {
  state = { ...state, dependents: state.dependents.map((d) => (d.id === id ? { ...d, ...patch } : d)) }
  persist()
}
export function removeDependent(id) {
  state = { ...state, dependents: state.dependents.filter((d) => d.id !== id) }
  persist()
}

/** Adults (1, or 2 if married) + dependents. */
export function getHouseholdSize() {
  const adults = state.filing_status === 'mfj' || state.filing_status === 'mfs' ? 2 : 1
  return adults + (state.dependents?.length || 0)
}

/** True when the fields Flow.AI needs to stop guessing are present. */
export function isProfileComplete() {
  return Boolean(state.filing_status && state.state)
}

export function useProfile() {
  return useSyncExternalStore(subscribe, getProfile, getProfile)
}
