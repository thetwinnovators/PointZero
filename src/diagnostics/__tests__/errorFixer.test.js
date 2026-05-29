// src/diagnostics/__tests__/errorFixer.test.js
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { parseStack, triageError, getProjectRoot, validateDiff, appendFixLog, getFixLog, pickBetterOllamaModel } from '../errorFixer.js'
import { OLLAMA_CONFIG } from '../../lib/llm/ollamaConfig.js'

// ── parseStack ────────────────────────────────────────────────────────────────

describe('parseStack', () => {
  it('extracts filePath and line from a Vite dev-server stack frame', () => {
    const stack = `TypeError: Cannot read properties of null
    at Chat (http://localhost:5173/src/views/Chat.jsx?t=1234567:1130:22)
    at renderWithHooks (react-dom.development.js:100:10)`
    expect(parseStack(stack)).toEqual({ filePath: 'src/views/Chat.jsx', line: 1130 })
  })

  it('extracts from a relative-path frame (production build)', () => {
    const stack = `TypeError: x is not a function
    at processData (src/lib/chat/retrieve.js:72:5)`
    expect(parseStack(stack)).toEqual({ filePath: 'src/lib/chat/retrieve.js', line: 72 })
  })

  it('returns null when no src/ frame exists', () => {
    const stack = `Error: oops\n    at node_modules/react/cjs/react.development.js:100:5`
    expect(parseStack(stack)).toBeNull()
  })

  it('returns null for empty/null stack', () => {
    expect(parseStack(null)).toBeNull()
    expect(parseStack('')).toBeNull()
  })
})

// ── getProjectRoot ─────────────────────────────────────────────────────────────

describe('getProjectRoot', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.unstubAllEnvs()
  })

  it('returns null when neither env var nor localStorage is set', () => {
    vi.stubEnv('VITE_PROJECT_ROOT', '')
    expect(getProjectRoot()).toBeNull()
  })

  it('returns value from localStorage fm_project_root', () => {
    vi.stubEnv('VITE_PROJECT_ROOT', '')
    localStorage.setItem('fm_project_root', 'C:/Users/Test/FlowAgent')
    expect(getProjectRoot()).toBe('C:/Users/Test/FlowAgent')
  })
})

// ── triageError ───────────────────────────────────────────────────────────────

describe('triageError', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.unstubAllEnvs()
    // Set project root so code-class errors can return kind:'code'
    localStorage.setItem('fm_project_root', 'C:/FlowAgent')
  })

  it('returns service/repair switch-model for Flow.AI empty response', () => {
    const err = { type: 'manual', message: 'Flow.AI agent: model returned an empty answer.', stack: null, count: 1 }
    const plan = triageError(err)
    expect(plan.kind).toBe('service')
    expect(plan.action.mode).toBe('repair')
    expect(plan.action.op).toBe('switch-model')
  })

  it('returns service/assist focus-integration for Connection health', () => {
    const err = { type: 'manual', message: 'connection health: marked as connected but fails auth', stack: null, count: 1 }
    const plan = triageError(err)
    expect(plan.kind).toBe('service')
    expect(plan.action.mode).toBe('assist')
    expect(plan.action.op).toBe('focus-integration')
  })

  it('returns none/server_only for CORS errors', () => {
    const err = { type: 'uncaught', message: 'CORS: blocked by access-control-allow-origin', stack: null, count: 1 }
    const plan = triageError(err)
    expect(plan.kind).toBe('none')
    expect(plan.reason).toBe('server_only')
  })

  it('returns none/credentials for 401 auth errors', () => {
    const err = { type: 'uncaught', message: 'Request failed with 401 unauthorized', stack: null, count: 1 }
    const plan = triageError(err)
    expect(plan.kind).toBe('none')
    expect(plan.reason).toBe('credentials')
  })

  it('returns service/repair reload-app for ChunkLoader on first occurrence', () => {
    const err = { type: 'uncaught', message: 'ChunkLoadError: loading chunk 4 failed', stack: null, count: 1 }
    const plan = triageError(err)
    expect(plan.kind).toBe('service')
    expect(plan.action.op).toBe('reload-app')
  })

  it('returns none/unknown for ChunkLoader after first occurrence', () => {
    const err = { type: 'uncaught', message: 'ChunkLoadError: loading chunk 4 failed', stack: null, count: 2 }
    const plan = triageError(err)
    expect(plan.kind).toBe('none')
    expect(plan.reason).toBe('unknown')
  })

  it('returns code plan for null ref with src/ stack frame', () => {
    const err = {
      type: 'uncaught',
      message: 'Cannot read properties of null (reading "map")',
      stack: 'TypeError: Cannot read properties of null\n    at App (http://localhost:5173/src/App.jsx:55:10)',
      count: 1,
    }
    const plan = triageError(err)
    expect(plan.kind).toBe('code')
    expect(plan.filePath).toBe('src/App.jsx')
    expect(plan.line).toBe(55)
    expect(plan.priorConfidence).toBe('high')
  })

  it('returns none/insufficient_context for null ref without a src/ stack frame', () => {
    const err = {
      type: 'uncaught',
      message: 'Cannot read properties of null',
      stack: 'TypeError\n    at node_modules/react/index.js:1:1',
      count: 1,
    }
    const plan = triageError(err)
    expect(plan.kind).toBe('none')
    expect(plan.reason).toBe('insufficient_context')
  })

  it('returns none/insufficient_context for code errors when project root not set', () => {
    localStorage.clear() // no project root
    vi.stubEnv('VITE_PROJECT_ROOT', '')
    const err = {
      type: 'uncaught',
      message: 'Cannot read properties of undefined',
      stack: 'TypeError\n    at Foo (http://localhost:5173/src/views/Foo.jsx:10:5)',
      count: 1,
    }
    const plan = triageError(err)
    expect(plan.kind).toBe('none')
    expect(plan.reason).toBe('insufficient_context')
  })
})

// ── validateDiff ──────────────────────────────────────────────────────────────

describe('validateDiff', () => {
  const fileContent = `function greet(name) {\n  return 'hello ' + nme\n}\n`

  it('passes when original is found verbatim and replacement differs', () => {
    const result = validateDiff("'hello ' + nme", "'hello ' + name", fileContent)
    expect(result.ok).toBe(true)
  })

  it('fails when original is not found in file', () => {
    const result = validateDiff('NOT_IN_FILE', 'replacement', fileContent)
    expect(result.ok).toBe(false)
    expect(result.reason).toBe('not-found')
  })

  it('fails when replacement equals original', () => {
    const result = validateDiff("'hello ' + nme", "'hello ' + nme", fileContent)
    expect(result.ok).toBe(false)
    expect(result.reason).toBe('no-change')
  })

  it('fails when original is empty', () => {
    const result = validateDiff('', 'something', fileContent)
    expect(result.ok).toBe(false)
    expect(result.reason).toBe('empty-original')
  })

  it('fails when the patched content has badly unbalanced brackets', () => {
    const content = 'function foo() {\n  return 1\n}\n'
    // replacement introduces 5 extra unclosed braces — triggers > 4 imbalance
    const result = validateDiff('return 1', 'return {\n  a: {\n    b: {\n      c: {\n        d: {', content)
    expect(result.ok).toBe(false)
    expect(result.reason).toBe('syntax-imbalance')
  })
})

// ── appendFixLog / getFixLog ──────────────────────────────────────────────────

describe('appendFixLog / getFixLog', () => {
  beforeEach(() => { sessionStorage.clear() })

  it('persists an entry and retrieves it', () => {
    appendFixLog({ kind: 'code', filePath: 'src/Foo.jsx', applied: true, outcome: 'approved' })
    const log = getFixLog()
    expect(log).toHaveLength(1)
    expect(log[0].kind).toBe('code')
    expect(log[0].filePath).toBe('src/Foo.jsx')
    expect(log[0].timestamp).toBeDefined()
  })

  it('returns an empty array when nothing has been logged', () => {
    expect(getFixLog()).toEqual([])
  })
})

// ── runCodeFix ────────────────────────────────────────────────────────────────

import { runCodeFix, applyFix } from '../errorFixer.js'

// Mock runTool and chatJson — these call external services
vi.mock('../../mcp/services/mcpExecutionService.js', () => ({
  runTool: vi.fn(),
}))
vi.mock('../../lib/llm/ollama.js', () => ({
  chatJson: vi.fn(),
}))

import { runTool } from '../../mcp/services/mcpExecutionService.js'
import { chatJson } from '../../lib/llm/ollama.js'

// Mock localMCPStorage.listTools to return a fake Desktop Commander tool
vi.mock('../../mcp/storage/localMCPStorage.js', () => ({
  localMCPStorage: {
    listTools: vi.fn(() => [
      { id: 'dc_read_file', integrationId: 'desktop_commander', toolName: 'read_file', displayName: 'Read File', riskLevel: 'read', permissionMode: 'auto' },
      { id: 'dc_edit_block', integrationId: 'desktop_commander', toolName: 'edit_block', displayName: 'Edit Block', riskLevel: 'write', permissionMode: 'auto' },
    ]),
  },
}))

const DEFAULT_DC_TOOLS = [
  { id: 'dc_read_file', integrationId: 'desktop_commander', toolName: 'read_file', displayName: 'Read File', riskLevel: 'read', permissionMode: 'auto' },
  { id: 'dc_edit_block', integrationId: 'desktop_commander', toolName: 'edit_block', displayName: 'Edit Block', riskLevel: 'write', permissionMode: 'auto' },
]

describe('runCodeFix', () => {
  beforeEach(async () => {
    localStorage.clear()
    localStorage.setItem('fm_project_root', 'C:/FlowAgent')
    vi.clearAllMocks()
    const { localMCPStorage } = await import('../../mcp/storage/localMCPStorage.js')
    localMCPStorage.listTools.mockReturnValue(DEFAULT_DC_TOOLS)
  })

  it('returns failure object when project root is not set', async () => {
    localStorage.clear()
    const err = { type: 'uncaught', message: 'Cannot read properties of null', stack: 'at Foo (src/Foo.jsx:10:5)', count: 1 }
    expect(await runCodeFix(err)).toMatchObject({ failed: true, reason: 'no-project-root' })
  })

  it('returns failure object when stack has no src/ path', async () => {
    const err = { type: 'uncaught', message: 'error', stack: 'at node_modules/react:1:1', count: 1 }
    expect(await runCodeFix(err)).toMatchObject({ failed: true, reason: 'no-stack-path' })
  })

  it('returns failure object when read_file tool is not found', async () => {
    const { localMCPStorage } = await import('../../mcp/storage/localMCPStorage.js')
    localMCPStorage.listTools.mockReturnValue([]) // no tools
    const err = { type: 'uncaught', message: 'error', stack: 'at Foo (src/Foo.jsx:10:5)', count: 1 }
    expect(await runCodeFix(err)).toMatchObject({ failed: true, reason: 'cannot-read-file' })
  })

  it('returns failure object when Desktop Commander read_file fails', async () => {
    runTool.mockResolvedValue({ success: false, executionId: 'x', error: 'not connected' })
    const err = { type: 'uncaught', message: 'error', stack: 'at Foo (src/Foo.jsx:10:5)', count: 1 }
    expect(await runCodeFix(err)).toMatchObject({ failed: true, reason: 'cannot-read-file' })
  })

  it('returns failure object when Ollama chatJson returns null', async () => {
    runTool.mockResolvedValue({ success: true, executionId: 'x', output: 'const x = 1;' })
    chatJson.mockResolvedValue(null)
    const err = { type: 'uncaught', message: 'error', stack: 'at Foo (src/Foo.jsx:10:5)', count: 1 }
    expect(await runCodeFix(err)).toMatchObject({ failed: true, reason: 'model-bad-json' })
  })

  it('finds Desktop Commander tool when registered via Docker MCP', async () => {
    const { localMCPStorage } = await import('../../mcp/storage/localMCPStorage.js')
    localMCPStorage.listTools.mockReturnValue([
      { id: 'docker_mcp::desktop_commander::read_file', integrationId: 'integ_docker_mcp', toolName: 'read_file', toolSource: 'docker_mcp', displayName: 'read_file (Desktop Commander)', riskLevel: 'read', permissionMode: 'auto' },
      { id: 'docker_mcp::desktop_commander::edit_block', integrationId: 'integ_docker_mcp', toolName: 'edit_block', toolSource: 'docker_mcp', displayName: 'edit_block (Desktop Commander)', riskLevel: 'write', permissionMode: 'auto' },
    ])
    runTool.mockResolvedValue({ success: true, executionId: 'x', output: 'const x = nme;' })
    chatJson.mockResolvedValue({ explanation: 'typo', original: 'nme', replacement: 'name', confidence: 'high' })
    const err = { type: 'uncaught', message: 'ReferenceError: nme is not defined', stack: 'at Foo (src/Foo.jsx:1:9)', count: 1 }
    const result = await runCodeFix(err)
    expect(result).not.toBeNull()
    expect(result.original).toBe('nme')
  })

  it('returns a CodeFixResult when pipeline succeeds', async () => {
    runTool.mockResolvedValue({ success: true, executionId: 'x', output: 'const x = nme;' })
    chatJson.mockResolvedValue({
      explanation: 'Variable was misspelled',
      original: 'nme',
      replacement: 'name',
      confidence: 'high',
    })
    const err = {
      type: 'uncaught',
      message: 'ReferenceError: nme is not defined',
      stack: 'at Foo (src/Foo.jsx:1:9)',
      count: 1,
    }
    const result = await runCodeFix(err)
    expect(result).not.toBeNull()
    expect(result.explanation).toBe('Variable was misspelled')
    expect(result.original).toBe('nme')
    expect(result.replacement).toBe('name')
    expect(result.confidence).toBe('high')
    expect(result.filePath).toBe('src/Foo.jsx')
    expect(result.fileContent).toBe('const x = nme;')
    expect(result.absolutePath).toBe('C:/FlowAgent/src/Foo.jsx')
    expect(result.line).toBe(1)
    expect(result.model).toBeDefined()
  })
})

describe('applyFix', () => {
  beforeEach(async () => {
    vi.clearAllMocks()
    const { localMCPStorage } = await import('../../mcp/storage/localMCPStorage.js')
    localMCPStorage.listTools.mockReturnValue(DEFAULT_DC_TOOLS)
  })

  it('calls edit_block with correct params', async () => {
    runTool.mockResolvedValue({ success: true, executionId: 'x' })
    await applyFix('C:/FlowAgent/src/Foo.jsx', 'nme', 'name')
    expect(runTool).toHaveBeenCalledWith(expect.objectContaining({
      toolId: 'dc_edit_block',
      input: { path: 'C:/FlowAgent/src/Foo.jsx', old_string: 'nme', new_string: 'name' },
    }))
  })

  it('finds edit_block when registered via Docker MCP', async () => {
    const { localMCPStorage } = await import('../../mcp/storage/localMCPStorage.js')
    localMCPStorage.listTools.mockReturnValue([
      { id: 'docker_mcp::desktop_commander::read_file', integrationId: 'integ_docker_mcp', toolName: 'read_file', toolSource: 'docker_mcp', riskLevel: 'read', permissionMode: 'auto' },
      { id: 'docker_mcp::desktop_commander::edit_block', integrationId: 'integ_docker_mcp', toolName: 'edit_block', toolSource: 'docker_mcp', riskLevel: 'write', permissionMode: 'auto' },
    ])
    runTool.mockResolvedValue({ success: true, executionId: 'x' })
    await applyFix('C:/FlowAgent/src/Foo.jsx', 'nme', 'name')
    expect(runTool).toHaveBeenCalledWith(expect.objectContaining({
      toolId: 'docker_mcp::desktop_commander::edit_block',
    }))
  })

  it('throws when edit_block returns failure', async () => {
    runTool.mockResolvedValue({ success: false, executionId: 'x', error: 'file changed' })
    await expect(applyFix('C:/FlowAgent/src/Foo.jsx', 'nme', 'name')).rejects.toThrow('file changed')
  })
})

// ── pickBetterOllamaModel ─────────────────────────────────────────────────────

describe('pickBetterOllamaModel', () => {
  let originalModel
  let mockFetch

  beforeEach(() => {
    originalModel = OLLAMA_CONFIG.model
    mockFetch = vi.fn()
    vi.stubGlobal('fetch', mockFetch)
  })

  afterEach(() => {
    OLLAMA_CONFIG.model = originalModel
    vi.unstubAllGlobals()
  })

  it('returns current model without fetching when already 7B+', async () => {
    OLLAMA_CONFIG.model = 'llama3.1:8b'
    const result = await pickBetterOllamaModel()
    expect(result).toBe('llama3.1:8b')
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('returns first 7B+ model from Ollama /api/tags', async () => {
    OLLAMA_CONFIG.model = 'llama3.2:3b'
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({ models: [{ name: 'llama3.2:3b' }, { name: 'qwen2.5:7b' }] }),
    })
    const result = await pickBetterOllamaModel()
    expect(result).toBe('qwen2.5:7b')
  })

  it('returns null when no 7B+ model is installed', async () => {
    OLLAMA_CONFIG.model = 'llama3.2:3b'
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({ models: [{ name: 'llama3.2:3b' }, { name: 'phi3:mini' }] }),
    })
    const result = await pickBetterOllamaModel()
    expect(result).toBeNull()
  })

  it('returns null when Ollama is unreachable', async () => {
    OLLAMA_CONFIG.model = 'llama3.2:3b'
    mockFetch.mockRejectedValue(new Error('Failed to fetch'))
    const result = await pickBetterOllamaModel()
    expect(result).toBeNull()
  })
})
