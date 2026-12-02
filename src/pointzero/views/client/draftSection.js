// src/pointzero/views/client/draftSection.js — "Draft from Frame" for the
// business model, operations, stakeholders and intents (D3), the same way
// the register drafts hypotheses (draftHypotheses.js): what the model is sent
// is masked when Anonymize is on (CD-14), files come only through the
// server's permission-checked retrieval (test 5), every draft is Pending
// review, and the raw answer is kept even when nothing was usable.

import { streamChat } from '../../lib/llm/ollama.js'
import { OLLAMA_CONFIG } from '../../lib/llm/ollamaConfig.js'
import { retrieveAttachments } from '../../core/api.js'
import { INTAKE_FIELDS, clientFacts, maskClient } from '../../core/clientDiscovery.js'
import { addSectionDrafts, existingText, parseSection, sectionMessages } from '../../core/discovery.js'

/** Run one draft for `section` and save it. Returns { added, problem, stopped }. `s` is the project hook. */
export async function draftSection(s, section, { signal } = {}) {
  const base = s.latest.current
  let files = []
  try {
    const r = await retrieveAttachments(base.id, String(base.clientProfile?.problemYours ?? base.problemStatement ?? ''), { k: 2 })
    files = (r?.passages ?? []).map((p) => ({ ...p, name: maskClient(p.name, base), text: maskClient(p.text, base) }))
  } catch { /* no files, or the server could not read them: draft from the intake alone */ }
  const existing = existingText(base, section)
  const messages = sectionMessages(section, { facts: clientFacts(base), files, existing })

  let raw = ''
  const meta = {}
  let error = null
  try {
    for await (const chunk of streamChat(messages, { signal, meta, format: 'json', temperature: 0.2 })) raw += chunk
  } catch (e) {
    if (!signal?.aborted) error = String(e?.message ?? e)
  }
  if (signal?.aborted) return { added: [], problem: null, stopped: true }

  // Costs and revenue are drafted only from what the research states (user, 2026-12-02).
  const facts = messages[1].content
  const known = INTAKE_FIELDS.filter((f) => String(base.clientProfile?.[f.key] ?? '').trim()).map((f) => f.key)
  const parsed = raw ? parseSection(section, raw, { existing, source: facts, known }) : { drafts: [], problem: null }
  const problem = error ?? parsed.problem ?? (raw ? null : meta.thinking
    ? 'The model spent its whole answer thinking and wrote nothing. Pick a non-thinking model in Settings.'
    : 'The model sent back nothing. Ollama may be offline, or the model failed to load.')
  const { item, added } = addSectionDrafts(s.latest.current, section, parsed.drafts, { raw, model: OLLAMA_CONFIG.model, problem: parsed.drafts.length ? null : problem })
  await s.save(item)
  return { added, problem: added.length ? null : problem, stopped: false }
}
