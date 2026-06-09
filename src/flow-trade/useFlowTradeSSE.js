import { useEffect, useRef } from 'react'

export function useFlowTradeSSE(onEvent) {
  const onEventRef = useRef(onEvent)
  onEventRef.current = onEvent

  useEffect(() => {
    const ctrl = new AbortController()
    let attempt = 0   // tracks consecutive failures for backoff

    async function connect() {
      if (ctrl.signal.aborted) return

      // Exponential backoff: 3 s → 6 s → 12 s → 24 s → 30 s (cap)
      const delay = attempt === 0 ? 0 : Math.min(3_000 * 2 ** (attempt - 1), 30_000)
      if (delay > 0) await new Promise((r) => setTimeout(r, delay))
      if (ctrl.signal.aborted) return

      // Always fetch fresh port + token from the Vite proxy so a daemon
      // restart doesn't leave us stuck with a stale token or wrong port.
      let info = null
      try {
        const r = await fetch('/api/daemon/info', { signal: ctrl.signal })
        if (r.ok) info = await r.json()
      } catch { /* aborted or daemon not running */ }

      if (!info) {
        attempt++
        connect()
        return
      }

      // Daemon is alive — reset the backoff counter
      attempt = 0

      try {
        // Route through Vite proxy to avoid cross-origin issues
        const res = await fetch(`/api/daemon-proxy/flow-trade/events`, {
          headers: { authorization: `Bearer ${info.token}` },
          signal: ctrl.signal,
        })
        if (!res.ok || !res.body) {
          attempt++
          connect()
          return
        }
        const reader  = res.body.getReader()
        const decoder = new TextDecoder()
        let buf = ''

        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          buf += decoder.decode(value, { stream: true })
          const chunks = buf.split('\n\n')
          buf = chunks.pop() ?? ''
          // F2-F3: coalesce all events from one read() call into a batch before
          // firing the consumer. Avoids multiple sequential setState calls when
          // the daemon flushes a backlog after reconnect.
          const pending = []
          for (const chunk of chunks) {
            if (chunk.startsWith('data: ')) {
              try { pending.push(JSON.parse(chunk.slice(6))) } catch { /* ignore malformed */ }
            }
          }
          if (pending.length === 1) {
            onEventRef.current(pending[0])
          } else if (pending.length > 1) {
            onEventRef.current({ type: 'batch', events: pending })
          }
        }
        // Stream ended cleanly — wait 2s before reconnecting to avoid a tight
        // loop when the daemon is slow (e.g. heavy CPU load) and keeps dropping
        // the SSE connection immediately after it opens.
        attempt = 0
        setTimeout(connect, 2_000)
      } catch {
        if (!ctrl.signal.aborted) {
          attempt++
          connect()
        }
      }
    }

    connect()
    return () => ctrl.abort()
  }, [])
}
