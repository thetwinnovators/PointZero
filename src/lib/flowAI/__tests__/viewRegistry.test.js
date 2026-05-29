// Tests for the FlowAgent view registry and knowledge base
import { describe, test, expect } from 'vitest'
import { VIEW_REGISTRY } from '../viewRegistry.js'
import { FEATURES, FEATURE_BY_KEY } from '../flowAgentKnowledgeBase.js'

// Inline sample of known app routes — representative subset
// (full coverage is the registry's job; this is a smoke test)
const KNOWN_APP_ROUTES = [
  '/', '/topics', '/topic/three-js', '/memory', '/signals',
  '/flowtask', '/workflows', '/content-drafts',
  '/venture-flow', '/venture-flow/abc123',
  '/documents', '/documents/doc_xyz',
  '/chat', '/chat/conv_xyz',
  '/education', '/code-academy',
  '/flow-trade', '/globe', '/create', '/system', '/sitemap',
  '/alerts', '/yesterday',
  '/connections', '/connections/integ_telegram',
  '/operator/terminal', '/operator/settings',
  '/money', '/money/cash', '/money/invest', '/money/invest/401k',
  '/money/plan', '/money/tax', '/money/property',
]

describe('VIEW_REGISTRY', () => {
  test('exports an array', () => {
    expect(Array.isArray(VIEW_REGISTRY)).toBe(true)
    expect(VIEW_REGISTRY.length).toBeGreaterThan(0)
  })

  test('each entry has match (RegExp), key, name, purpose', () => {
    for (const entry of VIEW_REGISTRY) {
      expect(entry.match).toBeInstanceOf(RegExp)
      expect(typeof entry.key).toBe('string')
      expect(typeof entry.name).toBe('string')
      expect(typeof entry.purpose).toBe('string')
    }
  })

  test('every known app route resolves to a registry entry', () => {
    for (const route of KNOWN_APP_ROUTES) {
      const match = VIEW_REGISTRY.find(v => v.match.test(route))
      expect(match, `No registry entry for route: ${route}`).toBeDefined()
    }
  })

  test('home route resolves to key "home"', () => {
    const entry = VIEW_REGISTRY.find(v => v.match.test('/'))
    expect(entry?.key).toBe('home')
  })

  test('topic-detail route resolves correctly', () => {
    const entry = VIEW_REGISTRY.find(v => v.match.test('/topic/three-js'))
    expect(entry?.key).toBe('topic-detail')
  })

  test('money/invest/401k resolves before money/invest', () => {
    const entry = VIEW_REGISTRY.find(v => v.match.test('/money/invest/401k'))
    expect(entry?.key).toBe('flow-401k')
  })
})

describe('FEATURES manifest', () => {
  test('exports a non-empty array', () => {
    expect(Array.isArray(FEATURES)).toBe(true)
    expect(FEATURES.length).toBeGreaterThan(0)
  })

  test('each feature has required fields with correct types', () => {
    const validStatuses = ['production', 'beta', 'planned', 'experimental']
    for (const f of FEATURES) {
      expect(typeof f.key, `${f.key}: key must be string`).toBe('string')
      expect(typeof f.name, `${f.key}: name must be string`).toBe('string')
      expect(typeof f.purpose, `${f.key}: purpose must be string`).toBe('string')
      expect(validStatuses, `${f.key}: status must be valid`).toContain(f.status)
      expect(Array.isArray(f.capabilities), `${f.key}: capabilities must be array`).toBe(true)
      expect(f.capabilities.length, `${f.key}: capabilities must not be empty`).toBeGreaterThan(0)
      expect(Array.isArray(f.related), `${f.key}: related must be array`).toBe(true)
      expect(Array.isArray(f.limitations), `${f.key}: limitations must be array`).toBe(true)
    }
  })

  test('FEATURE_BY_KEY contains all feature keys', () => {
    for (const f of FEATURES) {
      expect(FEATURE_BY_KEY[f.key], `FEATURE_BY_KEY missing key: ${f.key}`).toBeDefined()
      expect(FEATURE_BY_KEY[f.key]).toBe(f)
    }
  })

  test('every related-feature key resolves to a known feature', () => {
    for (const f of FEATURES) {
      for (const relKey of f.related) {
        expect(FEATURE_BY_KEY[relKey], `Feature "${f.key}" references unknown related key: "${relKey}"`).toBeDefined()
      }
    }
  })

  test('no duplicate feature keys', () => {
    const keys = FEATURES.map(f => f.key)
    const unique = new Set(keys)
    expect(unique.size).toBe(keys.length)
  })
})
