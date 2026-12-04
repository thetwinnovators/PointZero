// @vitest-environment node
/* global process */
//
// How often the analysis stages' answers fail to parse, before and after the
// model-call layer (F-2). Runs only against a real Ollama, when asked:
//
//   PZ_LIVE_OLLAMA=http://127.0.0.1:11434 PZ_LIVE_RUNS=5 npx vitest run src/pointzero/core/__tests__/stageParse.live.test.js
//
// Each run takes the practice project through all six stages twice, in turn:
//   before — one call, no format, the stage's parser on the answer (as runner.js did)
//   after  — callStage: the schema for stages 1 and 6, the parser as the check, one repair
// Each mode feeds its own parsed answers to its later stages, as a real run
// does. Results go to PZ_LIVE_OUT (JSON) and the console.

import { describe, it, expect } from 'vitest'
import { writeFileSync } from 'node:fs'
import { OLLAMA_CONFIG } from '../../lib/llm/ollamaConfig.js'
import { streamChat } from '../../lib/llm/ollama.js'
import { buildStageMessages } from '../prompts.js'
import { STAGES } from '../runner.js'
import { callStage } from '../stageCall.js'
import { practiceSprint } from '../practice.js'

const LIVE = process.env.PZ_LIVE_OLLAMA
const RUNS = Number(process.env.PZ_LIVE_RUNS ?? 3)

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** One streamed call; waits and asks again while Ollama says it is busy (not counted). */
async function collect(messages, opts) {
  for (let tries = 0; ; tries++) {
    try {
      let text = ''
      for await (const c of streamChat(messages, opts)) text += c
      return text
    } catch (e) {
      if (e?.message !== 'ollama_busy' || tries > 30) throw e
      await sleep(5000)
    }
  }
}

describe.skipIf(!LIVE)('stage parse failures on a live model (F-2 validation)', () => {
  it(`runs the practice project's six stages ${RUNS} times in each mode`, async () => {
    OLLAMA_CONFIG.baseUrl = LIVE
    OLLAMA_CONFIG.enabled = true
    const item = practiceSprint()
    const base = { id: item.id, title: item.title, problemStatement: item.problemStatement, followUpQuestions: item.followUpQuestions, problemDiscovery: item.problemDiscovery }
    const log = []
    for (let run = 1; run <= RUNS; run++) {
      for (const mode of ['before', 'after']) {
        const prior = {}
        for (const { n, key, label, extract } of STAGES) {
          const messages = buildStageMessages(n, base, prior)
          const started = Date.now()
          let text, attempts = 1, repaired = false
          if (mode === 'before') {
            text = (await collect(messages, { temperature: 0.35 })).trim()
          } else {
            ;({ rawText: text, attempts, repaired } = await callStage({ n, key, label, extract, messages, chat: collect }))
          }
          const { data, status } = text ? extract(text) : { data: null, status: 'empty-response' }
          prior[key] = data
          const row = { run, mode, stage: key, status, attempts, repaired, ms: Date.now() - started, model: OLLAMA_CONFIG.model }
          log.push(row)
          console.info(JSON.stringify(row))
        }
      }
    }
    const summary = {}
    for (const mode of ['before', 'after']) {
      const rows = log.filter((r) => r.mode === mode)
      summary[mode] = {
        calls: rows.length,
        modelCalls: rows.reduce((s, r) => s + r.attempts, 0),
        notSuccess: rows.filter((r) => r.status !== 'success').length,
        byStatus: rows.reduce((m, r) => ({ ...m, [r.status]: (m[r.status] ?? 0) + 1 }), {}),
        repaired: rows.filter((r) => r.repaired).length,
        perStage: Object.fromEntries(STAGES.map(({ key }) => [key, rows.filter((r) => r.stage === key && r.status !== 'success').length])),
        meanMs: Math.round(rows.reduce((s, r) => s + r.ms, 0) / Math.max(1, rows.length)),
      }
    }
    console.info(JSON.stringify(summary, null, 2))
    if (process.env.PZ_LIVE_OUT) writeFileSync(process.env.PZ_LIVE_OUT, JSON.stringify({ summary, log }, null, 2))
    expect(log.length).toBe(RUNS * 12)
  }, 6 * 60 * 60 * 1000)
})
