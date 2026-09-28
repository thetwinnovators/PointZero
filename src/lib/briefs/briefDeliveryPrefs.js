import { saveLocal } from '../storage/saveLocal.js'
// src/lib/briefs/briefDeliveryPrefs.js
//
// User preferences for brief delivery channels.
// Persists to localStorage under fm_brief_delivery_prefs.

const KEY = 'fm_brief_delivery_prefs'

const DEFAULTS = {
  telegramEnabled: true,   // master switch — was implicit ON before, preserve
  newsDigest:      true,   // daily AI news digest
  topicBriefs:     true,   // per-topic briefs
}

export function getBriefDeliveryPrefs() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '{}')
    return { ...DEFAULTS, ...raw }
  } catch {
    return { ...DEFAULTS }
  }
}

export function setBriefDeliveryPrefs(patch) {
  const next = { ...getBriefDeliveryPrefs(), ...patch }
  // A delivery preference silently not saving means briefs keep arriving the
  // way the person just asked them not to.
  saveLocal(KEY, next, { matters: true, what: 'Your brief delivery preference' })
  // Broadcast to other components in this tab.
  window.dispatchEvent(new CustomEvent('fm:brief-delivery-prefs-changed', { detail: next }))
  return next
}
