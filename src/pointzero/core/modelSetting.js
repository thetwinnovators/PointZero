// src/pointzero/core/modelSetting.js — one model setting for browser and
// server (F-2). The browser keeps its choice in localStorage (ollamaConfig.js);
// the server keeps one for the work it starts itself: research, cover phrases
// and Idea Scout (daemon llm/modelSetting.ts). This keeps the two the same.
//
// At start-up: a model a person picked in this browser, or a server with no
// choice yet, sends this browser's model to the server. Otherwise the browser
// takes the server's (it was chosen in Settings, here or on a paired device).
// When a person picks a model in Settings, it goes to the server at once.
// Best effort: with the server unreachable, each side keeps what it has.

import { OLLAMA_CONFIG, setOllamaModel, isOllamaModelPinned } from '../lib/llm/ollamaConfig.js'
import { getServerModel, saveServerModel } from './api.js'

/** Send a model chosen in Settings to the server. Resolves to the server's view, or null. */
export async function shareModelChoice(model = OLLAMA_CONFIG.model) {
  try { return await saveServerModel(model) } catch { return null }
}

/** Bring browser and server to one model at start-up. Resolves to the model in use. */
export async function syncModelSetting() {
  let server
  try { server = await getServerModel() } catch { return OLLAMA_CONFIG.model }
  const here = OLLAMA_CONFIG.model
  if (isOllamaModelPinned() || !server?.saved) {
    if (server?.saved !== here) await shareModelChoice(here)
    return here
  }
  if (server.saved !== here) setOllamaModel(server.saved)
  return OLLAMA_CONFIG.model
}
