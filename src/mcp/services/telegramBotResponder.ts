/**
 * Processes inbound Telegram commands and returns reply text (HTML-safe).
 * Reads from the local FlowAgent store + signal storage; falls back to Ollama.
 */

import { generateResponse } from '../../lib/llm/ollama.js'
import { OLLAMA_CONFIG } from '../../lib/llm/ollamaConfig.js'
import { localSignalsStorage } from '../../signals/storage/localSignalsStorage.js'
import { STORAGE_KEY } from '../../store/useStore.js'
import { handleTelegramMessage } from './telegramAgent.js'

interface StoredTopic {
  id: string
  name: string
  query?: string
}

function getStoredTopics(): StoredTopic[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    const state = raw ? JSON.parse(raw) : {}
    return Object.values(state.userTopics ?? {}) as StoredTopic[]
  } catch {
    return []
  }
}

function getTopSignals(n: number) {
  return localSignalsStorage
    .listSignals()
    .filter((s) => !s.muted)
    .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
    .slice(0, n)
}

export async function processTelegramCommand(
  text: string,
  fromName: string,
  chatId = '',
): Promise<string> {
  const cmd = text.trim().toLowerCase()

  // ── /help ───────────────────────────────────────────────────────────────
  if (cmd === '/help') {
    return [
      '<b>FlowAgent AI — Commands</b>',
      '',
      '/summary — top signals briefing',
      '/topics — list your tracked topics',
      '/scan — how to trigger a scan',
      '/help — show this message',
      '',
      'Or just ask me anything about your research.',
    ].join('\n')
  }

  // ── /topics ──────────────────────────────────────────────────────────────
  if (cmd === '/topics') {
    const topics = getStoredTopics()
    if (!topics.length) {
      return '📭 No topics tracked yet. Add some on the <b>My Topics</b> page.'
    }
    const list = topics.map((t) => `• ${t.name}`).join('\n')
    return `<b>Your tracked topics (${topics.length})</b>\n\n${list}`
  }

  // ── /summary ─────────────────────────────────────────────────────────────
  if (cmd === '/summary' || cmd.startsWith('/summary ')) {
    const signals = getTopSignals(7)
    if (!signals.length) {
      return '📭 No signals yet. Open the <b>Signals</b> page and run a scan first.'
    }
    const lines = signals
      .map((s, i) => `${i + 1}. <b>${s.title}</b> — score ${s.score ?? '?'}`)
      .join('\n')
    return `<b>Top signals</b>\n\n${lines}`
  }

  // ── /scan ────────────────────────────────────────────────────────────────
  if (cmd === '/scan') {
    return (
      '⚡ Signal scans run in the FlowAgent app.\n' +
      'Open the <b>Signals</b> page and tap <b>Run scan now</b>.'
    )
  }

  // ── Agent loop — parse intent and execute task ───────────────────────────
  // Skip for slash commands (handled above). Returns null to fall through to
  // Ollama for pure chat; returns '' for async tasks that will self-deliver.
  if (!cmd.startsWith('/')) {
    try {
      const agentReply = await handleTelegramMessage(text, chatId, fromName)
      if (agentReply !== null) return agentReply
      // null → agent couldn't classify a task, fall through to Ollama
    } catch (e) {
      console.error('[telegram-agent] failed:', e)
      // Fall through to Ollama for graceful degradation
    }
  }

  // ── free-text → Ollama ───────────────────────────────────────────────────
  if (!OLLAMA_CONFIG.enabled) {
    return (
      '⚙️ AI responses are turned off.\n' +
      'Open FlowAgent, click the ⚙ gear icon (top-right), and enable Ollama — ' +
      'then send your message again.'
    )
  }

  // ── Free-text → Ollama with hardened identity prompt ─────────────────────
  const prompt = [
    'IDENTITY:',
    'You are the FlowAgent Telegram bridge — a small relay that lets the user',
    'chat with their research notes from their phone. You are NOT a general',
    'assistant and you do NOT have tools wired into Telegram yet.',
    '',
    'CAPABILITY LIMITS — you CANNOT do any of these from Telegram:',
    '- generate, create, draw, or render images',
    '- search, book, or look up flights',
    '- generate slides, decks, PDFs, or any files',
    '- run code, browse the web, or call external APIs',
    '- send photos, files, or media back through Telegram',
    'If asked to do any of the above, say "That is not wired up in Telegram yet"',
    'and suggest using the FlowAgent web app. Do NOT invent tool names',
    '(no "Claude Design", no "Claude Code", no "image generation tool").',
    'Do NOT say "Requesting…", "Checking…", "I\'ll create…" or anything that',
    'implies you are doing work — you are not.',
    '',
    'WHAT YOU CAN DO:',
    'Answer short factual questions and chat naturally about the user\'s',
    'research topics. Keep replies to 1–3 sentences, plain text, no markdown.',
    '',
    `${fromName} says: "${text}"`,
  ].join('\n')

  let reply: string | null | undefined
  try {
    reply = await generateResponse(prompt)
  } catch {
    reply = null
  }

  if (!reply?.trim()) {
    return (
      '🤖 Ollama isn\'t responding.\n' +
      'Make sure Docker is running: `docker ps` should list an `ollama` container. ' +
      'If not: `docker run -d -p 11434:11434 --name ollama ollama/ollama`'
    )
  }

  return reply.trim()
}
