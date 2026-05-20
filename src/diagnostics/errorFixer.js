// src/diagnostics/errorFixer.js
// Triage rules, stack parser, code fix pipeline, and fix log for the
// "Fix with AI" button in the Sitemap Error Log.

import { getFixGuidance } from './errorStore.js'

// ── Project root ──────────────────────────────────────────────────────────────
// Resolves the absolute path to the FlowMap source root so Desktop Commander
// can read and edit files. Resolution order:
//   1. VITE_PROJECT_ROOT build-time env var  (set in .env.local)
//   2. localStorage 'fm_project_root'        (set in Settings)
//   3. null → code fixes disabled
export function getProjectRoot() {
  const env = import.meta.env?.VITE_PROJECT_ROOT
  if (env && String(env).trim()) return String(env).trim().replace(/\\/g, '/')

  const stored = typeof localStorage !== 'undefined'
    ? localStorage.getItem('fm_project_root')
    : null
  if (stored && stored.trim()) return stored.trim().replace(/\\/g, '/')

  return null
}

// ── Stack parser ──────────────────────────────────────────────────────────────
// Extracts the first `src/` file path + line number from a JS stack trace.
// Handles both Vite dev-server URL frames and relative-path frames.
// Line number is a scroll-focus hint only — not an authoritative patch anchor.
export function parseStack(stack) {
  if (!stack) return null
  for (const line of stack.split('\n')) {
    // Vite dev URL: http://localhost:5173/src/views/Chat.jsx?t=123:1130:22
    const devMatch = line.match(/https?:\/\/[^/]+\/(src\/[^?#\s)]+?)(?:\?[^:)]*)?:(\d+):\d+/)
    if (devMatch) return { filePath: devMatch[1], line: parseInt(devMatch[2], 10) }
    // Relative path: at Foo (src/views/Foo.jsx:55:10) or src/views/Foo.jsx:55:10
    const relMatch = line.match(/\(?(src\/[^:)\s]+):(\d+):\d+/)
    if (relMatch) return { filePath: relMatch[1], line: parseInt(relMatch[2], 10) }
  }
  return null
}

// ── Triage rules ──────────────────────────────────────────────────────────────
// Maps every error category (from getFixGuidance) to a FixPlan.
// Resolves deterministically before any agent or file I/O runs.
//
// FixPlan shapes:
//   { kind: 'service', action: { mode: 'repair'|'assist', op, target? }, auto: false }
//   { kind: 'code',    filePath, line, priorConfidence: 'high'|'medium'|'low' }
//   { kind: 'none',    reason: 'server_only'|'credentials'|'timeout'|'unknown'|'insufficient_context', suggestion }
export function triageError(err) {
  const guidance  = getFixGuidance(err)
  const category  = guidance.category
  const suggestion = guidance.suggestion
  const projectRoot = getProjectRoot()

  // ── Service: repair (immediate runtime changes) ──────────────────────────
  const flowAiCategories = ['Flow.AI empty response', 'Flow.AI step limit', 'Flow.AI / Agent', 'Flow.AI / Ollama']
  if (flowAiCategories.some(c => category.startsWith(c) || category === c)) {
    return { kind: 'service', action: { mode: 'repair', op: 'switch-model' }, auto: false }
  }

  if (category === 'Lazy load') {
    if (err.count === 1) {
      return { kind: 'service', action: { mode: 'repair', op: 'reload-app' }, auto: false }
    }
    return { kind: 'none', reason: 'unknown', suggestion }
  }

  // ── Service: assist (navigation + focus) ─────────────────────────────────
  if (category === 'Connection health') {
    return { kind: 'service', action: { mode: 'assist', op: 'focus-integration', target: '/connections' }, auto: false }
  }

  if (category === 'MCP / Tool execution') {
    return { kind: 'service', action: { mode: 'assist', op: 'open-log' }, auto: false }
  }

  // ── None: guidance only ───────────────────────────────────────────────────
  if (category === 'Network' || category === 'CORS') {
    return { kind: 'none', reason: 'server_only', suggestion }
  }
  if (category === 'Auth' || category === 'Permission') {
    return { kind: 'none', reason: 'credentials', suggestion }
  }
  if (category === 'Timeout') {
    return { kind: 'none', reason: 'timeout', suggestion }
  }

  // ── Code: agent-assisted repair ───────────────────────────────────────────
  // Only when project root is configured and stack has a src/ path.
  const codeCategories = [
    'Null reference', 'Undefined reference', 'Type error',
    'JSON/Syntax', 'React render loop', 'React key warning', 'Runtime error',
  ]
  if (codeCategories.includes(category)) {
    if (!projectRoot) {
      return { kind: 'none', reason: 'insufficient_context',
        suggestion: 'Set VITE_PROJECT_ROOT in .env.local to enable automatic code repair.' }
    }
    const parsed = parseStack(err.stack)
    if (!parsed) {
      return { kind: 'none', reason: 'insufficient_context', suggestion }
    }
    const priorConfidence =
      category === 'Null reference' || category === 'Undefined reference' ? 'high' :
      category === 'React render loop' ? 'medium' : 'low'
    return { kind: 'code', filePath: parsed.filePath, line: parsed.line, priorConfidence }
  }

  // ── Fallback: try code if stack has src/ path ─────────────────────────────
  if (projectRoot) {
    const parsed = parseStack(err.stack)
    if (parsed) {
      return { kind: 'code', filePath: parsed.filePath, line: parsed.line, priorConfidence: 'low' }
    }
  }

  return { kind: 'none', reason: 'unknown', suggestion }
}

// ── Diff validation ───────────────────────────────────────────────────────────
// Two-layer check run before the Approve button is enabled.
// Layer 1: structural (original found, replacement differs, non-empty)
// Layer 2: bracket balance sanity check for JS/TS files
export function validateDiff(original, replacement, fileContent) {
  if (!original || typeof original !== 'string' || original.length === 0) {
    return { ok: false, reason: 'empty-original' }
  }
  if (!fileContent || typeof fileContent !== 'string') {
    return { ok: false, reason: 'no-file-content' }
  }
  if (!fileContent.includes(original)) {
    return { ok: false, reason: 'not-found' }
  }
  if (replacement === original) {
    return { ok: false, reason: 'no-change' }
  }
  if (!replacement || replacement.trim().length === 0) {
    return { ok: false, reason: 'empty-replacement' }
  }

  // Bracket balance check — catches catastrophically broken replacements
  const patched = fileContent.replace(original, replacement)
  const opens   = (patched.match(/[{([]/g)  ?? []).length
  const closes  = (patched.match(/[})\]]/g) ?? []).length
  if (Math.abs(opens - closes) > 4) {
    return { ok: false, reason: 'syntax-imbalance' }
  }

  return { ok: true }
}

// ── Fix log ───────────────────────────────────────────────────────────────────
const FIX_LOG_KEY = 'fm_fixlog_v1'

export function appendFixLog(entry) {
  try {
    const raw  = sessionStorage.getItem(FIX_LOG_KEY)
    const log  = raw ? JSON.parse(raw) : []
    log.push({ ...entry, timestamp: entry.timestamp ?? Date.now() })
    sessionStorage.setItem(FIX_LOG_KEY, JSON.stringify(log.slice(-100)))
  } catch { /* quota — silently skip */ }
}

export function getFixLog() {
  try {
    const raw = sessionStorage.getItem(FIX_LOG_KEY)
    return raw ? JSON.parse(raw) : []
  } catch { return [] }
}
