// src/lib/connections/providers/ollama.js
//
// Ollama provider (§1.5 / §4). The local model that powers Flow.AI. Health =
// is Ollama answering on localhost, and is the configured model pulled.

import { Cpu } from 'lucide-react'
import { OLLAMA_CONFIG } from '../../llm/ollamaConfig.js'

const BASE = OLLAMA_CONFIG?.baseUrl || 'http://localhost:11434'
const MODEL = OLLAMA_CONFIG?.model || 'qwen2.5:7b-instruct'

export default {
  id: 'ollama',
  label: `Ollama (${MODEL})`,
  description: 'Local AI model that powers Flow.AI conversations and insights.',
  category: 'ai',
  Icon: Cpu,
  backend_label: 'local (localhost:11434)',
  isConfigured: () => true,
  async checkHealth() {
    try {
      const res = await fetch(`${BASE}/api/tags`, { method: 'GET' })
      if (!res.ok) return { status: 'configured_offline', detail: 'Ollama responded with an error.' }
      const j = await res.json().catch(() => ({}))
      const names = (j.models || []).map((m) => m.name || '')
      const family = MODEL.split(':')[0]
      const hasModel = names.some((n) => n.startsWith(family))
      return {
        status: 'connected',
        detail: hasModel ? 'Running locally.' : `Running, but ${MODEL} is not pulled yet.`,
        metadata: { models: names.length, hasModel },
      }
    } catch {
      return { status: 'configured_offline', detail: 'Ollama is not running on localhost:11434.' }
    }
  },
  setup: {
    title: 'Set up Ollama',
    steps: [
      'Install Ollama from ollama.com.',
      `Pull the model: ollama pull ${MODEL}`,
      'Keep Ollama running. Flow.AI auto-detects it on localhost:11434.',
    ],
    note: 'Everything runs on your device. No prompts leave your machine.',
  },
}
