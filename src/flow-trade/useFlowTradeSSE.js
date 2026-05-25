import { useEffect, useRef } from 'react'

export function useFlowTradeSSE(onEvent) {
  const onEventRef = useRef(onEvent)
  onEventRef.current = onEvent

  useEffect(() => {
    const ctrl = new AbortController()

    async function connect() {
      // Always fetch fresh port + token from the Vite proxy so a daemon
      // restart doesn't leave us stuck with a stale token or wrong port.
      let info = null
      try {
        const r = await fetch('/api/daemon/info')
        if (r.ok) info = await r.json()
      } catch { /* daemon not running yet */ }

      if (!info) {
        if (!ctrl.signal.aborted) setTimeout(connect, 3_000)
        return
      }

      try {
        // Route through Vite proxy to avoid cross-origin issues
        const res = await fetch(`/api/daemon-proxy/flow-trade/events`, {
          headers: { authorization: `Bearer ${info.token}` },
          signal: ctrl.signal,
        })
        if (!res.ok || !res.body) {
          if (!ctrl.signal.aborted) setTimeout(connect, 3_000)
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
        if (!ctrl.signal.aborted) setTimeout(connect, 2_000)
      } catch {
        if (!ctrl.signal.aborted) setTimeout(connect, 3_000)
      }
    }

    connect()
    return () => ctrl.abort()
  }, [])
}
