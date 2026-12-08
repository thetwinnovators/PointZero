// src/pointzero/views/client/fillFromBrief.js — runs "Fill from the brief" in
// Define (core/briefFill.js) through Ollama on this computer. It reads only
// files Agent .0 may read ("Upload and read file"); a file stored only is
// left out until you allow it in Files.

import { streamChat } from '../../lib/llm/ollama.js'
import { listAttachments, attachmentText } from '../../core/api.js'
import { applyBrief, briefMessages, parseBrief } from '../../core/briefFill.js'
import { NOTHING_BACK, ALL_THINKING } from '../../core/intakeGuess.js'

/** The project's files Agent .0 may read and that have text. */
export async function readableBriefs(sprintId) {
  const r = await listAttachments(sprintId)
  return (r?.attachments ?? []).filter((a) => a.permission === 'read' && a.readable !== false && (a.chars ?? 1) > 0)
}

/**
 * Read the files, ask the model, save what it found. Returns
 * { filled, offer, names, problem, stopped }.
 */
export async function fillFromBrief(s, { signal } = {}) {
  const id = s.latest.current.id
  let files
  try {
    const list = await readableBriefs(id)
    files = []
    for (const a of list) {
      const t = await attachmentText(id, a.id).catch(() => null)
      const text = (t?.passages ?? []).join('\n\n')
      if (text.trim()) files.push({ name: a.name, text })
    }
  } catch (e) {
    return { filled: [], offer: null, names: [], stopped: false, problem: `The files could not be read: ${e?.message ?? e}` }
  }
  if (!files.length) return { filled: [], offer: null, names: [], stopped: false, noFile: true, problem: 'There is no file Agent .0 may read. Upload the brief under Upload documents with "Upload and read file".' }
  const names = files.map((f) => f.name)

  let raw = ''
  const meta = {}
  let error = null
  try {
    for await (const chunk of streamChat(briefMessages(files), { signal, meta, format: 'json', temperature: 0.1 })) raw += chunk
  } catch (e) {
    if (!signal?.aborted) error = String(e?.message ?? e)
  }
  if (signal?.aborted) return { filled: [], offer: null, names, problem: null, stopped: true }
  if (error) return { filled: [], offer: null, names, problem: error, stopped: false }
  if (!raw) return { filled: [], offer: null, names, stopped: false, problem: meta.thinking ? ALL_THINKING : NOTHING_BACK }

  const parsed = parseBrief(raw, files)
  if (parsed.error) return { filled: [], offer: null, names, problem: parsed.error, stopped: false }
  // Applied to the latest copy, so anything typed while the model read is kept.
  const { item, filled, offer } = applyBrief(s.latest.current, parsed, names)
  if (filled.length) await s.save(item)
  return { filled, offer, names, problem: filled.length || offer ? null : 'Every field the brief covers is already filled in.', stopped: false }
}
