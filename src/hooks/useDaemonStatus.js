import { useState, useEffect, useRef, useCallback } from 'react'
import {
  getLauncherStatus, startDaemon, stopDaemon,
  restartDaemon, getLauncherLogs,
} from '../lib/daemon/launcherApi.js'
import { getDaemonHealth, pauseScheduler, resumeScheduler } from '../lib/daemon/systemApi.js'

const POLL_NORMAL_MS = 5_000
const POLL_FAST_MS   = 1_000

export function useDaemonStatus() {
  const [state,     setState    ] = useState('unknown')
  const [health,    setHealth   ] = useState(null)
  const [lastError, setLastError] = useState(null)

  const stateRef  = useRef('unknown')
  const timerRef  = useRef(null)
  const aliveRef  = useRef(true)

  const poll = useCallback(async () => {
    try {
      const s = await getLauncherStatus()
      stateRef.current = s.state
      setState(s.state)
      setLastError(s.lastError ?? null)

      const isUp = s.state === 'online' || s.state === 'paused' || s.state === 'degraded'
      if (isUp) {
        try { const h = await getDaemonHealth(); setHealth(h) }
        catch { setHealth(null) }
      } else {
        setHealth(null)
      }
    } catch {
      // Launcher API unavailable — keep last known state
    }
  }, [])

  const schedule = useCallback(() => {
    clearTimeout(timerRef.current)
    const fast = stateRef.current === 'starting' || stateRef.current === 'stopping'
    timerRef.current = setTimeout(async () => {
      if (!aliveRef.current) return
      await poll()
      schedule()
    }, fast ? POLL_FAST_MS : POLL_NORMAL_MS)
  }, [poll])

  useEffect(() => {
    aliveRef.current = true
    poll().then(schedule)

    // Pause polling while the tab is hidden; resume immediately on focus-back.
    // Prevents wasted network calls when the user is on a different tab.
    function onVisibilityChange() {
      if (document.hidden) {
        clearTimeout(timerRef.current)
      } else {
        poll().then(schedule)
      }
    }
    document.addEventListener('visibilitychange', onVisibilityChange)

    return () => {
      aliveRef.current = false
      clearTimeout(timerRef.current)
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [poll, schedule])

  async function doAction(fn) {
    try { await fn() } catch {}
    clearTimeout(timerRef.current)
    await poll()
    schedule()
  }

  return {
    state,
    health,
    lastError,
    start:   () => doAction(startDaemon),
    stop:    () => doAction(stopDaemon),
    restart: () => doAction(restartDaemon),
    pause:   () => doAction(pauseScheduler),
    resume:  () => doAction(resumeScheduler),
    getLogs: getLauncherLogs,
  }
}
