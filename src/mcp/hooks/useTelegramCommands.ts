import { useCallback, useEffect, useState } from 'react'
import type { TelegramCommandMessage } from '../types.js'
import {
  getTelegramMessages,
  sendTelegramMessage,
  testTelegramConnection,
} from '../services/telegramService.js'
import { isPolling } from '../services/telegramPollingService.js'

// Polling lifecycle is owned by TelegramPollingWorker in App.jsx (global).
// This hook is UI-only: messages, send, testConnection, and polling status.

export function useTelegramCommands() {
  const [messages, setMessages] = useState<TelegramCommandMessage[]>([])
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState<string | null>(null)

  const reload = useCallback(() => {
    setMessages(getTelegramMessages())
  }, [])

  // Reload messages on mount and whenever an inbound message arrives
  useEffect(() => {
    reload()
    function onInbound() { reload() }
    window.addEventListener('fm-telegram-inbound', onInbound)
    return () => window.removeEventListener('fm-telegram-inbound', onInbound)
  }, [reload])

  async function send(text: string): Promise<boolean> {
    setSending(true)
    setSendError(null)
    try {
      const result = await sendTelegramMessage(text)
      if (!result.success) setSendError(result.error ?? 'Failed to send')
      reload()
      return result.success
    } finally {
      setSending(false)
    }
  }

  async function testConnection(): Promise<{ success: boolean; error?: string }> {
    return testTelegramConnection()
  }

  return {
    messages,
    sending,
    sendError,
    send,
    testConnection,
    reload,
    polling: isPolling(),
  }
}
