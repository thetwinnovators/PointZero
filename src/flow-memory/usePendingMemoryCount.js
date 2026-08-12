// src/flow-memory/usePendingMemoryCount.js
//
// How many permission requests are waiting. Used by the floating chat panel's
// collapsed header: minimising the panel is a request to stop reading it, not
// permission to hide a question FlowAI is asking.

import { useCallback, useEffect, useState } from 'react'
import { flowMemoryApi } from './api.js'
import { subscribeMemory } from './memoryBus.js'

const POLL_MS = 45_000

export function usePendingMemoryCount() {
  const [count, setCount] = useState(0)

  const load = useCallback(() => {
    flowMemoryApi.getSuggestions()
      .then((r) => setCount(r.suggestions?.length ?? 0))
      .catch(() => setCount(0))   // unreachable is reported by the panel itself
  }, [])

  useEffect(() => {
    load()
    const unsub = subscribeMemory(load)
    const t = setInterval(load, POLL_MS)
    return () => { unsub(); clearInterval(t) }
  }, [load])

  return count
}
