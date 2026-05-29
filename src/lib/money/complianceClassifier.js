// Flow Money — Compliance Classifier
// classifyResponse(text) → 'educational' | 'observational' | 'advisory' | 'transactional'
//
// Uses the Ollama Vite proxy at /api/ollama (same pattern as src/lib/llm/ollama.js).
// Model: llama3.2:3b, temperature 0, num_predict 5.
// Safe default: 'advisory' on any error or unrecognised label.

import { OLLAMA_CONFIG } from '../llm/ollamaConfig.js'

export const VALID_LABELS = ['educational', 'observational', 'advisory', 'transactional']

const CLASSIFIER_PROMPT = (response) =>
  `You are a financial content classifier. Read the text and output ONE label:

- educational:    Explains concepts, defines terms, walks through frameworks generally
- observational:  States facts about the user's actual financial data
- advisory:       Tells the user what they should do; recommends specific actions
- transactional:  Recommends a specific trade, allocation %, or transaction

Output exactly one word.

Text:
"""
${response}
"""`

/**
 * Classify a draft AI response for compliance gating.
 * @param {string} text - The draft response text to classify.
 * @returns {Promise<'educational'|'observational'|'advisory'|'transactional'>}
 */
export async function classifyResponse(text) {
  try {
    const prompt = CLASSIFIER_PROMPT(String(text || '').trim())

    const res = await fetch(`${OLLAMA_CONFIG.baseUrl}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'llama3.2:3b',
        prompt,
        stream: false,
        options: { temperature: 0, num_predict: 5 },
      }),
    })

    if (!res.ok) return 'advisory'

    const data = await res.json()
    const label = String(data?.response ?? '').trim().toLowerCase()

    return VALID_LABELS.includes(label) ? label : 'advisory'
  } catch {
    return 'advisory'
  }
}
