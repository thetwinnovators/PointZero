// src/hooks/useConversationalVoice.js
// React wrapper around ConversationalVoice.
//
// Usage in Chat.jsx:
//   const handleSendRef = useRef(null)
//   // keep ref current on every render:
//   handleSendRef.current = handleSend
//
//   const {
//     isActive, convState, interimTranscript, toggle
//   } = useConversationalVoice(handleSendRef, stopAll)
//
// `handleSendRef.current` is called as:
//   handleSend(text, [], { onToken, onStreamEnd })
// where onToken / onStreamEnd are injected by the orchestrator.

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  conversationalVoice,
  CONV_STATE,
} from '../lib/voice/conversationalVoice.js'
import { VOICE_CONFIG, setConversationalMode } from '../lib/voice/voiceConfig.js'
import { unlockAudio } from '../lib/voice/player.js'

export { CONV_STATE }

export function useConversationalVoice(handleSendRef, onInterrupt) {
  const [isActive,          setIsActive]          = useState(false)
  const [convState,         setConvState]         = useState(CONV_STATE.IDLE)
  const [interimTranscript, setInterimTranscript] = useState('')
  const onInterruptRef = useRef(onInterrupt)
  useEffect(() => { onInterruptRef.current = onInterrupt }, [onInterrupt])

  // Subscribe to orchestrator state
  useEffect(() => {
    return conversationalVoice.subscribe((s, interim) => {
      setConvState(s)
      setInterimTranscript(interim || '')
      if (s === CONV_STATE.IDLE) setIsActive(false)
    })
  }, [])

  const toggle = useCallback(() => {
    if (isActive) {
      conversationalVoice.stop()
      setIsActive(false)
      setConversationalMode(false)
    } else {
      // Unlock the Web Audio context NOW — we're inside a user-gesture frame
      // (button click). TTS will be played later from a setTimeout (silence
      // timer), which is not a gesture, so this is the only safe unlock point.
      unlockAudio()
      const onSend = async (text, opts = {}) => {
        // opts = { onToken, onStreamEnd } injected by orchestrator
        await handleSendRef.current?.(text, [], opts)
      }
      const started = conversationalVoice.start({ onSend })
      if (started) {
        setIsActive(true)
        setConversationalMode(true)
      }
    }
  }, [isActive, handleSendRef])

  // Stop on unmount
  useEffect(() => {
    return () => {
      if (conversationalVoice.state !== CONV_STATE.IDLE) {
        conversationalVoice.stop()
      }
    }
  }, [])

  return { isActive, convState, interimTranscript, toggle }
}
