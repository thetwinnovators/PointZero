// src/pointzero/core/imageAlt.js — alt text for a generated image, suggested
// by the vision model chosen in Settings ("Model for screenshots"), on this
// computer. A suggestion is AI-written: the viewer shows it as one, and the
// person accepts or edits it before it is saved.

import { streamChat } from '../lib/llm/ollama.js'
import { OLLAMA_CONFIG } from '../lib/llm/ollamaConfig.js'

const MAX_ALT = 250

/** Whether a vision model is chosen; without one there is no suggestion, only the person's own text. */
export const canSuggestAlt = () => !!OLLAMA_CONFIG.visionModel

async function toBase64(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(bin)
}

/** One sentence of alt text, or '' when the model gives nothing usable. */
export function cleanAlt(raw) {
  const line = String(raw ?? '').split('\n').map((l) => l.trim()).find(Boolean) ?? ''
  return line.replace(/^(alt text|alt|description)\s*:\s*/i, '').replace(/^["“](.*)["”]$/, '$1').trim().slice(0, MAX_ALT)
}

export async function suggestAltText(blob, { signal, chat = streamChat } = {}) {
  if (!canSuggestAlt()) return ''
  const messages = [
    { role: 'system', content: 'Write alt text for the image: one plain sentence, at most 25 words, saying what it shows for someone who cannot see it. Do not start with "Image of". Do not guess names of people, brands or places. Output only the sentence.' },
    { role: 'user', content: 'Write the alt text for this image.', images: [await toBase64(blob)] },
  ]
  let raw = ''
  for await (const chunk of chat(messages, { model: OLLAMA_CONFIG.visionModel, temperature: 0.2, num_predict: 80, signal })) raw += chunk
  return cleanAlt(raw)
}
