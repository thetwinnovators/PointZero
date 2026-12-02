// Alt text for generated images: suggested by the vision model chosen in
// Settings, cleaned to one sentence, and nothing without a vision model.
import { describe, it, expect, afterEach } from 'vitest'
import { cleanAlt, suggestAltText, canSuggestAlt } from '../imageAlt.js'
import { OLLAMA_CONFIG } from '../../lib/llm/ollamaConfig.js'

const blob = { arrayBuffer: async () => new Uint8Array([137, 80, 78, 71]).buffer }
const before = OLLAMA_CONFIG.visionModel
afterEach(() => { OLLAMA_CONFIG.visionModel = before })

describe('image alt text', () => {
  it('keeps one plain sentence from what the model says', () => {
    expect(cleanAlt('Alt text: "A lit corner shop on a wet street at night."\nMore words')).toBe('A lit corner shop on a wet street at night.')
    expect(cleanAlt('\n\n  A red bicycle.  ')).toBe('A red bicycle.')
    expect(cleanAlt('')).toBe('')
    expect(cleanAlt('x'.repeat(400))).toHaveLength(250)
  })

  it('asks the chosen vision model with the image, and nothing without one', async () => {
    OLLAMA_CONFIG.visionModel = ''
    expect(canSuggestAlt()).toBe(false)
    expect(await suggestAltText(blob, { chat: () => { throw new Error('not called') } })).toBe('')

    OLLAMA_CONFIG.visionModel = 'llava:7b'
    let seen
    const chat = async function* (messages, opts) { seen = { messages, opts }; yield 'Description: A red '; yield 'bicycle by a wall.' }
    expect(await suggestAltText(blob, { chat })).toBe('A red bicycle by a wall.')
    expect(seen.opts.model).toBe('llava:7b')
    expect(seen.messages[1].images).toEqual([btoa(String.fromCharCode(137, 80, 78, 71))])
  })
})
