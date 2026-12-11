// src/pointzero/views/sprint/draftSprintPersonas.js — "Draft personas" in
// Problem definition: one call to the model on this computer, every persona Pending
// review, and the raw answer kept even when nothing was usable (as the
// client drafts do, views/client/draftSection.js).

import { streamChat } from '../../lib/llm/ollama.js'
import { OLLAMA_CONFIG } from '../../lib/llm/ollamaConfig.js'
import { addSectionDrafts, existingText, parseSection } from '../../core/discovery.js'
import { sprintPersonaMessages } from '../../core/sprintPersonas.js'
import { emptyAnswer } from '../client/draftSection.js'

/** Draft personas and save them. Returns { added, problem, stopped }. */
export async function draftSprintPersonas(s, { signal } = {}) {
  const base = s.latest.current
  const existing = existingText(base, 'personas')
  const messages = sprintPersonaMessages(base, existing)
  let raw = ''
  const meta = {}
  let error = null
  try {
    for await (const chunk of streamChat(messages, { signal, meta, format: 'json', temperature: 0.2 })) raw += chunk
  } catch (e) {
    if (!signal?.aborted) error = String(e?.message ?? e)
  }
  if (signal?.aborted) return { added: [], problem: null, stopped: true }
  const parsed = raw ? parseSection('personas', raw, { existing }) : { drafts: [], problem: null }
  const problem = error ?? parsed.problem ?? (raw ? null : emptyAnswer(meta))
  const { item, added } = addSectionDrafts(s.latest.current, 'personas', parsed.drafts, { raw, model: OLLAMA_CONFIG.model, problem: parsed.drafts.length ? null : problem })
  await s.save(item)
  return { added, problem: added.length ? null : (problem ?? 'The model wrote no new persona.'), stopped: false }
}
