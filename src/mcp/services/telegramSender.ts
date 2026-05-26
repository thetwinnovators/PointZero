/**
 * Low-level Telegram send helpers used by the agent loop.
 * Reads bot credentials from localMCPStorage each time so changes take
 * effect without a page reload.  All errors are swallowed — a failed send
 * should never crash the polling loop.
 */

import { localMCPStorage } from '../storage/localMCPStorage.js'

const BASE = 'https://api.telegram.org'

function getTelegramConfig(): { token: string } {
  const integration = localMCPStorage.getIntegration('integ_telegram')
  return { token: integration?.config?.['token'] ?? '' }
}

export async function sendTelegramText(chatId: string, text: string): Promise<void> {
  const { token } = getTelegramConfig()
  if (!token) return
  await fetch(`${BASE}/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text, parse_mode: 'HTML' }),
  }).catch(() => {})
}

export async function sendTelegramPhoto(
  chatId: string,
  imageUrl: string,
  caption?: string,
): Promise<void> {
  const { token } = getTelegramConfig()
  if (!token) return
  // Fetch the image bytes via the local URL the browser can reach, then upload
  // as multipart — Telegram can't reach localhost:9099 directly.
  const bytes = await fetch(imageUrl).then((r) => r.blob()).catch(() => null)
  if (!bytes) {
    await sendTelegramText(chatId, `🎨 Image ready but could not be fetched: ${imageUrl}`)
    return
  }
  const form = new FormData()
  form.append('chat_id', chatId)
  if (caption) form.append('caption', caption)
  form.append('photo', bytes, 'flowagent.png')
  await fetch(`${BASE}/bot${token}/sendPhoto`, { method: 'POST', body: form }).catch(() => {})
}

export async function sendTelegramDocument(
  chatId: string,
  fileUrl: string,
  filename: string,
): Promise<void> {
  const { token } = getTelegramConfig()
  if (!token) return
  const bytes = await fetch(fileUrl).then((r) => r.blob()).catch(() => null)
  if (!bytes) {
    await sendTelegramText(chatId, `📎 File ready but could not be fetched: ${fileUrl}`)
    return
  }
  const form = new FormData()
  form.append('chat_id', chatId)
  form.append('document', bytes, filename)
  await fetch(`${BASE}/bot${token}/sendDocument`, { method: 'POST', body: form }).catch(() => {})
}
