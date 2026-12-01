#!/usr/bin/env node
// Capture full, unparsed model output for all six sprint stages, for use as
// parser fixtures.
//
// Why this exists: the runner stores only the last 600 characters of each
// stage's raw output (`stageRaw[key] = rawText.slice(-600)`), so the database
// cannot supply a complete raw response to test the extractors against. This
// script runs the same six prompts the app runs (`buildStageMessages`), with
// the same sampling options as `ventureFlowRunner.streamStage` (temperature
// 0.35, num_ctx 4096, num_predict -1), and writes each raw response verbatim.
//
// The problem statement is synthetic: no user data goes into a fixture.
//
// Usage (Ollama must be running on 127.0.0.1:11434):
//   node scripts/pointzero/capture-stage-fixtures.mjs [model] [outDir]

import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { buildStageMessages } from '../../src/venture-flow/ventureFlowPrompt.js'
import { extractStage1 } from '../../src/venture-flow/stages/stage1ProblemDecon.js'
import { extractStage2 } from '../../src/venture-flow/stages/stage2PainPoints.js'
import { extractStage3 } from '../../src/venture-flow/stages/stage3Solutions.js'
import { extractStage4 } from '../../src/venture-flow/stages/stage4Feasibility.js'
import { extractStage5 } from '../../src/venture-flow/stages/stage5Scorecard.js'
import { extractStage6 } from '../../src/venture-flow/stages/stage6Report.js'

const model = process.argv[2] ?? 'qwen2.5:7b'
const outDir = process.argv[3] ?? 'src/venture-flow/__tests__/fixtures/stage-raw'

const item = {
  id: 'vf_fixture',
  title: 'Allotment plot waiting lists',
  problemStatement:
    'Community garden allotment waiting lists in mid-sized towns run for 3 to 8 years. ' +
    'Councils track them in spreadsheets, applicants never learn where they stand, and ' +
    'plots sit untended for a season before anyone notices they were abandoned.',
}

const extractors = [extractStage1, extractStage2, extractStage3, extractStage4, extractStage5, extractStage6]

await mkdir(outDir, { recursive: true })
const stageData = {}
for (let n = 1; n <= 6; n++) {
  const messages = buildStageMessages(n, item, stageData)
  const started = Date.now()
  const res = await fetch('http://127.0.0.1:11434/api/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      model, messages, stream: false,
      options: { temperature: 0.35, num_ctx: 4096, num_predict: -1 },
    }),
  })
  if (!res.ok) throw new Error(`stage ${n}: HTTP ${res.status} ${await res.text()}`)
  const raw = ((await res.json()).message?.content ?? '').trim()
  const { data, status } = extractors[n - 1](raw)
  stageData[`stage${n}`] = data
  await writeFile(join(outDir, `stage${n}.txt`), raw, 'utf8')
  console.log(`stage${n}: ${raw.length} chars, ${((Date.now() - started) / 1000).toFixed(1)}s, extractor status=${status}`)
}
