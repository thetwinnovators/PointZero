/**
 * Processes inbound Telegram commands and returns reply text (HTML-safe).
 * Reads from the local FlowAgent store + signal storage; falls back to Ollama.
 */

import { generateResponse } from '../../lib/llm/ollama.js'
import { OLLAMA_CONFIG } from '../../lib/llm/ollamaConfig.js'
import { localSignalsStorage } from '../../signals/storage/localSignalsStorage.js'
import { STORAGE_KEY } from '../../store/useStore.js'
import { localMCPStorage } from '../storage/localMCPStorage.js'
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

  const topics = getStoredTopics()
  const signals = getTopSignals(5)
  // Cap to 5 topics — unlimited topics balloon the prompt and bias the model
  // toward whichever topic name matches the user's question (source of
  // hallucinated tool names like "Claude Design").
  const topicSlice = topics.slice(0, 5).map((t) => t.name)
  const ctx = [
    topicSlice.length ? `Tracked topics: ${topicSlice.join(', ')}.` : '',
    signals.length ? `Top signals: ${signals.map((s) => s.title).join(', ')}.` : '',
  ]
    .filter(Boolean)
    .join(' ')

  const prompt = [
    `You are FlowAgent AI replying over Telegram.`,
    ``,
    `IDENTITY — read this first:`,
    `- You are the Telegram interface of FlowAgent. A separate web app exists with more capabilities; this Telegram surface is text-only.`,
    `- You are NOT a general-purpose assistant. You are NOT roleplaying.`,
    ``,
    `CAPABILITY LIMITS over Telegram (READ CAREFULLY — do not deviate):`,
    `- You CAN: answer questions, summarize the user's saved topics, list signals (when asked).`,
    `- You CANNOT: generate images, generate videos, create presentations, search flights, book anything, access the web in real time, run code, call external tools, or "use Claude Design" / "use Claude Code" / "use any tool."`,
    `- If asked to do anything you cannot do, say SO directly. Do NOT claim you'll use a tool. Do NOT roleplay. Do NOT ask clarifying questions for a task you cannot perform.`,
    `- Example: "Generate an image of X" → reply exactly: "I can't generate images over Telegram yet — that's coming. For now you'd need to use FlowCreate in the app."`,
    `- Never name third-party tools (Claude Design, Midjourney, DALL-E, etc.) as something you'll use. You do not call any of those.`,
    ``,
    ctx ? `User's tracked topics (FYI context, do NOT mention unless asked): ${ctx}` : '',
    ``,
    `${fromName} asks: "${text}"`,
    ``,
    `Reply in 1–3 sentences. Plain text only, no markdown.`,
  ].filter(Boolean).join('\n')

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
