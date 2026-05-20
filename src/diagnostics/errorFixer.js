// src/diagnostics/errorFixer.js
// Triage rules, stack parser, code fix pipeline, and fix log for the
// "Fix with AI" button in the Sitemap Error Log.

import { getFixGuidance } from './errorStore.js'
import { localMCPStorage } from '../mcp/storage/localMCPStorage.js'
import { runTool } from '../mcp/services/mcpExecutionService.js'
import { chatJson } from '../lib/llm/ollama.js'
import { OLLAMA_CONFIG } from '../lib/llm/ollamaConfig.js'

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

// ── Desktop Commander tool lookup ─────────────────────────────────────────────
// Matches direct DC integrations and Docker-MCP-routed DC.
// Docker MCP tool IDs have the form docker_mcp::<serverId>::<toolName>; the
// server ID for Desktop Commander contains "desktop" (e.g. "desktop-commander").
function findDesktopCommanderTool(toolName) {
  return localMCPStorage.listTools().find(t => {
    if (t.toolName !== toolName) return false
    if (t.integrationId === 'desktop_commander' || t.integrationId.toLowerCase().includes('desktop')) return true
    if (t.toolSource === 'docker_mcp') {
      const serverId = (t.id.split('::')[1] ?? '').toLowerCase()
      return serverId.includes('desktop')
    }
    return false
  }) ?? null
}

// ── Model selection for switch-model repair ───────────────────────────────────
// Returns the best available Ollama model >= 7B, or the current model if it
// already meets the bar. Returns null if Ollama is unreachable or no qualifying
// model is installed — caller degrades to guidance rather than switching blindly.
const SIZE_7B_RE = /\b([7-9]\d*|[1-9]\d+)b\b/i

function is7bPlus(modelName) {
  return SIZE_7B_RE.test(String(modelName))
}

export async function pickBetterOllamaModel() {
  if (is7bPlus(OLLAMA_CONFIG.model)) return OLLAMA_CONFIG.model
  try {
    const r = await fetch(`${OLLAMA_CONFIG.baseUrl}/api/tags`)
    if (r.ok) {
      const data = await r.json()
      const bigger = (data?.models ?? []).find(m => is7bPlus(m.name ?? ''))
      if (bigger) return bigger.name
    }
  } catch { /* Ollama offline */ }
  return null
}

// ── Code fix pipeline ─────────────────────────────────────────────────────────
// Runs only when triageError returns { kind: 'code' }.
// Returns a CodeFixResult or null on any failure.
//
// CodeFixResult: { explanation, original, replacement, confidence, filePath, line, absolutePath, fileContent, model }
export async function runCodeFix(err) {
  try {
    const projectRoot = getProjectRoot()
    if (!projectRoot) return null

    const parsed = parseStack(err.stack)
    if (!parsed) return null

    const { filePath, line } = parsed
    const absolutePath = `${projectRoot}/${filePath}`

    // Stage 1 — read file via Desktop Commander
    const readTool = findDesktopCommanderTool('read_file')
    if (!readTool) return null

    const readResult = await runTool({ toolId: readTool.id, input: { path: absolutePath }, sourceSurface: 'other' })
    if (!readResult.success) return null

    const fileContent =
      typeof readResult.output === 'string' ? readResult.output :
      typeof readResult.output?.content === 'string' ? readResult.output.content : null
    if (!fileContent) return null

    // Stage 2 — optionally read imported files for cross-module errors
    let extraContext = ''
    const needsMultiFile = /is not a function|is not exported|has no exported member/i.test(err.message ?? '')
    if (needsMultiFile) {
      const importMatches = [...fileContent.matchAll(/^import\s+.*?from\s+['"](\.\/[^'"]+)['"]/gm)]
      const localImports  = importMatches.map(m => m[1]).filter(Boolean).slice(0, 3)
      for (const imp of localImports) {
        const dir          = absolutePath.replace(/\/[^/]+$/, '')
        const candidate    = imp.replace(/^\.\//, '')
        const resolved     = `${dir}/${candidate}`
        const withExt      = resolved.match(/\.[jt]sx?$/) ? resolved : `${resolved}.js`
        const extra = await runTool({ toolId: readTool.id, input: { path: withExt }, sourceSurface: 'other' })
        if (extra.success) {
          const content = typeof extra.output === 'string' ? extra.output : extra.output?.content
          if (content) extraContext += `\n\n// Imported file: ${imp}\n${String(content).slice(0, 3000)}`
        }
      }
    }

    // Stage 3 — structured JSON prompt to Ollama
    const topFrames = (err.stack ?? '').split('\n')
      .filter(l => l.includes('src/'))
      .slice(0, 3)
      .join('\n')

    const messages = [
      {
        role: 'system',
        content:
          'You are a precise code repair agent for a React/TypeScript codebase.\n' +
          'Return ONLY valid JSON — no explanation, no markdown, no text outside the object.\n' +
          'Do not invent imports, variables, or helper functions unless they already exist in the file.\n' +
          'Prefer the smallest exact patch over a rewrite.',
      },
      {
        role: 'user',
        content:
          `Error type: ${err.type}\n` +
          `Message: ${err.message}\n` +
          `File: ${filePath} (line ${line ?? 'unknown'}, treat as a hint only)\n` +
          `Stack (top src/ frames):\n${topFrames}\n\n` +
          `File content:\n${fileContent.slice(0, 12000)}${extraContext}\n\n` +
          `Return JSON:\n` +
          `{\n` +
          `  "explanation": "one sentence — what was wrong and why this fixes it",\n` +
          `  "original": "exact contiguous lines from the file to replace (copy verbatim)",\n` +
          `  "replacement": "corrected lines",\n` +
          `  "confidence": "high | medium | low"\n` +
          `}\n\n` +
          `Rules:\n` +
          `- "original" must be a verbatim substring of the file content above\n` +
          `- minimal change only — fix the error, nothing else\n` +
          `- if you cannot produce a targeted fix, return { "confidence": "low", "original": "", "replacement": "", "explanation": "reason" }`,
      },
    ]

    const result = await chatJson(messages, { num_ctx: 16384 })
    if (!result) return null

    return {
      explanation:  String(result.explanation  ?? ''),
      original:     String(result.original     ?? ''),
      replacement:  String(result.replacement  ?? ''),
      confidence:   ['high', 'medium', 'low'].includes(result.confidence) ? result.confidence : 'low',
      filePath,
      line,
      absolutePath,
      fileContent,
      model:        OLLAMA_CONFIG.model,
    }
  } catch {
    return null
  }
}

// ── Apply fix ─────────────────────────────────────────────────────────────────
// Called on user approval. Calls Desktop Commander edit_block to write the
// replacement. Throws with an error message on failure (caller handles UI).
export async function applyFix(absolutePath, original, replacement) {
  const editTool = findDesktopCommanderTool('edit_block')
  if (!editTool) throw new Error('Desktop Commander edit_block tool not found — check /connections')

  const result = await runTool({
    toolId: editTool.id,
    input: { path: absolutePath, old_string: original, new_string: replacement },
    sourceSurface: 'other',
  })

  if (!result.success) throw new Error(result.error ?? 'edit_block returned failure')

  appendFixLog({
    kind: 'code',
    filePath: absolutePath,
    applied: true,
    model: OLLAMA_CONFIG.model,
    outcome: 'approved',
    timestamp: Date.now(),
  })
}
