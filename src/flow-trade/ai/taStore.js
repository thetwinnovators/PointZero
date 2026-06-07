// src/flow-trade/ai/taStore.js
// Module-level reactive state for the Flow Trade AI agent.
// Settings (mode, thresholds, cadence) persist to localStorage so the user's
// choice — e.g. Autopilot — survives reloads until they change it. Runtime data
// (ideas, log, cooldowns) stays in-memory for the session only.
import { useEffect, useState } from 'react'

const DEFAULT_SETTINGS = {
  mode:          'off',   // 'off' | 'analyst' | 'approval' | 'autopilot'
  threshold:     4,       // minimum confluence score to act
  riskPct:       0.01,    // 1% per trade
  maxPositions:  3,
  dailyLossPct:  0.02,    // 2% daily loss limit
  cadenceMin:    15,      // scan every 15-minute candle close
}

const SETTINGS_KEY = 'flowagent.flowtrade.aiSettings'

function loadSettings() {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(SETTINGS_KEY) : null
    if (raw) return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) }
  } catch { /* ignore corrupt / unavailable storage */ }
  return { ...DEFAULT_SETTINGS }
}

function saveSettings(settings) {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings))
  } catch { /* ignore quota / unavailable */ }
}

let state = {
  settings:      loadSettings(),
  ideas:         [],      // TradeIdea[] — last 50 from the current session
  log:           [],      // activity log entries — last 100
  approvalQueue: [],      // TradeIdea[] awaiting user approval
  realizedPnl:   0,       // updated by position close events
  cooldowns:     new Map(), // symbol → timestamp
  lastScanAt:    null,    // ISO string
  nextScanAt:    null,    // ISO string
}

const listeners = new Set()

function notify() { listeners.forEach(fn => fn(state)) }

export function getTAState() { return state }

export function subscribeTAState(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export function setTASettings(patch) {
  state = { ...state, settings: { ...state.settings, ...patch } }
  saveSettings(state.settings)
  notify()
}

export function addTAIdea(idea) {
  state = { ...state, ideas: [idea, ...state.ideas].slice(0, 50) }
  notify()
}

export function addTALogEntry(entry) {
  state = { ...state, log: [entry, ...state.log].slice(0, 100) }
  notify()
}

// Tag an autopilot idea with its real execution outcome so the card can show
// the truth (placed / vetoed / error) instead of an optimistic "auto-placed".
export function setIdeaExecution(clientOrderId, execution) {
  if (!clientOrderId) return
  state = {
    ...state,
    ideas: state.ideas.map(idea =>
      idea.tradePlan?.clientOrderId === clientOrderId ? { ...idea, execution } : idea
    ),
  }
  notify()
}

export function addToApprovalQueue(idea) {
  state = { ...state, approvalQueue: [...state.approvalQueue, idea] }
  notify()
}

export function removeFromApprovalQueue(clientOrderId) {
  state = { ...state, approvalQueue: state.approvalQueue.filter(i => i.tradePlan?.clientOrderId !== clientOrderId) }
  notify()
}

export function setRealizedPnl(pnl) {
  state = { ...state, realizedPnl: pnl }
  notify()
}

export function setCooldown(symbol, durationMs = 30 * 60 * 1000) {
  state.cooldowns.set(symbol, Date.now() + durationMs)
  notify()
}

export function setScanTimestamps(lastAt, nextAt) {
  state = { ...state, lastScanAt: lastAt, nextScanAt: nextAt }
  notify()
}

// React hook
export function useTAStore() {
  const [s, setS] = useState(getTAState)
  useEffect(() => subscribeTAState(setS), [])
  return s
}
