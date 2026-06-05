// src/lib/money/onboarding.js
//
// Tracks whether the user has completed Money Flow onboarding. Reactive store
// backed by localStorage so the shell can gate access (onboard first → capture
// data upfront) without touching the global useStore.

import { useSyncExternalStore } from 'react'

const KEY = 'mf2.onboarded'
const listeners = new Set()

function read() {
  if (typeof localStorage === 'undefined') return false
  try {
    return localStorage.getItem(KEY) === '1'
  } catch {
    return false
  }
}

let snapshot = read()

export function getOnboarded() {
  return snapshot
}
export function subscribe(fn) {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}
export function setOnboarded(done) {
  snapshot = !!done
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(KEY, done ? '1' : '0')
    } catch {
      /* ignore quota / private mode */
    }
  }
  listeners.forEach((fn) => fn())
}
export function useOnboarded() {
  return useSyncExternalStore(subscribe, getOnboarded, getOnboarded)
}
