// src/pointzero/views/client/draftHypotheses.js — "Draft from Define" (D2):
// the local model drafts hypotheses from the intake and the files you let it
// read. What it is sent is masked when Anonymize is on (CD-14); files come
// only through the server's permission-checked retrieval, so a file you
// stored for later is never read (test 5). Every draft is Pending review.

import { streamChat } from '../../lib/llm/ollama.js'
import { OLLAMA_CONFIG } from '../../lib/llm/ollamaConfig.js'
import { contextPressure } from '../../lib/llm/context.js'
import { retrieveAttachments } from '../../core/api.js'
import { fileKnowledgeFacts } from '../../core/fileKnowledge.js'
import { noteRefs } from '../../core/sourceFiles.js'
import { clientFacts, maskClient, isClientProject } from '../../core/clientDiscovery.js'

const clip = (v, n) => String(v ?? '').trim().slice(0, n)

/** What an idea project knows, for drafting: from Problem definition. */
export function ideaFacts(item) {
  return [
    clip(item?.title, 120) && `Idea: ${clip(item.title, 120)}`,
    clip(item?.problemStatement, 1500) && `Problem: ${clip(item.problemStatement, 1500)}`,
    clip(item?.problemDiscovery, 2500) && `Discovery answers: ${clip(item.problemDiscovery, 2500)}`,
  ].filter(Boolean).join('\n')
}
import { addDrafts, draftMessages, parseDrafts, register } from '../../core/hypotheses.js'

/**
 * Run one draft and save it. Returns { added, problem, stopped }.
 * `s` is the project hook (useSprint).
 */
export async function draftFromFrame(s, { signal } = {}) {
  const base = s.latest.current
  let files = []
  try {
    const r = await retrieveAttachments(base.id, String(base.clientProfile?.problemYours ?? base.problemStatement ?? ''), { k: 2 })
    files = (r?.passages ?? []).map((p) => ({ ...p, name: maskClient(p.name, base), text: maskClient(p.text, base) }))
  } catch { /* no files, or the server could not read them: draft from the intake alone */ }
  const existing = register(base).map((h) => maskClient(h.statement, base))
  // The notes are numbered after the passages, so a hypothesis can name the file it came from (user, 2026-12-10).
  const notes = maskClient(fileKnowledgeFacts(base.id, { numbered: true, start: files.length + 1 }), base)
  const cites = [...files, ...noteRefs(base.id)]
  // An idea project drafts from Problem definition: its name, problem and discovery answers.
  const idea = !isClientProject(base)
  const facts = idea ? ideaFacts(base) : clientFacts(base)
  const messages = draftMessages({ facts: [facts, notes].filter(Boolean).join('\n'), files, existing, idea })
  const pressure = contextPressure(messages, OLLAMA_CONFIG.numCtx)

  let raw = ''
  const meta = {}
  let error = null
  try {
    for await (const chunk of streamChat(messages, { signal, meta, format: 'json', temperature: 0.2 })) raw += chunk
  } catch (e) {
    if (!signal?.aborted) error = String(e?.message ?? e)
  }
  if (signal?.aborted) return { added: [], problem: null, stopped: true }

  const parsed = raw ? parseDrafts(raw, { files: cites, existing }) : { drafts: [], problem: null }
  const problem = error ?? parsed.problem ?? (raw ? null : meta.thinking
    ? 'The model spent its whole answer thinking and wrote nothing. Pick a non-thinking model in Settings.'
    : 'The model sent back nothing. Ollama may be offline, or the model failed to load.')
  // Saved even when nothing was usable, so the raw answer is kept (invariant 5).
  const { item, added } = addDrafts(s.latest.current, parsed.drafts, { raw, model: OLLAMA_CONFIG.model, problem: parsed.drafts.length ? null : problem })
  await s.save(item)
  return { added, problem: added.length ? null : problem, stopped: false, tight: pressure.tight }
}
