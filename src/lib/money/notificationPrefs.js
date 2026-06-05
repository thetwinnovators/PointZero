// src/lib/money/notificationPrefs.js
//
// Notification preferences (Closing-the-Gap §8). Reactive + persisted. Per
// category: which channels and how often. Plus global quiet hours. Default is
// in-app real-time everywhere; Telegram + email stay off until opted in.

import { useSyncExternalStore } from 'react'

const KEY = 'mf2.notificationPrefs'
const listeners = new Set()

// Categories, the channels each may use, and the frequency options (§8 table).
export const NOTIF_CATEGORIES = [
  { id: 'safe_to_spend', label: 'Safe-to-spend warnings', channels: ['in_app', 'telegram', 'email'], freqs: ['real-time', 'daily', 'off'] },
  { id: 'bill', label: 'Bill reminders', channels: ['in_app', 'telegram', 'email'], freqs: ['3d', '1d', 'day-of', 'off'] },
  { id: 'goal', label: 'Goal milestones', channels: ['in_app', 'telegram'], freqs: ['real-time', 'weekly', 'off'] },
  { id: 'surplus', label: 'Surplus alerts', channels: ['in_app', 'telegram', 'email'], freqs: ['real-time', 'weekly', 'off'] },
  { id: 'cross_module', label: 'Cross-module suggestions', channels: ['in_app'], freqs: ['real-time', 'off'] },
  { id: 'monthly_wrap', label: 'Monthly wrap', channels: ['in_app', 'email'], freqs: ['monthly', 'off'] },
  { id: 'news', label: 'News digest', channels: ['in_app', 'telegram'], freqs: ['daily', 'weekly', 'off'] },
  { id: 'large_txn', label: 'Large transaction alerts', channels: ['in_app', 'telegram'], freqs: ['real-time', 'off'] },
  { id: 'plaid_reauth', label: 'Bank needs reconnect', channels: ['in_app', 'email'], freqs: ['real-time', 'daily', 'off'] },
]

export const CHANNEL_LABEL = { in_app: 'In-app', telegram: 'Telegram', email: 'Email (Gmail)' }
export const FREQ_LABEL = {
  'real-time': 'Real-time',
  daily: 'Daily',
  weekly: 'Weekly',
  monthly: 'Monthly',
  '3d': '3 days before',
  '1d': '1 day before',
  'day-of': 'Day of',
  off: 'Off',
}

function defaults() {
  const categories = {}
  for (const c of NOTIF_CATEGORIES) {
    const freq = c.id === 'bill' ? '1d' : c.id === 'monthly_wrap' ? 'monthly' : c.id === 'news' ? 'daily' : c.freqs[0]
    categories[c.id] = { channels: ['in_app'], frequency: freq }
  }
  return { categories, quietHours: { enabled: true, start: '22:00', end: '08:00' } }
}

function read() {
  const base = defaults()
  if (typeof localStorage === 'undefined') return base
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || 'null')
    if (v && typeof v === 'object') {
      return {
        categories: { ...base.categories, ...(v.categories || {}) },
        quietHours: { ...base.quietHours, ...(v.quietHours || {}) },
      }
    }
  } catch {
    /* ignore */
  }
  return base
}

let state = read()

function persist() {
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(KEY, JSON.stringify(state))
    } catch {
      /* ignore */
    }
  }
  listeners.forEach((fn) => fn())
}

export function getPrefs() {
  return state
}
export function subscribe(fn) {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

export function toggleChannel(categoryId, channel) {
  const cur = state.categories[categoryId] || { channels: [], frequency: 'real-time' }
  const has = cur.channels.includes(channel)
  const channels = has ? cur.channels.filter((c) => c !== channel) : [...cur.channels, channel]
  state = { ...state, categories: { ...state.categories, [categoryId]: { ...cur, channels } } }
  persist()
}
export function setFrequency(categoryId, frequency) {
  const cur = state.categories[categoryId] || { channels: ['in_app'] }
  state = { ...state, categories: { ...state.categories, [categoryId]: { ...cur, frequency } } }
  persist()
}
export function setQuietHours(patch) {
  state = { ...state, quietHours: { ...state.quietHours, ...patch } }
  persist()
}

export function useNotificationPrefs() {
  return useSyncExternalStore(subscribe, getPrefs, getPrefs)
}
