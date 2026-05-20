// src/diagnostics/__tests__/errorFixer.test.js
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { parseStack, triageError, getProjectRoot, validateDiff, appendFixLog, getFixLog } from '../errorFixer.js'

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
  beforeEach(() => { localStorage.clear() })

  it('returns null when neither env var nor localStorage is set', () => {
    // import.meta.env.VITE_PROJECT_ROOT is undefined in test env
    expect(getProjectRoot()).toBeNull()
  })

  it('returns value from localStorage fm_project_root', () => {
    localStorage.setItem('fm_project_root', 'C:/Users/Test/FlowMap')
    expect(getProjectRoot()).toBe('C:/Users/Test/FlowMap')
  })
})

// ── triageError ───────────────────────────────────────────────────────────────

describe('triageError', () => {
  beforeEach(() => {
    localStorage.clear()
    // Set project root so code-class errors can return kind:'code'
    localStorage.setItem('fm_project_root', 'C:/FlowMap')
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
