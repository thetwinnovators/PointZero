/**
 * Browser-side long-polling for Telegram bot updates.
 * No backend required — calls Telegram's getUpdates endpoint directly.
 * Polls continuously while running; each call waits up to 10s for new updates.
 */

const BASE = 'https://api.telegram.org'
const OFFSET_KEY = 'fm_telegram_poll_offset'
const LOCK_NAME = 'fm-telegram-poller'

let looping = false
let abortController: AbortController | null = null
let leadershipReleased: (() => void) | null = null
let isLeader = false

export type InboundHandler = (
  text: string,
  fromName: string,
  chatId: string,
) => Promise<string>

function getOffset(): number {
  return parseInt(localStorage.getItem(OFFSET_KEY) ?? '-1', 10)
}
function saveOffset(n: number): void {
  localStorage.setItem(OFFSET_KEY, String(n))
}
function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}

interface TelegramUpdate {
  update_id: number
  message?: {
    text?: string
    from?: { first_name?: string; username?: string }
    chat?: { id?: number }
  }
}

async function fetchUpdates(
  token: string,
  offset: number,
  signal: AbortSignal,
): Promise<{ ok: boolean; error_code?: number; description?: string; result: TelegramUpdate[] }> {
  // timeout=10 (not 25): keeps the "stale session" window short after a tab
  // closes or reloads. Telegram only releases the slot when the long-poll
  // connection drops; a shorter timeout means the next instance can start
  // cleanly after at most 10 s instead of 25 s.
  const url = `${BASE}/bot${token}/getUpdates?offset=${offset}&timeout=10&allowed_updates=${encodeURIComponent('["message"]')}`
  const res = await fetch(url, { signal })
  return res.json()
}

export async function startPolling(
  token: string,
  chatId: string,
  onMessage: InboundHandler,
): Promise<void> {
  if (looping) return

  // Cross-tab leader election: only one tab in this origin polls at a time.
  // navigator.locks.request blocks until the lock is acquired, so a follower
  // tab's startPolling call will hang here silently until it becomes leader.
  if (!('locks' in navigator)) {
    // Degraded: no cross-tab coordination — single-tab assumption only.
    console.warn('[telegram] navigator.locks not supported — falling back to single-tab assumption')
    looping = true
  } else {
    looping = true  // set before await so concurrent tryStart calls are blocked
    await new Promise<void>((resolveAcquired) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ;(navigator as any).locks.request(LOCK_NAME, { mode: 'exclusive' }, () => {
        isLeader = true
        resolveAcquired()
        // Keep the lock held until stopPolling releases it.
        return new Promise<void>((resolveHeld) => {
          leadershipReleased = resolveHeld
        })
      }).catch((err: unknown) => {
        console.error('[telegram] lock acquisition failed:', err)
        resolveAcquired()  // proceed without leadership (degraded)
      })
    })
    if (!isLeader) {
      // Lock callback never fired (rare). Don't start the loop.
      looping = false
      return
    }
  }

  abortController = new AbortController()
  const { signal } = abortController

  // On first start (offset never saved), drain any accumulated messages without
  // processing them. This prevents the bot replying to old messages (e.g. a
  // /start or test message from setup) every time the app loads fresh.
  if (getOffset() === -1) {
    try {
      const drain = await fetchUpdates(token, 0, signal)
      if (drain.ok && drain.result.length > 0) {
        saveOffset(drain.result[drain.result.length - 1].update_id)
      } else if (drain.ok) {
        // No pending messages — store a sentinel so we know we've drained
        saveOffset(0)
      }
    } catch {
      /* network error on drain — proceed; old messages will be processed once */
    }
    if (signal.aborted) { looping = false; return }
  }

  while (looping && !signal.aborted) {
    try {
      const offset = getOffset() + 1
      const data = await fetchUpdates(token, offset, signal)

      if (!data.ok) {
        if (data.error_code === 409) {
          // 409 Conflict: another getUpdates session is active (different browser,
          // incognito tab, or an external bot framework using the same token).
          // navigator.locks only guards same-browser/same-origin tabs; cross-browser
          // conflicts need a longer backoff to let the other session expire naturally.
          console.warn(
            '[telegram] 409 Conflict — another getUpdates session is active ' +
            '(check for other open browser windows/profiles using this bot). ' +
            'Waiting 30 s before retrying.',
          )
          await sleep(30_000)
        } else {
          await sleep(5000)
        }
        continue
      }

      for (const update of data.result ?? []) {
        saveOffset(update.update_id)

        const text = update.message?.text
        const fromName =
          update.message?.from?.first_name ??
          update.message?.from?.username ??
          'User'
        const incomingChatId = String(update.message?.chat?.id ?? '')

        if (!text || incomingChatId !== chatId) continue

        // Process and reply — isolated try/catch so one bad message never
        // kills the polling loop or swallows subsequent messages.
        try {
          if (signal.aborted) break    // short-circuit if stopped before Ollama call
          const reply = await onMessage(text, fromName, incomingChatId)
          if (signal.aborted) break    // Ollama doesn't respect signal; re-check after
          // Async tasks (image gen, PPTX) return null or '' and deliver their
          // own message via sendTelegramPhoto / sendTelegramDocument.
          // Only call sendMessage when there's actual reply text.
          if (reply && reply.length > 0) {
            await fetch(`${BASE}/bot${token}/sendMessage`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                chat_id: chatId,
                text: reply,
                parse_mode: 'HTML',
              }),
              signal,
            })
          }
        } catch (msgErr: unknown) {
          // Re-throw abort so the outer loop can exit cleanly
          if ((msgErr as Error)?.name === 'AbortError') throw msgErr
          console.error('[telegram] failed to process/send message:', msgErr)
        }

        // Notify UI that a new inbound message arrived
        window.dispatchEvent(new CustomEvent('fm-telegram-inbound'))
      }
    } catch (err: unknown) {
      if (signal.aborted) break
      if ((err as Error)?.name === 'AbortError') break
      // Network / parse error — back off before retrying
      await sleep(5000)
    }
  }

  looping = false
}

export function stopPolling(): void {
  looping = false
  isLeader = false
  abortController?.abort()
  abortController = null
  leadershipReleased?.()
  leadershipReleased = null
}

export function isPolling(): boolean {
  return looping
}
