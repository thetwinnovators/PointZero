// src/lib/perf.js
// Lightweight latency instrumentation using the Web Performance API.
//
// Usage:
//   import { mark, measure, getMeasures, clearMeasures } from '../lib/perf.js'
//
//   // At request start:
//   mark('llm.request_start')
//
//   // When first token arrives:
//   const ms = measure('llm.first_token', 'llm.request_start')
//   // → records the sample AND returns the duration in ms
//
//   // Read samples:
//   getMeasures('llm.first_token')
//   // → [{ durationMs: 812, timestamp: 1716500000123 }, ...]

const BUFFER_SIZE = 20  // keep last N samples per metric

/** @type {Map<string, Array<{ durationMs: number; timestamp: number }>>} */
const _buffer = new Map()

/**
 * Place a named timing mark. Delegates to performance.mark() when available.
 * @param {string} markName
 */
export function mark(markName) {
  if (typeof performance !== 'undefined') {
    try { performance.mark(markName) } catch {}
  }
}

let _seq = 0

/**
 * Record a named measurement from a start mark to now.
 * @param {string} name      Metric name used for storage (e.g. 'llm.first_token')
 * @param {string} startMark Previously placed mark name
 * @returns {number} Duration in milliseconds, or -1 if measurement failed
 */
export function measure(name, startMark) {
  if (typeof performance === 'undefined') return -1
  let durationMs = -1
  try {
    const endMark = `${name}_end_${++_seq}`
    performance.mark(endMark)
    const m = performance.measure(name, startMark, endMark)
    durationMs = Math.round(m.duration)
    try { performance.clearMarks(endMark) } catch {}
    try { performance.clearMarks(startMark) } catch {}
  } catch {
    return -1
  }
  _record(name, durationMs)
  return durationMs
}

/**
 * Record a raw duration (for cases where start/end are known without marks).
 * @param {string} name
 * @param {number} durationMs
 */
export function recordRaw(name, durationMs) {
  _record(name, durationMs)
}

function _record(name, durationMs) {
  let buf = _buffer.get(name)
  if (!buf) { buf = []; _buffer.set(name, buf) }
  buf.push({ durationMs, timestamp: Date.now() })
  if (buf.length > BUFFER_SIZE) buf.shift()
}

/**
 * Get the last N samples for a metric.
 * @param {string} name
 * @returns {Array<{ durationMs: number; timestamp: number }>}
 */
export function getMeasures(name) {
  return [...(_buffer.get(name) ?? [])]
}

/**
 * Get all collected metric names.
 * @returns {string[]}
 */
export function getAllMetricNames() {
  return Array.from(_buffer.keys())
}

/**
 * Get the average duration (ms) of the last N samples, or null if no samples.
 * @param {string} name
 * @param {number} [n=5] How many recent samples to average
 * @returns {number | null}
 */
export function getAvg(name, n = 5) {
  const samples = getMeasures(name).slice(-n)
  if (!samples.length) return null
  return Math.round(samples.reduce((s, x) => s + x.durationMs, 0) / samples.length)
}

/** Clear all stored samples (useful in tests). */
export function clearMeasures() {
  _buffer.clear()
}
