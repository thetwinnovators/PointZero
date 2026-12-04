// How often the research summary's answer fails to parse, before and after
// the model-call layer (F-2). Runs only against a real Ollama, when asked:
//
//   PZ_LIVE_OLLAMA=http://127.0.0.1:11434 PZ_LIVE_RUNS=10 npx vitest run src/pointzero/llm/__tests__/summaryParse.live.test.ts
//
// The same prompt (three fixed sources, the practice project's idea) each time:
//   before — ollama.generate, as the runner did; parsed with parseClaims
//   after  — callModel with CLAIMS_SCHEMA and one repair
// "Failed" means no {"claims":[...]} with text and sources could be read.

import { describe, it, expect } from 'vitest'
import { writeFileSync } from 'node:fs'
import { OllamaClient } from '../ollama.js'
import { callModel } from '../callModel.js'
import { validateSchema, parseModelJson } from '../schema.js'
import { summaryPrompt, CLAIMS_SCHEMA, type SourceRecord } from '../../research/grounding.js'

const LIVE = process.env['PZ_LIVE_OLLAMA']
const RUNS = Number(process.env['PZ_LIVE_RUNS'] ?? 5)

const src = (n: number, title: string, snippet: string): SourceRecord => ({
  id: `S${n}`, url: `https://example${n}.org/a`, title, domain: `example${n}.org`, publishedDate: '2026-03-01T00:00:00.000Z',
  dateStatus: 'dated', snippet, query: 'allotment waiting list', engine: 'bing', timeRange: 'year', retrievedAt: '2026-12-04T00:00:00.000Z',
})
const SOURCES = [
  src(1, 'Allotment waiting lists', 'A 2026 survey of 120 councils found allotment waiting lists in mid-sized towns average four years, with some over eight years.'),
  src(2, 'How councils manage plots', 'Most councils track applicants in spreadsheets kept by volunteers and rarely tell applicants their position in the queue.'),
  src(3, 'Unused plots', 'Plots left uncultivated are typically reassigned only at the end of a growing season, after an inspection.'),
]
const BRIEF = { title: 'Community garden waiting lists', problemStatement: 'Residents wait years for a community garden plot and cannot see their place in the queue.' }

const usable = (text: string): boolean => {
  try { return validateSchema(parseModelJson(text), CLAIMS_SCHEMA).length === 0 } catch { return false }
}

describe.skipIf(!LIVE)('research summary parse failures on a live model (F-2 validation)', () => {
  it(`asks for the summary ${RUNS} times in each mode`, async () => {
    const client = new OllamaClient({ baseUrl: LIVE!, model: process.env['PZ_LIVE_MODEL'] })
    const prompt = summaryPrompt(BRIEF, 'Desirability', SOURCES, new Date('2026-12-04T00:00:00Z'))
    const log: object[] = []
    for (let run = 1; run <= RUNS; run++) {
      let t = Date.now()
      const before = (await client.generate(prompt, { maxTokens: 700, temperature: 0.2, timeoutMs: 300_000 })).text
      log.push({ run, mode: 'before', ok: usable(before), attempts: 1, ms: Date.now() - t })
      t = Date.now()
      let ok = false, attempts = 0, repaired = false
      try {
        const r = await callModel(client, { prompt, schema: CLAIMS_SCHEMA, maxTokens: 700, temperature: 0.2, timeoutMs: 300_000, label: 'Research summary' })
        ok = true; attempts = r.attempts; repaired = r.repaired
      } catch (e) { attempts = (e as { attempts?: number }).attempts ?? 1 }
      log.push({ run, mode: 'after', ok, attempts, repaired, ms: Date.now() - t })
      console.info(JSON.stringify(log.slice(-2)))
    }
    const summary = Object.fromEntries(['before', 'after'].map((mode) => {
      const rows = log.filter((r: any) => r.mode === mode) as any[]
      return [mode, { calls: rows.length, failed: rows.filter((r) => !r.ok).length, repaired: rows.filter((r) => r.repaired).length, modelCalls: rows.reduce((s, r) => s + r.attempts, 0), meanMs: Math.round(rows.reduce((s, r) => s + r.ms, 0) / rows.length) }]
    }))
    console.info(JSON.stringify(summary, null, 2))
    if (process.env['PZ_LIVE_OUT']) writeFileSync(process.env['PZ_LIVE_OUT'], JSON.stringify({ summary, log }, null, 2))
    expect(log).toHaveLength(RUNS * 2)
  }, 4 * 60 * 60 * 1000)
})
