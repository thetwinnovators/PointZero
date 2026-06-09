/**
 * FlowTradeSSEContext — single SSE connection, fan-out to all consumers.
 *
 * Problem: useFlowTradeSSE was called in 5 separate components on the Flow
 * Trade page (useStatus, FlowTrade, SignalFeed, RiskDashboard, FlowTradeChat),
 * creating 5 concurrent daemon connections that hammered the proxy and caused
 * the page to freeze.
 *
 * Solution: one <FlowTradeSSEProvider> at the top of the page opens a single
 * SSE connection. Child components call useFlowTradeEvent(handler) to subscribe
 * — no new connections are opened.
 */
import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { useFlowTradeSSE } from './useFlowTradeSSE.js'

const FlowTradeSSECtx = createContext(null)

/** Wrap the Flow Trade page in this once. Opens exactly one SSE connection. */
export function FlowTradeSSEProvider({ children }) {
  // lastEvent holds the most-recently received SSE event object.
  // We store it in state so changes propagate through the context.
  const [lastEvent, setLastEvent] = useState(null)
  useFlowTradeSSE(setLastEvent)
  return (
    <FlowTradeSSECtx.Provider value={lastEvent}>
      {children}
    </FlowTradeSSECtx.Provider>
  )
}

/**
 * Subscribe to SSE events without opening a new connection.
 * Drop-in replacement for useFlowTradeSSE inside FlowTradeSSEProvider.
 *
 * @param {(event: object) => void} handler  Called once per new SSE event.
 */
export function useFlowTradeEvent(handler) {
  const handlerRef = useRef(handler)
  handlerRef.current = handler
  const lastEvent = useContext(FlowTradeSSECtx)
  useEffect(() => {
    if (lastEvent !== null) handlerRef.current(lastEvent)
  }, [lastEvent])
}
