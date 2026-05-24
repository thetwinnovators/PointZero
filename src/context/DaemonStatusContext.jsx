// src/context/DaemonStatusContext.jsx
import { createContext, useContext } from 'react'
import { useDaemonStatus } from '../hooks/useDaemonStatus.js'

const DaemonStatusContext = createContext(null)

export function DaemonStatusProvider({ children }) {
  const status = useDaemonStatus()
  return (
    <DaemonStatusContext.Provider value={status}>
      {children}
    </DaemonStatusContext.Provider>
  )
}

export function useDaemonStatusContext() {
  const ctx = useContext(DaemonStatusContext)
  if (!ctx) throw new Error('useDaemonStatusContext must be used inside DaemonStatusProvider')
  return ctx
}
