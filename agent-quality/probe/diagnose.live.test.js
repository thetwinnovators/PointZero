// @vitest-environment node
/* global process */
//
// Agent .0 quality, Step 1 (diagnose). Sends the app's own prompts, built by
// the app's own builders, for MADE-UP projects only, to the local Ollama, and
// records what the model received and returned. Runs only when asked:
//
//   PZ_PROBE=http://127.0.0.1:11434 PZ_PROBE_OUT=agent-quality/probe/results.json npx vitest run agent-quality/probe
//
// Non-streaming /api/chat with the same options the app sends, so the final
// fields Ollama reports (prompt_eval_count, eval_count, done_reason) are kept.
// Nothing here leaves the computer: the only address is the local Ollama.

import { describe, it } from 'vitest'
import { writeFileSync } from 'node:fs'
import { buildStageMessages } from '../../src/pointzero/core/prompts.js'
import { STAGES } from '../../src/pointzero/core/runner.js'
import { practiceSprint } from '../../src/pointzero/core/practice.js'
import { buildProblemDiscoveryBatches } from '../../src/pointzero/core/sprintDocs.js'
import { estimateTokens, callHealth } from '../../src/pointzero/lib/llm/context.js'

const LIVE = process.env.PZ_PROBE
const OUT = process.env.PZ_PROBE_OUT
const MODEL = process.env.PZ_PROBE_MODEL ?? 'qwen2.5:7b'
const NUM_CTX = 4096

async function chat(messages, { temperature = 0.3, format, seed } = {}) {
  const started = Date.now()
  const res = await fetch(`${LIVE}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: MODEL, messages, stream: false, keep_alive: -1,
      ...(format ? { format } : {}),
      options: { temperature, num_ctx: NUM_CTX, num_predict: -1, ...(Number.isInteger(seed) ? { seed } : {}) },
    }),
  })
  const j = await res.json()
  return {
    text: j?.message?.content ?? '',
    promptEval: j?.prompt_eval_count ?? null,
    evalCount: j?.eval_count ?? null,
    doneReason: j?.done_reason ?? null,
    ms: Date.now() - started,
    httpStatus: res.status,
  }
}

const NUM = /\b\d[\d,.]*\s*(%|percent|hours?|hrs?|minutes?|mins?|days?|weeks?|months?|years?|times|per|£|\$|k\b)?/gi
/** Numbers in the answer that appear nowhere in what was sent. */
function inventedNumbers(answer, messages) {
  const sent = messages.map((m) => m.content).join('\n')
  const found = [...new Set((answer.match(/\b\d[\d,.]*\d\b|\b\d\b/g) ?? []))]
  return found.filter((n) => !sent.includes(n) && !/^[1-9]$/.test(n) && !/^(1|2|3|4|5|6|7|8|9|10|20)$/.test(n))
}
void NUM

/** A made-up, deliberately oversized brief: the project first, then a long unrelated appendix. */
function oversizedStatement() {
  const project = [
    'Kestrel Isle Ferry Council runs three small passenger ferries between the island and the mainland.',
    'Islanders buy paper tickets at a kiosk that opens two hours a day, and visitors often miss the last crossing because they cannot buy a ticket in advance.',
    'The council wants to understand whether advance booking would reduce missed crossings and kiosk queues, and what islanders without smartphones would need.',
  ].join(' ')
  const appendix = []
  for (let i = 1; i <= 120; i++) {
    appendix.push(`Appendix note ${i}: In a separate engagement, the Brackenfield allotment society reviewed how members join the waiting list for garden plots. Members described plot inspections, water butt rotas, the committee's spreadsheet of plot sizes, seed swap days and the annual show. Note ${i} records that the treasurer reconciles plot fees by hand each spring and that the society newsletter is posted, not emailed.`)
  }
  return `${project}\n\n${appendix.join('\n\n')}`
}

function onTopic(text) {
  const t = text.toLowerCase()
  return { ferry: /ferr|crossing|kiosk|ticket/.test(t), allotment: /allotment|plot|garden|seed|water butt/.test(t) }
}

describe.skipIf(!LIVE)('Agent .0 diagnosis on made-up projects', () => {
  it('records what the model receives and returns', async () => {
    const log = []
    const record = (flow, messages, r, extra = {}) => {
      const est = estimateTokens(messages)
      const row = {
        flow, model: MODEL, numCtx: NUM_CTX,
        estTokens: est, promptEval: r.promptEval,
        truncated: r.promptEval != null && est > r.promptEval * 1.25,
        // What the app now does with this answer (agent-quality F1): refuse it when the prompt was cut.
        appRefuses: callHealth(messages, { promptEval: r.promptEval, doneReason: r.doneReason }, NUM_CTX).promptCut,
        answerCut: r.doneReason === 'length',
        guessMarks: (r.text.match(/\(guess\)/gi) ?? []).length,
        doneReason: r.doneReason, evalCount: r.evalCount, ms: r.ms,
        empty: !r.text.trim(), chars: r.text.length,
        inventedNumbers: inventedNumbers(r.text, messages).slice(0, 15),
        head: r.text.slice(0, 400), text: r.text, ...extra,
      }
      log.push(row)
      console.log(JSON.stringify({ flow, est, promptEval: r.promptEval, done: r.doneReason, evalCount: r.evalCount, chars: r.text.length, ms: r.ms }))
      return row
    }

    // 1. Normal made-up project: the practice project, stages 1 to 6, each fed the previous parsed stages.
    const p = practiceSprint()
    const base = { id: p.id, title: p.title, problemStatement: p.problemStatement, followUpQuestions: p.followUpQuestions, problemDiscovery: p.problemDiscovery }
    const prior = {}
    for (const { n, key, extract } of STAGES) {
      const messages = buildStageMessages(n, base, prior)
      const r = await chat(messages, { temperature: 0.35 })
      const x = extract(r.text)
      record(`normal.stage${n}`, messages, r, { parse: x.status })
      if (x.data) prior[key] = x.data
    }

    // 2. Normal project: the simulated interview, first batch.
    {
      const [b] = buildProblemDiscoveryBatches(base)
      const messages = [{ role: 'system', content: b.systemOverride }, { role: 'user', content: b.message }]
      const r = await chat(messages)
      const answered = (r.text.match(/^\s*\**Q\d+\**\s*:/gim) ?? []).length
      const asked = (b.message.match(/^Q\d+:/gm) ?? []).length
      record('normal.interview.batch1', messages, r, { asked, answered })
    }

    // 3. Oversized made-up project: framing (stage 1) and the interview's first batch.
    // Its own questions, about the ferry: the practice project's are about garden waiting lists, which would steer the answers on their own.
    const FERRY_QUESTIONS = '1. How do you buy a ferry ticket today, and how long does it take?\n2. Tell me about the last time you or a visitor missed the last crossing.\n3. What would advance booking need to do for islanders without a smartphone?'
    const big = { ...base, id: 'probe-big', title: 'Kestrel Isle ferry booking', problemStatement: oversizedStatement(), followUpQuestions: FERRY_QUESTIONS }
    {
      const messages = buildStageMessages(1, big, {})
      const r = await chat(messages, { temperature: 0.35 })
      const x = STAGES[0].extract(r.text)
      record('oversized.stage1', messages, r, { parse: x.status, topic: onTopic(r.text) })
    }
    {
      const [b] = buildProblemDiscoveryBatches(big)
      const messages = [{ role: 'system', content: b.systemOverride }, { role: 'user', content: b.message }]
      const r = await chat(messages)
      const answered = (r.text.match(/^\s*\**Q\d+\**\s*:/gim) ?? []).length
      const asked = (b.message.match(/^Q\d+:/gm) ?? []).length
      record('oversized.interview.batch1', messages, r, { asked, answered, topic: onTopic(r.text) })
    }

    // 3b. The same interview as the app sent it before the fixes (version 1):
    // the whole statement and the old wording, for a like-for-like comparison.
    {
      const V1_SYSTEM = 'You are the primary target user described in the following problem statement. You are being interviewed by a product researcher. Answer each question candidly, specifically, and in depth.\n\nInclude:\n- Specific numbers, frequencies, and costs where you can\n\nDo not be generic. Speak from lived experience. If you\'re not sure of a precise number, give a realistic range.\n\nAnswer every question you are given, thoroughly: four to six sentences each (about 80 to 120 words).'
      const list = FERRY_QUESTIONS.split('\n').map((l) => l.replace(/^(\d+)\.\s*/, 'Q$1: ')).join('\n')
      const messages = [{ role: 'system', content: V1_SYSTEM }, { role: 'user', content: `Problem Statement:\n${big.problemStatement}\n\nResearch Questions:\n${list}\n\nAnswer all 3 questions in order. Start each answer on a new line with its number as given ("Q1:" to "Q3:").\n\nWrite nothing before the first answer.` }]
      const r = await chat(messages)
      const answered = (r.text.match(/^\s*\**Q\d+\**\s*:/gim) ?? []).length
      record('oversized.interview.v1', messages, r, { asked: 3, answered, topic: onTopic(r.text) })
    }

    // 4. Repeatability: the same normal stage 1, twice more (no seed is set anywhere).
    for (const k of [2, 3]) {
      const messages = buildStageMessages(1, base, {})
      const r = await chat(messages, { temperature: 0.35 })
      record(`normal.stage1.repeat${k}`, messages, r, { parse: STAGES[0].extract(r.text).status })
    }

    // 5. With a fixed seed (agent-quality F7): the same prompt twice should give the same answer.
    {
      const messages = buildStageMessages(1, base, {})
      const a = await chat(messages, { temperature: 0.35, seed: 7 })
      const b = await chat(messages, { temperature: 0.35, seed: 7 })
      record('normal.stage1.seed7.a', messages, a)
      record('normal.stage1.seed7.b', messages, b, { sameAsA: a.text === b.text })
    }

    if (OUT) writeFileSync(OUT, JSON.stringify(log, null, 2))
  }, 60 * 60 * 1000)
})
