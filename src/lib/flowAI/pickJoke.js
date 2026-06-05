// src/lib/flowAI/pickJoke.js
import { FLOWAI_JOKES } from './flowaiJokes.js'
import { FINNY_JOKES } from './finnyJokes.js' // money-themed, from hybrid spec

export function pickJoke({ context = 'small_talk', allowMoney = false } = {}) {
  const pool = FLOWAI_JOKES.filter(j => j.context === context)
  const all = allowMoney ? [...pool, ...FINNY_JOKES.map(t => ({ context: 'money', text: t }))] : pool
  if (!all.length) {
    // fallback to small_talk
    return FLOWAI_JOKES.filter(j => j.context === 'small_talk')[0]
  }
  return all[Math.floor(Math.random() * all.length)]
}
