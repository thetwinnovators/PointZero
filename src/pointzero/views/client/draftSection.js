// src/pointzero/views/client/draftSection.js — "Draft from Define" for the
// business model, operations, stakeholders and intents (D3), the same way
// the register drafts hypotheses (draftHypotheses.js): what the model is sent
// is masked when Anonymize is on (CD-14), files come only through the
// server's permission-checked retrieval (test 5), every draft is Pending
// review, and the raw answer is kept even when nothing was usable.
//
// D4: personas, a persona's journey, the heuristic review and the research
// questions also read a CONTEXT block (core/discovery.js draftContext). A
// heuristic review can include screenshots only when a vision model is chosen
// in Settings: they go to that model on this computer and are not stored.

import { streamChat } from '../../lib/llm/ollama.js'
import { OLLAMA_CONFIG } from '../../lib/llm/ollamaConfig.js'
import { retrieveAttachments } from '../../core/api.js'
import { fileKnowledgeFacts } from '../../core/fileKnowledge.js'
import { noteRefs } from '../../core/sourceFiles.js'
import { INTAKE_FIELDS, clientFacts, maskClient } from '../../core/clientDiscovery.js'
import { addSectionDrafts, draftContext, existingText, parseSection, sectionMessages } from '../../core/discovery.js'

/** Why a draft came back empty, from the stream's meta. */
export function emptyAnswer(meta) {
  return meta?.thinking
    ? 'The model spent its whole answer thinking and wrote nothing. Pick a non-thinking model in Settings.'
    : 'The model sent back nothing. Ollama may be offline, or the model failed to load.'
}

/**
 * Run one draft for `section` and save it. Returns { added, problem, stopped }.
 * `s` is the project hook; `personaId` picks the persona for a journey;
 * `images` (base64, no data: prefix) are screenshots for the heuristic review.
 */
export async function draftSection(s, section, { signal, personaId = null, images = [], withDrafts = false } = {}) {
  const base = s.latest.current
  let files = []
  try {
    const r = await retrieveAttachments(base.id, String(base.clientProfile?.problemYours ?? base.problemStatement ?? ''), { k: 2 })
    files = (r?.passages ?? []).map((p) => ({ ...p, name: maskClient(p.name, base), text: maskClient(p.text, base) }))
  } catch { /* no files, or the server could not read them: draft from the intake alone */ }
  const existing = existingText(base, section, { personaId })
  const { context, refs } = draftContext(base, section, { personaId, withDrafts })
  // The notes are numbered after the passages, so an entry can name the file it came from (user, 2026-12-10).
  const notes = maskClient(fileKnowledgeFacts(base.id, { numbered: true, start: files.length + 1 }), base)
  const cites = [...files, ...noteRefs(base.id)]
  const messages = sectionMessages(section, { facts: [clientFacts(base), notes].filter(Boolean).join('\n'), files, existing, context })
  const vision = section === 'heuristics' && images.length && OLLAMA_CONFIG.visionModel ? OLLAMA_CONFIG.visionModel : null
  if (vision) messages[1] = { ...messages[1], images: images.slice(0, 3) }

  let raw = ''
  const meta = {}
  let error = null
  try {
    for await (const chunk of streamChat(messages, { signal, meta, format: 'json', temperature: 0.2, ...(vision ? { model: vision } : {}) })) raw += chunk
  } catch (e) {
    if (!signal?.aborted) error = String(e?.message ?? e)
  }
  if (signal?.aborted) return { added: [], problem: null, stopped: true }

  // Costs and revenue are drafted only from what the research states (user, 2026-12-02).
  const facts = messages[1].content
  const known = INTAKE_FIELDS.filter((f) => String(base.clientProfile?.[f.key] ?? '').trim()).map((f) => f.key)
  const parsed = raw ? parseSection(section, raw, { existing, source: facts, known, refs, personaId, files: cites }) : { drafts: [], problem: null }
  const problem = error ?? parsed.problem ?? (raw ? null : emptyAnswer(meta))
  const { item, added } = addSectionDrafts(s.latest.current, section, parsed.drafts, { raw, model: vision ?? OLLAMA_CONFIG.model, problem: parsed.drafts.length ? null : problem })
  await s.save(item)
  return { added, problem: added.length ? null : problem, stopped: false }
}
