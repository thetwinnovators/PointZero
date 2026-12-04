// src/pointzero/core/stageCall.js — one analysis stage's model call, through
// the model-call layer (lib/llm/callModel.js, F-2).
//
// The stage's own parser decides whether an answer is usable, so the stored
// output keeps exactly the shape it had. Stages with a schema (stage1, stage6)
// ask for it as Ollama's structured output. An answer the parser cannot use
// gets one repair attempt; if the repair is no better, the better of the two
// answers is kept and the stage reports its parse status as before.

import { callModel, ModelOutputError } from '../lib/llm/callModel.js'
import { STAGE_SCHEMAS } from './stages/schemas.js'

const RANK = { success: 2, 'model-incomplete': 1, 'parse-failed': 0 }
const PROBLEM = {
  'parse-failed': 'the answer held no JSON this stage could read',
  'model-incomplete': 'the JSON does not match what the instructions ask for (the number of items, a required field, or an allowed value)',
}

/**
 * @returns {Promise<{ rawText: string, attempts: number, repaired: boolean }>}
 *   rawText is '' when the model gave no answer (Ollama off, or all thinking).
 */
export async function callStage({ n, key, label, extract, messages, signal, meta, chat }) {
  try {
    const r = await callModel({
      messages,
      schema: STAGE_SCHEMAS[key],
      parse: (text) => {
        const x = extract(text)
        if (x.status !== 'success') throw new Error(PROBLEM[x.status] ?? x.status)
        return x.data
      },
      temperature: 0.35,
      signal, meta, chat,
      label: `Stage ${n}: ${label}`,
    })
    return { rawText: r.text, attempts: r.attempts, repaired: r.repaired }
  } catch (e) {
    if (!(e instanceof ModelOutputError)) throw e
    const first = e.firstText ?? ''
    const second = e.text !== first ? e.text ?? '' : ''
    const better = second && (RANK[extract(second).status] ?? 0) > (RANK[extract(first).status] ?? 0)
    return { rawText: better ? second : first, attempts: e.attempts, repaired: false }
  }
}
